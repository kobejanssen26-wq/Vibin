/**
 * Everything on the plan page beyond the plan itself: the deal of the place, "we went", who books and drives, and the weather
 * with indoor places when rain is expected. All of it is for members of the plan's group only.
 */
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  MAX_DRIVER_SEATS,
  VISIT_CONFIRMATIONS,
  VISIT_WINDOW_DAYS,
  type PlanDealDTO,
  type PlanExtrasDTO,
  type PlanRolesDTO,
  type PlanVisitDTO,
  type PlanWeatherDTO,
  type RainAlternative,
  type WeatherDTO,
} from "@shared/rewards";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { activities, activityVotes, groupMembers, groupSettings } from "../db/schema";
import { indoorNearby } from "../engine/deck";
import { requireActiveMember, requireGroupMember } from "../lib/access";
import { track } from "../lib/analytics";
import { activeMemberCount, codeDTO, COUNTING, countsSql, createDealCode, liveSql, type RedemptionRow } from "../lib/codes";
import { toActivityDTO } from "../lib/dto";
import { conflict, notFound } from "../lib/errors";
import { notifyGroup, systemMessage } from "../lib/notify";
import { awardPoints } from "../lib/points";
import { rateLimit } from "../lib/ratelimit";
import { parseBody } from "../lib/validate";
import { userVisible } from "../lib/visibility";
import { forecastAt, summarise } from "../lib/weather";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;
const nowSec = () => Math.floor(Date.now() / 1000);

interface PlanRow {
  id: string;
  group_id: string;
  activity_id: string;
  starts_at: number | null;
  title: string;
  lat: number | null;
  lng: number | null;
  category_id: string;
  indoor_outdoor: "indoor" | "outdoor" | "both" | null;
  duration_min: number | null;
}

/** The plan, for a member of its group (`write` = an active member only). */
async function planFor(c: Context<Ctx>, planId: string, write = false): Promise<PlanRow> {
  const plan = await c.env.DB.prepare(
    `SELECT p.id, p.group_id, p.activity_id, p.starts_at, a.title, a.lat, a.lng, a.category_id, a.indoor_outdoor, a.duration_min
       FROM plans p JOIN activities a ON a.id = p.activity_id WHERE p.id = ?1`,
  )
    .bind(planId)
    .first<PlanRow>();
  if (!plan) throw notFound("Plan not found.");
  const db = createDb(c.env);
  if (write) await requireActiveMember(db, plan.group_id, uid(c));
  else await requireGroupMember(db, plan.group_id, uid(c));
  return plan;
}

/** Unknown counts as indoor, except for nature. */
const isOutdoor = (p: PlanRow) => p.indoor_outdoor === "outdoor" || (p.indoor_outdoor === null && p.category_id === "nature");

/* -------------------------------------------------------------------------- */
/*  Deals                                                                     */
/* -------------------------------------------------------------------------- */

interface DealRow {
  id: string;
  activity_id: string;
  title: string;
  conditions: string;
  min_people: number;
  max_redemptions: number | null;
  ends_at: number | null;
  sponsored: number;
  company_name: string;
}

