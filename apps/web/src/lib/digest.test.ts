import { describe, expect, it } from "vitest";
import { parseDigest } from "./digest";

describe("parseDigest", () => {
  it("reads the worker's digest into a heading and linked items", () => {
    const d = parseDigest(
      "Digest: 2 sources\n- Gemini Helium (https://blog.google/a)\n- Lies, Damned Lies (https://hamel.dev/b)",
    );
    expect(d?.heading).toBe("Digest: 2 sources");
    expect(d?.items).toEqual([
      { title: "Gemini Helium", url: "https://blog.google/a" },
      { title: "Lies, Damned Lies", url: "https://hamel.dev/b" },
    ]);
  });
  it("handles titles that contain brackets", () => {
    expect(
      parseDigest("Digest: 1 sources\n- Fix (almost) everything (https://x.example/a)")?.items[0],
    ).toEqual({
      title: "Fix (almost) everything",
      url: "https://x.example/a",
    });
  });
  it("never turns a non-web address into a link", () => {
    const d = parseDigest("Digest: 1 sources\n- Odd javascript:alert(1)\n- Plain line");
    expect(d?.items.every((i) => i.url === null)).toBe(true);
  });
  it("returns null for text that is not a digest", () => {
    expect(parseDigest("Worth reading: something")).toBeNull();
    expect(parseDigest("")).toBeNull();
  });
});
