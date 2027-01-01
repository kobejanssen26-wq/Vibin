import { Hono, type Context } from "hono";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import {
  activities,
  activityImages,
  activityVotes,
  groupActivityPool,
  groupMembers,
  groupSettings,
  groups,
  matches,
  type Group,
} from "../db/schema";
import { parseBody } from "../lib/validate";
import { badRequest, conflict } from "../lib/errors";
import { newId } from "../lib/id";
import { track } from "../lib/analytics";
import { chunk, rowsPerInsert } from "../lib/chunk";
import {
  requireActiveMember,
  requireGroupCreator,
  requireGroupMember,
  activeMemberIds,
} from "../lib/access";
import { systemMessage } from "../lib/notify";
import { activityVoteProgress } from "../engine/match";
import { anythingFits, buildDeckBatch, countEligibleActivities, fitPool, haversineKm } from "../engine/deck";
import { distancesTo, loadWishes, wishDTO, wishOf } from "../lib/wishes";
import { loadRankContext, rankingWorthwhile } from "../engine/rank-context";
import type { RankContext } from "../engine/rank";
import { runActivityMatch } from "../lib/engine-run";
import { matchDTO } from "../lib/match-view";
import { afterSwipe, channelOf, stackSwipeCount, swipeCount, touchMember } from "../lib/members";
import { settingsToDTO } from "../lib/group-view";
import { toActivityDTO } from "../lib/dto";
import { userVisible } from "../lib/visibility";
import { LIMITS, nearThreshold } from "@shared/constants";
import { enqueue } from "../lib/outbox";
import { roundLimit } from "../lib/rounds";
import type { DB } from "../db/client";
import type { SwipeCardDTO, SwipeStateDTO } from "@shared/types";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

/** How many cards the client is ever handed at once — plenty ahead of the
 * prefetch threshold, and safely under SQLite's ~100 bound-variable limit for
 * the follow-up image lookup even as the shared pool grows into the hundreds. */
const QUEUE_HYDRATE_LIMIT = 60;

/** activity id NOT IN (this user's votes for the group) — constant-size subquery */
const notVotedBy = (db: DB, groupId: string, userId: string) =>
  notInArray(
    activities.id,
    db
      .select({ id: activityVotes.activityId })
      .from(activityVotes)
      .where(
        and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, userId)),
      ),
  );

/** activity id NOT IN (this group's matches) — constant-size subquery */
const notMatchedIn = (db: DB, groupId: string) =>
  notInArray(
    activities.id,
    db
      .select({ id: matches.activityId })
      .from(matches)
      .where(eq(matches.groupId, groupId)),
  );

function cardDTO(
  a: typeof activities.$inferSelect,
  imgs: (typeof activityImages.$inferSelect)[],
  glat: number | null,
  glng: number | null,
) {
  const dist =
    glat != null && glng != null && a.lat != null && a.lng != null
      ? haversineKm(glat, glng, a.lat / 1e6, a.lng / 1e6)
      : null;
  return toActivityDTO(
    a,
    imgs
      .filter((i) => i.activityId === a.id)
      .sort((x, y) => x.sort - y.sort)
      .map((i) => i.url),
    dist,
  );
}

