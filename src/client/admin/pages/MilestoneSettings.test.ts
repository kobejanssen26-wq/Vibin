import { describe, expect, it } from "vitest";
import { parseThresholds } from "./MilestoneSettings";

describe("parseThresholds", () => {
  it("reads numbers separated by commas, spaces or semicolons", () => {
    expect(parseThresholds("10, 100, 1000")).toEqual([10, 100, 1000]);
    expect(parseThresholds("150 300, 600")).toEqual([150, 300, 600]);
    expect(parseThresholds("5;50;500")).toEqual([5, 50, 500]);
    expect(parseThresholds("  7  \n 70 ")).toEqual([7, 70]);
    expect(parseThresholds("10,")).toEqual([10]);
    expect(parseThresholds("")).toEqual([]);
    expect(parseThresholds("   ")).toEqual([]);
  });

  it("refuses a thousands separator instead of guessing (1,000 would otherwise be 1 and 000)", () => {
    expect(parseThresholds("1,000")).toBeNull();
    expect(parseThresholds("10,100,1000")).toBeNull();
    expect(parseThresholds("1.000")).toBeNull();
    expect(parseThresholds("1 000")).toBeNull(); // the space splits it into 1 and 000, and 000 is not a number
  });

  it("refuses everything that is not a plain whole number", () => {
    for (const bad of ["abc", "1.5", "-5", "0", "007", "12abc", "1e3", "99999999999", "٣"]) expect(parseThresholds(bad), bad).toBeNull();
  });
});
