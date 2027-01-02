import { Hono } from "hono";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import {
  activityVotes,
  groupActivityPool,
  groupInvites,
  groupMembers,
  groupSettings,
  groups,
} from "../db/schema";
import { groupNameSchema, parseBody } from "../lib/validate";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { newId, newInviteCode } from "../lib/id";
import {
  requireGroupCreator,
  requireGroupMember,
} from "../lib/access";
import { buildGroupDTO, matchCountFor, settingsToDTO } from "../lib/group-view";
import { chunk, rowsPerInsert } from "../lib/chunk";
import { rateLimit } from "../lib/ratelimit";
import { track } from "../lib/analytics";
import { systemMessage, notifyGroup, clearGroupNotifications } from "../lib/notify";
import { buildDeckBatch } from "../engine/deck";
import { rebuildPoolTail, contextForGroup, extendPool, trimPool } from "./votes";
import { DEFAULT_ROUND_SIZE, ROUND_SIZES, roundLimit } from "../lib/rounds";
import { resolveDeadline } from "../lib/deadline";
import { closeDeadline } from "../lib/deadline-run";
import { cardTallies, isNear } from "../lib/near";
import { activityVoteProgress } from "../engine/match";
import { activePlanDTO } from "../lib/plan-view";
import { NO_WISHES } from "../lib/wishes";
import {
  BUDGET_BANDS,
  DATE_MODES,
  RADIUS_OPTIONS_KM,
  TIME_BANDS,
  ACTIVITY_CATEGORIES,
  LIMITS,
  NEAR_MAX,
  YOUNGEST_AGE_OPTIONS,
} from "@shared/constants";
import { resolvePlace } from "../lib/be-places";
import { channelOf, touchMember } from "../lib/members";
import { recomputeMatches } from "../lib/engine-run";
import { activeMemberIds } from "../lib/access";
import type { GroupSummaryDTO } from "@shared/types";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

/* ------------------------------- create -------------------------------- */
app.post("/", async (c) => {
  const userId = uid(c);
  await rateLimit(c.env, "group-create", userId, 20, 3600); // 20 / hour / user
  const { name, surpriseFor } = await parseBody(
    c,
    z.object({ name: groupNameSchema, surpriseFor: z.object({ groupId: z.string().max(40), userId: z.string().max(40) }).optional() }),
  );
  const db = createDb(c.env);
  // A surprise for somebody from one of your groups: the new group starts with that group's area and budget.
  const from = surpriseFor ? await surpriseSource(db, userId, surpriseFor) : null;
  const now = Math.floor(Date.now() / 1000);
  const groupId = newId();
  const code = newInviteCode();

  await db.batch([
    db.insert(groups).values({
      id: groupId,
      name,
      creatorId: userId,
      status: "configuring",
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(groupMembers).values({
      id: newId(),
      groupId,
      userId,
      role: "creator",
      status: "active",
      joinedAt: now,
      joinedVia: channelOf(c),
      lastVia: channelOf(c),
      lastActiveAt: now,
    }),
    // Default a new group to "all activities" so the creator can start swiping
    // in one tap; they can narrow it down on the config screen.
    db.insert(groupSettings).values({ groupId, allActivities: 1, ...from, roundSize: DEFAULT_ROUND_SIZE, openChoicesSince: now, updatedAt: now }),
    db.insert(groupInvites).values({
      id: newId(),
      groupId,
      code,
      createdBy: userId,
      createdAt: now,
    }),
  ]);
  await systemMessage(db, groupId, `Group "${name}" created. Invite your crew!`);
  track(c, "group_created", { userId, groupId, dedupeKey: `group_created:${groupId}` });
  if (from) track(c, "surprise_created", { userId, groupId, dedupeKey: `surprise_created:${groupId}` });
  track(c, "group_invite_sent", {
    userId,
    groupId,
    props: { source: "auto" },
    dedupeKey: `group_invite_sent:${groupId}:initial`,
  });

  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  return c.json(
    { group: await buildGroupDTO(db, group!, userId, c.env.APP_URL) },
    201,
  );
});

/**
 * "Plan a surprise for …": you and that person must be in the same group. The new group takes over that group's start place,
 * distance, budget and kind of activities, and the person can never see or join it (loadInvite).
 */
async function surpriseSource(db: ReturnType<typeof createDb>, userId: string, target: { groupId: string; userId: string }) {
  await requireGroupMember(db, target.groupId, userId);
  if (target.userId === userId) throw badRequest("Pick two different people.");
  const person = await db.query.groupMembers.findFirst({
    where: and(eq(groupMembers.groupId, target.groupId), eq(groupMembers.userId, target.userId), inArray(groupMembers.status, ["active", "inactive"])),
    columns: { id: true },
  });
  if (!person) throw badRequest("That person isn't in this group.");
  const s = (await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, target.groupId) }))!;
  return {
    surpriseFor: target.userId,
    allActivities: s.allActivities,
    categories: s.categories,
    locationLabel: s.locationLabel,
    lat: s.lat,
    lng: s.lng,
    radiusKm: s.radiusKm,
    budgetBand: s.budgetBand,
    youngestAge: s.youngestAge,
    ownWishes: s.ownWishes,
  };
}

