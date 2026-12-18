import { describe, expect, it } from "vitest";
import { spendState, validateDraft, validatePlan, xLength, xPostCostUsd } from "./rules";

describe("validateDraft", () => {
  it("accepts a short post", () => {
    expect(validateDraft("Hello world")).toEqual([]);
  });
  it("flags posts over 280 characters", () => {
    const p = validateDraft("a".repeat(285));
    expect(p[0]?.code).toBe("TOO_LONG");
    expect(p[0]?.message).toContain("5 characters over");
  });
  it("counts links as 23 characters", () => {
    expect(xLength("see https://example.com/a/very/long/path/that/goes/on")).toBe(4 + 23);
  });
  it("flags banned phrases", () => {
    expect(validateDraft("Guaranteed results")[0]?.code).toBe("BANNED_WORD");
  });
});

describe("xPostCostUsd", () => {
  it("charges more for links", () => {
    expect(xPostCostUsd("plain")).toBe(0.015);
    expect(xPostCostUsd("read https://example.com")).toBe(0.2);
  });
});

describe("validatePlan", () => {
  const base = { version: 1, trigger: { type: "MANUAL" as const } };
  it("refuses publishing without approval", () => {
    const errors = validatePlan({
      ...base,
      steps: [
        { key: "draft", type: "content.generate" },
        { key: "publish", type: "x.publish", needs: ["draft"] },
      ],
    });
    expect(errors[0]).toContain("must follow an approval step");
  });
  it("accepts publishing after approval", () => {
    expect(
      validatePlan({
        ...base,
        steps: [
          { key: "draft", type: "content.generate" },
          { key: "approve", type: "approval.request", needs: ["draft"] },
          { key: "publish", type: "x.publish", needs: ["approve"] },
        ],
      }),
    ).toEqual([]);
  });
  it("rejects unregistered step types", () => {
    expect(validatePlan({ ...base, steps: [{ key: "a", type: "shell.run" }] })[0]).toContain(
      "unregistered",
    );
  });
});

describe("spendState", () => {
  it("has no state without a limit", () => expect(spendState(50, null)).toBe("none"));
  it("is ok under 80%", () => expect(spendState(7.9, 10)).toBe("ok"));
  it("warns from 80%", () => expect(spendState(8, 10)).toBe("warning"));
  it("is reached at the limit and beyond", () => {
    expect(spendState(10, 10)).toBe("reached");
    expect(spendState(12, 10)).toBe("reached");
  });
  it("treats a limit of zero as reached", () => expect(spendState(0, 0)).toBe("reached"));
});
