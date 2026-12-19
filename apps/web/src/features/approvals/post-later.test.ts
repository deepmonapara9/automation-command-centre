import { describe, expect, it } from "vitest";
import { presets } from "./post-later";

describe("post-later presets", () => {
  it("always offers an hour from now, and only times that are still ahead", () => {
    const noon = new Date(2026, 11, 19, 12, 0);
    const o = presets(noon);
    expect(o[0]).toMatchObject({ id: "1h" });
    expect(o[0]!.at.getTime() - noon.getTime()).toBe(3_600_000);
    expect(o.map((x) => x.id)).toContain("today-18");
    expect(o.length).toBeLessThanOrEqual(4);
    for (const x of o) expect(x.at.getTime()).toBeGreaterThan(noon.getTime());
  });

  it("drops today's times once they have passed", () => {
    const late = new Date(2026, 11, 19, 21, 0);
    const ids = presets(late).map((x) => x.id);
    expect(ids).not.toContain("today-18");
    expect(ids).not.toContain("tonight-20");
    expect(ids).toContain("tomorrow-9");
  });

  it("does not offer a time within 15 minutes", () => {
    const almost = new Date(2026, 11, 19, 17, 50);
    expect(presets(almost).map((x) => x.id)).not.toContain("today-18");
  });
});
