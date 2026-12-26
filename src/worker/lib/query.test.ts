import { describe, expect, it } from "vitest";
import { intParam, LIKE_MAX_BYTES, likeContains, MAX_OFFSET, MAX_PAGE, offsetParam, pageParam } from "./query";

describe("pageParam / offsetParam", () => {
  it("passes ordinary values through", () => {
    expect(pageParam("1")).toBe(1);
    expect(pageParam("7")).toBe(7);
    expect(offsetParam("0")).toBe(0);
    expect(offsetParam("250")).toBe(250);
  });
  it("falls back when there is nothing sensible", () => {
    for (const v of [null, undefined, "", "   ", "abc", "NaN", "Infinity", "-Infinity", "1e309", "{}", "[]", "0x"]) {
      expect(pageParam(v as string), String(v)).toBe(1);
      expect(offsetParam(v as string), String(v)).toBe(0);
    }
  });
  it("clamps huge and negative numbers instead of letting them reach SQL", () => {
    expect(pageParam("99999999999999999999")).toBe(MAX_PAGE);
    expect(pageParam("-5")).toBe(1);
    expect(pageParam("0")).toBe(1);
    expect(pageParam("2.9")).toBe(2);
    expect(offsetParam("99999999999999999999")).toBe(MAX_OFFSET);
    expect(offsetParam("-1")).toBe(0);
    expect(offsetParam("12.7")).toBe(12);
  });
  it("the largest offset a page can produce stays a safe integer", () => {
    expect(Number.isSafeInteger((MAX_PAGE - 1) * 100)).toBe(true);
  });
});

describe("intParam", () => {
  it("keeps the value inside [min, max]", () => {
    expect(intParam("50", 5, 100, 25)).toBe(50);
    expect(intParam("1", 5, 100, 25)).toBe(5);
    expect(intParam("1000", 5, 100, 25)).toBe(100);
    expect(intParam("x", 5, 100, 25)).toBe(25);
  });
});

describe("likeContains", () => {
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  it("wraps short text in % signs and leaves it alone", () => {
    expect(likeContains("kart")).toBe("%kart%");
    expect(likeContains("")).toBe("%%");
    expect(likeContains("café")).toBe("%café%");
  });
  it("never produces a pattern D1 would refuse, whatever it is given", () => {
    for (const text of ["a".repeat(300), "é".repeat(300), "日本語".repeat(100), "💥".repeat(100), "%_\\".repeat(100), "x".repeat(47), "x".repeat(48), "x".repeat(49)]) {
      for (const escape of [false, true]) expect(bytes(likeContains(text, escape)), `${text.slice(0, 8)}… escape=${escape}`).toBeLessThanOrEqual(LIKE_MAX_BYTES);
    }
  });
  it("cuts by whole characters: a multi-byte letter or an emoji is never split", () => {
    for (const text of ["é".repeat(60), "日".repeat(60), "💥".repeat(60), "a💥".repeat(40)]) {
      const pattern = likeContains(text);
      expect(pattern.includes("\uFFFD"), text.slice(0, 6)).toBe(false);
      expect(text.startsWith(pattern.slice(1, -1))).toBe(true); // what is left is a clean beginning of the text
    }
  });
  it("uses the whole budget when it can (48 bytes of text)", () => {
    expect(likeContains("a".repeat(100))).toBe(`%${"a".repeat(48)}%`);
  });
  it("escapes % _ and \\ only when asked to, and never leaves a dangling backslash", () => {
    expect(likeContains("50%_x\\y")).toBe("%50%_x\\y%");
    expect(likeContains("50%_x\\y", true)).toBe("%50\\%\\_x\\\\y%");
    const cut = likeContains("%".repeat(100), true);
    expect(cut).toBe(`%${"\\%".repeat(24)}%`);
    expect(bytes(cut)).toBe(50);
  });
});
