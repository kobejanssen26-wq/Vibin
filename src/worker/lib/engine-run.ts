/**
 * The transactional bridge between the pure match engine and the database.
 * Both votes.ts and dates.ts funnel through here so the "did this cause a
 * match / a plan?" logic lives in exactly one place.
 *
 * Concurrency: D1 serialises writes, and every caller RE-READS all votes after
 * committing its own vote before evaluating. The matches table has a UNIQUE
 * index on (group_id, activity_id); match creation uses INSERT ... ON CONFLICT
 * DO NOTHING + RETURNING, so two members casting the deciding vote at the same
 * instant can only ever produce one match row — the loser reads it back.
 */
import { and, asc, eq } from "drizzle-orm";
import type { DB } from "../db/client";
import type { Env } from "../env";
import {
  activities,
  activityVotes,
  dateOptions,
  dateVotes,
  groupActivityPool,
  groupMembers,
  groupSettings,
  groups,
  matches,
  plans,
} from "../db/schema";
import {
  evaluateActivityMatch,
  evaluateDateMatch,
  groupHasKnownDate,
} from "../engine/match";
import { formatWhen, generateDateOptions, resolveKnownStart, sameDay } from "./dates";
import { upcomingSessions } from "../events/sessions";
import { isKnownClosed } from "./opening-hours";
import { newId } from "./id";
import { notifyGroup, systemMessage } from "./notify";
import { trackNow } from "./analytics";
import { matchDTO } from "./match-view";
import { activeMemberIds as activeIds } from "./access";
import { userVisible } from "./visibility";
import { fitPool } from "../engine/deck";
import { enqueue } from "./outbox";
import type { MatchDTO } from "@shared/types";

/** "We are N": no match until that many members count. */
async function enoughPeople(db: DB, groupId: string, counting: number): Promise<boolean> {
  const s = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
    columns: { expectedMembers: true },
  });
  return counting >= (s?.expectedMembers ?? 0);
}

/** Most matches made in one recalculation (a long backlog must not flood the group). */
const RECOMPUTE_MAX = 10;

/**
 * Matches are normally made by a vote. When WHO counts changes (a guest starts counting, someone is removed, "we are N" changes)
 * cards that already have everyone's yes must match too: this checks them all, in deck order. Only the first one sends a notification.
 */
export async function recomputeMatches(db: DB, env: Env, groupId: string, actingUserId: string): Promise<MatchDTO[]> {
  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  if (!group || !["swiping", "date_matching", "planned"].includes(group.status)) return [];
  // who counts changed: with "everyone chooses their own" the cards have to fit the people who count now
  if (group.status !== "planned") {
    const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
    if (settings?.ownWishes) await fitPool(db, settings);
  }
  const members = await activeIds(db, groupId);
  const made: MatchDTO[] = [];
  if (members.length > 0 && (await enoughPeople(db, groupId, members.length))) {
    const rows = await db
      .select({ activityId: activityVotes.activityId, userId: activityVotes.userId, value: activityVotes.value, sort: groupActivityPool.sort })
      .from(activityVotes)
      .innerJoin(groupActivityPool, and(eq(groupActivityPool.groupId, activityVotes.groupId), eq(groupActivityPool.activityId, activityVotes.activityId)))
      .innerJoin(activities, eq(activities.id, activityVotes.activityId))
      .where(and(eq(activityVotes.groupId, groupId), userVisible()))
      .orderBy(asc(groupActivityPool.sort));
    const matched = new Set(
      (await db.select({ a: matches.activityId }).from(matches).where(eq(matches.groupId, groupId))).map((m) => m.a),
    );
    const byActivity = new Map<string, typeof rows>();
    for (const r of rows) {
      if (matched.has(r.activityId)) continue;
      const list = byActivity.get(r.activityId) ?? [];
      list.push(r);
      byActivity.set(r.activityId, list);
    }
    for (const [activityId, votes] of byActivity) {
      if (made.length >= RECOMPUTE_MAX) break;
      if (evaluateActivityMatch(members, votes).status !== "matched") continue;
      const m = await runActivityMatch(db, env, groupId, activityId, actingUserId, { quiet: made.length > 0 });
      if (m) made.push(m);
    }
  }
  // the date vote depends on who counts too
  const open = await db
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.groupId, groupId), eq(matches.status, "activity_matched")));
  for (const m of open) await runDateMatch(db, env, m.id, actingUserId);
  return made;
}

