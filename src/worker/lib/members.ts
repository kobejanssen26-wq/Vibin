/**
 * Who a member is (guest / account / app), how far they got, and what happens when they start to count.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { DB } from "../db/client";
import type { Env, Vars } from "../env";
import { activityVotes, groupActivityPool, groupMembers, groupSettings } from "../db/schema";
import { roundLimit } from "./rounds";
import { awardPoints } from "./points";
import { CLIENT_HEADER, CLIENT_MOBILE, GUEST_MIN_SWIPES, LIMITS, type MemberChannel } from "@shared/constants";
import { recomputeMatches } from "./engine-run";
import { track } from "./analytics";

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

/** What this request comes from: the guest link, the app (mobile header or bearer token) or the website. */
export function channelOf(c: Ctx): MemberChannel {
  if (c.get("isGuest")) return "guest";
  if (c.req.header(CLIENT_HEADER) === CLIENT_MOBILE || /^bearer /i.test(c.req.header("authorization") ?? "")) return "app";
  return "web";
}

const nowS = () => Math.floor(Date.now() / 1000);
const member = (groupId: string, userId: string) => and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId));

/** Note that someone was just here, and from what. */
export async function touchMember(db: DB, groupId: string, userId: string, via: MemberChannel): Promise<void> {
  await db.update(groupMembers).set({ lastVia: via, lastActiveAt: nowS() }).where(member(groupId, userId));
}

export async function swipeCount(db: DB, groupId: string, userId: string): Promise<number> {
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(activityVotes)
    .where(and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, userId)));
  return r[0]?.n ?? 0;
}

/** A vote on a card that is still in the group's stack: what "done" and the progress bars count (a card can leave the stack when somebody's wishes change). */
const inStack = and(eq(groupActivityPool.groupId, activityVotes.groupId), eq(groupActivityPool.activityId, activityVotes.activityId));

export async function stackSwipeCount(db: DB, groupId: string, userId: string): Promise<number> {
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(activityVotes)
    .innerJoin(groupActivityPool, inStack)
    .where(and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, userId)));
  return r[0]?.n ?? 0;
}

/**
 * After a stored swipe: remember the first one, mark a guest as counting once they have enough (then cards that now have
 * everybody's yes match at once), and mark the round as finished.
 */
export async function afterSwipe(c: Ctx, db: DB, groupId: string, userId: string) {
  const row = await db.query.groupMembers.findFirst({ where: member(groupId, userId) });
  if (!row) return { newMatch: null, swiped: 0 };
  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  const limit = settings ? roundLimit(settings) : null;
  const [swiped, inPool, pool] = await Promise.all([
    swipeCount(db, groupId, userId),
    stackSwipeCount(db, groupId, userId),
    db.select({ n: sql<number>`count(*)` }).from(groupActivityPool).where(eq(groupActivityPool.groupId, groupId)),
  ]);
  const poolSize = pool[0]?.n ?? 0;
  const now = nowS();
  const via = channelOf(c);
  const startsCounting = c.get("isGuest") && row.countedAt == null && swiped >= Math.min(GUEST_MIN_SWIPES, Math.max(1, poolSize));
  const finished = row.doneAt == null && poolSize > 0 && inPool >= Math.min(limit ?? LIMITS.deckSize, poolSize);
  await db
    .update(groupMembers)
    .set({
      lastVia: via,
      lastActiveAt: now,
      ...(row.firstSwipeAt == null ? { firstSwipeAt: now } : {}),
      ...(startsCounting ? { countedAt: now } : {}),
      ...(finished ? { doneAt: now } : {}),
    })
    .where(member(groupId, userId));
  const props = { via };
  if (row.firstSwipeAt == null) track(c, "first_swipe", { userId, groupId, props, dedupeKey: `first_swipe:${groupId}:${userId}` });
  if (finished) track(c, "round_finished", { userId, groupId, props, dedupeKey: `round_finished:${groupId}:${userId}` });
  // done before the deadline: a few points (once per round; a failure never breaks the swipe)
  if (finished && settings?.deadlineAt && now < settings.deadlineAt) await awardPoints(c.env, userId, "vote_on_time", `${groupId}:${settings.rounds}`, now).catch(() => 0);
  let newMatch = null;
  if (startsCounting) {
    track(c, "guest_counted", { userId, groupId, dedupeKey: `guest_counted:${groupId}:${userId}` });
    newMatch = (await recomputeMatches(db, c.env, groupId, userId))[0] ?? null;
  }
  return { newMatch, swiped };
}

/** The swipe count per member of a group (cards still in the stack). */
export async function swipeCounts(db: DB, groupId: string, userIds: string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: activityVotes.userId, n: sql<number>`count(*)` })
    .from(activityVotes)
    .innerJoin(groupActivityPool, inStack)
    .where(and(eq(activityVotes.groupId, groupId), inArray(activityVotes.userId, userIds)))
    .groupBy(activityVotes.userId);
  return new Map(rows.map((r) => [r.userId, r.n]));
}