/** The organiser lets the surprise out: from now on that person may join like anybody else. */
app.delete("/:id/surprise", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  await db.update(groupSettings).set({ surpriseFor: null }).where(eq(groupSettings.groupId, groupId));
  return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
});

/* -------------------------------- list -------------------------------- */
app.get("/", async (c) => {
  const db = createDb(c.env);
  const userId = uid(c);

  const memberRows = await db
    .select({ group: groups, status: groupMembers.status })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(
      and(
        eq(groupMembers.userId, userId),
        inArray(groupMembers.status, ["active", "inactive"]),
        ne(groups.status, "archived"),
      ),
    )
    .orderBy(desc(groups.updatedAt));

  const summaries: GroupSummaryDTO[] = [];
  for (const { group } of memberRows) {
    const allMembers = await db
      .select({ userId: groupMembers.userId, status: groupMembers.status })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, group.id));
    const visible = allMembers.filter(
      (m) => m.status === "active" || m.status === "inactive",
    );
    const activeIds = await activeMemberIds(db, group.id);

    const settingsRow = await db.query.groupSettings.findFirst({
      where: eq(groupSettings.groupId, group.id),
    });

    let progress: GroupSummaryDTO["progress"] = null;
    if (group.status === "swiping") {
      const firstCard = await db.query.groupActivityPool.findFirst({
        where: eq(groupActivityPool.groupId, group.id),
        orderBy: (p, { asc }) => asc(p.sort),
      });
      if (firstCard) {
        const votes = await db
          .select({
            userId: activityVotes.userId,
            value: activityVotes.value,
          })
          .from(activityVotes)
          .where(
            and(
              eq(activityVotes.groupId, group.id),
              eq(activityVotes.activityId, firstCard.activityId),
            ),
          );
        const p = activityVoteProgress(activeIds, votes);
        progress = { voted: p.voted, total: p.total };
      }
    }

    summaries.push({
      id: group.id,
      name: group.name,
      status: group.status,
      memberCount: visible.length,
      activeMemberCount: activeIds.length,
      dateKnown: settingsRow ? settingsToDTO(settingsRow)!.dateKnown : false,
      progress,
      matchCount: await matchCountFor(db, group.id),
      upcomingPlan: await activePlanDTO(db, group.id, userId, c.env.APP_URL),
      lastActivityAt: group.updatedAt,
    });
  }

  return c.json({ groups: summaries });
});

