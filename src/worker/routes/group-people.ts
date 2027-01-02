/**
 * The people of a group: everyone's own wishes (when the organiser lets everyone choose), how far things are for each of them,
 * and each member's profile.
 */
import { Hono } from "hono";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { activities, activityVotes, groupActivityPool, groupMembers, groupSettings, groups, matches, profiles, users } from "../db/schema";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, notFound } from "../lib/errors";
import { requireGroupMember } from "../lib/access";
import { rateLimit } from "../lib/ratelimit";
import { track } from "../lib/analytics";
import { resolvePlace } from "../lib/be-places";
import { buildGroupDTO } from "../lib/group-view";
import { distancesTo, loadWishes, NO_WISHES, wishDTO } from "../lib/wishes";
import { swipeCount } from "../lib/members";
import { toPublicUser } from "../lib/dto";
import { userVisible } from "../lib/visibility";
import type { MemberProfileDTO } from "@shared/types";
import { anythingFits } from "../engine/deck";
import { recomputeMatches } from "../lib/engine-run";
import { rebuildPoolTail } from "./votes";
import { BUDGET_BANDS, RADIUS_OPTIONS_KM } from "@shared/constants";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

const wishSchema = z.object({
  /** back to "same as the organiser" */
  reset: z.boolean().optional(),
  /** null or "" = the organiser's start place */
  locationLabel: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().refine((n) => RADIUS_OPTIONS_KM.includes(n as never)).nullable().optional(),
  budgetBand: z.enum(BUDGET_BANDS.map((b) => b.id) as [string, ...string[]]).nullable().optional(),
});

/* ------------------------------ my wishes ------------------------------ */
app.put("/:id/wishes", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  await rateLimit(c.env, "wishes", uid(c), 40, 600);
  const { group, isCreator } = await requireGroupMember(db, groupId, uid(c));
  if (group.status === "planned" || group.status === "archived") throw conflict("Settings are locked once a plan is in progress.");
  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  if (!settings?.ownWishes) throw badRequest("The organiser chooses distance and budget for everyone in this group.");
  if (isCreator) throw badRequest("As organiser you change your wishes in the group setup.");
  const body = await parseBody(c, wishSchema);

  const set: Partial<typeof groupMembers.$inferInsert> = body.reset ? { ...NO_WISHES } : {};
  if (!body.reset) {
    if (body.locationLabel !== undefined) {
      if (!body.locationLabel) Object.assign(set, { wishLat: null, wishLng: null, wishPlace: null });
      else {
        const hit = resolvePlace(body.locationLabel);
        if (!hit) throw badRequest("That place isn't known. Try a town or a postcode.");
        Object.assign(set, { wishLat: Math.round(hit.lat * 1e6), wishLng: Math.round(hit.lng * 1e6), wishPlace: body.locationLabel });
      }
    }
    if (body.radiusKm !== undefined) set.wishRadiusKm = body.radiusKm;
    if (body.budgetBand !== undefined) set.wishBudget = body.budgetBand as never;
  }
  if (Object.keys(set).length === 0) throw badRequest("Nothing to change.");
  await db.update(groupMembers).set(set).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, uid(c))));
  // like a change of filters: "back" can't reach into the stack from before
  await db.update(groupSettings).set({ filterGeneration: sql`${groupSettings.filterGeneration} + 1` }).where(eq(groupSettings.groupId, groupId));
  await db.update(groups).set({ updatedAt: Math.floor(Date.now() / 1000) }).where(eq(groups.id, groupId));
  track(c, "wishes_set", { userId: uid(c), groupId, props: { reset: !!body.reset } });

  if (group.status === "swiping" || group.status === "date_matching") {
    await rebuildPoolTail(db, groupId, uid(c));
    await recomputeMatches(db, c.env, groupId, uid(c));
  }

  const now = (await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) }))!;
  const fits = await anythingFits(db, now);
  let blocker: { name: string; you: boolean } | null = null;
  if (!fits) {
    // which single person's wishes, left out, would make something fit?
    const wishes = await loadWishes(db, now);
    const limiting: typeof wishes = [];
    for (const w of wishes) {
      if (await anythingFits(db, now, wishes.filter((x) => x !== w))) limiting.push(w);
    }
    if (limiting.length === 1) blocker = { name: limiting[0]!.name, you: limiting[0]!.userId === uid(c) };
  }
  const fresh = (await db.query.groups.findFirst({ where: eq(groups.id, groupId) }))!;
  return c.json({ fits, blocker, group: await buildGroupDTO(db, fresh, uid(c), c.env.APP_URL) });
});

