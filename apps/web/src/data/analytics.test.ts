import { describe, expect, it } from "vitest";
import type { Run } from "@acc/contracts";
import { buildAnalytics, localDay } from "./analytics";

const NOW = new Date("2026-12-18T04:00:00Z");

const run = (id: string, over: Partial<Run>): Run => ({
  id,
  automationId: "a1",
  automationName: "Publisher",
  version: 1,
  triggeredBy: "SCHEDULE",
  status: "COMPLETED",
  startedAt: null,
  completedAt: null,
  durationMs: 60_000,
  summary: "",
  error: null,
  tokens: 1000,
  costUsd: 0.01,
  demo: false,
  createdAt: "2026-12-17T04:00:00Z",
  ...over,
});

describe("buildAnalytics", () => {
  it("counts only runs inside the period, with success rate, median duration and cost", () => {
    const runs = [
      run("r1", {}),
      run("r2", { status: "FAILED", durationMs: 120_000, createdAt: "2026-12-16T04:00:00Z" }),
      run("r3", { createdAt: "2026-11-01T04:00:00Z" }), // outside 7 days
      run("r4", { status: "CANCELLED", durationMs: null }), // not finished: ignored in rate
    ];
    const a = buildAnalytics(7, runs, { r1: 0.015, r3: 9 }, NOW);
    expect(a.runs).toBe(3);
    expect(a.successRate).toBe(0.5);
    expect(a.medianDurationMs).toBe(120_000);
    expect(a.tokens).toBe(3000);
    expect(a.aiCostUsd).toBe(0.03);
    expect(a.xApiCostUsd).toBe(0.015);
    expect(a.daily).toHaveLength(7);
    expect(a.perAutomation).toHaveLength(1);
    expect(buildAnalytics(90, runs, {}, NOW).runs).toBe(4);
  });

  it("reports a full success rate when nothing has finished", () => {
    expect(buildAnalytics(7, [], {}, NOW).successRate).toBe(1);
  });

  it("marks days with a failure", () => {
    const a = buildAnalytics(
      7,
      [run("r2", { status: "FAILED", createdAt: "2026-12-16T04:00:00Z" })],
      {},
      NOW,
    );
    expect(a.daily.find((d) => d.date === "2026-12-16")).toEqual({
      date: "2026-12-16",
      runs: 1,
      failed: 1,
    });
  });
});

describe("localDay", () => {
  it("uses the person's own day, not UTC", () => {
    // 22:00 UTC on 17 Dec is already 18 Dec in India.
    expect(localDay(new Date("2026-12-17T22:00:00Z"), "Asia/Kolkata")).toBe("2026-12-18");
    expect(localDay(new Date("2026-12-17T22:00:00Z"), "UTC")).toBe("2026-12-17");
  });
});
