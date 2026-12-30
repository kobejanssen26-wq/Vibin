/**
 * Admin → Deals & punten: the deals and rewards agreed with companies, their confirm links, the point amounts and the figures.
 * Nothing is ever made up here: staff type in what a company agreed to. Seeing it needs partners.read, changing it
 * partners.write, the point amounts are the owner's (see lib/admin-rbac.ts). Every change is in the team log.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { POINT_KINDS, type AdminDeal, type AdminDealsOverview, type AdminDealsStats, type AdminRedemption, type AdminReward, type AdminVenue, restrictedOfferWord } from "@shared/rewards";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { audit } from "../lib/audit";
import { brusselsMonth } from "../lib/deadline";
import { confirmCode, countsSql, newVenueToken, redemptionById, statusOf, tokenHash, type RedemptionRow } from "../lib/codes";
import { toCsvLine } from "../lib/csv";
import { likeContains, pageParam } from "../lib/query";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { newId } from "../lib/id";
import { systemMessage } from "../lib/notify";
import { pointRules, refundStatement, savePointRules } from "../lib/points";
import { parseBody } from "../lib/validate";
import { captureChange } from "../lib/undo";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const nowSec = () => Math.floor(Date.now() / 1000);
const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const canWrite = (c: Context<Ctx>) => c.get("adminRole") === "owner" || c.get("adminPerms").includes("partners.write");
const needWrite = (c: Context<Ctx>) => {
  if (!canWrite(c)) throw forbidden("Je mag deals en beloningen bekijken, maar niet aanpassen.");
};

/* --------------------------------- reading -------------------------------- */

const eventCount = (name: string, column: "user_id" | "group_id" | "*", dealExpr: string) =>
  `(SELECT COUNT(${column === "*" ? "*" : `DISTINCT ${column}`}) FROM analytics_events WHERE name = '${name}' AND json_extract(props, '$.dealId') = ${dealExpr})`;

async function listDeals(env: Env): Promise<AdminDeal[]> {
  const rows = (
    await env.DB.prepare(
      `SELECT d.*, p.name AS company_name, a.title AS activity_title, a.city AS activity_city,
              ${eventCount("deal_viewed", "user_id", "d.id")} AS seen,
              (SELECT COUNT(DISTINCT m.group_id) FROM matches m WHERE m.activity_id = d.activity_id AND m.matched_at >= d.created_at) AS matched,
              ${eventCount("deal_invite_clicked", "*", "d.id")} AS invites,
              (SELECT COUNT(*) FROM redemptions r WHERE r.deal_id = d.id) AS codes,
              (SELECT COUNT(*) FROM redemptions r WHERE r.deal_id = d.id AND r.status = 'confirmed') AS confirmed,
              (SELECT COALESCE(SUM(r.people), 0) FROM redemptions r WHERE r.deal_id = d.id AND r.status = 'confirmed') AS people,
              (SELECT COALESCE(SUM(r.fee_cents), 0) FROM redemptions r WHERE r.deal_id = d.id AND r.status = 'confirmed') AS billed
         FROM deals d
         JOIN partner_companies p ON p.id = d.company_id
         JOIN activities a ON a.id = d.activity_id
        ORDER BY d.active DESC, d.updated_at DESC LIMIT 200`,
    ).all<Record<string, any>>()
  ).results;
  return rows.map((d) => ({
    id: d.id,
    companyId: d.company_id,
    companyName: d.company_name,
    activityId: d.activity_id,
    activityTitle: d.activity_title,
    activityCity: d.activity_city,
    title: d.title,
    conditions: d.conditions,
    minPeople: d.min_people,
    startsAt: d.starts_at,
    endsAt: d.ends_at,
    maxRedemptions: d.max_redemptions,
    feeCents: d.fee_cents,
    feeBasis: d.fee_basis,
    sponsored: !!d.sponsored,
    active: !!d.active,
    createdAt: d.created_at,
    seenByPeople: d.seen,
    matchedGroups: d.matched,
    invites: d.invites,
    codes: d.codes,
    confirmed: d.confirmed,
    people: d.people,
    billedCents: d.billed,
  }));
}

