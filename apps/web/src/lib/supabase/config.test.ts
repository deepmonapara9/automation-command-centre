import { describe, expect, it } from "vitest";
import { safeNext } from "./config";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/approvals?id=appr-1")).toBe("/approvals?id=appr-1");
    expect(safeNext("/")).toBe("/");
  });
  it("refuses anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "evil",
      "",
      null,
      undefined,
    ]) {
      expect(safeNext(bad)).toBe("/");
    }
  });
});
