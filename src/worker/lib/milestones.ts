/**
 * Milestones: the moments worth a small party. 100 people on the wait list, 1,000 visits, the 10th company, the first match ...
 *
 * Every metric has a list of thresholds (defaults below, changeable by the owner in Settings). The first time a metric reaches a threshold it is written down, once,
 * forever (a unique row per metric and threshold), and every person who works in the admin (owner, administrators, developers) gets the celebration on their
 * Home page once. What was already reached when the feature was switched on, or when a threshold was added later, is history: it is listed but not celebrated.
 *
 * Only the fact "this was reached" is shared with the team, never the current numbers: those stay with the owner.
 */
import type { Env } from "../env";
import { newId } from "./id";
import { getSetting, setSetting, SETTINGS } from "./system-settings";

export const METRICS = [
  { key: "signups", sql: "SELECT COUNT(*) AS n FROM signups WHERE kind = 'user' AND unsubscribed_at IS NULL" },
  { key: "companies", sql: "SELECT COUNT(*) AS n FROM signups WHERE kind = 'business'" },
  { key: "visits", sql: "SELECT COALESCE(SUM(views), 0) AS n FROM landing_daily" },
  { key: "users", sql: "SELECT COUNT(*) AS n FROM users WHERE status <> 'deleted' AND is_guest = 0" },
  { key: "groups", sql: "SELECT COUNT(*) AS n FROM groups" },
  { key: "swipes", sql: "SELECT COUNT(*) AS n FROM activity_votes" },
  { key: "matches", sql: "SELECT COUNT(*) AS n FROM matches" },
  { key: "plans", sql: "SELECT COUNT(*) AS n FROM plans" },
  { key: "messages", sql: "SELECT COUNT(*) AS n FROM messages" },
  { key: "activities", sql: "SELECT COUNT(*) AS n FROM activities WHERE active = 1" },
  { key: "partners", sql: "SELECT COUNT(*) AS n FROM partner_companies" },
] as const;
export type MetricKey = (typeof METRICS)[number]["key"];
export const METRIC_KEYS: readonly MetricKey[] = METRICS.map((m) => m.key);

export const DEFAULT_RULES: Record<MetricKey, number[]> = {
  signups: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000],
  companies: [1, 5, 10, 25, 50, 100],
  visits: [100, 500, 1000, 2500, 5000, 10000, 50000, 100000],
  users: [10, 50, 100, 250, 500, 1000, 5000, 10000],
  groups: [5, 25, 100, 250, 500, 1000, 5000],
  swipes: [100, 1000, 10000, 100000, 1000000],
  matches: [10, 100, 1000, 10000],
  plans: [5, 25, 100, 500, 1000],
  messages: [100, 1000, 10000, 100000],
  activities: [250, 500, 1000, 2500, 5000],
  partners: [1, 5, 10, 25, 50, 100],
};

export const MAX_THRESHOLDS = 40;
export const MAX_THRESHOLD = 1_000_000_000;
const SETTING = SETTINGS.milestoneRules;
/** Set the first time the numbers are looked at: everything reached before that moment is history, not a party. */
const BASELINE = "milestone_baseline";
/** A celebration older than this is not shown to someone who opens the admin for the first time. */
const FRESH_SECONDS = 14 * 86400;

export type Rules = Record<MetricKey, number[]>;

/** A clean, ascending, duplicate-free list of whole numbers, or an error message. */
export function cleanThresholds(metric: string, input: unknown): { ok: true; list: number[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: `${metric}: give a list of whole numbers.` };
  if (input.length > MAX_THRESHOLDS) return { ok: false, error: `${metric}: at most ${MAX_THRESHOLDS} milestones.` };
  const out = new Set<number>();
  for (const v of input) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > MAX_THRESHOLD) return { ok: false, error: `${metric}: every milestone must be a whole number from 1 to ${MAX_THRESHOLD.toLocaleString("en-GB")}.` };
    out.add(v);
  }
  return { ok: true, list: [...out].sort((a, b) => a - b) };
}

/** What the owner sends: a list per metric (metrics left out keep what they have). Unknown metrics are refused, not guessed at. */
export function validateRules(input: unknown): { ok: true; rules: Partial<Rules> } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Send an object with a list of milestones per metric." };
  const rules: Partial<Rules> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!(METRIC_KEYS as readonly string[]).includes(k)) return { ok: false, error: `Unknown metric: ${k.slice(0, 40)}.` };
    const c = cleanThresholds(k, v);
    if (!c.ok) return c;
    rules[k as MetricKey] = c.list;
  }
  return { ok: true, rules };
}

/** The first threshold above `value`, or null. */
export const nextThreshold = (list: readonly number[], value: number): number | null => list.find((t) => t > value) ?? null;

/** The thresholds a value has reached. */
export const reachedThresholds = (list: readonly number[], value: number): number[] => list.filter((t) => value >= t);

export async function loadRules(env: Env): Promise<Rules> {
  const rules = { ...DEFAULT_RULES } as Rules;
  try {
    const raw = await getSetting(env, SETTING);
    if (raw) {
      const stored = JSON.parse(raw) as Record<string, unknown>;
      for (const k of METRIC_KEYS) {
        const c = k in stored ? cleanThresholds(k, stored[k]) : null;
        if (c?.ok) rules[k] = c.list;
      }
    }
  } catch {
    /* unreadable setting: the defaults are fine */
  }
  return rules;
}