async function listRewards(env: Env): Promise<AdminReward[]> {
  const now = nowSec();
  const rows = (
    await env.DB.prepare(
      `SELECT w.*, p.name AS company_name,
              (SELECT COUNT(*) FROM redemptions WHERE reward_id = w.id AND ${countsSql("?1")}) AS taken,
              (SELECT COUNT(*) FROM redemptions WHERE reward_id = w.id AND status = 'confirmed') AS used
         FROM rewards w LEFT JOIN partner_companies p ON p.id = w.company_id
        ORDER BY w.active DESC, w.updated_at DESC LIMIT 200`,
    )
      .bind(now)
      .all<Record<string, any>>()
  ).results;
  return rows.map((w) => ({
    id: w.id,
    companyId: w.company_id,
    companyName: w.company_name,
    title: w.title,
    description: w.description,
    cost: w.cost,
    stock: w.stock,
    perUser: w.per_user,
    startsAt: w.starts_at,
    endsAt: w.ends_at,
    active: !!w.active,
    createdAt: w.created_at,
    taken: w.taken,
    used: w.used,
  }));
}

/** Companies that have a deal or reward, or ever had a confirm link. */
async function listVenues(env: Env): Promise<AdminVenue[]> {
  const rows = (
    await env.DB.prepare(
      `SELECT c.id, c.name,
              (SELECT created_at FROM venue_access v WHERE v.company_id = c.id AND v.revoked_at IS NULL ORDER BY v.created_at DESC LIMIT 1) AS made,
              (SELECT last_used_at FROM venue_access v WHERE v.company_id = c.id AND v.revoked_at IS NULL ORDER BY v.created_at DESC LIMIT 1) AS used
         FROM partner_companies c
        WHERE c.archived_at IS NULL AND (
              EXISTS (SELECT 1 FROM deals d WHERE d.company_id = c.id)
           OR EXISTS (SELECT 1 FROM rewards w WHERE w.company_id = c.id)
           OR EXISTS (SELECT 1 FROM venue_access v WHERE v.company_id = c.id))
        ORDER BY c.name LIMIT 500`,
    ).all<{ id: string; name: string; made: number | null; used: number | null }>()
  ).results;
  return rows.map((r) => ({ companyId: r.id, companyName: r.name, linkCreatedAt: r.made, linkLastUsedAt: r.used }));
}

app.get("/overview", async (c) => {
  const [deals, rewards, venues, rules] = await Promise.all([listDeals(c.env), listRewards(c.env), listVenues(c.env), pointRules(c.env)]);
  const body: AdminDealsOverview = { deals, rewards, venues, rules, can: { write: canWrite(c), rules: c.get("adminRole") === "owner" } };
  return c.json(body);
});

