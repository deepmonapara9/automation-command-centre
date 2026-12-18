/**
 * Two release 2 acceptance checks against the real database, as a real signed-in user:
 *  - simultaneous decisions on one approval: exactly one wins, the others are refused;
 *  - settling an unclear publish outcome, which a person must do before anything is retried.
 * Needs the throwaway users and the rows seeded for it (see docs/RELEASE-2.md). Skipped otherwise.
 */
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Repositories } from "@acc/contracts";

vi.setConfig({ testTimeout: 120_000 });

const env = process.env;
const enabled = !!(
  env.NEXT_PUBLIC_SUPABASE_URL &&
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  env.ACC_TEST_A_PW &&
  env.ACC_TEST_B_PW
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

const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const APPROVAL = (n: number) => id("c5000000", n);
const RUN = (n: number) => id("c3000000", n);

describe.skipIf(!enabled)("release 2 acceptance: races and unclear outcomes", () => {
  it("two simultaneous approvals of one approval: exactly one succeeds, the other is refused", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const { draft } = (await r.approvals.get(APPROVAL(1)))!;
    const input = { revision: draft.revision, text: "Race draft 1" };
    const results = await Promise.all([
      r.approvals.approve(APPROVAL(1), input),
      r.approvals.approve(APPROVAL(1), input),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    const loser = results.find((x) => !x.ok)!;
    expect(loser).toMatchObject({ ok: false, error: "settled" });
    const events = (await r.events.list()).filter(
      (e) => e.runId === RUN(1) && e.type === "approval.approved",
    );
    expect(events).toHaveLength(1);
  });

  it("an approve racing a reject: exactly one decision is recorded", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const { draft } = (await r.approvals.get(APPROVAL(2)))!;
    const [a, b] = await Promise.all([
      r.approvals.approve(APPROVAL(2), { revision: draft.revision, text: "Race draft 2" }),
      r.approvals.reject(APPROVAL(2), "no thanks"),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const final = (await r.approvals.get(APPROVAL(2)))!.approval;
    expect(["APPROVED", "REJECTED"]).toContain(final.status);
    const types = (await r.events.list()).filter((e) => e.runId === RUN(2)).map((e) => e.type);
    expect(
      types.filter((t) => t === "approval.approved" || t === "approval.rejected"),
    ).toHaveLength(1);
  });

  it("five simultaneous approvals: one winner, four refused, one event", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const { draft } = (await r.approvals.get(APPROVAL(3)))!;
    const input = { revision: draft.revision, text: "Race draft 3" };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => r.approvals.approve(APPROVAL(3), input)),
    );
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(results.filter((x) => !x.ok && x.error === "settled")).toHaveLength(4);
    const events = (await r.events.list()).filter(
      (e) => e.runId === RUN(3) && e.type === "approval.approved",
    );
    expect(events).toHaveLength(1);
  });

  it("an unclear outcome cannot be retried until a person has checked X", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const res = await r.runs.retry(RUN(11));
    expect(res).toMatchObject({ ok: false, error: "invalid" });
    expect(!res.ok && res.message).toContain("may already be live");
    expect((await r.runs.get(RUN(11)))!.run.status).toBe("FAILED");
  });

  it("settling as posted: needs a real post link or none, finishes the run, records the cost once", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    expect(
      await r.runs.resolvePublish(RUN(11), "posted", "https://evil.example/status/1"),
    ).toMatchObject({ ok: false, error: "invalid" });
    const ok = await r.runs.resolvePublish(
      RUN(11),
      "posted",
      "https://x.com/someone/status/1234567890",
    );
    expect(ok.ok && ok.value.status).toBe("COMPLETED");
    const detail = (await r.runs.get(RUN(11)))!;
    expect(detail.run.summary).toContain("confirmed by you");
    expect(detail.steps.find((s) => s.stepKey === "publish")!.status).toBe("COMPLETED");
    expect(detail.run.error).toBeNull();
    expect(await r.runs.resolvePublish(RUN(11), "posted")).toMatchObject({
      ok: false,
      error: "invalid",
    });
    const analytics = await r.analytics.get(7);
    expect(analytics.xApiCostUsd).toBeCloseTo(0.015, 3);
  });

  it("settling as not posted makes it retryable, and the retry queues the publish step again", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const res = await r.runs.resolvePublish(RUN(12), "not_posted");
    expect(res.ok && res.value.status).toBe("FAILED");
    const after = (await r.runs.get(RUN(12)))!;
    expect(after.run.error).toMatchObject({ code: "PUBLISH_NOT_POSTED" });
    const retry = await r.runs.retry(RUN(12));
    expect(retry.ok && retry.value.status).toBe("QUEUED");
    const steps = (await r.runs.get(RUN(12)))!.steps.filter((s) => s.stepKey === "publish");
    expect(steps.map((s) => [s.attempt, s.status])).toEqual([
      [1, "FAILED"],
      [2, "PENDING"],
    ]);
  });

  it("another user cannot settle someone else's unclear post", async () => {
    const r = await signInAs("acc-test-b@example.invalid", env.ACC_TEST_B_PW!);
    expect(await r.runs.resolvePublish(RUN(11), "posted")).toMatchObject({
      ok: false,
      error: "not_found",
    });
  });
});
