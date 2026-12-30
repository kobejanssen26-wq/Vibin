/**
 * The points book. Every gain and spend is one row; the same cause can never pay twice (unique on person + kind + cause), so a
 * repeated request or a double tap changes nothing. Points have no money value.
 */
import { DEFAULT_POINT_RULES, POINT_KINDS, type PointKind, type PointRules } from "@shared/rewards";
import type { Env } from "../env";
import { brusselsParts, wallClockToEpoch } from "./dates";
import { newId } from "./id";
import { getSetting, setSetting, SETTINGS } from "./system-settings";

const nowSec = () => Math.floor(Date.now() / 1000);

export async function pointRules(env: Env): Promise<PointRules> {
  const rules: PointRules = { ...DEFAULT_POINT_RULES };
  const raw = await getSetting(env, SETTINGS.pointsRules);
  if (!raw) return rules;
  try {
    const stored = JSON.parse(raw) as Record<string, unknown>;
    for (const kind of POINT_KINDS) {
      const v = stored[kind];
      if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1000) rules[kind] = v;
    }
  } catch {
    /* a broken stored value: the starting values */
  }
  return rules;
}

export async function savePointRules(env: Env, rules: PointRules, by: string | null): Promise<void> {
  await setSetting(env, SETTINGS.pointsRules, JSON.stringify(rules), by);
}

export function brusselsDayStart(at: number): number {
  const p = brusselsParts(at);
  return wallClockToEpoch(p.year, p.month, p.day, 0, 0);
}

/** A visit or a confirmed deal counts once a day at most. */
const ONCE_A_DAY: ReadonlySet<PointKind> = new Set<PointKind>(["visit", "deal"]);

/**
 * Give someone the points for one thing. Returns what was actually added (0 when they already had them, the daily limit is
 * reached, or the owner set this kind to 0). Safe to call again and again for the same cause.
 */
export async function awardPoints(env: Env, userId: string, kind: PointKind, refId: string, at = nowSec()): Promise<number> {
  const points = (await pointRules(env))[kind];
  if (points <= 0) return 0;
  const daily = ONCE_A_DAY.has(kind);
  const guard = daily
    ? "WHERE NOT EXISTS (SELECT 1 FROM points_ledger WHERE user_id = ?2 AND kind = ?3 AND created_at >= ?7)"
    : "WHERE true";
  const binds: (string | number)[] = [newId(), userId, kind, points, refId, at];
  if (daily) binds.push(brusselsDayStart(at));
  const res = await env.DB.prepare(
    `INSERT INTO points_ledger (id, user_id, kind, points, ref_id, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6 ${guard}
     ON CONFLICT (user_id, kind, ref_id) DO NOTHING`,
  )
    .bind(...binds)
    .run();
  return res.meta.changes > 0 ? points : 0;
}

export async function pointTotals(env: Env, userId: string): Promise<{ balance: number; earned: number }> {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(points), 0) AS balance,
            COALESCE(SUM(CASE WHEN points > 0 AND kind <> 'refund' THEN points ELSE 0 END), 0) AS earned
       FROM points_ledger WHERE user_id = ?1`,
  )
    .bind(userId)
    .first<{ balance: number; earned: number }>();
  return { balance: row?.balance ?? 0, earned: row?.earned ?? 0 };
}

/** Gives the points of a cancelled or expired reward code back (once). */
export function refundStatement(env: Env, userId: string, redemptionId: string, cost: number, at: number) {
  return env.DB.prepare(
    `INSERT INTO points_ledger (id, user_id, kind, points, ref_id, created_at)
     SELECT ?1, ?2, 'refund', ?3, ?4, ?5
      WHERE EXISTS (SELECT 1 FROM points_ledger WHERE user_id = ?2 AND kind = 'reward' AND ref_id = ?4)
     ON CONFLICT (user_id, kind, ref_id) DO NOTHING`,
  ).bind(newId(), userId, cost, redemptionId, at);
}