/** The full SwipeStateDTO — shared by GET /swipe and POST /swipe/extend. */
async function buildSwipeState(
  db: DB,
  group: Group,
  userId: string,
): Promise<SwipeStateDTO> {
  const groupId = group.id;
  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
  });
  // "everyone chooses their own": distances and the filter chips are the viewer's
  const wishes = settings?.ownWishes ? await loadWishes(db, settings) : [];
  const me = settings?.ownWishes
    ? await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)) })
    : null;
  const mine = settings?.ownWishes && me ? wishOf(settings, me) : null;
  const from = mine ?? settings;
  const glat = from?.lat != null ? from.lat / 1e6 : null;
  const glng = from?.lng != null ? from.lng / 1e6 : null;

  // The queue = pooled activities this user hasn't voted on and the group hasn't
  // matched, in deck order. Bounded — the client keeps it topped up by swiping
  // (voted cards drop out) and prefetching new batches.
  const queueRows = await db
    .select({ act: activities, sort: groupActivityPool.sort })
    .from(groupActivityPool)
    .innerJoin(activities, eq(activities.id, groupActivityPool.activityId))
    .where(
      and(
        eq(groupActivityPool.groupId, groupId),
        // an activity the owner deleted (or the audit hid) never shows up again in a running deck, nor one that has no photo of its own
        userVisible(),
        notVotedBy(db, groupId, userId),
        notMatchedIn(db, groupId),
      ),
    )
    .orderBy(asc(groupActivityPool.sort))
    .limit(QUEUE_HYDRATE_LIMIT);

  const queueActs = queueRows.map((r) => r.act);
  const queueIds = queueActs.map((a) => a.id);
  const queueImgs = queueIds.length
    ? await db
        .select()
        .from(activityImages)
        .where(inArray(activityImages.activityId, queueIds))
    : [];

  const queue: SwipeCardDTO[] = queueActs.map((a, idx) => ({
    activity: cardDTO(a, queueImgs, glat, glng),
    yourVote: null,
    position: idx,
    deckSize: queueActs.length,
    ...(wishes.length ? { distances: distancesTo(wishes, a, userId) } : {}),
  }));

  // last card this user voted on (for undo) — scoped to the current filter
  // session: a vote cast before the most recent filter change belongs to a
  // deck that's no longer showing, so it's not eligible to undo into. Matched
  // by filterGeneration (an exact integer), not a timestamp — a vote and a
  // filter change can land in the same unix second (seen live in testing),
  // which let a >= timestamp comparison wrongly treat a stale vote as current.
  const lastVotedRow = await db
    .select({ act: activities })
    .from(activityVotes)
    .innerJoin(activities, eq(activities.id, activityVotes.activityId))
    .where(
      and(
        eq(activityVotes.groupId, groupId),
        eq(activityVotes.userId, userId),
        eq(activityVotes.filterGeneration, settings?.filterGeneration ?? 0),
      ),
    )
    .orderBy(desc(activityVotes.updatedAt))
    .limit(1);
  let lastVoted: SwipeCardDTO | null = null;
  if (lastVotedRow[0]) {
    const a = lastVotedRow[0].act;
    const imgs = await db
      .select()
      .from(activityImages)
      .where(eq(activityImages.activityId, a.id));
    lastVoted = {
      activity: cardDTO(a, imgs, glat, glng),
      yourVote: null,
      position: -1,
      deckSize: 0,
    };
  }

  const [poolCountRow, swipedByYou] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)` })
      .from(groupActivityPool)
      .where(eq(groupActivityPool.groupId, groupId)),
    stackSwipeCount(db, groupId, userId),
  ]);
  const deckSize = poolCountRow[0]?.n ?? 0;

  // collective progress on the frontmost undecided card
  let currentProgress: SwipeStateDTO["currentProgress"] = null;
  if (queue.length > 0) {
    const activeIds = await activeMemberIds(db, groupId);
    const cardVotes = await db
      .select({ userId: activityVotes.userId, value: activityVotes.value })
      .from(activityVotes)
      .where(
        and(
          eq(activityVotes.groupId, groupId),
          eq(activityVotes.activityId, queue[0]!.activity.id),
        ),
      );
    const p = activityVoteProgress(activeIds, cardVotes);
    currentProgress = { voted: p.voted, total: p.total };
  }

  // is there another batch to pull? (anything the group hasn't pooled/voted on)
  const limit = settings ? roundLimit(settings) : null;
  const hasMore = settings && (limit == null || deckSize < limit)
    ? (await countEligibleActivities(db, settings, groupId)) > 0
    : false;

  const latestMatch = await db.query.matches.findFirst({
    where: eq(matches.groupId, groupId),
    orderBy: [desc(matches.matchedAt)],
  });

  const nothingFits =
    !!settings?.ownWishes && queue.length === 0 && !hasMore && (group.status === "swiping" || group.status === "date_matching") && !(await anythingFits(db, settings));

  const filters = settingsToDTO(settings);
  if (filters && mine) {
    filters.locationLabel = mine.place;
    filters.lat = glat;
    filters.lng = glng;
    filters.radiusKm = mine.radiusKm;
    filters.budgetBand = mine.budgetBand;
  }

  return {
    groupId,
    status: group.status,
    deckSize,
    queue,
    lastVoted,
    currentProgress,
    newMatch: latestMatch ? await matchDTO(db, latestMatch.id) : null,
    hasMore,
    swipedByYou,
    roundSize: limit,
    filters,
    ownWishes: !!settings?.ownWishes,
    myWishes: settings?.ownWishes && me ? wishDTO(settings, me) : null,
    wishDefaults: settings?.ownWishes ? { locationLabel: settings.locationLabel, radiusKm: settings.radiusKm, budgetBand: settings.budgetBand } : null,
    nothingFits,
    canChangeFilters: group.creatorId === userId,
    finished: deckSize > 0 && queue.length === 0 && !hasMore,
  };
}

/**
 * The recommendation context for a group's shared pool — the extending member's
 * personal taste blended with the whole group's. `null` until there's enough
 * swipe history to beat a fair shuffle.
 */
export async function contextForGroup(
  db: DB,
  groupId: string,
  userId: string,
): Promise<RankContext | null> {
  const memberIds = await activeMemberIds(db, groupId);
  const ctx = await loadRankContext(db, groupId, userId, memberIds.length || 1);
  return rankingWorthwhile(ctx) ? ctx : null;
}

/** Append the next batch of cards to the shared pool. Race-safe (PK conflict). */
export async function extendPool(
  db: DB,
  groupId: string,
  opts: { batchLimit?: number; rank?: RankContext | null } = {},
): Promise<{ added: number; hasMore: boolean }> {
  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
  });
  if (!settings) return { added: 0, hasMore: false };
  let batchLimit = opts.batchLimit ?? LIMITS.deckSize;
  // with rounds the stack stops at the round's last card
  const limit = roundLimit(settings);
  if (limit != null) {
    const pooled = await db.select({ n: sql<number>`count(*)` }).from(groupActivityPool).where(eq(groupActivityPool.groupId, groupId));
    batchLimit = Math.min(batchLimit, limit - (pooled[0]?.n ?? 0));
    if (batchLimit <= 0) return { added: 0, hasMore: false };
  }

  const maxSortRow = await db
    .select({ m: sql<number>`coalesce(max(${groupActivityPool.sort}), -1)` })
    .from(groupActivityPool)
    .where(eq(groupActivityPool.groupId, groupId));

  const { ids, hasMore } = await buildDeckBatch(db, settings, {
    groupId,
    limit: batchLimit,
    rank: opts.rank ?? null,
  });
  if (ids.length === 0) return { added: 0, hasMore: false };

  const now = Math.floor(Date.now() / 1000);
  let sort = (maxSortRow[0]?.m ?? -1) + 1;
  const rows = ids.map((activityId) => ({
    groupId,
    activityId,
    sort: sort++,
    addedAt: now,
  }));
  for (const b of chunk(rows, rowsPerInsert(4))) {
    await db.insert(groupActivityPool).values(b).onConflictDoNothing();
  }
  return { added: ids.length, hasMore };
}

/**
 * Rebuild the not-yet-voted tail of the pool from the current settings. Votes
 * and matches are untouched: only unswiped cards are swapped (and, with "everyone
 * chooses their own", cards that no longer fit everybody leave the stack). Called
 * after a mid-swipe filter change.
 */
export async function rebuildPoolTail(
  db: DB,
  groupId: string,
  userId: string,
): Promise<void> {
  // Drop every not-yet-voted card (subquery keep-list — no big NOT IN param
  // list), then pull a fresh batch on the new filters.
  await db
    .delete(groupActivityPool)
    .where(
      and(
        eq(groupActivityPool.groupId, groupId),
        notInArray(
          groupActivityPool.activityId,
          db
            .select({ id: activityVotes.activityId })
            .from(activityVotes)
            .where(eq(activityVotes.groupId, groupId)),
        ),
      ),
    );

  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  if (settings) await fitPool(db, settings);

  await extendPool(db, groupId, { rank: await contextForGroup(db, groupId, userId) });
}

/** A smaller round was chosen: drop the unvoted cards beyond it (voted cards always stay). */
export async function trimPool(db: DB, groupId: string, limit: number): Promise<void> {
  const rows = await db
    .select({ activityId: groupActivityPool.activityId })
    .from(groupActivityPool)
    .where(eq(groupActivityPool.groupId, groupId))
    .orderBy(asc(groupActivityPool.sort));
  const voted = new Set(
    (await db.select({ a: activityVotes.activityId }).from(activityVotes).where(eq(activityVotes.groupId, groupId))).map((v) => v.a),
  );
  const drop = rows.slice(limit).map((r) => r.activityId).filter((id) => !voted.has(id));
  for (const b of chunk(drop, 50)) {
    await db.delete(groupActivityPool).where(and(eq(groupActivityPool.groupId, groupId), inArray(groupActivityPool.activityId, b)));
  }
}

/* --------------------------- swipe state ----------------------------- */
app.get("/:id/swipe", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group, membership } = await requireGroupMember(db, groupId, uid(c));
  // "last used": at most one write every five minutes for someone who only looks
  if ((membership.lastActiveAt ?? 0) < Math.floor(Date.now() / 1000) - 300 || membership.lastVia !== channelOf(c)) {
    await touchMember(db, groupId, uid(c), channelOf(c));
  }
  return c.json(await buildSwipeState(db, group, uid(c)));
});

/* ------------------------ pull the next batch ----------------------- */
app.post("/:id/swipe/extend", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireActiveMember(db, groupId, uid(c));
  if (group.status !== "swiping" && group.status !== "date_matching") {
    // still return current state so the client can settle gracefully
    return c.json(await buildSwipeState(db, group, uid(c)));
  }
  await extendPool(db, groupId, {
    rank: await contextForGroup(db, groupId, uid(c)),
  });
  return c.json(await buildSwipeState(db, group, uid(c)));
});

/* ----------------------------- cast vote ---------------------------- */
app.post("/:id/swipe", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireActiveMember(db, groupId, uid(c));
  if (
    group.status !== "swiping" &&
    group.status !== "date_matching" &&
    group.status !== "planned"
  ) {
    throw conflict("This group isn't swiping right now.");
  }
  const body = await parseBody(
    c,
    z.object({
      activityId: z.string().min(1),
      value: z.enum(["like", "nope", "superlike"]),
    }),
  );

  const inDeck = await db.query.groupActivityPool.findFirst({
    where: and(
      eq(groupActivityPool.groupId, groupId),
      eq(groupActivityPool.activityId, body.activityId),
    ),
  });
  if (!inDeck) throw badRequest("That activity isn't in this group's deck.");
  // A stale card for an activity that was removed meanwhile must not create votes or matches.
  const live = await db.query.activities.findFirst({
    where: and(eq(activities.id, body.activityId), userVisible()),
    columns: { id: true },
  });
  if (!live) throw conflict("This activity isn't available any more.");

  const already = await db.query.matches.findFirst({
    where: and(
      eq(matches.groupId, groupId),
      eq(matches.activityId, body.activityId),
    ),
  });

  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
    columns: { filterGeneration: true },
  });
  const filterGeneration = settings?.filterGeneration ?? 0;

  const before = await db.query.activityVotes.findFirst({
    where: and(eq(activityVotes.groupId, groupId), eq(activityVotes.activityId, body.activityId), eq(activityVotes.userId, uid(c))),
    columns: { value: true },
  });
  if (before?.value === "nope" && body.value !== "nope") {
    track(c, "ok_after_all", { userId: uid(c), groupId, activityId: body.activityId, props: { via: channelOf(c) } });
  }

  const now = Math.floor(Date.now() / 1000);
  await db
    .insert(activityVotes)
    .values({
      id: newId(),
      groupId,
      activityId: body.activityId,
      userId: uid(c),
      value: body.value,
      filterGeneration,
      via: channelOf(c),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        activityVotes.groupId,
        activityVotes.activityId,
        activityVotes.userId,
      ],
      set: { value: body.value, updatedAt: now, filterGeneration, via: channelOf(c) },
    });

  track(
    c,
    body.value === "nope"
      ? "activity_passed"
      : body.value === "superlike"
        ? "activity_superliked"
        : "activity_liked",
    {
      userId: uid(c),
      groupId,
      activityId: body.activityId,
      props: { via: channelOf(c) },
      dedupeKey: `swipe:${groupId}:${body.activityId}:${uid(c)}`,
    },
  );

  const after = await afterSwipe(c, db, groupId, uid(c));
  let newMatch = after.newMatch;
  if (!newMatch && !already && body.value !== "nope") {
    newMatch = await runActivityMatch(db, c.env, groupId, body.activityId, uid(c));
  }

  const activeIds = await activeMemberIds(db, groupId);
  const cardVotes = await db
    .select({ userId: activityVotes.userId, value: activityVotes.value })
    .from(activityVotes)
    .where(
      and(
        eq(activityVotes.groupId, groupId),
        eq(activityVotes.activityId, body.activityId),
      ),
    );
  if (!newMatch && !already && body.value !== "nope") {
    await tellAlmost(c, db, groupId, body.activityId, activeIds, cardVotes);
  }
  const progress = activityVoteProgress(activeIds, cardVotes);

  return c.json({
    ok: true,
    progress: { voted: progress.voted, total: progress.total },
    newMatch,
    swiped: await swipeCount(db, groupId, uid(c)),
  });
});

/**
 * A card just became (or stays) "almost a match": one message per card, at most one a day per person (see lib/outbox.ts).
 * Never to whoever said no, so nobody is ever told they are the one holding it back.
 */
async function tellAlmost(
  c: Context<Ctx>,
  db: DB,
  groupId: string,
  activityId: string,
  counting: string[],
  votes: { userId: string; value: string }[],
) {
  const relevant = votes.filter((v) => counting.includes(v.userId));
  const yes = relevant.filter((v) => v.value !== "nope").length;
  const need = nearThreshold(counting.length);
  if (need == null || yes < need || yes >= counting.length) return;
  const said = new Set(relevant.filter((v) => v.value === "nope").map((v) => v.userId));
  const activity = await db.query.activities.findFirst({ where: eq(activities.id, activityId), columns: { title: true } });
  track(c, "near_match", { groupId, activityId, props: { yes, total: counting.length }, dedupeKey: `near:${groupId}:${activityId}` });
  await enqueue(db, {
    userIds: counting.filter((id) => !said.has(id) && id !== uid(c)),
    groupId,
    kind: "near",
    key: `near:${groupId}:${activityId}`,
    data: { title: activity?.title, yes, total: counting.length },
  });
}

/* ------------------------------- undo ------------------------------- */
app.post("/:id/swipe/undo", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  await requireActiveMember(db, groupId, uid(c));

  // Scoped to the current filter session (see buildSwipeState's lastVoted) —
  // a filter change rebuilds the deck, so a vote from before it isn't part of
  // what's on screen now and shouldn't be reachable by Back. Matched by
  // filterGeneration, not a timestamp — see the comment on lastVotedRow above.
  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
  });
  const last = await db
    .select()
    .from(activityVotes)
    .where(
      and(
        eq(activityVotes.groupId, groupId),
        eq(activityVotes.userId, uid(c)),
        eq(activityVotes.filterGeneration, settings?.filterGeneration ?? 0),
      ),
    )
    .orderBy(desc(activityVotes.updatedAt))
    .limit(1);
  if (last.length === 0) throw badRequest("Nothing to undo.");

  const matched = await db.query.matches.findFirst({
    where: and(
      eq(matches.groupId, groupId),
      eq(matches.activityId, last[0]!.activityId),
    ),
  });
  if (matched) throw conflict("That card already matched, so it can't be undone.");

  await db.delete(activityVotes).where(eq(activityVotes.id, last[0]!.id));

  // make sure the undone card is still in the pool (a filter change may have
  // dropped unswiped cards; this one now has no vote so re-add it at the front)
  const stillPooled = await db.query.groupActivityPool.findFirst({
    where: and(
      eq(groupActivityPool.groupId, groupId),
      eq(groupActivityPool.activityId, last[0]!.activityId),
    ),
  });
  if (!stillPooled) {
    const minSort = await db
      .select({ m: sql<number>`coalesce(min(${groupActivityPool.sort}), 0)` })
      .from(groupActivityPool)
      .where(eq(groupActivityPool.groupId, groupId));
    await db
      .insert(groupActivityPool)
      .values({
        groupId,
        activityId: last[0]!.activityId,
        sort: (minSort[0]?.m ?? 0) - 1,
        addedAt: Math.floor(Date.now() / 1000),
      })
      .onConflictDoNothing();
  }

  return c.json({ ok: true, undoneActivityId: last[0]!.activityId });
});

/**
 * "Swipe Again" (§11/§12 of the redesign brief): start a fresh swiping round
 * for THIS group without touching the group itself — members, name and chat
 * are untouched, only what's been shown/voted on resets. Creator-only, like
 * every other group-shaping action.
 *
 * Deliberately a hard reset, not a new "session" column layered on the old
 * rows: the brief asks to restart the current round, not preserve a replayable
 * history of abandoned ones, and a clean slate is what actually rules out the
 * "duplicate vote from a stale session" class of bug it warns about. A match
 * still short of a locked-in plan is reset away with everything else; once a
 * plan exists there is something real to protect, so that's refused instead.
 */
app.post("/:id/swipe/reset", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  if (group.status === "configuring") {
    throw conflict("Set up the group before swiping.");
  }
  if (group.status === "planned" || group.status === "archived") {
    throw conflict("This group already has a plan. Restarting would lose it.");
  }

  const now = Math.floor(Date.now() / 1000);
  await db.delete(activityVotes).where(eq(activityVotes.groupId, groupId));
  await db.delete(groupActivityPool).where(eq(groupActivityPool.groupId, groupId));
  // Only an in-progress match is cleared this way — activity_matched, never
  // complete (unreachable here: `planned`/`archived` groups are refused above).
  await db.delete(matches).where(and(eq(matches.groupId, groupId), eq(matches.status, "activity_matched")));
  await db
    .update(groupSettings)
    .set({ filterGeneration: sql`${groupSettings.filterGeneration} + 1`, rounds: 1, finaleAt: null })
    .where(eq(groupSettings.groupId, groupId));
  await db.update(groupMembers).set({ doneAt: null }).where(eq(groupMembers.groupId, groupId));
  await db.update(groups).set({ status: "swiping", updatedAt: now }).where(eq(groups.id, groupId));

  await systemMessage(db, groupId, "The swipe session was restarted. Everyone can vote again.", { kind: "swipe_reset" });
  track(c, "swipe_session_reset", { userId: uid(c), groupId });

  return c.json(await buildSwipeState(db, { ...group, status: "swiping", updatedAt: now }, uid(c)));
});

export { buildSwipeState };
export default app;
