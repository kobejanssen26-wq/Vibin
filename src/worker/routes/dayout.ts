/**
 * "Make a day of it": places near the plan that go well with it (something to eat, something different), which members can
 * add to the plan and take off again. The suggestions keep the group's budget and age rules.
 */
import { Hono, type Context } from "hono";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Env, Vars } from "../env";
import { createDb, type DB } from "../db/client";
import { activities, groupSettings, plans, profiles } from "../db/schema";
import { planAddons } from "../db/schema-rewards";
import { boundingBoxE6, limitsFor, safetyWhere } from "../engine/deck";
import { requireActiveMember, requireGroupMember, type GroupAccess } from "../lib/access";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { companionCategories, DAYOUT_MAX, DAYOUT_RADII_KM, suggestNearby } from "../lib/dayout";
import { haversineKm } from "../lib/geo";
import { isOpenAt, parseDisplayHours } from "../lib/opening-hours";
import { toActivityDTO } from "../lib/dto";
import { userVisible } from "../lib/visibility";
import { systemMessage } from "../lib/notify";
import { rateLimit } from "../lib/ratelimit";
import { track } from "../lib/analytics";
import type { Activity } from "../db/schema";
import type { DayOutDTO, DayOutItemDTO } from "@shared/types";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
const uid = (c: { get: (k: "userId") => string | undefined }) => c.get("userId")!;
const WIDEST_KM = DAYOUT_RADII_KM[DAYOUT_RADII_KM.length - 1]!;

type Plan = typeof plans.$inferSelect;

async function planAndAccess(c: Context<Ctx>, db: DB, write: boolean): Promise<{ plan: Plan; main: Activity; access: GroupAccess }> {
  const plan = await db.query.plans.findFirst({ where: eq(plans.id, c.req.param("planId")!) });
  if (!plan) throw notFound("Plan not found.");
  const access = write ? await requireActiveMember(db, plan.groupId, uid(c)) : await requireGroupMember(db, plan.groupId, uid(c));
  const main = (await db.query.activities.findFirst({ where: eq(activities.id, plan.activityId) }))!;
  return { plan, main, access };
}

/** Places of the given kinds within reach of the plan, that this group may be shown, with their distance to it. */
async function nearby(db: DB, groupId: string, main: Activity, onlyId?: string): Promise<(Activity & { km: number })[]> {
  if (main.lat == null || main.lng == null) return [];
  const settings = (await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, groupId) }))!;
  const { bands } = await limitsFor(db, settings);
  const { dLatE6, dLngE6 } = boundingBoxE6(main.lat, WIDEST_KM);
  const rows = await db
    .select()
    .from(activities)
    .where(
      and(
        ...safetyWhere(settings, bands),
        inArray(activities.categoryId, companionCategories(main.categoryId)),
        ne(activities.id, main.id),
        sql`${activities.lat} between ${main.lat - dLatE6} and ${main.lat + dLatE6}`,
        sql`${activities.lng} between ${main.lng - dLngE6} and ${main.lng + dLngE6}`,
        ...(onlyId ? [eq(activities.id, onlyId)] : []),
      ),
    )
    .limit(400);
  return rows
    .map((a) => ({ ...a, km: Math.round(haversineKm(main.lat! / 1e6, main.lng! / 1e6, a.lat! / 1e6, a.lng! / 1e6) * 10) / 10 }))
    .filter((a) => a.km <= WIDEST_KM);
}

/** Clearly closed at the start and two hours later: not worth suggesting. Without hours, or without a time, we don't know. */
function closedThen(a: Activity, startsAt: number | null): boolean {
  if (!startsAt || !a.openingHours) return false;
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(startsAt * 1000));
  if (time === "00:00") return false; // "that day", no hour
  try {
    const hours = parseDisplayHours(JSON.parse(a.openingHours));
    return isOpenAt(hours, startsAt) === false && isOpenAt(hours, startsAt + 2 * 3600) === false;
  } catch {
    return false;
  }
}