async function planDeals(env: Env, plan: PlanRow): Promise<PlanDealDTO[]> {
  const now = nowSec();
  const rows = (
    await env.DB.prepare(
      `SELECT d.id, d.activity_id, d.title, d.conditions, d.min_people, d.max_redemptions, d.ends_at, d.sponsored, c.name AS company_name
         FROM deals d JOIN partner_companies c ON c.id = d.company_id
        WHERE d.activity_id = ?1
          AND (${liveSql("d", "?2")} OR EXISTS (SELECT 1 FROM redemptions r WHERE r.deal_id = d.id AND r.plan_id = ?3 AND r.status = 'confirmed'))
        ORDER BY d.created_at LIMIT 5`,
    )
      .bind(plan.activity_id, now, plan.id)
      .all<DealRow>()
  ).results;
  if (!rows.length) return [];
  const size = await activeMemberCount(env, plan.group_id);
  const out: PlanDealDTO[] = [];
  for (const d of rows) {
    const code = await env.DB.prepare(
      `SELECT r.*, c.name AS company_name FROM redemptions r LEFT JOIN partner_companies c ON c.id = r.company_id
        WHERE r.deal_id = ?1 AND r.plan_id = ?2 AND ${countsSql("?3", "r.")} ORDER BY r.created_at DESC LIMIT 1`,
    )
      .bind(d.id, plan.id, now)
      .first<RedemptionRow>();
    const used = code?.status === "confirmed" ? code.confirmed_at : null;
    let soldOut = false;
    if (!code && d.max_redemptions != null) {
      const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM redemptions WHERE deal_id = ?1 AND ${countsSql("?2")}`).bind(d.id, now).first<{ n: number }>())?.n ?? 0;
      soldOut = n >= d.max_redemptions;
    }
    out.push({
      id: d.id,
      activityId: d.activity_id,
      title: d.title,
      conditions: d.conditions,
      minPeople: d.min_people,
      companyName: d.company_name,
      sponsored: !!d.sponsored,
      endsAt: d.ends_at,
      groupSize: size,
      missing: Math.max(0, d.min_people - size),
      soldOut,
      usedAt: used,
      code: code && code.status === "open" ? codeDTO(code, now) : null,
    });
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Who does what                                                             */
/* -------------------------------------------------------------------------- */

/** Drops the entries of people who left the group (and the riders of a driver who is gone). */
async function prune(env: Env, plan: PlanRow): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM plan_roles WHERE plan_id = ?1 AND user_id NOT IN
         (SELECT user_id FROM group_members WHERE group_id = ?2 AND status IN ('active','inactive'))`,
    ).bind(plan.id, plan.group_id),
    env.DB.prepare(
      `DELETE FROM plan_roles WHERE plan_id = ?1 AND role = 'ride' AND driver_id NOT IN
         (SELECT user_id FROM plan_roles WHERE plan_id = ?1 AND role = 'drive')`,
    ).bind(plan.id),
  ]);
}

async function planRoles(env: Env, plan: PlanRow): Promise<PlanRolesDTO> {
  const rows = (
    await env.DB.prepare(
      `SELECT r.user_id, r.role, r.seats, r.driver_id, r.done_at, COALESCE(p.display_name, '?') AS name
         FROM plan_roles r
         JOIN group_members m ON m.group_id = ?2 AND m.user_id = r.user_id AND m.status IN ('active','inactive')
         LEFT JOIN profiles p ON p.user_id = r.user_id
        WHERE r.plan_id = ?1 ORDER BY r.created_at, r.user_id`,
    )
      .bind(plan.id, plan.group_id)
      .all<{ user_id: string; role: "book" | "drive" | "ride"; seats: number | null; driver_id: string | null; done_at: number | null; name: string }>()
  ).results;
  const booker = rows.find((r) => r.role === "book");
  return {
    booker: booker ? { userId: booker.user_id, name: booker.name, booked: booker.done_at != null } : null,
    drivers: rows
      .filter((r) => r.role === "drive")
      .map((d) => ({
        userId: d.user_id,
        name: d.name,
        seats: d.seats ?? 0,
        riders: rows.filter((r) => r.role === "ride" && r.driver_id === d.user_id).map((r) => ({ userId: r.user_id, name: r.name })),
      })),
  };
}

/* -------------------------------------------------------------------------- */
/*  "We went"                                                                 */
/* -------------------------------------------------------------------------- */

const visitOpen = (startsAt: number | null, now = nowSec()) => startsAt != null && now >= startsAt && now <= startsAt + VISIT_WINDOW_DAYS * 86400;

