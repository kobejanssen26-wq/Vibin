/**
 * The company side (/zaak): open the secret link once on a phone or tablet, then check and confirm the codes guests show.
 * No account: the link's token is kept in an HttpOnly cookie that only this part of the site receives. A company sees its own
 * codes only, and of a group no more than its name and how many people it has.
 */
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { CODE_LENGTH, normalizeCode, type VenueCodeDTO, type VenueHomeDTO } from "@shared/rewards";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { trackNow } from "../lib/analytics";
import { confirmCode, countsSql, liveSql, statusOf, tokenHash, type RedemptionRow } from "../lib/codes";
import { startOfBrusselsMonth } from "../lib/deadline";
import { AppError, notFound } from "../lib/errors";
import { systemMessage } from "../lib/notify";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { parseBody } from "../lib/validate";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const COOKIE = "vibin_zaak";
const COOKIE_PATH = "/api/zaak";
const nowSec = () => Math.floor(Date.now() / 1000);
const badLink = () => new AppError(401, "venue_link", "This link doesn't work (any more). Ask VIBIN for a new one.");

interface Venue {
  accessId: string;
  companyId: string;
  companyName: string;
}

async function venueFor(env: Env, token: string): Promise<Venue | null> {
  const row = await env.DB.prepare(
    `SELECT v.id AS access_id, c.id AS company_id, c.name AS company_name
       FROM venue_access v JOIN partner_companies c ON c.id = v.company_id
      WHERE v.token_hash = ?1 AND v.revoked_at IS NULL AND c.archived_at IS NULL`,
  )
    .bind(await tokenHash(token))
    .first<{ access_id: string; company_id: string; company_name: string }>();
  return row ? { accessId: row.access_id, companyId: row.company_id, companyName: row.company_name } : null;
}

async function requireVenue(c: Context<Ctx>): Promise<Venue> {
  const token = getCookie(c, COOKIE);
  const venue = token ? await venueFor(c.env, token) : null;
  if (!venue) throw badLink();
  return venue;
}

app.post("/session", async (c) => {
  await rateLimit(c.env, "zaak-link", clientIp(c.req.raw), 20, 15 * 60);
  const body = await parseBody(c, z.object({ token: z.string().min(20).max(100) }));
  const venue = await venueFor(c.env, body.token);
  if (!venue) throw badLink();
  await c.env.DB.prepare("UPDATE venue_access SET last_used_at = ?2 WHERE id = ?1").bind(venue.accessId, nowSec()).run();
  setCookie(c, COOKIE, body.token, {
    httpOnly: true,
    secure: c.env.APP_ENV !== "development",
    sameSite: "Strict",
    path: COOKIE_PATH,
    maxAge: 180 * 86400,
  });
  return c.json({ companyName: venue.companyName });
});

app.post("/logout", (c) => {
  deleteCookie(c, COOKIE, { path: COOKIE_PATH });
  return c.json({ ok: true });
});

