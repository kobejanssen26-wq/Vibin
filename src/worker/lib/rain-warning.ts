/**
 * The evening before an outdoor plan: if rain is expected and nothing is booked, tell the group once that indoor places are
 * waiting on the plan page. Runs from the 30-minute cron; nothing about the plan changes by itself.
 */
import type { Env } from "../env";
import { createDb } from "../db/client";
import { brusselsParts, wallClockToEpoch } from "./dates";
import { notifyGroup } from "./notify";
import { forecastAt, summarise } from "./weather";

/** Start and end (epoch seconds) of the Brussels day after `now`. */
export function tomorrowWindow(now: number): { from: number; to: number } {
  const p = brusselsParts(now);
  const today = wallClockToEpoch(p.year, p.month, p.day, 12, 0);
  const next = brusselsParts(today + 86400);
  const from = wallClockToEpoch(next.year, next.month, next.day, 0, 0);
  return { from, to: from + 86400 };
}

export async function runRainWarningTick(env: Env, now = Math.floor(Date.now() / 1000)): Promise<number> {
  const hour = brusselsParts(now).hour;
  if (hour < 16 || hour >= 21) return 0; // an evening message, not one in the middle of the night
  const { from, to } = tomorrowWindow(now);
  const plans = (
    await env.DB.prepare(
      `SELECT p.id, p.group_id, p.starts_at, a.title, a.lat, a.lng, a.duration_min
         FROM plans p JOIN activities a ON a.id = p.activity_id JOIN groups g ON g.id = p.group_id AND g.status <> 'archived'
        WHERE p.starts_at >= ?1 AND p.starts_at < ?2
          AND (a.indoor_outdoor = 'outdoor' OR (a.indoor_outdoor IS NULL AND a.category_id = 'nature'))
          AND a.lat IS NOT NULL AND a.lng IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM plan_roles r WHERE r.plan_id = p.id AND r.role = 'book' AND r.done_at IS NOT NULL)
        ORDER BY p.starts_at LIMIT 50`,
    )
      .bind(from, to)
      .all<{ id: string; group_id: string; starts_at: number; title: string; lat: number; lng: number; duration_min: number | null }>()
  ).results;
  let sent = 0;
  for (const p of plans) {
    const key = `rain-warned:${p.id}`;
    if (await env.KV.get(key)) continue;
    const weather = summarise(await forecastAt(env, p.lat, p.lng), p.starts_at, p.duration_min, now);
    if (!weather.wet) continue;
    await env.KV.put(key, "1", { expirationTtl: 3 * 86400 });
    await notifyGroup(createDb(env), p.group_id, null, {
      kind: "rain_tomorrow",
      title: "Rain expected tomorrow",
      body: `${p.title} is outdoors. Have a look at the indoor places on your plan.`,
      data: { planId: p.id },
    });
    sent++;
  }
  return sent;
}
