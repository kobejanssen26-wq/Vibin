import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  MAX_THRESHOLDS,
  METRIC_KEYS,
  METRICS,
  cleanThresholds,
  nextThreshold,
  reachedThresholds,
  validateRules,
} from "./milestones";

describe("milestone thresholds", () => {
  it("sorts, de-duplicates and keeps whole numbers", () => {
    expect(cleanThresholds("signups", [1000, 100, 100, 10])).toEqual({ ok: true, list: [10, 100, 1000] });
    expect(cleanThresholds("signups", [])).toEqual({ ok: true, list: [] });
  });

  it("refuses what is not a sensible whole number", () => {
    for (const bad of [[0], [-5], [1.5], ["100"], [null], [NaN], [Infinity], [1_000_000_001]]) {
      expect(cleanThresholds("visits", bad).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(cleanThresholds("visits", "100").ok).toBe(false);
    expect(cleanThresholds("visits", { 0: 5 }).ok).toBe(false);
    expect(cleanThresholds("visits", Array.from({ length: MAX_THRESHOLDS + 1 }, (_v, i) => i + 1)).ok).toBe(false);
    expect(cleanThresholds("visits", Array.from({ length: MAX_THRESHOLDS }, (_v, i) => i + 1)).ok).toBe(true);
  });

  it("only accepts known metrics (an unknown one is refused, not guessed at)", () => {
    expect(validateRules({ signups: [5, 50] })).toEqual({ ok: true, rules: { signups: [5, 50] } });
    expect(validateRules({ nonsense: [5] }).ok).toBe(false);
    expect(validateRules({ __proto__: [5] } as never).ok).toBe(true); // __proto__ is not an own key of an object literal: nothing to validate
    expect(validateRules(JSON.parse('{"__proto__":[5]}')).ok).toBe(false);
    expect(validateRules(null).ok).toBe(false);
    expect(validateRules([1, 2]).ok).toBe(false);
    expect(validateRules("signups").ok).toBe(false);
  });

  it("finds the next milestone and the ones reached", () => {
    expect(nextThreshold([10, 100, 1000], 0)).toBe(10);
    expect(nextThreshold([10, 100, 1000], 10)).toBe(100);
    expect(nextThreshold([10, 100, 1000], 999)).toBe(1000);
    expect(nextThreshold([10, 100, 1000], 1000)).toBeNull();
    expect(reachedThresholds([10, 100, 1000], 99)).toEqual([10]);
    expect(reachedThresholds([10, 100, 1000], 1000)).toEqual([10, 100, 1000]);
    expect(reachedThresholds([10, 100], 3)).toEqual([]);
  });

  it("has a clean default list for every metric, and a query for each", () => {
    expect(METRICS.map((m) => m.key).sort()).toEqual(Object.keys(DEFAULT_RULES).sort());
    for (const k of METRIC_KEYS) {
      const list = DEFAULT_RULES[k];
      expect(list.length, k).toBeGreaterThan(2);
      expect(cleanThresholds(k, list)).toEqual({ ok: true, list });
    }
    for (const m of METRICS) expect(m.sql, m.key).toMatch(/^SELECT .* AS n FROM \w+/);
  });

  it("only reads, never writes, in the metric queries", () => {
    for (const m of METRICS) expect(m.sql, m.key).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i);
  });
});