app.get("/me", async (c) => {
  const venue = await requireVenue(c);
  const now = nowSec();
  const monthStart = startOfBrusselsMonth(Math.floor(Date.now() / 1000));
  const [deals, rewards, recent, month] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT d.id, d.title, d.min_people, a.title AS activity_title FROM deals d JOIN activities a ON a.id = d.activity_id
        WHERE d.company_id = ?1 AND ${liveSql("d", "?2")} ORDER BY d.created_at`,
    ).bind(venue.companyId, now),
    c.env.DB.prepare(`SELECT w.id, w.title, w.cost FROM rewards w WHERE w.company_id = ?1 AND ${liveSql("w", "?2")} ORDER BY w.cost`).bind(venue.companyId, now),
    c.env.DB.prepare(
      `SELECT id, title, code, people, group_name, confirmed_at FROM redemptions
        WHERE company_id = ?1 AND status = 'confirmed' ORDER BY confirmed_at DESC LIMIT 20`,
    ).bind(venue.companyId),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS groups, COALESCE(SUM(people), 0) AS people FROM redemptions
        WHERE company_id = ?1 AND status = 'confirmed' AND confirmed_at >= ?2`,
    ).bind(venue.companyId, monthStart),
  ]);
  const totals = month!.results[0] as { groups: number; people: number };
  const body: VenueHomeDTO = {
    companyName: venue.companyName,
    deals: (deals!.results as { id: string; title: string; min_people: number; activity_title: string }[]).map((d) => ({
      id: d.id,
      title: d.title,
      minPeople: d.min_people,
      activityTitle: d.activity_title,
    })),
    rewards: rewards!.results as { id: string; title: string; cost: number }[],
    recent: (recent!.results as { id: string; title: string; code: string; people: number | null; group_name: string | null; confirmed_at: number }[]).map((r) => ({
      id: r.id,
      title: r.title,
      code: r.code,
      people: r.people,
      groupName: r.group_name,
      confirmedAt: r.confirmed_at,
    })),
    monthGroups: totals.groups,
    monthPeople: totals.people,
  };
  return c.json(body);
});

/** The code of this company, or "unknown": a code of another company looks exactly the same as one that does not exist. */
async function findCode(c: Context<Ctx>, venue: Venue, input: string): Promise<RedemptionRow> {
  await rateLimit(c.env, "zaak-code", venue.companyId, 60, 10 * 60);
  const code = normalizeCode(input);
  if (code.length !== CODE_LENGTH) throw notFound("We don't know this code.");
  const row = await c.env.DB.prepare("SELECT * FROM redemptions WHERE code = ?1 AND company_id = ?2").bind(code, venue.companyId).first<RedemptionRow>();
  if (!row) throw notFound("We don't know this code.");
  return row;
}

async function codeView(env: Env, row: RedemptionRow): Promise<VenueCodeDTO> {
  const deal = row.deal_id
    ? await env.DB.prepare("SELECT conditions, min_people FROM deals WHERE id = ?1").bind(row.deal_id).first<{ conditions: string; min_people: number }>()
    : null;
  const reward = row.reward_id ? await env.DB.prepare("SELECT description FROM rewards WHERE id = ?1").bind(row.reward_id).first<{ description: string }>() : null;
  const person =
    row.kind === "reward" && row.user_id
      ? await env.DB.prepare("SELECT display_name FROM profiles WHERE user_id = ?1").bind(row.user_id).first<{ display_name: string }>()
      : null;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    conditions: deal?.conditions ?? reward?.description ?? "",
    code: row.code,
    status: statusOf(row),
    groupName: row.group_name,
    groupSize: row.group_size,
    minPeople: deal?.min_people ?? null,
    // the first name only: the company needs no more than that (what the privacy text and this page promise)
    personName: person?.display_name?.trim().split(/\s+/)[0] || null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    confirmedAt: row.confirmed_at,
  };
}

app.post("/check", async (c) => {
  const venue = await requireVenue(c);
  const body = await parseBody(c, z.object({ code: z.string().min(1).max(40) }));
  return c.json({ code: await codeView(c.env, await findCode(c, venue, body.code)) });
});

app.post("/confirm", async (c) => {
  const venue = await requireVenue(c);
  const body = await parseBody(c, z.object({ code: z.string().min(1).max(40), people: z.number().int().min(1).max(500) }));
  const found = await findCode(c, venue, body.code);
  const { row } = await confirmCode(c.env, found, { people: found.kind === "reward" ? 1 : body.people, via: "venue" });
  if (row.kind === "deal") {
    await trackNow(c.env, "deal_confirmed", { userId: row.user_id, groupId: row.group_id, props: { dealId: row.deal_id ?? "", people: row.people ?? 0 }, dedupeKey: `deal_ok:${row.id}` });
    if (row.group_id) await systemMessage(createDb(c.env), row.group_id, `Your deal "${row.title}" was confirmed.`);
  }
  return c.json({ code: await codeView(c.env, row) });
});

export default app;