/* -------------------------------- read -------------------------------- */
app.get("/:id", async (c) => {
  const db = createDb(c.env);
  const { group, membership } = await requireGroupMember(db, c.req.param("id"), uid(c));
  // a guest who only looks is still around (unused guests are anonymised)
  if (c.get("isGuest") && (membership.lastActiveAt ?? 0) < Math.floor(Date.now() / 1000) - 3600) {
    await touchMember(db, group.id, uid(c), "guest");
  }
  // normally the cron does this; whoever looks first after the deadline does it too
  await closeDeadline(db, c.env, group.id);
  const fresh = (await db.query.groups.findFirst({ where: eq(groups.id, group.id) })) ?? group;
  return c.json({ group: await buildGroupDTO(db, fresh, uid(c), c.env.APP_URL) });
});

/* ------------------------- round and deadline ------------------------- */
const roundSchema = z.object({
  roundSize: z.number().refine((n) => (ROUND_SIZES as readonly number[]).includes(n)).optional(),
  deadline: z
    .object({ choice: z.enum(["tonight", "friday", "custom", "none"]), at: z.string().max(30).optional() })
    .optional(),
  majorityWins: z.boolean().optional(),
});

app.put("/:id/round", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  if (group.status !== "configuring" && group.status !== "swiping") throw conflict("Settings are locked once a plan is in progress.");
  const body = await parseBody(c, roundSchema);
  const now = Math.floor(Date.now() / 1000);
  const set: Partial<typeof groupSettings.$inferInsert> = {};
  if (body.roundSize !== undefined) set.roundSize = body.roundSize;
  if (body.majorityWins !== undefined) set.majorityWins = body.majorityWins ? 1 : 0;
  if (body.deadline) {
    if (body.deadline.choice === "none") set.deadlineAt = null;
    else {
      const at = resolveDeadline(body.deadline.choice, body.deadline.at, now);
      if (at == null) throw badRequest("Pick a deadline that is still to come, at most two months ahead.");
      set.deadlineAt = at;
    }
    set.finaleAt = null;
  }
  if (Object.keys(set).length) await db.update(groupSettings).set(set).where(eq(groupSettings.groupId, groupId));
  if (body.roundSize !== undefined && group.status === "swiping") {
    const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
    const limit = roundLimit(settings!)!;
    await trimPool(db, groupId, limit);
    await extendPool(db, groupId, { batchLimit: limit, rank: await contextForGroup(db, groupId, uid(c)) });
    await db.update(groupMembers).set({ doneAt: null }).where(eq(groupMembers.groupId, groupId));
    await markDone(db, groupId);
  }
  track(c, "round_set", {
    userId: uid(c),
    groupId,
    props: { roundSize: body.roundSize ?? 0, deadline: body.deadline?.choice ?? "", majority: !!body.majorityWins },
  });
  return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
});

/** Everyone who has already swiped the whole (new) round is finished. */
async function markDone(db: ReturnType<typeof createDb>, groupId: string) {
  const pool = await db.select({ n: sql<number>`count(*)` }).from(groupActivityPool).where(eq(groupActivityPool.groupId, groupId));
  const n = pool[0]?.n ?? 0;
  if (!n) return;
  await db.run(sql`update group_members set done_at = unixepoch() where group_id = ${groupId} and done_at is null
    and (select count(*) from activity_votes v join group_activity_pool p on p.group_id = v.group_id and p.activity_id = v.activity_id
         where v.group_id = group_members.group_id and v.user_id = group_members.user_id) >= ${n}`);
}

/* another round of cards */
app.post("/:id/round/more", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  if (group.status !== "swiping" && group.status !== "date_matching") throw conflict("This group isn't swiping right now.");
  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  if (!settings?.roundSize) throw badRequest("This group swipes without rounds.");
  if (settings.rounds >= 10) throw badRequest("That's enough rounds for one group.");
  const rounds = settings.rounds + 1;
  await db.update(groupSettings).set({ rounds }).where(eq(groupSettings.groupId, groupId));
  const added = await extendPool(db, groupId, { batchLimit: settings.roundSize, rank: await contextForGroup(db, groupId, uid(c)) });
  if (added.added === 0) throw badRequest("There are no more activities with these filters.");
  await db.update(groupMembers).set({ doneAt: null }).where(eq(groupMembers.groupId, groupId));
  return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
});