/** Evaluate one activity for a group; create the match + transition if unanimous. */
export async function runActivityMatch(
  db: DB,
  env: Env,
  groupId: string,
  activityId: string,
  actingUserId: string | null,
  /** quiet: no messages. force: the vote is over and this card won, unanimous or not. */
  opts: { quiet?: boolean; force?: boolean } = {},
): Promise<MatchDTO | null> {
  const members = await activeIds(db, groupId);
  if (!opts.force && !(await enoughPeople(db, groupId, members.length))) return null;
  const votes = await db
    .select({ userId: activityVotes.userId, value: activityVotes.value })
    .from(activityVotes)
    .where(
      and(
        eq(activityVotes.groupId, groupId),
        eq(activityVotes.activityId, activityId),
      ),
    );

  const result = evaluateActivityMatch(members, votes);
  if (!opts.force && result.status !== "matched") return null;

  const now = Math.floor(Date.now() / 1000);
  const created = await db
    .insert(matches)
    .values({
      id: newId(),
      groupId,
      activityId,
      status: "activity_matched",
      matchedAt: now,
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning();

  const match =
    created[0] ??
    (await db.query.matches.findFirst({
      where: and(eq(matches.groupId, groupId), eq(matches.activityId, activityId)),
    }));
  if (!match) return null;
  if (created.length === 0) {
    // Another request already handled this match + transition.
    return matchDTO(db, match.id);
  }

  const activity = await db.query.activities.findFirst({
    where: eq(activities.id, activityId),
  });
  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
  });

  await trackNow(env, "activity_matched", {
    groupId,
    activityId,
    userId: actingUserId,
    dedupeKey: `activity_matched:${match.id}`,
  });

  await systemMessage(
    db,
    groupId,
    `Everyone matched on ${activity?.title ?? "an activity"}!`,
    { type: "activity_match", matchId: match.id, activityId },
  );

  const wanted =
    settings && groupHasKnownDate(settings.dateMode)
      ? resolveKnownStart(
          settings.dateMode,
          settings.dateSpecific,
          settings.timeBand,
          settings.timeSpecific,
        )
      : null;
  // A live event can only be on its own moments, whatever day the group had in mind.
  const sessions = activity?.eventEndsAt != null ? upcomingSessions(activity.eventSessions) : null;
  const onWantedDay = sessions && wanted != null ? sessions.filter(([s]) => sameDay(s, wanted)) : [];
  const knownStart = !sessions ? wanted : sessions.length === 1 ? sessions[0]![0] : onWantedDay.length === 1 ? onWantedDay[0]![0] : null;
  // Never silently lock in a plan for a time the venue is confirmed closed —
  // fall through to the date-voting phase instead so the group picks a real
  // time, exactly as if the date had been unknown to begin with.
  const knownStartClosed =
    knownStart != null && isKnownClosed(activity?.openingHours, knownStart);

  // "match" or "plan is set" by mail / web push, for everyone who is not looking at it right now
  const tell = async (kind: "match" | "plan") => {
    if (opts.quiet) return;
    const to = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.status, "active")));
    await enqueue(db, {
      userIds: to.map((m) => m.userId).filter((id) => id !== actingUserId),
      groupId,
      kind,
      key: `${kind}:${match.id}`,
      data: { title: activity?.title },
    });
  };

  if (knownStart != null && !knownStartClosed) {
    // §10 — the group already knows when, and the venue is open (or hours
    // aren't known either way). Skip date voting, complete the plan.
    const startsAt = knownStart;
    await db.batch([
      db
        .update(matches)
        .set({ status: "complete", startsAt, completedAt: now })
        .where(eq(matches.id, match.id)),
      db.insert(plans).values({
        id: newId(),
        groupId,
        matchId: match.id,
        activityId,
        startsAt,
        locationLabel: activity?.locationLabel ?? "",
        createdAt: now,
      }),
      db
        .update(groups)
        .set({ status: "planned", updatedAt: now })
        .where(eq(groups.id, groupId)),
    ]);
    await trackNow(env, "plan_created", {
      groupId,
      activityId,
      userId: actingUserId,
      props: { path: "known_date" },
      dedupeKey: `plan_created:${match.id}`,
    });
    await systemMessage(
      db,
      groupId,
      sessions
        ? `It's a plan! ${activity?.title} is a live event: it can only be on ${formatWhen(startsAt).replace(/,? (at )?00:00$/, "")}.`
        : `It's a plan! ${activity?.title ?? "Activity"} is locked in.`,
      { type: "plan_confirmed", matchId: match.id },
    );
    if (!opts.quiet) await notifyGroup(db, groupId, actingUserId, {
      kind: "plan_confirmed",
      title: `It's a plan: ${activity?.title ?? "your activity"}!`,
      body: "Everyone's going. Open the plan for details.",
      data: { matchId: match.id },
    });
    await tell("plan");
  } else {
    // Start the second matching phase — date/time voting. Opening-hours-aware
    // when the activity's real hours are known (see generateDateOptions).
    const options = sessions
      ? sessions.slice(0, 8).map(([startsAt]) => ({ startsAt, label: formatWhen(startsAt).replace(/,? (at )?00:00$/, "") }))
      : generateDateOptions(now, activity?.openingHours);
    await db.batch([
      db
        .update(groups)
        .set({ status: "date_matching", updatedAt: now })
        .where(eq(groups.id, groupId)),
      db.insert(dateOptions).values(
        options.map((o, i) => ({
          id: newId(),
          matchId: match.id,
          groupId,
          startsAt: o.startsAt,
          label: o.label,
          sort: i,
          createdAt: now,
        })),
      ),
    ]);
    await trackNow(env, "date_match_started", {
      groupId,
      activityId,
      userId: actingUserId,
      dedupeKey: `date_match_started:${match.id}`,
    });
    await systemMessage(
      db,
      groupId,
      sessions
        ? `${activity?.title} is a live event: it can only be on the dates below.`
        : knownStartClosed
        ? `${activity?.title ?? "It"} is closed at your usual time. Pick a real time below.`
        : `Now let's find a date for ${activity?.title ?? "it"}. Vote on the options.`,
      { type: "date_voting_started", matchId: match.id },
    );
    if (!opts.quiet) await notifyGroup(db, groupId, actingUserId, {
      kind: "date_voting_started",
      title: `Date voting started for ${activity?.title ?? "your match"}`,
      body: "Say which times work for you.",
      data: { matchId: match.id },
    });
    await tell("match");
  }

  return matchDTO(db, match.id);
}

