import { beforeEach, describe, expect, it } from "vitest";
import { repositories as r } from "./repositories";
import { store } from "./store";

beforeEach(() => store.reset());

describe("seed data", () => {
  it("covers every status the PRD asks for", async () => {
    const autos = await r.automations.list();
    expect(autos.length).toBeGreaterThanOrEqual(5);
    for (const s of ["ACTIVE", "PAUSED", "DRAFT"] as const) {
      expect(autos.some((a) => a.status === s)).toBe(true);
    }
    const runs = await r.runs.list();
    for (const s of [
      "QUEUED",
      "RUNNING",
      "WAITING_APPROVAL",
      "COMPLETED",
      "FAILED",
      "CANCELLED",
    ] as const) {
      expect(runs.some((x) => x.status === s)).toBe(true);
    }
    const approvals = await r.approvals.list();
    expect(approvals.filter((a) => a.status === "PENDING").length).toBeGreaterThanOrEqual(2);
    expect(approvals.some((a) => a.status === "APPROVED")).toBe(true);
    expect(approvals.some((a) => a.status === "REJECTED")).toBe(true);
  });

  it("labels everything as demo and uses no real links", async () => {
    expect((await r.automations.list()).every((a) => a.demo)).toBe(true);
    expect((await r.integrations.list()).every((i) => i.demo)).toBe(true);
    const json = JSON.stringify(store.state);
    expect(json).not.toMatch(/https?:\/\/(x|twitter)\.com/);
  });

  it("lists pending approvals with the soonest expiry first", async () => {
    const pending = (await r.approvals.list()).filter((a) => a.status === "PENDING");
    const times = pending.map((a) => a.expiresAt);
    expect([...times].sort()).toEqual(times);
  });
});

describe("pause and resume", () => {
  it("updates the dashboard and the automation everywhere", async () => {
    const before = await r.analytics.dashboard();
    const res = await r.automations.pause("auto-digest");
    expect(res.ok).toBe(true);
    const after = await r.analytics.dashboard();
    expect(after.activeAutomations).toBe(before.activeAutomations - 1);
    expect((await r.automations.get("auto-digest"))!.automation.nextRunAt).toBeNull();
    expect((await r.events.list({ automationId: "auto-digest" }))[0]!.type).toBe(
      "automation.paused",
    );
    await r.automations.resume("auto-digest");
    expect((await r.analytics.dashboard()).activeAutomations).toBe(before.activeAutomations);
  });

  it("can cancel the current run while pausing", async () => {
    await r.automations.pause("auto-x", "cancel");
    expect((await r.runs.get("run-x-1"))!.run.status).toBe("CANCELLED");
  });
});

describe("create and run", () => {
  it("creates from a template and records events", async () => {
    const res = await r.automations.create({
      templateId: "tpl-link-check",
      name: "My checker",
      triggerType: "MANUAL",
      schedule: null,
      runNow: true,
    });
    expect(res.ok).toBe(true);
    const list = await r.automations.list({ query: "my checker" });
    expect(list).toHaveLength(1);
    const runs = await r.runs.list({ automationId: list[0]!.id });
    expect(runs[0]!.status).toBe("COMPLETED");
  });

  it("rejects an empty name", async () => {
    const res = await r.automations.create({
      templateId: "tpl-link-check",
      name: " ",
      triggerType: "MANUAL",
      schedule: null,
      runNow: false,
    });
    expect(res.ok).toBe(false);
  });

  it("records a second concurrent run as cancelled with the reason", async () => {
    const res = await r.automations.runNow("auto-x");
    expect(res.ok && res.value.status).toBe("CANCELLED");
    expect(res.ok && res.value.summary).toMatch(/already active/);
  });
});

describe("approvals", () => {
  it("approves once with the final text, and refuses a second decision", async () => {
    const d = (await r.approvals.get("appr-1"))!;
    const first = await r.approvals.approve("appr-1", {
      revision: d.draft.revision,
      text: d.draft.text,
    });
    expect(first.ok).toBe(true);
    const second = await r.approvals.approve("appr-1", {
      revision: d.draft.revision,
      text: d.draft.text,
    });
    expect(!second.ok && second.error).toBe("settled");
    const rejectAfter = await r.approvals.reject("appr-1");
    expect(!rejectAfter.ok && rejectAfter.error).toBe("settled");
    expect((await r.runs.get("run-x-1"))!.run.status).toBe("COMPLETED");
  });

  it("returns the latest draft when the revision is stale", async () => {
    const d = (await r.approvals.get("appr-1"))!;
    await r.approvals.editDraft(d.draft.id, "A shorter edited post");
    const res = await r.approvals.approve("appr-1", {
      revision: d.draft.revision,
      text: "A shorter edited post",
    });
    expect(!res.ok && res.error).toBe("stale");
    expect(!res.ok && res.latest?.revision).toBe(d.draft.revision + 1);
  });

  it("refuses invalid text, such as over 280 characters", async () => {
    const d = (await r.approvals.get("appr-1"))!;
    const res = await r.approvals.approve("appr-1", {
      revision: d.draft.revision,
      text: "a".repeat(300),
    });
    expect(res.ok).toBe(false);
    expect((await r.approvals.get("appr-1"))!.approval.status).toBe("PENDING");
  });

  it("rejects with an optional reason", async () => {
    const res = await r.approvals.reject("appr-1", "Not now");
    expect(res.ok && res.value.note).toBe("Not now");
    expect((await r.runs.get("run-x-1"))!.run.status).toBe("CANCELLED");
  });

  it("refuses decisions after expiry", async () => {
    const { setClockOffset } = await import("./clock");
    setClockOffset(4 * 3_600_000); // appr-2 expires in 3 hours
    const res = await r.approvals.approve("appr-2", { revision: 1, text: "ok" });
    expect(!res.ok && res.error).toBe("expired");
    expect((await r.approvals.get("appr-2"))!.approval.status).toBe("EXPIRED");
  });
});

describe("failure recovery", () => {
  it("keeps the earlier attempt and stays failed while X is expired", async () => {
    const res = await r.runs.retry("run-x-2");
    expect(res.ok).toBe(false);
    const steps = (await r.runs.get("run-x-2"))!.steps.filter((s) => s.stepKey === "publish");
    expect(steps.map((s) => s.attempt)).toEqual([1, 2]);
  });

  it("retries from the failed step once X is reconnected, without redoing research", async () => {
    await r.integrations.connect("x");
    const res = await r.runs.retry("run-x-2");
    expect(res.ok).toBe(true);
    const detail = (await r.runs.get("run-x-2"))!;
    expect(detail.run.status).toBe("COMPLETED");
    expect(detail.steps.filter((s) => s.stepKey === "research")).toHaveLength(1);
  });

  it("explains the seeded failure", async () => {
    const res = await r.runs.explain("run-x-2");
    expect(res.ok && res.value.cause).toMatch(/expired/);
  });
});

describe("analytics and filters", () => {
  it("changes with the period", async () => {
    const a7 = await r.analytics.get(7);
    const a90 = await r.analytics.get(90);
    expect(a90.runs).toBeGreaterThanOrEqual(a7.runs);
    expect(a7.daily).toHaveLength(7);
  });

  it("filters activity by automation and category", async () => {
    const ev = await r.events.list({ automationId: "auto-x", category: "approval" });
    expect(ev.length).toBeGreaterThan(0);
    expect(ev.every((e) => e.automationId === "auto-x" && e.type.startsWith("approval."))).toBe(
      true,
    );
  });
});
