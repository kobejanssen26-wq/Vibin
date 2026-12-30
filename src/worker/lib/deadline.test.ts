import { describe, expect, it } from "vitest";
import { isQuietHour, reminderStage, resolveDeadline } from "./deadline";
import { brusselsParts, wallClockToEpoch } from "./dates";

const at = (y: number, m: number, d: number, h: number, min = 0) => wallClockToEpoch(y, m, d, h, min);
const wall = (s: number) => {
  const p = brusselsParts(s);
  return `${p.weekday} ${p.day}/${p.month} ${p.hour}:${String(p.minute).padStart(2, "0")}`;
};

describe("deadline choices (Europe/Brussels)", () => {
  it("tonight is today 20:00, and not possible once that has passed", () => {
    expect(wall(resolveDeadline("tonight", undefined, at(2026, 6, 2, 12))!)).toBe("Tue 2/6 20:00");
    expect(resolveDeadline("tonight", undefined, at(2026, 6, 2, 19, 50))).toBeNull();
  });
  it("friday is the coming Friday 20:00, also across a clock change", () => {
    expect(wall(resolveDeadline("friday", undefined, at(2026, 6, 2, 12))!)).toBe("Fri 5/6 20:00");
    expect(wall(resolveDeadline("friday", undefined, at(2026, 6, 5, 12))!)).toBe("Fri 5/6 20:00");
    expect(wall(resolveDeadline("friday", undefined, at(2026, 6, 5, 21))!)).toBe("Fri 12/6 20:00");
    expect(wall(resolveDeadline("friday", undefined, at(2026, 10, 24, 12))!)).toBe("Fri 30/10 20:00");
  });
  it("custom is Belgian wall-clock time, in the future and not too far", () => {
    const now = at(2026, 6, 2, 12);
    expect(wall(resolveDeadline("custom", "2026-06-03T09:30", now)!)).toBe("Wed 3/6 9:30");
    expect(resolveDeadline("custom", "2026-06-02T12:05", now)).toBeNull();
    expect(resolveDeadline("custom", "2027-06-02T12:00", now)).toBeNull();
    expect(resolveDeadline("custom", "nonsense", now)).toBeNull();
  });
  it("reminds a day and two hours before", () => {
    const d = at(2026, 6, 10, 20);
    expect(reminderStage(d, d - 30 * 3600)).toBeNull();
    expect(reminderStage(d, d - 24 * 3600)).toBe("24");
    expect(reminderStage(d, d - 5 * 3600)).toBeNull();
    expect(reminderStage(d, d - 90 * 60)).toBe("2");
    expect(reminderStage(d, d + 1)).toBeNull();
  });
  it("is quiet from 22:00 to 08:00", () => {
    expect(isQuietHour(at(2026, 6, 2, 22))).toBe(true);
    expect(isQuietHour(at(2026, 6, 2, 7, 59))).toBe(true);
    expect(isQuietHour(at(2026, 6, 2, 8))).toBe(false);
    expect(isQuietHour(at(2026, 6, 2, 21, 59))).toBe(false);
  });
});
