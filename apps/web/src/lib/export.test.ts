import { describe, expect, it } from "vitest";
import { csvCell, toCsv, toJson } from "./export";

describe("csvCell", () => {
  it("leaves plain text alone and writes empty for nothing", () => {
    expect(csvCell("hello")).toBe("hello");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
  it("defuses text a spreadsheet would run as a formula", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });
  it("keeps real negative numbers as numbers", () => {
    expect(csvCell(-2)).toBe("-2");
    expect(csvCell(0.015)).toBe("0.015");
    expect(csvCell(true)).toBe("true");
  });
});

describe("toCsv", () => {
  it("writes a header, rows and a UTF-8 marker", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          [1, "x"],
          [2, null],
        ],
      ),
    ).toBe("\uFEFFa,b\r\n1,x\r\n2,\r\n");
  });
});

describe("toJson", () => {
  it("is readable and ends with a newline", () => {
    expect(toJson({ a: 1 })).toBe('{\n  "a": 1\n}\n');
  });
});