/* ------------------------- almost a match ----------------------------- */
/**
 * "Almost!": cards most (not all) want, at most 5. After the deadline without a match it is the final: the three closest.
 * Who said yes is only named once you voted on that card yourself; who said no is never named.
 */
app.get("/:id/near", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupMember(db, groupId, uid(c));
  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  const finale = settings?.finaleAt != null && group.status === "swiping";
  if (group.status === "configuring" || group.status === "archived") return c.json({ finale: false, cards: [] });
  const all = await cardTallies(db, groupId);
  const top = finale ? all.slice(0, 3) : all.filter(isNear).slice(0, NEAR_MAX);
  const mine = new Map(
    (await db.select({ a: activityVotes.activityId, v: activityVotes.value }).from(activityVotes).where(and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, uid(c))))).map((r) => [r.a, r.v]),
  );
  const people = await buildGroupDTO(db, group, uid(c), c.env.APP_URL);
  const name = new Map(people.members.map((m) => [m.id, m.displayName]));
  const cards = top.map((card) => {
    const myVote = mine.get(card.activityId) ?? null;
    return {
      activityId: card.activityId,
      title: card.title,
      yes: card.yes.length,
      total: card.total,
      names: myVote ? card.yes.map((id) => name.get(id) ?? "?") : null,
      myVote,
    };
  });
  return c.json({ finale, cards });
});

/* ------------------------------ settings ------------------------------ */
const settingsSchema = z.object({
  categories: z
    .array(z.enum(ACTIVITY_CATEGORIES.map((x) => x.id) as [string, ...string[]]))
    .max(ACTIVITY_CATEGORIES.length),
  allActivities: z.boolean(),
  locationLabel: z.string().trim().max(120).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  radiusKm: z.number().refine((n) => RADIUS_OPTIONS_KM.includes(n as never)),
  budgetBand: z.enum(BUDGET_BANDS.map((b) => b.id) as [string, ...string[]]),
  // optional so an app that was opened before this existed keeps working (it leaves the setting as it is)
  youngestAge: z
    .number()
    .int()
    .refine((n) => (YOUNGEST_AGE_OPTIONS as readonly number[]).includes(n), "Pick one of the ages offered.")
    .nullable()
    .optional(),
  dateMode: z.enum(DATE_MODES.map((d) => d.id) as [string, ...string[]]),
  dateSpecific: z.number().int().positive().nullable(),
  timeBand: z.enum(TIME_BANDS.map((t) => t.id) as [string, ...string[]]),
  timeSpecific: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  // who chooses distance and budget: false = the organiser for everyone, true = everyone for themselves
  ownWishes: z.boolean().optional(),
  // members see each other's choices on their profile
  openChoices: z.boolean().optional(),
});

