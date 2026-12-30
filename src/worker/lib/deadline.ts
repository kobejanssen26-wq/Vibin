/**
 * Deadline choices in Belgian wall-clock time (pure, unit-tested).
 */
import { brusselsParts, wallClockToEpoch } from "./dates";

export type DeadlineChoice = "tonight" | "friday" | "custom";
/** A deadline must leave at least this much time, and lies at most this far ahead. */
export const DEADLINE_MIN_SECONDS = 15 * 60;
export const DEADLINE_MAX_SECONDS = 60 * 86400;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "tonight" = today 20:00, "friday" = the next Friday 20:00, "custom" = a "YYYY-MM-DDTHH:mm" in Europe/Brussels. null = not possible. */
export function resolveDeadline(choice: DeadlineChoice, local: string | undefined, now: number): number | null {
  const p = brusselsParts(now);
  let at: number;
  if (choice === "tonight") {
    at = wallClockToEpoch(p.year, p.month, p.day, 20, 0);
  } else if (choice === "friday") {
    let days = (4 - WEEKDAYS.indexOf(p.weekday) + 7) % 7;
    if (days === 0 && p.hour >= 19) days = 7;
    // calendar arithmetic (not + 86400 s), so a clock change in between keeps 20:00
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
    at = wallClockToEpoch(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 20, 0);
  } else {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? "");
    if (!m) return null;
    at = wallClockToEpoch(+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!);
  }
  if (at < now + DEADLINE_MIN_SECONDS || at > now + DEADLINE_MAX_SECONDS) return null;
  return at;
}

/** Which reminder is due: 24 hours or 2 hours before. */
export function reminderStage(deadlineAt: number, now: number): "24" | "2" | null {
  const left = deadlineAt - now;
  if (left <= 0) return null;
  if (left <= 2 * 3600) return "2";
  // a window, so a deadline chosen only a few hours ahead gets no "one day left" message
  if (left <= 24 * 3600 && left > 20 * 3600) return "24";
  return null;
}

/** No messages between 22:00 and 08:00 Belgian time. */
export function isQuietHour(now: number): boolean {
  const h = brusselsParts(now).hour;
  return h >= 22 || h < 8;
}

export function startOfBrusselsDay(now: number): number {
  const p = brusselsParts(now);
  return wallClockToEpoch(p.year, p.month, p.day, 0, 0);
}

export function startOfBrusselsMonth(now: number): number {
  const p = brusselsParts(now);
  return wallClockToEpoch(p.year, p.month, 1, 0, 0);
}

/** "2026-12" in Belgian time, for the monthly figures that companies are billed by. */
export function brusselsMonth(at: number): string {
  const p = brusselsParts(at);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}