/* --------------------------- fair distances ---------------------------- */
/** How far one of the group's activities is for each member, when everyone chooses their own start place. */
app.get("/:id/distances/:activityId", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const activityId = c.req.param("activityId");
  await requireGroupMember(db, groupId, uid(c));
  const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) });
  if (!settings?.ownWishes) return c.json({ distances: [] });
  // only for something this group has actually looked at
  const known =
    (await db.query.groupActivityPool.findFirst({ where: and(eq(groupActivityPool.groupId, groupId), eq(groupActivityPool.activityId, activityId)) })) ??
    (await db.query.matches.findFirst({ where: and(eq(matches.groupId, groupId), eq(matches.activityId, activityId)) })) ??
    (await db.query.activityVotes.findFirst({ where: and(eq(activityVotes.groupId, groupId), eq(activityVotes.activityId, activityId)) }));
  if (!known) throw notFound();
  const activity = await db.query.activities.findFirst({ where: eq(activities.id, activityId), columns: { lat: true, lng: true } });
  if (!activity) throw notFound();
  return c.json({ distances: distancesTo(await loadWishes(db, settings), activity, uid(c)) });
});

/* ------------------------------ a profile ------------------------------ */
/**
 * What the group may know about a member: since when they are in, what they want, how many cards they judged and, with open
 * choices on, their yes and no for the cards the viewer judged too.
 */
app.get("/:id/members/:userId", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const userId = c.req.param("userId");
  await requireGroupMember(db, groupId, uid(c));
  const [row] = await db
    .select({ m: groupMembers, displayName: profiles.displayName, avatarKey: profiles.avatarKey, isGuest: users.isGuest })
    .from(groupMembers)
    .innerJoin(profiles, eq(profiles.userId, groupMembers.userId))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  if (!row || row.m.status === "removed" || row.m.status === "left") throw notFound("That person isn't in this group.");
  const settings = (await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) }))!;

  const isYou = userId === uid(c);
  const since = settings.openChoicesSince;
  const open = isYou || since != null;
  let choices: MemberProfileDTO["choices"] = [];
  let liked = 0;
  let passed = 0;
  let hidden = 0;
  let olderPrivate = false;
  if (open) {
    const all = await db
      .select({ activityId: activityVotes.activityId, value: activityVotes.value, at: activityVotes.updatedAt, title: activities.title, category: activities.categoryId })
      .from(activityVotes)
      .innerJoin(activities, eq(activities.id, activityVotes.activityId))
      .where(and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, userId), userVisible()))
      .orderBy(desc(activityVotes.updatedAt));
    // what was chosen while choices were private stays private
    const theirs = all.filter((v) => isYou || v.at >= since!);
    olderPrivate = theirs.length < all.length;
    // someone else's choice only shows for a card you judged yourself, so it can't steer your own vote
    const judged = isYou
      ? null
      : new Set((await db.select({ a: activityVotes.activityId }).from(activityVotes).where(and(eq(activityVotes.groupId, groupId), eq(activityVotes.userId, uid(c))))).map((r) => r.a));
    const shown = judged ? theirs.filter((v) => judged.has(v.activityId)) : theirs;
    hidden = theirs.length - shown.length;
    // counted over what you see, so a total can't give away a vote before you made yours
    liked = shown.filter((v) => v.value !== "nope").length;
    passed = shown.length - liked;
    const matched = new Set((await db.select({ a: matches.activityId }).from(matches).where(eq(matches.groupId, groupId))).map((m) => m.a));
    choices = shown.map((v) => ({ activityId: v.activityId, title: v.title, category: v.category as never, value: v.value, matched: matched.has(v.activityId) }));
  }

  const who = toPublicUser({ userId, displayName: row.displayName, avatarKey: row.avatarKey });
  const profile: MemberProfileDTO = {
    id: userId,
    displayName: who.displayName,
    avatarUrl: who.avatarUrl,
    role: row.m.role,
    isGuest: row.isGuest === 1,
    isYou,
    joinedAt: row.m.joinedAt,
    swiped: await swipeCount(db, groupId, userId),
    wishes: settings.ownWishes ? wishDTO(settings, row.m) : null,
    groupWishes: { locationLabel: settings.locationLabel, radiusKm: settings.radiusKm, budgetBand: settings.budgetBand },
    open,
    liked,
    passed,
    choices,
    hidden,
    olderPrivate,
  };
  return c.json({ profile });
});

export default app;
