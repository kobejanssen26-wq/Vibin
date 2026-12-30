/**
 * "How was it?": asked once, the morning after the plan's date, to everyone in the group. A group "liked" an activity when more
 * of its members who went gave a thumb up than a thumb down.
 */
import { and, eq, gt, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { activities, groupMembers, groups, plans, reviews } from "../db/schema";
import { RATING_MIN_GROUPS, REVIEW_OPEN_DAYS } from "@shared/constants";
import { startOfBrusselsDay } from "./deadline";
import { enqueue } from "./outbox";
import { notifyUsers } from "./notify";

const nowS = () => Math.floor(Date.now() / 1000);

/** Only who was in the group by the time of the plan can judge it (not someone who walks in through the link afterwards). */
export const wasThere = (joinedAt: number, startsAt: number | null): boolean => startsAt != null && joinedAt <= startsAt + 86400;

/** A plan can be judged from the day after it (Belgian time), for two weeks. */
export function reviewWindow(now: number): { from: number; before: number } {
  const before = startOfBrusselsDay(now);
  return { from: before - REVIEW_OPEN_DAYS * 86400, before };
}

export const isOpenForReview = (startsAt: number | null, now = nowS()): boolean => {
  const w = reviewWindow(now);
  return startsAt != null && startsAt < w.before && startsAt >= w.from;
};

/** Cron: tell everyone once about yesterday's plan. The outbox key makes a second run harmless. */
export async function reviewTick(db: DB, now = nowS()): Promise<void> {
  const today = startOfBrusselsDay(now);
  // the morning after; a missed morning is caught up for two days, not later
  const rows = await db
    .select({ id: plans.id, groupId: plans.groupId, title: activities.title, startsAt: plans.startsAt })
    .from(plans)
    .innerJoin(activities, eq(activities.id, plans.activityId))
    .innerJoin(groups, eq(groups.id, plans.groupId))
    .where(and(isNotNull(plans.startsAt), lt(plans.startsAt, today), gt(plans.startsAt, today - 3 * 86400), sql`${groups.status} <> 'archived'`))
    .limit(500);
  if (now - today < 8 * 3600) return;
  for (const p of rows) {
    const members = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, p.groupId), inArray(groupMembers.status, ["active", "inactive"])));
    const fresh = await enqueue(db, {
      userIds: members.map((m) => m.userId),
      groupId: p.groupId,
      kind: "after",
      key: `after:${p.id}`,
      data: { title: p.title },
      expiresAt: today + 2 * 86400,
    });
    await notifyUsers(db, fresh, { kind: "how_was_it", title: `How was ${p.title}?`, data: { groupId: p.groupId, planId: p.id } });
  }
}

/** "x of y groups liked this", only from RATING_MIN_GROUPS groups on (hidden sentences don't change the verdict). */
export async function activityRating(db: DB, activityId: string): Promise<{ groups: number; liked: number } | null> {
  const rows = await db
    .select({
      groupId: reviews.groupId,
      up: sql<number>`sum(${reviews.thumb} = 'up')`,
      down: sql<number>`sum(${reviews.thumb} = 'down')`,
    })
    .from(reviews)
    .where(and(eq(reviews.activityId, activityId), eq(reviews.outcome, "yes"), isNotNull(reviews.thumb)))
    .groupBy(reviews.groupId);
  if (rows.length < RATING_MIN_GROUPS) return null;
  return { groups: rows.length, liked: rows.filter((r) => r.up > r.down).length };
}