/** For the forms: find the activity and the company. */
app.get("/pickers", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 80);
  const like = likeContains(q, true);
  const [activities, companies] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT id, title, city FROM activities WHERE active = 1 AND (?1 = '' OR title LIKE ?2 ESCAPE '\\' OR city LIKE ?2 ESCAPE '\\')
        ORDER BY title LIMIT 25`,
    ).bind(q, like),
    c.env.DB.prepare("SELECT id, name, status FROM partner_companies WHERE archived_at IS NULL ORDER BY name LIMIT 500"),
  ]);
  return c.json({ activities: activities!.results, companies: companies!.results });
});

/** What to bill: confirmed deals per company per month (Belgian time), newest month first. */
function monthly(rows: { confirmed_at: number; company_id: string | null; company_name: string | null; people: number | null; fee_cents: number | null }[]): AdminDealsStats["perMonth"] {
  const out = new Map<string, AdminDealsStats["perMonth"][number]>();
  for (const r of rows) {
    const month = brusselsMonth(r.confirmed_at);
    const key = `${month}:${r.company_id ?? ""}`;
    const sum = out.get(key) ?? { month, companyId: r.company_id, companyName: r.company_name, groups: 0, people: 0, billedCents: 0 };
    sum.groups++;
    sum.people += r.people ?? 0;
    sum.billedCents += r.fee_cents ?? 0;
    out.set(key, sum);
  }
  return [...out.values()].sort((a, b) => b.month.localeCompare(a.month) || b.billedCents - a.billedCents);
}

app.get("/stats", async (c) => {
  const env = c.env;
  const one = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n ?? 0;
  const [byKind, spent, visits, deals, rewards, bookers, booked, drivers, riders, swaps, invites, perMonth] = await Promise.all([
    env.DB.prepare("SELECT kind, SUM(points) AS points, COUNT(*) AS times FROM points_ledger WHERE points > 0 AND kind <> 'refund' GROUP BY kind ORDER BY points DESC").all<{
      kind: string;
      points: number;
      times: number;
    }>(),
    one("SELECT -COALESCE(SUM(points), 0) AS n FROM points_ledger WHERE kind IN ('reward','refund')"),
    // counted from the statistics, so it does not shrink when somebody deletes their account
    one("SELECT COUNT(*) AS n FROM analytics_events WHERE name = 'visit_confirmed'"),
    env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(people), 0) AS people, COALESCE(SUM(fee_cents), 0) AS billed FROM redemptions WHERE kind = 'deal' AND status = 'confirmed'").first<{
      n: number;
      people: number;
      billed: number;
    }>(),
    one(`SELECT COUNT(*) AS n FROM redemptions WHERE kind = 'reward' AND ${countsSql("unixepoch()")}`),
    one("SELECT COUNT(DISTINCT plan_id) AS n FROM plan_roles WHERE role = 'book'"),
    one("SELECT COUNT(DISTINCT plan_id) AS n FROM plan_roles WHERE role = 'book' AND done_at IS NOT NULL"),
    one("SELECT COUNT(*) AS n FROM plan_roles WHERE role = 'drive'"),
    one("SELECT COUNT(*) AS n FROM plan_roles WHERE role = 'ride'"),
    one("SELECT COUNT(*) AS n FROM analytics_events WHERE name = 'plan_b_chosen'"),
    one("SELECT COUNT(*) AS n FROM analytics_events WHERE name = 'deal_invite_clicked'"),
    env.DB.prepare(
      `SELECT r.confirmed_at, r.company_id, p.name AS company_name, r.people, r.fee_cents
         FROM redemptions r LEFT JOIN partner_companies p ON p.id = r.company_id
        WHERE r.kind = 'deal' AND r.status = 'confirmed' AND r.confirmed_at >= unixepoch() - 400 * 86400
        ORDER BY r.confirmed_at DESC LIMIT 20000`,
    ).all<{ confirmed_at: number; company_id: string | null; company_name: string | null; people: number | null; fee_cents: number | null }>(),
  ]);
  const body: AdminDealsStats = {
    points: { earned: byKind.results.reduce((sum, r) => sum + r.points, 0), spent, byKind: byKind.results },
    visits,
    dealsUsed: deals?.n ?? 0,
    dealPeople: deals?.people ?? 0,
    billedCents: deals?.billed ?? 0,
    rewardsTaken: rewards,
    plansWithBooker: bookers,
    plansBooked: booked,
    drivers,
    riders,
    rainSwaps: swaps,
    invitesFromDeals: invites,
    perMonth: monthly(perMonth.results),
  };
  return c.json(body);
});

const redemptionFilters = z.object({
  companyId: z.string().max(40).optional(),
  kind: z.enum(["deal", "reward"]).optional(),
  status: z.enum(["open", "confirmed", "cancelled", "expired"]).optional(),
});

async function listRedemptions(env: Env, f: z.infer<typeof redemptionFilters>, limit: number, offset: number): Promise<{ rows: AdminRedemption[]; total: number }> {
  const now = nowSec();
  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (f.companyId) where.push(`r.company_id = ?${binds.push(f.companyId)}`);
  if (f.kind) where.push(`r.kind = ?${binds.push(f.kind)}`);
  // "expired" also covers open codes whose time is up
  if (f.status === "open") where.push(`r.status = 'open' AND r.expires_at > ?${binds.push(now)}`);
  else if (f.status === "expired") where.push(`(r.status = 'expired' OR (r.status = 'open' AND r.expires_at <= ?${binds.push(now)}))`);
  else if (f.status) where.push(`r.status = ?${binds.push(f.status)}`);
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM redemptions r ${clause}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
  const rows = (
    await env.DB.prepare(
      `SELECT r.*, p.name AS company_name, pr.display_name AS person_name
         FROM redemptions r
         LEFT JOIN partner_companies p ON p.id = r.company_id
         LEFT JOIN profiles pr ON pr.user_id = r.user_id
         ${clause}
        ORDER BY r.created_at DESC, r.id LIMIT ${Math.trunc(limit)} OFFSET ${Math.trunc(offset)}`,
    )
      .bind(...binds)
      .all<RedemptionRow & { person_name: string | null }>()
  ).results;
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      companyName: r.company_name ?? null,
      code: r.code,
      status: statusOf(r, now),
      groupName: r.group_name,
      groupSize: r.group_size,
      people: r.people,
      personName: r.person_name,
      channel: r.channel,
      billedCents: r.fee_cents,
      createdAt: r.created_at,
      confirmedAt: r.confirmed_at,
      confirmedVia: r.confirmed_via,
    })),
  };
}

app.get("/redemptions", async (c) => {
  const f = redemptionFilters.safeParse(Object.fromEntries(Object.entries(c.req.query()).filter(([k, v]) => ["companyId", "kind", "status"].includes(k) && v)));
  if (!f.success) throw badRequest("Invalid query parameters.", f.error.flatten());
  return c.json(await listRedemptions(c.env, f.data, 25, (pageParam(c.req.query("page")) - 1) * 25));
});

app.get("/redemptions.csv", async (c) => {
  const { rows } = await listRedemptions(c.env, {}, 5000, 0);
  const when = (s: number | null) => (s ? new Date(s * 1000).toISOString().replace("T", " ").slice(0, 16) : "");
  const lines = [
    toCsvLine(["gemaakt (UTC)", "bevestigd (UTC)", "soort", "bedrijf", "deal of beloning", "status", "code", "groep", "leden", "aanwezig", "persoon", "via", "te factureren (euro)"]),
    ...rows.map((r) =>
      toCsvLine([
        when(r.createdAt),
        when(r.confirmedAt),
        r.kind === "deal" ? "deal" : "beloning",
        r.companyName,
        r.title,
        r.status,
        r.code,
        r.groupName,
        r.groupSize,
        r.people,
        r.personName,
        r.channel,
        r.billedCents == null ? "" : (r.billedCents / 100).toFixed(2),
      ]),
    ),
  ];
  await audit(c, { action: "deals.export", targetType: "redemption", meta: { rows: rows.length } });
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="vibin-deals-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});

/* --------------------------------- deals ---------------------------------- */

const time = z.number().int().min(0).max(4_102_444_800).nullable();
const dealBody = z.object({
  companyId: z.string().min(1).max(40),
  activityId: z.string().min(1).max(40),
  title: z.string().trim().min(3).max(100),
  conditions: z.string().trim().max(800).default(""),
  minPeople: z.number().int().min(1).max(20),
  startsAt: time.default(null),
  endsAt: time.default(null),
  maxRedemptions: z.number().int().min(1).max(100_000).nullable().default(null),
  feeCents: z.number().int().min(0).max(1_000_000).nullable().default(null),
  feeBasis: z.enum(["group", "person"]).default("group"),
  sponsored: z.boolean().default(false),
  active: z.boolean().default(false),
});

async function checkCompany(env: Env, id: string): Promise<string> {
  const row = await env.DB.prepare("SELECT name FROM partner_companies WHERE id = ?1 AND archived_at IS NULL").bind(id).first<{ name: string }>();
  if (!row) throw badRequest("Kies een bedrijf uit de lijst (niet gearchiveerd).");
  return row.name;
}

/** VIBIN is for people from 13: offers with alcohol, tobacco, vaping or gambling are refused. */
function checkOfferText(...texts: string[]): void {
  const word = restrictedOfferWord(...texts);
  if (word) throw badRequest(`Geen alcohol, tabak, vapen of gokken in deals en beloningen (leden kunnen 13 zijn). Haal "${word}" weg, bijvoorbeeld "gratis frisdrank".`);
}

async function checkDeal(env: Env, b: z.infer<typeof dealBody>): Promise<void> {
  checkOfferText(b.title, b.conditions);
  await checkCompany(env, b.companyId);
  const activity = await env.DB.prepare("SELECT 1 AS x FROM activities WHERE id = ?1").bind(b.activityId).first();
  if (!activity) throw badRequest("Kies een activiteit uit de lijst.");
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) throw badRequest("De einddatum moet na de begindatum liggen.");
}

const dealBinds = (b: z.infer<typeof dealBody>) => [
  b.companyId,
  b.activityId,
  b.title,
  b.conditions,
  b.minPeople,
  b.startsAt,
  b.endsAt,
  b.maxRedemptions,
  b.feeCents,
  b.feeBasis,
  b.sponsored ? 1 : 0,
  b.active ? 1 : 0,
];

app.post("/deals", async (c) => {
  needWrite(c);
  const b = await parseBody(c, dealBody);
  await checkDeal(c.env, b);
  const id = newId();
  await c.env.DB.prepare(
    `INSERT INTO deals (company_id, activity_id, title, conditions, min_people, starts_at, ends_at, max_redemptions, fee_cents, fee_basis, sponsored, active, id, created_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
  )
    .bind(...dealBinds(b), id, actor(c))
    .run();
  await audit(c, { action: "deal.create", targetType: "deal", targetId: id, label: b.title, meta: { active: b.active } });
  return c.json({ ok: true, id });
});

