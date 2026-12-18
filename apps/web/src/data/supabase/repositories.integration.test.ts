/**
 * Runs the real repositories against a real Supabase project, as real signed-in users.
 * It needs two throwaway test users and seeded engine data, so it is skipped unless these are set:
 *   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, ACC_TEST_A_PW, ACC_TEST_B_PW
 * (users acc-test-a@example.invalid and acc-test-b@example.invalid). See docs/RELEASE-2.md.
 */
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

// Every call crosses the network, so allow more than the 5 second default.
vi.setConfig({ testTimeout: 90_000 });
import type { Repositories } from "@acc/contracts";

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

const AUTO = "a1000000-0000-4000-8000-000000000001";
const RUN1 = "a3000000-0000-4000-8000-000000000001";
const RUN2 = "a3000000-0000-4000-8000-000000000002";
const AP1 = "a5000000-0000-4000-8000-000000000001";
const AP2 = "a5000000-0000-4000-8000-000000000002";

describe.skipIf(!enabled)("real repositories against Supabase", () => {
  let created = "";

  it("user A: settings read and update", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const s = await r.settings.get();
    expect(s.email).toBe("acc-test-a@example.invalid");
    expect((await r.settings.update({ name: "   " })).ok).toBe(false);
    const up = await r.settings.update({ name: "Ada Test", defaultApprovalExpiryHours: 12 });
    expect(up.ok && up.value.name).toBe("Ada Test");
    expect((await r.settings.get()).defaultApprovalExpiryHours).toBe(12);
  });

  it("user A: approvals, with the expired one settled on read", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const list = await r.approvals.list();
    expect(list.map((a) => [a.id, a.status])).toEqual([
      [AP1, "PENDING"],
      [AP2, "EXPIRED"],
    ]);
    const d = (await r.approvals.get(AP1))!;
    expect(d.approval.automationName).toBe("Seeded publisher");
    expect(d.approval.targetAccount).toBe("@test_account");
    expect(d.draft.text).toBe("Integration test draft one.");
    expect(d.draft.revision).toBe(1);
    expect(d.draft.sources).toHaveLength(1);

    const run2 = (await r.runs.get(RUN2))!;
    expect(run2.run.status).toBe("CANCELLED");
    const ev = await r.events.list({ automationId: AUTO });
    expect(ev.some((e) => e.type === "approval.expired" && e.runId === RUN2)).toBe(true);
    expect(await r.approvals.approve(AP2, { revision: 1, text: "x" })).toMatchObject({
      ok: false,
      error: "expired",
    });
  });

  it("user A: edit, stale approve, invalid approve, one decision only", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const d0 = (await r.approvals.get(AP1))!.draft;
    const edit = await r.approvals.editDraft(d0.id, "Edited by the integration test.");
    expect(edit.ok && edit.value.revision).toBe(2);

    const stale = await r.approvals.approve(AP1, {
      revision: 1,
      text: "Edited by the integration test.",
    });
    expect(stale).toMatchObject({ ok: false, error: "stale" });
    expect(!stale.ok && stale.latest?.revision).toBe(2);

    const long = await r.approvals.approve(AP1, { revision: 2, text: "a".repeat(300) });
    expect(long).toMatchObject({
      ok: false,
      error: "invalid",
      message: "20 characters over the 280 limit.",
    });

    const good = await r.approvals.approve(AP1, {
      revision: 2,
      text: "Edited by the integration test.",
    });
    expect(good.ok && good.value.status).toBe("APPROVED");
    expect(good.ok && good.value.approvedText).toBe("Edited by the integration test.");

    expect(await r.approvals.approve(AP1, { revision: 2, text: "again" })).toMatchObject({
      error: "settled",
    });
    expect(await r.approvals.reject(AP1)).toMatchObject({ error: "settled" });

    const run1 = (await r.runs.get(RUN1))!;
    expect(run1.run.status).toBe("RUNNING");
    expect(run1.run.summary).toBe("Approved. Ready to publish.");
    const types = (await r.events.list({ automationId: AUTO })).map((e) => e.type);
    expect(types).toContain("draft.edited");
    expect(types).toContain("approval.approved");
  });

  it("user A: cancel a run", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    const c = await r.runs.cancel(RUN1);
    expect(c.ok && c.value.status).toBe("CANCELLED");
    expect(await r.runs.cancel(RUN1)).toMatchObject({ ok: false, error: "invalid" });
  });

  it("user A: create, pause, resume and archive an automation, with its events", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    expect(
      await r.automations.create({
        templateId: "tpl-x-publisher",
        name: " ",
        triggerType: "MANUAL",
        schedule: null,
        runNow: false,
      }),
    ).toMatchObject({ ok: false, error: "invalid" });

    const res = await r.automations.create({
      templateId: "tpl-x-publisher",
      name: "Integration test automation",
      triggerType: "SCHEDULE",
      schedule: { cron: "0 9 * * 1-5", timezone: "Asia/Kolkata", label: "Weekdays at 9:00 AM" },
      runNow: false,
    });
    expect(res.ok).toBe(true);
    created = res.ok ? res.value.id : "";

    const detail = (await r.automations.get(created))!;
    expect(detail.automation.status).toBe("ACTIVE");
    expect(detail.plan.steps.map((s) => s.key)).toEqual([
      "research",
      "assess",
      "draft",
      "validate",
      "approve",
      "publish",
    ]);
    expect(new Date(detail.automation.nextRunAt!).getTime()).toBeGreaterThan(Date.now());

    expect((await r.automations.list({ query: "integration test" })).map((a) => a.id)).toContain(
      created,
    );

    const paused = await r.automations.pause(created);
    expect(paused.ok && paused.value.status).toBe("PAUSED");
    expect(paused.ok && paused.value.nextRunAt).toBeNull();
    expect(await r.automations.pause(created)).toMatchObject({ ok: false, error: "invalid" });

    const resumed = await r.automations.resume(created);
    expect(resumed.ok && resumed.value.status).toBe("ACTIVE");
    expect(
      new Date((await r.automations.get(created))!.automation.nextRunAt!).getTime(),
    ).toBeGreaterThan(Date.now());

    const archived = await r.automations.archive(created);
    expect(archived.ok && archived.value.status).toBe("ARCHIVED");

    const types = (await r.events.list({ automationId: created })).map((e) => e.type).reverse();
    expect(types).toEqual([
      "automation.created",
      "automation.activated",
      "automation.paused",
      "automation.resumed",
      "automation.archived",
    ]);
  });

  it("user A: says plainly what is not live, lists integrations, and the dashboard and analytics read", async () => {
    const r = await signInAs("acc-test-a@example.invalid", env.ACC_TEST_A_PW!);
    expect(r.capabilities).toMatchObject({
      runNow: true,
      retry: true,
      explainFailures: false,
      connectIntegrations: true,
    });
    expect(await r.runs.explain(RUN1)).toMatchObject({ ok: false, error: "unavailable" });
    const integrations = await r.integrations.list();
    expect(integrations.map((i) => i.provider)).toEqual(["x", "github", "rss", "email", "slack"]);
    expect(integrations.every((i) => !i.demo)).toBe(true);
    // X can be connected once the server has an X app; the rest are planned.
    expect(integrations.filter((i) => i.available).map((i) => i.provider)).toEqual(["x"]);
    expect(integrations.find((i) => i.provider === "github")!.unavailableReason).toBeTruthy();
    expect(integrations.find((i) => i.provider === "x")!.status).toBe("DISCONNECTED");

    const dash = await r.analytics.dashboard();
    expect(dash.pendingApprovals).toBe(0);
    expect(dash.activeAutomations).toBe(1);
    expect(dash.recentEvents.length).toBeGreaterThan(0);
    const a = await r.analytics.get(7);
    expect(a.runs).toBe(2);
    expect(a.daily).toHaveLength(7);
  });

  it("user B sees and changes nothing of user A's (second-user test)", async () => {
    const r = await signInAs("acc-test-b@example.invalid", env.ACC_TEST_B_PW!);
    expect((await r.settings.get()).email).toBe("acc-test-b@example.invalid");
    expect(await r.automations.list()).toEqual([]);
    expect(await r.automations.get(AUTO)).toBeNull();
    expect(await r.runs.list()).toEqual([]);
    expect(await r.runs.get(RUN1)).toBeNull();
    expect(await r.events.list()).toEqual([]);
    expect(await r.approvals.list()).toEqual([]);
    expect(await r.approvals.get(AP1)).toBeNull();
    expect(await r.approvals.approve(AP1, { revision: 1, text: "mine now" })).toMatchObject({
      ok: false,
      error: "not_found",
    });
    expect(await r.automations.pause(AUTO)).toMatchObject({ ok: false, error: "not_found" });
    expect(await r.runs.cancel(RUN1)).toMatchObject({ ok: false, error: "not_found" });
    const dash = await r.analytics.dashboard();
    expect([dash.activeAutomations, dash.runsToday, dash.pendingApprovals]).toEqual([0, 0, 0]);
  });
});
