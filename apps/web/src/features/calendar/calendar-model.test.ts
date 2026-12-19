import { describe, expect, it } from "vitest";
import type { Approval, Automation, Run } from "@acc/contracts";
import { calendarItems, groupByDay } from "./calendar-model";

const now = new Date("2026-12-19T10:00:00Z");
const approval = (o: Partial<Approval>): Approval => ({
  id: "a1",
  runId: "r1",
  automationId: "x",
  automationName: "Daily",
  draftId: "d1",
  stepKey: "approve",
  status: "APPROVED",
  action: "",
  targetAccount: "",
  expiresAt: "2026-12-20T10:00:00Z",
  reviewedAt: null,
  note: null,
  approvedText: "Hello",
  createdAt: "2026-12-19T09:00:00Z",
  demo: false,
  ...o,
});
const run = (id: string, status: Run["status"]) => ({ id, status }) as Run;
const empty = { automations: [] as Automation[], approvals: [], runs: [], posts: [] };

describe("calendarItems", () => {
  it("lists a scheduled post only while its run is still waiting", () => {
    const a = approval({ publishAfter: "2026-12-19T15:00:00Z" });
    const live = calendarItems(now, { ...empty, approvals: [a], runs: [run("r1", "RUNNING")] });
    expect(live.upcoming.map((i) => i.kind)).toEqual(["scheduled"]);
    const cancelled = calendarItems(now, {
      ...empty,
      approvals: [a],
      runs: [run("r1", "CANCELLED")],
    });
    expect(cancelled.upcoming).toEqual([]);
  });

  it("lists drafts that need a decision, but not expired ones", () => {
    const pending = approval({ id: "p", status: "PENDING", approvedText: null });
    const old = approval({ id: "o", status: "PENDING", expiresAt: "2026-12-19T09:00:00Z" });
    const out = calendarItems(now, { ...empty, approvals: [pending, old] });
    expect(out.upcoming.map((i) => i.id)).toEqual(["r-p"]);
  });

  it("sorts what is coming up by time, soonest first", () => {
    const later = approval({ id: "l", runId: "r2", publishAfter: "2026-12-21T10:00:00Z" });
    const sooner = approval({ id: "s", runId: "r3", publishAfter: "2026-12-19T12:00:00Z" });
    const out = calendarItems(now, {
      ...empty,
      approvals: [later, sooner],
      runs: [run("r2", "RUNNING"), run("r3", "QUEUED")],
    });
    expect(out.upcoming.map((i) => i.approvalId)).toEqual(["s", "l"]);
  });
});

describe("groupByDay", () => {
  it("names today and tomorrow and keeps order", () => {
    const items = [
      { id: "1", kind: "run", at: "2026-12-19T12:00:00Z", title: "a", detail: "" },
      { id: "2", kind: "run", at: "2026-12-19T13:00:00Z", title: "b", detail: "" },
      { id: "3", kind: "run", at: "2026-12-20T12:00:00Z", title: "c", detail: "" },
    ] as const;
    const g = groupByDay([...items], now, "UTC");
    expect(g.map((x) => [x.day, x.items.length])).toEqual([
      ["Today", 2],
      ["Tomorrow", 1],
    ]);
  });
});