app.put("/deals/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const b = await parseBody(c, dealBody);
  await checkDeal(c.env, b);
  const old = await c.env.DB.prepare("SELECT title FROM deals WHERE id = ?1").bind(id).first<{ title: string }>();
  if (!old) throw notFound("Deze deal bestaat niet meer.");
  const { undo } = await captureChange(c.env, "deals", id, () =>
    c.env.DB.prepare(
      `UPDATE deals SET company_id = ?1, activity_id = ?2, title = ?3, conditions = ?4, min_people = ?5, starts_at = ?6, ends_at = ?7,
              max_redemptions = ?8, fee_cents = ?9, fee_basis = ?10, sponsored = ?11, active = ?12, updated_at = unixepoch()
        WHERE id = ?13`,
    )
      .bind(...dealBinds(b), id)
      .run(),
  );
  await audit(c, { action: "deal.update", targetType: "deal", targetId: id, label: old.title, meta: { active: b.active }, undo });
  return c.json({ ok: true });
});

app.delete("/deals/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const old = await c.env.DB.prepare("SELECT title FROM deals WHERE id = ?1").bind(id).first<{ title: string }>();
  if (!old) throw notFound("Deze deal bestaat niet meer.");
  const res = await c.env.DB.prepare("DELETE FROM deals WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM redemptions WHERE deal_id = ?1)").bind(id).run();
  if (res.meta.changes === 0) throw conflict("Deze deal is al gebruikt en blijft bewaard. Zet hem uit in plaats van te verwijderen.");
  await audit(c, { action: "deal.delete", targetType: "deal", targetId: id, label: old.title });
  return c.json({ ok: true });
});