app.put("/:id/settings", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  if (group.status !== "configuring" && group.status !== "swiping") {
    throw conflict("Settings are locked once a plan is in progress.");
  }
  const body = await parseBody(c, settingsSchema);
  if (!body.allActivities && body.categories.length === 0) {
    throw badRequest("Pick at least one category, or choose “All activities”.");
  }
  if (body.dateMode === "specific" && !body.dateSpecific) {
    throw badRequest("Choose a specific date.");
  }
  // Resolve the free-text place to a coordinate so the radius filter actually
  // applies. An explicit lat/lng from the client wins; otherwise geocode the
  // label offline (known Belgian towns + postcodes). Unresolved -> no radius.
  let lat = body.lat;
  let lng = body.lng;
  if ((lat == null || lng == null) && body.locationLabel) {
    const hit = resolvePlace(body.locationLabel);
    if (hit) {
      lat = hit.lat;
      lng = hit.lng;
    }
  }
  const now = Math.floor(Date.now() / 1000);
  const before = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId), columns: { ownWishes: true, openChoicesSince: true } });
  await db
    .update(groupSettings)
    .set({
      ownWishes: body.ownWishes === undefined ? undefined : body.ownWishes ? 1 : 0,
      // switching it on never opens what was chosen while it was off
      openChoicesSince: body.openChoices === undefined ? undefined : body.openChoices ? (before?.openChoicesSince ?? now) : null,
      categories: JSON.stringify(body.categories),
      allActivities: body.allActivities ? 1 : 0,
      locationLabel: body.locationLabel,
      lat: lat != null ? Math.round(lat * 1e6) : null,
      lng: lng != null ? Math.round(lng * 1e6) : null,
      radiusKm: body.radiusKm,
      budgetBand: body.budgetBand as never,
      youngestAge: body.youngestAge,
      dateMode: body.dateMode as never,
      dateSpecific: body.dateSpecific,
      timeBand: body.timeBand as never,
      timeSpecific: body.timeSpecific,
      updatedAt: now,
      // Atomic increment — marks the boundary undo/lastVoted use to tell this
      // filter session's votes from an earlier one (see activityVotes.filterGeneration).
      filterGeneration: sql`${groupSettings.filterGeneration} + 1`,
    })
    .where(eq(groupSettings.groupId, groupId));
  await db.update(groups).set({ updatedAt: now }).where(eq(groups.id, groupId));
  track(c, "group_config_saved", { userId: uid(c), groupId });
  if (body.ownWishes && !before?.ownWishes) {
    await systemMessage(db, groupId, "Everyone can now choose their own distance, start place and budget.");
  }
  if (body.openChoices && before?.openChoicesSince == null) {
    await systemMessage(db, groupId, "From now on the members of this group can see each other's choices.");
  }

  // Live filter change mid-swipe: swap the not-yet-voted tail of the shared
  // pool to the new filters. Every existing like / pass / match is kept — only
  // unswiped cards change.
  if (group.status === "swiping") {
    await rebuildPoolTail(db, groupId, uid(c));
  }

  return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
});

/* ------------------------------- start -------------------------------- */
app.post("/:id/start", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  if (group.status === "swiping") {
    return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
  }
  if (group.status !== "configuring") {
    throw conflict("This group has already moved past swiping.");
  }
  const settings = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, groupId),
  });
  if (!settings) throw badRequest("Configure the group first.");

  const deck = (
    await buildDeckBatch(db, settings, {
      groupId,
      limit: roundLimit(settings) ?? LIMITS.deckSize,
      rank: await contextForGroup(db, groupId, uid(c)),
    })
  ).ids;
  if (deck.length === 0) {
    throw badRequest(
      settings.ownWishes
        ? "Nothing fits everybody's distance and budget yet. Ask somebody to widen theirs, or widen yours."
        : "No activities match those filters. Widen the radius, budget or categories.",
    );
  }
  const now = Math.floor(Date.now() / 1000);
  const poolRows = deck.map((activityId, i) => ({
    groupId,
    activityId,
    sort: i,
    addedAt: now,
  }));
  for (const batch of chunk(poolRows, rowsPerInsert(4))) {
    await db.insert(groupActivityPool).values(batch);
  }
  await db
    .update(groups)
    .set({ status: "swiping", updatedAt: now })
    .where(eq(groups.id, groupId));
  await systemMessage(
    db,
    groupId,
    `Swiping has started: ${deck.length} activities in the deck. Everyone needs to like the same one for it to match.`,
  );
  await notifyGroup(db, groupId, uid(c), {
    kind: "swiping_started",
    title: `Swiping started in ${group.name}`,
    body: "Open VIBIN and start swiping.",
  });
  track(c, "swiping_started", {
    userId: uid(c),
    groupId,
    props: { deckSize: deck.length },
    dedupeKey: `swiping_started:${groupId}`,
  });

  const fresh = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  return c.json({ group: await buildGroupDTO(db, fresh!, uid(c), c.env.APP_URL) });
});

