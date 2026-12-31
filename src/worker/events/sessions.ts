/**
 * The moments a live event can actually be visited, as [start, end] pairs (epoch seconds). A concert has one; a show on three evenings
 * three; a pop-up that runs for two weeks has one per open day. A group can only ever plan the event on one of these.
 * A session that starts at 00:00 Brussels time means "that day, time not given": nothing is invented, the clock time is just left out.
 */
import { brusselsParts, wallClockToEpoch } from "../lib/dates";

export type Session = [number, number];

export const MAX_SESSIONS = 30;
const DEFAULT_LENGTH_SEC = 4 * 3600;
/** A run longer than this is not an "event" but something that is just open (a yearly exhibition, a weekly course). */
export const MAX_RUN_DAYS = 62;

/** The calendar day `offset` days after the Brussels day of `at`. */
function dayAfter(at: number, offset: number): { y: number; m: number; d: number; weekday: number } {
  const p = brusselsParts(at);
  const x = new Date(Date.UTC(p.year, p.month - 1, p.day + offset, 12));
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), weekday: x.getUTCDay() };
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export interface OpeningRule {
  dayOfWeek?: string[];
  opens?: string;
  closes?: string;
}

const hm = (s: string | undefined): [number, number] | null => {
  const m = s?.match(/^(\d{1,2}):(\d{2})/);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

/** One session per day between start and end, following the weekly opening hours when there are any. */
export function dailySessions(start: number, end: number, now: number, hours: OpeningRule[] = []): Session[] {
  if (end < start || end - start > MAX_RUN_DAYS * 86400) return [];
  const out: Session[] = [];
  const from = Math.max(start, now);
  for (let i = 0; i <= MAX_RUN_DAYS && out.length < MAX_SESSIONS; i++) {
    const day = dayAfter(from, i);
    const midnight = wallClockToEpoch(day.y, day.m, day.d, 0, 0);
    if (midnight > end) break;
    const rules = hours.length ? hours.filter((r) => r.dayOfWeek?.includes(WEEKDAYS[day.weekday]!)) : [{}];
    if (!rules.length) continue; // closed that weekday
    const opens = rules.map((r) => hm(r.opens)).filter((x): x is [number, number] => !!x).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
    const closes = rules.map((r) => hm(r.closes)).filter((x): x is [number, number] => !!x).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0];
    const s = opens ? wallClockToEpoch(day.y, day.m, day.d, opens[0], opens[1]) : midnight;
    let e = closes ? wallClockToEpoch(day.y, day.m, day.d, closes[0], closes[1]) : wallClockToEpoch(day.y, day.m, day.d, 23, 59);
    if (e <= s) e += 86400; // open past midnight
    if (e > now) out.push([s, e]);
  }
  return out;
}

/** Turn whatever a source says (single moments, long blocks) into upcoming sessions, soonest first. */
export function buildSessions(blocks: { start: number; end: number | null }[], now: number): Session[] {
  const out: Session[] = [];
  for (const b of blocks) {
    const end = b.end != null && b.end > b.start ? b.end : b.start + DEFAULT_LENGTH_SEC;
    if (end <= now) continue;
    if (end - b.start > 24 * 3600) out.push(...dailySessions(b.start, end, now));
    else out.push([b.start, end]);
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, MAX_SESSIONS);
}

/** The stored JSON, reduced to what has not ended yet. */
export function upcomingSessions(raw: string | null | undefined, now = Math.floor(Date.now() / 1000)): Session[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    const pairs = v.filter((x): x is Session => Array.isArray(x) && typeof x[0] === "number" && typeof x[1] === "number");
    // a manual or calendar-feed event is stored as one block; several days become one choice per day
    return buildSessions(pairs.map(([start, end]) => ({ start, end })), now);
  } catch {
    return [];
  }
}