/* -------------------------------- rewards --------------------------------- */

const rewardBody = z.object({
  companyId: z.string().min(1).max(40).nullable().default(null),
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().max(800).default(""),
  cost: z.number().int().min(1).max(100_000),
  stock: z.number().int().min(1).max(100_000).nullable().default(null),
  perUser: z.number().int().min(1).max(100).default(1),
  startsAt: time.default(null),
  endsAt: time.default(null),
  active: z.boolean().default(false),
});

async function checkReward(env: Env, b: z.infer<typeof rewardBody>): Promise<void> {
  checkOfferText(b.title, b.description);
  if (b.companyId) await checkCompany(env, b.companyId);
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) throw badRequest("De einddatum moet na de begindatum liggen.");
}

const rewardBinds = (b: z.infer<typeof rewardBody>) => [b.companyId, b.title, b.description, b.cost, b.stock, b.perUser, b.startsAt, b.endsAt, b.active ? 1 : 0];

app.post("/rewards", async (c) => {
  needWrite(c);
  const b = await parseBody(c, rewardBody);
  await checkReward(c.env, b);
  const id = newId();
  await c.env.DB.prepare(
    `INSERT INTO rewards (company_id, title, description, cost, stock, per_user, starts_at, ends_at, active, id, created_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
  )
    .bind(...rewardBinds(b), id, actor(c))
    .run();
  await audit(c, { action: "reward.create", targetType: "reward", targetId: id, label: b.title, meta: { active: b.active, cost: b.cost } });
  return c.json({ ok: true, id });
});

app.put("/rewards/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const b = await parseBody(c, rewardBody);
  await checkReward(c.env, b);
  const old = await c.env.DB.prepare("SELECT title FROM rewards WHERE id = ?1").bind(id).first<{ title: string }>();
  if (!old) throw notFound("Deze beloning bestaat niet meer.");
  const { undo } = await captureChange(c.env, "rewards", id, () =>
    c.env.DB.prepare(
      `UPDATE rewards SET company_id = ?1, title = ?2, description = ?3, cost = ?4, stock = ?5, per_user = ?6, starts_at = ?7, ends_at = ?8,
              active = ?9, updated_at = unixepoch() WHERE id = ?10`,
    )
      .bind(...rewardBinds(b), id)
      .run(),
  );
  await audit(c, { action: "reward.update", targetType: "reward", targetId: id, label: old.title, meta: { active: b.active, cost: b.cost }, undo });
  return c.json({ ok: true });
});

app.delete("/rewards/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const old = await c.env.DB.prepare("SELECT title FROM rewards WHERE id = ?1").bind(id).first<{ title: string }>();
  if (!old) throw notFound("Deze beloning bestaat niet meer.");
  const res = await c.env.DB.prepare("DELETE FROM rewards WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM redemptions WHERE reward_id = ?1)").bind(id).run();
  if (res.meta.changes === 0) throw conflict("Deze beloning is al gekozen en blijft bewaard. Zet hem uit in plaats van te verwijderen.");
  await audit(c, { action: "reward.delete", targetType: "reward", targetId: id, label: old.title });
  return c.json({ ok: true });
});

/* ------------------------------ confirm links ----------------------------- */

/** A new link cancels the company's older one. It is shown once: only its hash is kept. */
app.post("/companies/:id/link", async (c) => {
  needWrite(c);
  const companyId = c.req.param("id");
  const name = await checkCompany(c.env, companyId);
  const token = newVenueToken();
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE venue_access SET revoked_at = ?2 WHERE company_id = ?1 AND revoked_at IS NULL").bind(companyId, nowSec()),
    c.env.DB.prepare("INSERT INTO venue_access (id, company_id, token_hash, created_by) VALUES (?1, ?2, ?3, ?4)").bind(newId(), companyId, await tokenHash(token), actor(c)),
  ]);
  await audit(c, { action: "venue.link", targetType: "partner_company", targetId: companyId, label: name });
  return c.json({ link: `${c.env.APP_URL}/zaak#${token}` });
});

app.delete("/companies/:id/link", async (c) => {
  needWrite(c);
  const companyId = c.req.param("id");
  const res = await c.env.DB.prepare("UPDATE venue_access SET revoked_at = ?2 WHERE company_id = ?1 AND revoked_at IS NULL").bind(companyId, nowSec()).run();
  if (res.meta.changes) await audit(c, { action: "venue.revoke", targetType: "partner_company", targetId: companyId });
  return c.json({ ok: true });
});

/* ------------------------------ redemptions ------------------------------- */

/** Confirm a code by hand (VIBIN's own rewards, or a company that could not do it itself). */
app.post("/redemptions/:id/confirm", async (c) => {
  needWrite(c);
  const b = await parseBody(c, z.object({ people: z.number().int().min(1).max(500) }));
  const found = await redemptionById(c.env, c.req.param("id"));
  if (!found) throw notFound("Deze code bestaat niet.");
  const { row } = await confirmCode(c.env, found, { people: found.kind === "reward" ? 1 : b.people, via: "admin" });
  if (row.kind === "deal" && row.group_id) await systemMessage(createDb(c.env), row.group_id, `Your deal "${row.title}" was confirmed.`);
  await audit(c, { action: "redemption.confirm", targetType: "redemption", targetId: row.id, label: row.title, meta: { people: row.people } });
  return c.json({ ok: true });
});

/** Cancel an open code (reward points go back). */
app.post("/redemptions/:id/cancel", async (c) => {
  needWrite(c);
  const row = await redemptionById(c.env, c.req.param("id"));
  if (!row) throw notFound("Deze code bestaat niet.");
  if (row.status !== "open") throw conflict("Alleen een open code kan geannuleerd worden.");
  const mark = c.env.DB.prepare("UPDATE redemptions SET status = 'cancelled' WHERE id = ?1 AND status = 'open'").bind(row.id);
  if (row.kind === "reward" && row.user_id) await c.env.DB.batch([mark, refundStatement(c.env, row.user_id, row.id, row.cost ?? 0, nowSec())]);
  else await mark.run();
  await audit(c, { action: "redemption.cancel", targetType: "redemption", targetId: row.id, label: row.title });
  return c.json({ ok: true });
});

/* ------------------------------ point amounts ----------------------------- */

app.put("/points-rules", async (c) => {
  if (c.get("adminRole") !== "owner") throw forbidden("Alleen de eigenaar kan het aantal punten aanpassen.");
  const b = await parseBody(c, z.object(Object.fromEntries(POINT_KINDS.map((k) => [k, z.number().int().min(0).max(1000)])) as Record<(typeof POINT_KINDS)[number], z.ZodNumber>));
  const before = await pointRules(c.env);
  await savePointRules(c.env, b, actor(c));
  await audit(c, { action: "points.rules", targetType: "setting", targetId: "points_rules", meta: { before: JSON.stringify(before), after: JSON.stringify(b) } });
  return c.json({ ok: true });
});

export default app;
