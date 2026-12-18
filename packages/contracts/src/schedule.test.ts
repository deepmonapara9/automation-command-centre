import { describe, expect, it } from "vitest";
import { nextRunAt } from "./schedule";
import { TEMPLATES, planForTemplate } from "./templates";
import { validatePlan } from "./rules";

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("nextRunAt", () => {
  it("finds the next weekday 9 AM in India", () => {
    // Thu 17 Dec 2026, 09:30 IST: today's 9 AM has passed, so tomorrow.
    expect(iso(nextRunAt("0 9 * * 1-5", "Asia/Kolkata", new Date("2026-12-17T04:00:00Z")))).toBe(
      "2026-12-18T03:30:00.000Z",
    );
  });

  it("skips the weekend", () => {
    // Fri 18 Dec 2026, 09:30 IST. Next is Monday 21 Dec.
    expect(iso(nextRunAt("0 9 * * 1-5", "Asia/Kolkata", new Date("2026-12-18T04:00:00Z")))).toBe(
      "2026-12-21T03:30:00.000Z",
    );
  });

  it("runs later today when the time has not passed", () => {
    expect(iso(nextRunAt("0 17 * * 5", "Asia/Kolkata", new Date("2026-12-18T04:00:00Z")))).toBe(
      "2026-12-18T11:30:00.000Z",
    );
  });

  it("keeps the same local time through a daylight-saving change", () => {
    // New York moves to daylight time on 8 Mar 2026. 9 AM is 14:00 UTC before, 13:00 UTC after.
    expect(iso(nextRunAt("0 9 * * *", "America/New_York", new Date("2026-03-06T15:00:00Z")))).toBe(
      "2026-03-07T14:00:00.000Z",
    );
    expect(iso(nextRunAt("0 9 * * *", "America/New_York", new Date("2026-03-07T15:00:00Z")))).toBe(
      "2026-03-08T13:00:00.000Z",
    );
  });

  it("handles lists and Sunday as 0 or 7", () => {
    expect(iso(nextRunAt("30 8 * * 0", "UTC", new Date("2026-12-17T00:00:00Z")))).toBe(
      "2026-12-20T08:30:00.000Z",
    );
    expect(iso(nextRunAt("30 8 * * 7", "UTC", new Date("2026-12-17T00:00:00Z")))).toBe(
      "2026-12-20T08:30:00.000Z",
    );
    expect(iso(nextRunAt("0 6 * * 1,3", "UTC", new Date("2026-12-17T00:00:00Z")))).toBe(
      "2026-12-21T06:00:00.000Z",
    );
  });

  it("returns null for cron it does not understand", () => {
    for (const bad of ["*/5 * * * *", "0 9 1 * *", "nonsense", "0 25 * * *", "0 9 * * 9"]) {
      expect(nextRunAt(bad, "UTC", new Date())).toBeNull();
    }
  });
});

describe("templates", () => {
  it("every template produces a valid plan", () => {
    for (const t of TEMPLATES) {
      const plan = planForTemplate(t.id, {
        type: t.triggerType,
        cron: t.defaultSchedule?.cron,
        timezone: t.defaultSchedule?.timezone,
      });
      expect(plan, t.id).not.toBeNull();
      expect(validatePlan(plan!), t.id).toEqual([]);
    }
  });

  it("the publisher plan puts approval before publishing", () => {
    const plan = planForTemplate("tpl-x-publisher", { type: "MANUAL" })!;
    const keys = plan.steps.map((s) => s.key);
    expect(keys.indexOf("approve")).toBeLessThan(keys.indexOf("publish"));
  });

  it("returns null for an unknown template", () => {
    expect(planForTemplate("nope", { type: "MANUAL" })).toBeNull();
  });
});