async function visitState(env: Env, plan: PlanRow, userId: string): Promise<PlanVisitDTO> {
  const rows = (
    await env.DB.prepare(
      `SELECT v.user_id FROM plan_visits v
         JOIN group_members m ON m.group_id = ?2 AND m.user_id = v.user_id AND m.status IN ('active','inactive')
        WHERE v.plan_id = ?1`,
    )
      .bind(plan.id, plan.group_id)
      .all<{ user_id: string }>()
  ).results;
  return {
    open: visitOpen(plan.starts_at),
    confirmedByMe: rows.some((r) => r.user_id === userId),
    count: rows.length,
    needed: VISIT_CONFIRMATIONS,
  };
}

app.get("/plans/:planId/extras", async (c) => {
  const plan = await planFor(c, c.req.param("planId"));
  const env = c.env;
  const [deals, roles, visit, invite] = await Promise.all([
    planDeals(env, plan),
    planRoles(env, plan),
    visitState(env, plan, uid(c)),
    // a guest can't invite others (the same rule as on the group page)
    c.get("isGuest") ? null : env.DB.prepare("SELECT code FROM group_invites WHERE group_id = ?1 AND revoked_at IS NULL LIMIT 1").bind(plan.group_id).first<{ code: string }>(),
  ]);
  for (const d of deals) track(c, "deal_viewed", { userId: uid(c), groupId: plan.group_id, activityId: plan.activity_id, props: { dealId: d.id }, dedupeKey: `deal_view:${d.id}:${uid(c)}:${plan.id}` });
  const body: PlanExtrasDTO = { me: uid(c), inviteCode: invite?.code ?? null, deals, roles, visit };
  return c.json(body);
});

/** "Show our deal": makes (or returns) the group's one code for this deal and plan. */
app.post("/plans/:planId/deals/:dealId/code", async (c) => {
  await rateLimit(c.env, "deal-code", uid(c), 20, 3600);
  const plan = await planFor(c, c.req.param("planId"), true);
  const row = await createDealCode(c.env, {
    planId: plan.id,
    dealId: c.req.param("dealId"),
    userId: uid(c),
    channel: c.req.header("x-vibin-client") === "mobile" ? "app" : "web",
  });
  track(c, "deal_code_created", { userId: uid(c), groupId: plan.group_id, activityId: plan.activity_id, props: { dealId: row.deal_id ?? "" }, dedupeKey: `deal_code:${row.id}` });
  return c.json({ code: codeDTO(row) });
});

app.post("/plans/:planId/visit", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  if (!visitOpen(plan.starts_at)) throw conflict("You can confirm a visit from the start of the plan, for two weeks.");
  await c.env.DB.prepare("INSERT OR IGNORE INTO plan_visits (plan_id, user_id) VALUES (?1, ?2)").bind(plan.id, uid(c)).run();
  const state = await visitState(c.env, plan, uid(c));
  let earned = 0;
  if (state.count >= state.needed) {
    const who = (await c.env.DB.prepare("SELECT user_id FROM plan_visits WHERE plan_id = ?1").bind(plan.id).all<{ user_id: string }>()).results;
    for (const v of who) {
      const got = await awardPoints(c.env, v.user_id, "visit", plan.id);
      if (v.user_id === uid(c)) earned = got;
    }
    track(c, "visit_confirmed", { userId: uid(c), groupId: plan.group_id, activityId: plan.activity_id, dedupeKey: `visit:${plan.id}` });
  }
  return c.json({ visit: state, earned });
});

/* ------------------------------ who does what ----------------------------- */

const rolesResponse = async (c: Context<Ctx>, plan: PlanRow) => c.json({ roles: await planRoles(c.env, plan) });

app.put("/plans/:planId/roles/book", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  await prune(c.env, plan);
  const res = await c.env.DB.prepare(
    `INSERT INTO plan_roles (plan_id, user_id, role)
     SELECT ?1, ?2, 'book' WHERE NOT EXISTS (SELECT 1 FROM plan_roles WHERE plan_id = ?1 AND role = 'book')`,
  )
    .bind(plan.id, uid(c))
    .run();
  if (res.meta.changes === 0) {
    const mine = await c.env.DB.prepare("SELECT 1 AS x FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = 'book'").bind(plan.id, uid(c)).first();
    if (!mine) throw conflict("Somebody else is already booking.");
  }
  return rolesResponse(c, plan);
});

