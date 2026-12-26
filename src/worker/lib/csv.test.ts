import { describe, expect, it } from "vitest";
import { escapeCsvCell, parseCsv, toCsvLine } from "./csv";

describe("escapeCsvCell", () => {
  it("quotes cells with a comma, quote or line break", () => {
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("x\ny")).toBe('"x\ny"');
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(12)).toBe("12");
  });
  it("neutralises everything a spreadsheet would run as a formula", () => {
    for (const v of ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "=cmd|' /C calc'!A0", "\t=1+1", "\r=1+1", '=HYPERLINK("http://evil.example","x")']) {
      const out = escapeCsvCell(v);
      expect(out.replace(/^"/, "").startsWith("'"), JSON.stringify(v)).toBe(true);
    }
  });
  it("leaves ordinary text alone", () => {
    expect(escapeCsvCell("Karting Gent")).toBe("Karting Gent");
    expect(escapeCsvCell("a=b")).toBe("a=b");
    expect(escapeCsvCell("2026-12-01")).toBe("2026-12-01");
  });
  it("a line round-trips through the parser", () => {
    const line = toCsvLine(["a", "b,c", 'd"e', null, "x\ny"]);
    expect(parseCsv(line)).toEqual([["a", "b,c", 'd"e', "", "x\ny"]]);
  });
});