/* --------------------------- member management ----------------------- */
app.patch("/:id/members/:memberId", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const memberId = c.req.param("memberId");
  await requireGroupCreator(db, groupId, uid(c));
  const body = await parseBody(
    c,
    z.object({ status: z.enum(["active", "inactive", "removed"]) }),
  );
  if (memberId === uid(c)) throw badRequest("You can't change your own status.");

  const target = await db.query.groupMembers.findFirst({
    where: and(
      eq(groupMembers.groupId, groupId),
      eq(groupMembers.userId, memberId),
    ),
  });
  if (!target) throw notFound("That person isn't in this group.");

  await db
    .update(groupMembers)
    .set({ status: body.status, ...(body.status === "removed" ? NO_WISHES : {}) })
    .where(
      and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, memberId)),
    );
  if (body.status === "removed") {
    await clearGroupNotifications(db, memberId, groupId);
    track(c, "member_removed", { userId: uid(c), groupId });
  }
  await db
    .update(groups)
    .set({ updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(groups.id, groupId));
  // who counts just changed: cards everybody left agrees on match now
  await recomputeMatches(db, c.env, groupId, uid(c));

  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  return c.json({ group: await buildGroupDTO(db, group!, uid(c), c.env.APP_URL) });
});

/* --------------------------- "we are with N" ------------------------- */
app.put("/:id/expected", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  await requireGroupCreator(db, groupId, uid(c));
  const { expected } = await parseBody(c, z.object({ expected: z.number().int().min(2).max(LIMITS.maxActiveMembers).nullable() }));
  await db.update(groupSettings).set({ expectedMembers: expected }).where(eq(groupSettings.groupId, groupId));
  await recomputeMatches(db, c.env, groupId, uid(c));
  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  return c.json({ group: await buildGroupDTO(db, group!, uid(c), c.env.APP_URL) });
});

/* -------------------- withdraw the invite link ------------------------ */
/** The old link and code stop working at once; a new one takes their place. */
app.post("/:id/invite/renew", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group } = await requireGroupCreator(db, groupId, uid(c));
  await rateLimit(c.env, "invite-renew", uid(c), 20, 3600);
  const now = Math.floor(Date.now() / 1000);
  await db.batch([
    db.update(groupInvites).set({ revokedAt: now }).where(and(eq(groupInvites.groupId, groupId), isNull(groupInvites.revokedAt))),
    db.insert(groupInvites).values({ id: newId(), groupId, code: newInviteCode(), createdBy: uid(c), createdAt: now }),
  ]);
  track(c, "invite_revoked", { userId: uid(c), groupId });
  return c.json({ group: await buildGroupDTO(db, group, uid(c), c.env.APP_URL) });
});

/* ------------------------------- leave -------------------------------- */
app.post("/:id/leave", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { group, isCreator } = await requireGroupMember(db, groupId, uid(c));
  if (isCreator) {
    throw badRequest(
      "Transfer the group or archive it before leaving, because you're the creator.",
    );
  }
  await db
    .update(groupMembers)
    .set({ status: "left", ...NO_WISHES })
    .where(
      and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, uid(c))),
    );
  await clearGroupNotifications(db, uid(c), groupId);
  await systemMessage(db, groupId, `Someone left the group.`);
  await recomputeMatches(db, c.env, groupId, uid(c));
  return c.json({ ok: true });
});

/* ------------------------------ archive ------------------------------- */
app.delete("/:id", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  await requireGroupCreator(db, groupId, uid(c));
  await db
    .update(groups)
    .set({ status: "archived", updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(groups.id, groupId));
  return c.json({ ok: true });
});

export default app;
