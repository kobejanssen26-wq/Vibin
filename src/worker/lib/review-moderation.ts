import type { Context } from "hono";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { audit } from "./audit";
import { notifyUsers } from "./notify";
import { reviewHiddenNotice } from "./moderation";

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

/** Hides one sentence after an activity from its group and tells the author why (EU DSA art. 17). False when it was hidden already or is gone. */
export async function hideReview(c: Ctx, reviewId: string, reason: string): Promise<boolean> {
  const row = await c.env.DB.prepare("UPDATE reviews SET hidden = 1 WHERE id = ?1 AND hidden = 0 RETURNING user_id AS userId, comment")
    .bind(reviewId)
    .first<{ userId: string; comment: string | null }>();
  if (!row) return false;
  await audit(c, { action: "review.hidden", targetType: "review", targetId: reviewId, meta: { reason } });
  if (row.comment) await notifyUsers(createDb(c.env), [row.userId], reviewHiddenNotice(reason, row.comment));
  return true;
}
