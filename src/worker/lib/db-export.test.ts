import { describe, expect, it } from "vitest";
import { csvRow, excelValue, exportValue, HIDDEN_MARK } from "./db-export";

describe("downloading a table", () => {
  it("writes times as readable Belgian time, numbers as they are and hidden values as hidden", () => {
    expect(exportValue("created_at", { v: 1_767_225_600 })).toBe("2026-01-01 01:00:00");
    expect(exportValue("deadline_at", { v: 1_785_664_800_000 })).toBe("2026-08-02 12:00:00");
    expect(exportValue("lat", { v: 50_900_000 })).toBe(50_900_000);
    expect(exportValue("password_hash", { v: null, hidden: true })).toBe(HIDDEN_MARK);
    expect(exportValue("note", { v: null })).toBeNull();
  });
  it("keeps a minus number and disarms a formula", () => {
    expect(csvRow([-1, "=1+1", "@x", 'say "hi", ok', null])).toBe(`-1,'=1+1,'@x,"say ""hi"", ok",`);
  });
  it("cuts a text Excel could not hold", () => {
    expect((excelValue("x".repeat(40_000)) as string).length).toBe(32_767);
    expect(excelValue(5)).toBe(5);
  });
});