app.put("/plans/:planId/booked", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  const body = await parseBody(c, z.object({ booked: z.boolean() }));
  const res = await c.env.DB.prepare("UPDATE plan_roles SET done_at = ?3 WHERE plan_id = ?1 AND user_id = ?2 AND role = 'book'")
    .bind(plan.id, uid(c), body.booked ? nowSec() : null)
    .run();
  if (res.meta.changes === 0) throw conflict("Only the person who is booking can tick this.");
  if (body.booked) track(c, "plan_booked", { userId: uid(c), groupId: plan.group_id, activityId: plan.activity_id, dedupeKey: `booked:${plan.id}` });
  return rolesResponse(c, plan);
});

app.put("/plans/:planId/roles/drive", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  const body = await parseBody(c, z.object({ seats: z.number().int().min(1).max(MAX_DRIVER_SEATS) }));
  await prune(c.env, plan);
  const riders = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM plan_roles WHERE plan_id = ?1 AND role = 'ride' AND driver_id = ?2").bind(plan.id, uid(c)).first<{ n: number }>())?.n ?? 0;
  if (riders > body.seats) throw conflict("More people are already riding with you.");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = 'ride'").bind(plan.id, uid(c)),
    c.env.DB.prepare(
      `INSERT INTO plan_roles (plan_id, user_id, role, seats) VALUES (?1, ?2, 'drive', ?3)
       ON CONFLICT (plan_id, user_id, role) DO UPDATE SET seats = excluded.seats`,
    ).bind(plan.id, uid(c), body.seats),
  ]);
  return rolesResponse(c, plan);
});

app.put("/plans/:planId/roles/ride", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  const body = await parseBody(c, z.object({ driverId: z.string().min(1).max(40) }));
  await prune(c.env, plan);
  const driver = await c.env.DB.prepare(
    `SELECT seats, (SELECT COUNT(*) FROM plan_roles WHERE plan_id = ?1 AND role = 'ride' AND driver_id = ?2 AND user_id <> ?3) AS taken
       FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = 'drive'`,
  )
    .bind(plan.id, body.driverId, uid(c))
    .first<{ seats: number; taken: number }>();
  if (!driver || body.driverId === uid(c)) throw conflict("That person isn't driving.");
  if (driver.taken >= driver.seats) throw conflict("That car is full.");
  const drives = await c.env.DB.prepare("SELECT 1 AS x FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = 'drive'").bind(plan.id, uid(c)).first();
  if (drives) throw conflict("You're driving yourself. Stop driving first.");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = 'ride'").bind(plan.id, uid(c)),
    c.env.DB.prepare(
      `INSERT INTO plan_roles (plan_id, user_id, role, driver_id)
       SELECT ?1, ?2, 'ride', ?3
        WHERE (SELECT COUNT(*) FROM plan_roles WHERE plan_id = ?1 AND role = 'ride' AND driver_id = ?3)
            < (SELECT seats FROM plan_roles WHERE plan_id = ?1 AND user_id = ?3 AND role = 'drive')`,
    ).bind(plan.id, uid(c), body.driverId),
  ]);
  return rolesResponse(c, plan);
});

app.delete("/plans/:planId/roles/:role", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  const role = z.enum(["book", "drive", "ride"]).parse(c.req.param("role"));
  await c.env.DB.prepare("DELETE FROM plan_roles WHERE plan_id = ?1 AND user_id = ?2 AND role = ?3").bind(plan.id, uid(c), role).run();
  await prune(c.env, plan); // a stopped driver takes the riders' choice with them
  return rolesResponse(c, plan);
});

/* -------------------------------------------------------------------------- */
/*  Weather and the rainy-day swap                                            */
/* -------------------------------------------------------------------------- */