async function dayOut(db: DB, plan: Plan, main: Activity, access: GroupAccess, viewerId: string): Promise<DayOutDTO> {
  const rows = await db
    .select({ addedBy: planAddons.addedBy, activity: activities })
    .from(planAddons)
    .innerJoin(activities, eq(activities.id, planAddons.activityId))
    .where(and(eq(planAddons.planId, plan.id), userVisible()))
    .orderBy(planAddons.createdAt);
  const names = new Map<string, string>();
  if (rows.length) {
    const found = await db.select({ userId: profiles.userId, name: profiles.displayName }).from(profiles).where(inArray(profiles.userId, rows.map((r) => r.addedBy)));
    for (const f of found) names.set(f.userId, f.name);
  }
  const distance = (a: Activity) => (main.lat == null || main.lng == null || a.lat == null || a.lng == null ? 0 : Math.round(haversineKm(main.lat / 1e6, main.lng / 1e6, a.lat / 1e6, a.lng / 1e6) * 10) / 10);
  const added: DayOutItemDTO[] = rows.map((r) => ({
    activity: toActivityDTO(r.activity),
    km: distance(r.activity),
    addedBy: names.get(r.addedBy) ?? null,
    canRemove: access.isCreator || r.addedBy === viewerId,
  }));

  let suggestions: DayOutItemDTO[] = [];
  if (added.length < DAYOUT_MAX) {
    const taken = new Set(rows.map((r) => r.activity.id));
    const kinds = new Set(rows.map((r) => r.activity.categoryId));
    const candidates = (await nearby(db, plan.groupId, main)).filter((a) => !taken.has(a.id) && !kinds.has(a.categoryId) && !closedThen(a, plan.startsAt));
    suggestions = suggestNearby(candidates, main.categoryId)
      .slice(0, DAYOUT_MAX - added.length)
      .map((a) => ({ activity: toActivityDTO(a), km: a.km, addedBy: null, canRemove: false }));
  }
  return { added, suggestions };
}

app.get("/plans/:planId/dayout", async (c) => {
  const db = createDb(c.env);
  const { plan, main, access } = await planAndAccess(c, db, false);
  return c.json({ dayOut: await dayOut(db, plan, main, access, uid(c)) });
});

app.put("/plans/:planId/dayout/:activityId", async (c) => {
  const db = createDb(c.env);
  const { plan, main, access } = await planAndAccess(c, db, true);
  await rateLimit(c.env, "dayout", uid(c), 60, 10 * 60);
  const activityId = c.req.param("activityId");
  // only what could have been suggested: near the plan and within the group's rules
  const [activity] = await nearby(db, plan.groupId, main, activityId);
  if (!activity) throw badRequest("That place can't be added to this plan.");
  const current = await db.select({ id: planAddons.activityId }).from(planAddons).where(eq(planAddons.planId, plan.id));
  if (!current.some((a) => a.id === activityId)) {
    if (current.length >= DAYOUT_MAX) throw badRequest("Three extras is plenty for one day. Remove one first.");
    await db.insert(planAddons).values({ planId: plan.id, activityId, addedBy: uid(c) }).onConflictDoNothing();
    const me = await db.query.profiles.findFirst({ where: eq(profiles.userId, uid(c)), columns: { displayName: true } });
    await systemMessage(db, plan.groupId, `${me?.displayName ?? "Someone"} added ${activity.title} to the plan.`);
    track(c, "dayout_added", { groupId: plan.groupId, activityId });
  }
  return c.json({ dayOut: await dayOut(db, plan, main, access, uid(c)) });
});

app.delete("/plans/:planId/dayout/:activityId", async (c) => {
  const db = createDb(c.env);
  const { plan, main, access } = await planAndAccess(c, db, true);
  const where = and(eq(planAddons.planId, plan.id), eq(planAddons.activityId, c.req.param("activityId")));
  const [row] = await db.select().from(planAddons).where(where).limit(1);
  if (row) {
    if (!access.isCreator && row.addedBy !== uid(c)) throw forbidden("Only who added it, or the organiser, can remove it.");
    await db.delete(planAddons).where(where);
  }
  return c.json({ dayOut: await dayOut(db, plan, main, access, uid(c)) });
});

export default app;
