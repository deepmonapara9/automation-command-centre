/**
 * Drives the real run engine: real signed-in users, the deployed worker, real feeds.
 * Needs the same setup as repositories.integration.test.ts plus WORKER_SECRET, an automation due to run
 * (e1000000-...-01), a paused one (e1000000-...-02) and the two test users. Skipped otherwise.
 */
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Repositories } from "@acc/contracts";

vi.setConfig({ testTimeout: 180_000 });

const env = process.env;
const enabled = !!(
  env.NEXT_PUBLIC_SUPABASE_URL &&
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  env.ACC_TEST_A_PW &&
  env.ACC_TEST_B_PW &&
  env.WORKER_SECRET
);

const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/browser", () => ({ createClient: () => holder.client }));

async function signInAs(email: string, password: string): Promise<Repositories> {
  const client = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL!,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  holder.client = client;
  vi.resetModules();
  return (await import("./repositories")).supabaseRepositories;
}

async function tick(): Promise<{ scheduled: number; claimed: number }> {
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/worker`, {
    method: "POST",
    headers: { "x-worker-secret": env.WORKER_SECRET! },
  });
  expect(res.status).toBe(200);
  return res.json();
}

const DUE = "e1000000-0000-4000-8000-000000000001";
const PAUSED = "e1000000-0000-4000-8000-000000000002";

describe.skipIf(!enabled)("the run engine, end to end", () => {
  let runId = "";

  it("the scheduled run is waiting on an approval, drafted from real feeds", async () => {
    // The cron may or may not have ticked yet. A tick is safe to repeat: one run per scheduled time.
    await tick();
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const runs = await r.runs.list({ automationId: DUE });
    expect(runs).toHaveLength(1);
    runId = runs[0]!.id;
    expect(runs[0]!.status).toBe("WAITING_APPROVAL");
    expect(runs[0]!.triggeredBy).toBe("SCHEDULE");

    const detail = (await r.runs.get(runId))!;
    expect(detail.steps.map((s) => [s.stepKey, s.status])).toEqual([
      ["research", "COMPLETED"],
      ["assess", "COMPLETED"],
      ["draft", "COMPLETED"],
      ["validate", "COMPLETED"],
      ["approve", "RUNNING"],
    ]);
    const research = detail.steps.find((s) => s.stepKey === "research")!.output as {
      feeds: { ok: boolean }[];
      items: unknown[];
    };
    expect(research.feeds.some((f) => f.ok)).toBe(true);
    expect(research.items.length).toBeGreaterThan(0);

    const [approval] = await r.approvals.list();
    expect(approval!.status).toBe("PENDING");
    expect(approval!.draftedBy).toContain("template");
    const full = (await r.approvals.get(approval!.id))!;
    expect(full.draft.sources.length).toBeGreaterThan(0);
    expect(full.draft.text.length).toBeLessThanOrEqual(280);
    expect(full.draft.text).not.toMatch(/https?:/);
  });

  it("the paused automation did not run, and a second tick makes no second scheduled run", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const t = await tick();
    expect(t.scheduled).toBe(0);
    expect(await r.runs.list({ automationId: PAUSED })).toEqual([]);
    expect(await r.runs.list({ automationId: DUE })).toHaveLength(1);
    const a = (await r.automations.get(DUE))!.automation;
    expect(new Date(a.nextRunAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it("approve, then publishing is refused clearly because X is not connected, and the draft is kept", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const [approval] = await r.approvals.list();
    const { draft } = (await r.approvals.get(approval!.id))!;
    const ok = await r.approvals.approve(approval!.id, {
      revision: draft.revision,
      text: draft.text,
    });
    expect(ok.ok).toBe(true);
    await r.approvals
      .approve(approval!.id, { revision: draft.revision, text: draft.text })
      .then((x) => expect(x).toMatchObject({ ok: false, error: "settled" }));

    await tick();
    const detail = (await r.runs.get(runId))!;
    expect(detail.run.status).toBe("FAILED");
    expect(detail.run.error).toMatchObject({ stepKey: "publish", code: "X_NOT_CONNECTED" });
    expect(detail.run.summary).toContain("nothing was posted");
    expect(
      detail.steps.filter((s) => s.stepKey === "publish").map((s) => [s.attempt, s.status]),
    ).toEqual([[1, "FAILED"]]);
    const after = (await r.approvals.get(approval!.id))!;
    expect(after.draft.status).toBe("PUBLISH_FAILED");
    expect(after.approval.approvedText).toBe(draft.text);
  });

  it("retry runs only the failed step again, keeps attempt 1 visible, and never repeats research", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const before = (await r.runs.get(runId))!;
    const researchBefore = before.steps.find((s) => s.stepKey === "research")!;
    expect((await r.runs.retry(runId)).ok).toBe(true);
    expect((await r.runs.get(runId))!.run.status).toBe("QUEUED");

    await tick();
    const after = (await r.runs.get(runId))!;
    expect(after.run.status).toBe("FAILED");
    expect(
      after.steps.filter((s) => s.stepKey === "publish").map((s) => [s.attempt, s.status]),
    ).toEqual([
      [1, "FAILED"],
      [2, "FAILED"],
    ]);
    const researchRows = after.steps.filter((s) => s.stepKey === "research");
    expect(researchRows).toHaveLength(1);
    expect(researchRows[0]!.completedAt).toBe(researchBefore.completedAt);
    expect((await r.runs.retry(runId)).ok).toBe(true); // retry stays available
    await tick();
  });

  it("run now queues one run, a second while it is active is cancelled with the reason, then pausing cancels it", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const first = await r.automations.runNow(DUE);
    expect(first.ok && first.value.status).toBe("QUEUED");
    const second = await r.automations.runNow(DUE);
    expect(second.ok && second.value.status).toBe("CANCELLED");
    expect(second.ok && second.value.summary).toContain("already active");

    await tick();
    const run = (await r.runs.get(first.ok ? first.value.id : ""))!;
    expect(run.run.status).toBe("WAITING_APPROVAL");
    expect(run.run.triggeredBy).toBe("MANUAL");

    const paused = await r.automations.pause(DUE, "cancel");
    expect(paused.ok).toBe(true);
    const cancelled = (await r.runs.get(first.ok ? first.value.id : ""))!;
    expect(cancelled.run.status).toBe("CANCELLED");
    expect((await r.approvals.list()).filter((a) => a.status === "PENDING")).toEqual([]);
  });

  it("events for the run are gapless and complete", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const events = (await r.events.list({ automationId: DUE })).filter((e) => e.runId === runId);
    const seq = events.map((e) => e.sequence!).sort((a, b) => a - b);
    expect(seq).toEqual(seq.map((_, i) => i + 1));
    const types = events.map((e) => e.type);
    for (const t of [
      "run.queued",
      "run.started",
      "step.completed",
      "approval.requested",
      "approval.approved",
      "step.failed",
      "run.failed",
    ]) {
      expect(types).toContain(t);
    }
  });

  it("user B can neither run nor retry user A's automation", async () => {
    const r = await signInAs("acc-test-b@example.invalid", env.ACC_TEST_B_PW!);
    expect(await r.automations.runNow(DUE)).toMatchObject({ ok: false, error: "not_found" });
    expect(await r.runs.retry(runId)).toMatchObject({ ok: false, error: "not_found" });
    expect(await r.runs.list()).toEqual([]);
  });
});
