/**
 * "We went". Two members saying so make the visit count, and everyone who said it gets the points. The one place that asks is
 * "How was it?" (routes/reviews.ts), so nobody is asked the same thing twice.
 */
import { VISIT_CONFIRMATIONS } from "@shared/rewards";
import type { Env } from "../env";
import { awardPoints } from "./points";

/** Records that this person went. `counts` = enough members said so; `earned` = the visit points this person just got. */
export async function confirmVisit(env: Env, plan: { id: string; groupId: string }, userId: string): Promise<{ counts: boolean; earned: number }> {
  await env.DB.prepare("INSERT OR IGNORE INTO plan_visits (plan_id, user_id) VALUES (?1, ?2)").bind(plan.id, userId).run();
  const who = (
    await env.DB.prepare(
      `SELECT v.user_id FROM plan_visits v
         JOIN group_members m ON m.group_id = ?2 AND m.user_id = v.user_id AND m.status IN ('active','inactive')
        WHERE v.plan_id = ?1`,
    )
      .bind(plan.id, plan.groupId)
      .all<{ user_id: string }>()
  ).results;
  if (who.length < VISIT_CONFIRMATIONS) return { counts: false, earned: 0 };
  let earned = 0;
  for (const v of who) {
    const got = await awardPoints(env, v.user_id, "visit", plan.id);
    if (v.user_id === userId) earned = got;
  }
  return { counts: true, earned };
}