/** Indoor places to move to: first what the group liked while swiping, then what is close by and fits the group's limits. */
async function rainAlternatives(env: Env, plan: PlanRow): Promise<Omit<RainAlternative, "votes">[]> {
  const db = createDb(env);
  const liked = await db
    .select({ id: activityVotes.activityId, likes: sql<number>`count(distinct ${activityVotes.userId})` })
    .from(activityVotes)
    .innerJoin(activities, eq(activities.id, activityVotes.activityId))
    .innerJoin(groupMembers, and(eq(groupMembers.groupId, activityVotes.groupId), eq(groupMembers.userId, activityVotes.userId), eq(groupMembers.status, "active")))
    .where(
      and(
        eq(activityVotes.groupId, plan.group_id),
        inArray(activityVotes.value, ["like", "superlike"]),
        ne(activityVotes.activityId, plan.activity_id),
        eq(activities.indoorOutdoor, "indoor"),
        userVisible(),
      ),
    )
    .groupBy(activityVotes.activityId)
    .orderBy(desc(sql`count(distinct ${activityVotes.userId})`), activityVotes.activityId)
    .limit(3);
  const likes = new Map(liked.map((l) => [l.id, Number(l.likes)]));
  const ids = liked.map((l) => l.id);
  if (ids.length < 3 && plan.lat != null && plan.lng != null) {
    const settings = await db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, plan.group_id) });
    if (settings) {
      const near = await indoorNearby(db, settings, plan.lat, plan.lng, [plan.activity_id, ...ids]);
      ids.push(...near.slice(0, 3 - ids.length));
    }
  }
  if (!ids.length) return [];
  const rows = await db.select().from(activities).where(inArray(activities.id, ids));
  return ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((r) => !!r)
    .map((r) => {
      const dto = toActivityDTO(r, []);
      return { id: r.id, title: dto.title, city: r.city, imageUrl: dto.imageUrl, priceLabel: dto.priceLabel, likes: likes.get(r.id) ?? 0 };
    });
}

async function bookedAlready(env: Env, planId: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS x FROM plan_roles WHERE plan_id = ?1 AND role = 'book' AND done_at IS NOT NULL").bind(planId).first());
}

export async function planWeather(env: Env, plan: PlanRow): Promise<WeatherDTO> {
  const slots = plan.lat != null && plan.lng != null && plan.starts_at ? await forecastAt(env, plan.lat, plan.lng) : null;
  return summarise(slots, plan.starts_at, plan.duration_min);
}

async function weatherState(env: Env, plan: PlanRow, userId: string): Promise<PlanWeatherDTO> {
  const weather = await planWeather(env, plan);
  const outdoor = isOutdoor(plan);
  const booked = await bookedAlready(env, plan.id);
  const needed = await activeMemberCount(env, plan.group_id);
  const out: PlanWeatherDTO = { weather, outdoor, booked, alternatives: [], myChoice: null, needed };
  if (!(weather.wet && outdoor) || booked) return out;
  const [options, choices] = await Promise.all([
    rainAlternatives(env, plan),
    env.DB.prepare(
      `SELECT v.activity_id, v.user_id FROM plan_swap_votes v
         JOIN group_members m ON m.group_id = ?2 AND m.user_id = v.user_id
         JOIN users u ON u.id = m.user_id
        WHERE v.plan_id = ?1 AND ${COUNTING}`,
    )
      .bind(plan.id, plan.group_id)
      .all<{ activity_id: string; user_id: string }>(),
  ]);
  out.alternatives = options.map((o) => ({ ...o, votes: choices.results.filter((v) => v.activity_id === o.id).length }));
  out.myChoice = choices.results.find((v) => v.user_id === userId)?.activity_id ?? null;
  return out;
}