/** Evaluate date votes for a match; complete the plan when a slot is unanimous. */
export async function runDateMatch(
  db: DB,
  env: Env,
  matchId: string,
  actingUserId: string,
): Promise<{ completed: boolean }> {
  const match = await db.query.matches.findFirst({
    where: eq(matches.id, matchId),
  });
  if (!match || match.status === "complete") return { completed: false };

  const members = await activeIds(db, match.groupId);
  if (members.length === 0) return { completed: false };
  const opts = await db
    .select()
    .from(dateOptions)
    .where(eq(dateOptions.matchId, matchId))
    .orderBy(asc(dateOptions.startsAt));
  const votes = await db
    .select({
      userId: dateVotes.userId,
      value: dateVotes.value,
      optionId: dateVotes.dateOptionId,
    })
    .from(dateVotes)
    .where(eq(dateVotes.matchId, matchId));

  const activity = await db.query.activities.findFirst({
    where: eq(activities.id, match.activityId),
  });
  // for a live event, a moment that is over can no longer win
  const open = activity?.eventEndsAt != null ? new Set(upcomingSessions(activity.eventSessions).map(([s]) => s)) : null;
  const result = evaluateDateMatch(
    members,
    opts.filter((o) => !open || open.has(o.startsAt)).map((o) => ({ id: o.id, startsAt: o.startsAt })),
    votes,
  );
  if (result.status !== "matched") return { completed: false };

  const chosen = opts.find((o) => o.id === result.chosen.optionId)!;
  const now = Math.floor(Date.now() / 1000);

  // Idempotency guard: plans.match_id is UNIQUE. Whoever inserts the plan row
  // first is the one that "completes" the match — no reliance on UPDATE RETURNING
  // (which D1 does not surface consistently).
  const planRow = await db
    .insert(plans)
    .values({
      id: newId(),
      groupId: match.groupId,
      matchId,
      activityId: match.activityId,
      startsAt: chosen.startsAt,
      locationLabel: activity?.locationLabel ?? "",
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning();
  if (planRow.length === 0) return { completed: false }; // another request won

  await trackNow(env, "date_matched", {
    groupId: match.groupId,
    activityId: match.activityId,
    userId: actingUserId,
    dedupeKey: `date_matched:${matchId}`,
  });
  await trackNow(env, "plan_created", {
    groupId: match.groupId,
    activityId: match.activityId,
    userId: actingUserId,
    props: { path: "date_match" },
    dedupeKey: `plan_created:${matchId}`,
  });

  await db.batch([
    db
      .update(matches)
      .set({
        status: "complete",
        chosenDateOptionId: chosen.id,
        startsAt: chosen.startsAt,
        completedAt: now,
      })
      .where(eq(matches.id, matchId)),
    db
      .update(groups)
      .set({ status: "planned", updatedAt: now })
      .where(eq(groups.id, match.groupId)),
  ]);
  await systemMessage(
    db,
    match.groupId,
    `Everyone agreed on ${chosen.label}! It's a plan.`,
    { type: "plan_confirmed", matchId },
  );
  await notifyGroup(db, match.groupId, actingUserId, {
    kind: "plan_confirmed",
    title: `Date locked: ${chosen.label}`,
    body: `${activity?.title ?? "Your activity"} is fully planned.`,
    data: { matchId },
  });
  const going = await db
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, match.groupId), eq(groupMembers.status, "active")));
  await enqueue(db, {
    userIds: going.map((m) => m.userId).filter((id) => id !== actingUserId),
    groupId: match.groupId,
    kind: "plan",
    key: `plan:${matchId}`,
    data: { title: activity?.title },
  });
  return { completed: true };
}