/** Current value of every metric (a metric whose table cannot be read, e.g. before a migration, is simply left out). */
export async function measure(env: Env): Promise<Partial<Record<MetricKey, number>>> {
  const out: Partial<Record<MetricKey, number>> = {};
  for (const m of METRICS) {
    try {
      out[m.key] = (await env.DB.prepare(m.sql).first<{ n: number }>())?.n ?? 0;
    } catch {
      /* table not there (yet) */
    }
  }
  return out;
}

export interface Reached {
  id: string;
  metric: MetricKey;
  threshold: number;
  value: number;
  reachedAt: number;
  silent: boolean;
}

/**
 * Write down every threshold that has been reached and is not written down yet. The very first time (nothing written yet), and when `silent` is
 * asked for (the owner changed the thresholds), what is found is history: no celebration. Returns what was newly written down.
 * The baseline is remembered in a setting (not by looking at the table: a first look that finds nothing writes no row, and would be "first" for ever).
 */
export async function checkMilestones(env: Env, opts: { silent?: boolean } = {}): Promise<Reached[]> {
  const rules = await loadRules(env);
  const values = await measure(env);
  const known = await env.DB.prepare("SELECT metric, threshold FROM milestones").all<{ metric: string; threshold: number }>();
  const have = new Set((known.results ?? []).map((r) => `${r.metric}:${r.threshold}`));
  // the very first look (even when nothing was reached yet) fixes the baseline; what is found then is history
  const first = (await getSetting(env, BASELINE)) === null;
  if (first) await setSetting(env, BASELINE, String(Math.floor(Date.now() / 1000)), null);
  const found: Reached[] = [];
  const now = Math.floor(Date.now() / 1000);
  for (const metric of METRIC_KEYS) {
    const value = values[metric];
    if (value === undefined) continue;
    for (const threshold of reachedThresholds(rules[metric], value)) {
      if (have.has(`${metric}:${threshold}`)) continue;
      found.push({ id: newId(), metric, threshold, value, reachedAt: now, silent: first || !!opts.silent });
    }
  }
  if (found.length === 0) return [];
  await env.DB.batch(
    found.map((f) =>
      env.DB.prepare("INSERT OR IGNORE INTO milestones (id, metric, threshold, value, silent, reached_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(f.id, f.metric, f.threshold, f.value, f.silent ? 1 : 0, f.reachedAt),
    ),
  );
  return found.filter((f) => !f.silent);
}

export interface MilestoneView {
  id: string;
  metric: string;
  threshold: number;
  reachedAt: number;
  /** For this person: a celebration they have not seen yet. */
  unseen: boolean;
}

/** What one person sees: the latest milestones, and which of them still deserve a celebration for them. */
export async function milestonesFor(env: Env, userId: string): Promise<MilestoneView[]> {
  const fresh = Math.floor(Date.now() / 1000) - FRESH_SECONDS;
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.metric, m.threshold, m.reached_at AS reachedAt,
            (m.silent = 0 AND s.user_id IS NULL AND m.reached_at > ?2) AS unseen
       FROM milestones m LEFT JOIN milestone_seen s ON s.milestone_id = m.id AND s.user_id = ?1
      ORDER BY m.reached_at DESC, m.threshold DESC LIMIT 30`,
  )
    .bind(userId, fresh)
    .all<{ id: string; metric: string; threshold: number; reachedAt: number; unseen: number }>();
  return (results ?? []).map((r) => ({ id: r.id, metric: r.metric, threshold: r.threshold, reachedAt: r.reachedAt, unseen: !!r.unseen }));
}

/** This person has seen the celebrations: they do not come back for them. */
export async function markSeen(env: Env, userId: string): Promise<void> {
  await env.DB.prepare("INSERT OR IGNORE INTO milestone_seen (user_id, milestone_id) SELECT ?1, id FROM milestones WHERE silent = 0").bind(userId).run();
}

/** The owner's view: every metric with its value now, its milestones and the next one. */
export async function ruleOverview(env: Env): Promise<{ key: MetricKey; value: number | null; thresholds: number[]; defaults: number[]; next: number | null }[]> {
  const [rules, values] = await Promise.all([loadRules(env), measure(env)]);
  return METRIC_KEYS.map((key) => ({ key, value: values[key] ?? null, thresholds: rules[key], defaults: DEFAULT_RULES[key], next: nextThreshold(rules[key], values[key] ?? 0) }));
}

/** Save the owner's lists (only the metrics sent); what is already reached under the new lists becomes history, not a party. */
export async function saveRules(env: Env, change: Partial<Rules>, updatedBy: string | null): Promise<void> {
  const rules = { ...(await loadRules(env)), ...change } as Rules;
  await setSetting(env, SETTING, JSON.stringify(rules), updatedBy);
  await checkMilestones(env, { silent: true });
}

export async function resetRules(env: Env, updatedBy: string | null): Promise<void> {
  await setSetting(env, SETTING, JSON.stringify(DEFAULT_RULES), updatedBy);
  await checkMilestones(env, { silent: true });
}

let lastCheck = 0;
/** For the Home page: look for new milestones at most once a minute per server instance. */
export async function checkSometimes(env: Env): Promise<void> {
  if (env.APP_ENV === "production" && Date.now() - lastCheck < 60_000) return;
  lastCheck = Date.now();
  await checkMilestones(env);
}

/** The 30-minute cron. */
export async function runMilestoneTick(env: Env): Promise<void> {
  await checkMilestones(env);
}