/** The forecast next to each date option while the group picks a date. */
app.get("/groups/:id/date-weather", async (c) => {
  const groupId = c.req.param("id");
  await requireGroupMember(createDb(c.env), groupId, uid(c));
  const match = await c.env.DB.prepare(
    `SELECT m.id, a.lat, a.lng, a.duration_min FROM matches m JOIN activities a ON a.id = m.activity_id
      WHERE m.group_id = ?1 AND m.status IN ('activity_matched','complete') ORDER BY m.matched_at DESC LIMIT 1`,
  )
    .bind(groupId)
    .first<{ id: string; lat: number | null; lng: number | null; duration_min: number | null }>();
  const weather: Record<string, WeatherDTO> = {};
  if (match && match.lat != null && match.lng != null) {
    const options = (await c.env.DB.prepare("SELECT id, starts_at FROM date_options WHERE match_id = ?1 LIMIT 30").bind(match.id).all<{ id: string; starts_at: number }>()).results;
    if (options.length) {
      const slots = await forecastAt(c.env, match.lat, match.lng);
      for (const o of options) weather[o.id] = summarise(slots, o.starts_at, match.duration_min);
    }
  }
  return c.json({ weather });
});

app.get("/plans/:planId/weather", async (c) => {
  const plan = await planFor(c, c.req.param("planId"));
  return c.json(await weatherState(c.env, plan, uid(c)));
});

/** Choosing (or un-choosing) an indoor place. When every active member chose the same one, the plan moves there. */
app.put("/plans/:planId/swap-choice", async (c) => {
  const plan = await planFor(c, c.req.param("planId"), true);
  const body = await parseBody(c, z.object({ activityId: z.string().max(40).nullable() }));
  const env = c.env;
  if (body.activityId === null) {
    await env.DB.prepare("DELETE FROM plan_swap_votes WHERE plan_id = ?1 AND user_id = ?2").bind(plan.id, uid(c)).run();
    return c.json({ switched: false, state: await weatherState(env, plan, uid(c)) });
  }
  if (await bookedAlready(env, plan.id)) throw conflict("It's already booked, so the plan stays.");
  const current = await weatherState(env, plan, uid(c));
  if (!current.alternatives.some((a) => a.id === body.activityId)) throw conflict("That place isn't one of the suggestions.");
  await env.DB.prepare(
    `INSERT INTO plan_swap_votes (plan_id, user_id, activity_id) VALUES (?1, ?2, ?3)
     ON CONFLICT (plan_id, user_id) DO UPDATE SET activity_id = excluded.activity_id`,
  )
    .bind(plan.id, uid(c), body.activityId)
    .run();

  const agree =
    (
      await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM plan_swap_votes v
           JOIN group_members m ON m.group_id = ?2 AND m.user_id = v.user_id
           JOIN users u ON u.id = m.user_id
          WHERE v.plan_id = ?1 AND v.activity_id = ?3 AND ${COUNTING}`,
      )
        .bind(plan.id, plan.group_id, body.activityId)
        .first<{ n: number }>()
    )?.n ?? 0;
  if (agree < current.needed) return c.json({ switched: false, state: await weatherState(env, plan, uid(c)) });

  const db = createDb(env);
  const next = await db.query.activities.findFirst({ where: eq(activities.id, body.activityId) });
  if (!next) throw notFound();
  // only the first request that still sees the old place moves it
  const moved = await env.DB.prepare("UPDATE plans SET activity_id = ?3, location_label = ?4 WHERE id = ?1 AND activity_id = ?2")
    .bind(plan.id, plan.activity_id, next.id, next.locationLabel ?? "")
    .run();
  await env.DB.prepare("DELETE FROM plan_swap_votes WHERE plan_id = ?1").bind(plan.id).run();
  if (moved.meta.changes > 0) {
    await systemMessage(db, plan.group_id, `Rain is expected: the plan is now ${next.title}.`);
    await notifyGroup(db, plan.group_id, uid(c), {
      kind: "plan_changed",
      title: `The plan is now ${next.title}`,
      body: "Everyone chose the indoor option.",
      data: { planId: plan.id },
    });
    track(c, "plan_b_chosen", { userId: uid(c), groupId: plan.group_id, activityId: next.id, props: { from: plan.activity_id }, dedupeKey: `plan_b:${plan.id}:${next.id}` });
  }
  const after = await planFor(c, plan.id);
  return c.json({ switched: true, state: await weatherState(env, after, uid(c)) });
});

export default app;
