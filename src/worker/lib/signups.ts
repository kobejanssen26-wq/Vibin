/**
 * Sign-ups from the public landing page (the "binnenkort" screen): a person who wants to hear when VIBIN opens (`user`) and a company that
 * wants to be contacted (`business`). Everything a visitor types is untrusted: it is cleaned and length-capped here, once, before it is
 * stored, shown to the owner or written to a CSV file.
 *
 * What is kept: the e-mail address, what the visitor chose to type, which link or advertisement brought them (utm_* values and the
 * host name of the site they came from) and which version of the privacy notice was next to the form. No IP address, no cookie.
 */
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import type { Env } from "../env";
import { createDb } from "../db/client";
import { signups } from "../db/schema";
import { toCsvLine, CSV_BOM } from "./csv";
import { newId } from "./id";
import { likeContains } from "./query";
import { sendEmail } from "./email";
import { copyFor, INTEREST_KEYS, normLang, type InterestKey, type Lang } from "./landing-i18n";

export const SIGNUP_KINDS = ["user", "business"] as const;
export type SignupKind = (typeof SIGNUP_KINDS)[number];

/** The notice shown next to the form. Bump it whenever that text changes: each sign-up keeps the version its owner saw. */
export const CONSENT_VERSION = "landing-2026-12-v2";

/** The address shown on the landing page (and where a company's message is sent when no support address is set). */
export const CONTACT_EMAIL = "contact@vibin.be";

/** Below this many people the count is not shown on the page: a small number does not persuade anyone. */
export const SOCIAL_PROOF_MIN = 25;

/* ------------------------------------------------------------------------------------------ *
 * Cleaning what a visitor typed
 * ------------------------------------------------------------------------------------------ */

// Control characters, line/paragraph separators, zero-width and bidi-override characters: never wanted in a name, a message or a CSV cell.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const INVISIBLE_KEEP_NEWLINE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** One line of text: invisible characters become spaces, runs of white space collapse, cut to `max` characters. */
export function oneLine(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** A short message: line breaks stay, everything invisible goes, no more than one empty line in a row. */
export function multiLine(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE_KEEP_NEWLINE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;

/** A plain, lower-cased e-mail address, or null. Deliberately strict (ASCII only): it is for a mailing list, not for every address that can exist. */
export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  if (e.length < 6 || e.length > 254 || !EMAIL_RE.test(e)) return null;
  const at = e.lastIndexOf("@");
  const local = e.slice(0, at);
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  return e;
}

/** A company's web address, as https://… , or null when it is not a plain http(s) address. Never fetched, only shown to the owner. */
export function normalizeWebsite(v: unknown): string | null {
  const s = oneLine(v, 200);
  if (!s) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return null; // javascript:, data:, mailto: …
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.username || u.password || !u.hostname.includes(".")) return null;
    return u.toString().slice(0, 200);
  } catch {
    return null;
  }
}

/** A utm_* value: lower case, letters, digits and a few separators, at most 80 characters. Anything else is dropped. */
export function cleanTag(v: unknown): string {
  return oneLine(v, 80)
    .toLowerCase()
    .replace(/[^a-z0-9 _.:+/-]/g, "")
    .trim();
}

/** The host name of a web address (or of a bare host), without "www.", or "" . `ownHost` (our own site) counts as "no referrer". */
export function refHost(v: unknown, ownHost = ""): string {
  const raw = oneLine(v, 200);
  if (!raw) return "";
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase().replace(/^www\./, "");
    if (!/^[a-z0-9.-]{1,100}$/.test(host) || !host.includes(".")) return "";
    return host === ownHost.toLowerCase().replace(/^www\./, "") ? "" : host;
  } catch {
    return "";
  }
}

/** The advertisement a visit belongs to, from the address bar's query string. */
export interface Attribution {
  source: string;
  medium: string;
  campaign: string;
  content: string;
}
export function attributionFrom(get: (key: string) => unknown): Attribution {
  return { source: cleanTag(get("utm_source")), medium: cleanTag(get("utm_medium")), campaign: cleanTag(get("utm_campaign")), content: cleanTag(get("utm_content")) };
}

/* ------------------------------------------------------------------------------------------ *
 * Checking one sign-up
 * ------------------------------------------------------------------------------------------ */

export interface CleanSignup {
  kind: SignupKind;
  email: string;
  name: string | null;
  company: string | null;
  website: string | null;
  message: string | null;
  attribution: Attribution;
  referrer: string;
  /** The language of the page the person used (their welcome mail comes in the same language). */
  lang: Lang;
}
export type SignupField = "email" | "company" | "website";
export type SignupCheck = { ok: true; value: CleanSignup } | { ok: false; field: SignupField };

/** What to tell a visitor about a field that is wrong, in their language. */
export function fieldMessage(field: SignupField, lang: Lang): string {
  const c = copyFor(lang);
  return field === "email" ? c.badEmail : field === "company" ? c.badCompany : c.badWebsite;
}
/** The English texts (kept for the tests and for callers that know no language). */
export const FIELD_MESSAGES: Record<SignupField, string> = {
  email: copyFor("en").badEmail,
  company: copyFor("en").badCompany,
  website: copyFor("en").badWebsite,
};

/** Turn what arrived (a JSON body or a form post) into a clean sign-up, or say which field is wrong. */
export function checkSignup(raw: Record<string, unknown>, ownHost = ""): SignupCheck {
  const kind: SignupKind = raw.kind === "business" ? "business" : "user";
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, field: "email" };
  const attribution = attributionFrom((k) => raw[k]);
  const referrer = refHost(raw.ref, ownHost);
  const lang = normLang(raw.lang);
  if (kind === "user") return { ok: true, value: { kind, email, name: null, company: null, website: null, message: null, attribution, referrer, lang } };
  const company = oneLine(raw.company, 160);
  if (company.length < 2) return { ok: false, field: "company" };
  const websiteTyped = oneLine(raw.website, 200);
  const website = websiteTyped ? normalizeWebsite(websiteTyped) : null;
  if (websiteTyped && !website) return { ok: false, field: "website" };
  return {
    ok: true,
    value: { kind, email, name: oneLine(raw.name, 120) || null, company, website, message: multiLine(raw.message, 2000) || null, attribution, referrer, lang },
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Storing
 * ------------------------------------------------------------------------------------------ */

/**
 * Save a sign-up. Signing up twice changes nothing for a person (`user`); a company that writes again gets its new message added
 * and shows up as "new" again, so a second message is never lost. Returns the id of the new row, or null when this e-mail address was already there.
 */
export async function storeSignup(env: Env, v: CleanSignup): Promise<string | null> {
  const db = createDb(env);
  const base = {
    id: newId(),
    kind: v.kind,
    email: v.email,
    name: v.name,
    company: v.company,
    website: v.website,
    message: v.message,
    utmSource: v.attribution.source || null,
    utmMedium: v.attribution.medium || null,
    utmCampaign: v.attribution.campaign || null,
    utmContent: v.attribution.content || null,
    referrer: v.referrer || null,
    consentVersion: CONSENT_VERSION,
    language: v.lang,
  } as const;
  if (v.kind === "user") {
    const added = await db.insert(signups).values(base).onConflictDoNothing().returning({ id: signups.id });
    if (added.length > 0) countCache = null;
    return added[0]?.id ?? null;
  }
  const existing = await db.query.signups.findFirst({ where: and(eq(signups.kind, "business"), eq(signups.email, v.email)), columns: { id: true } });
  if (!existing) {
    const added = await db.insert(signups).values(base).onConflictDoNothing().returning({ id: signups.id });
    if (added.length > 0) return added[0]!.id;
  }
  // Already known (or lost a race to an identical request): keep the first details, add the new message, show it as new again.
  await db
    .update(signups)
    .set({
      message: v.message
        ? sql`substr(CASE WHEN coalesce(${signups.message}, '') = '' THEN ${v.message} ELSE ${signups.message} || char(10) || '---' || char(10) || ${v.message} END, 1, 4000)`
        : signups.message,
      name: sql`coalesce(${signups.name}, ${v.name})`,
      website: sql`coalesce(${signups.website}, ${v.website})`,
      status: "new",
      handledAt: null,
    })
    .where(and(eq(signups.kind, "business"), eq(signups.email, v.email)));
  return null;
}

/** A mail to the owner about a company that wrote in (a no-op until an e-mail provider is configured, like every other mail of the site). */
export async function notifyOwnerOfBusiness(env: Env, v: CleanSignup): Promise<void> {
  const line = (label: string, value: string | null) => (value ? `${label}: ${value}\n` : "");
  await sendEmail(env, {
    to: env.SUPPORT_EMAIL || CONTACT_EMAIL,
    subject: `[VIBIN] New enquiry from a company: ${oneLine(v.company, 80)}`,
    text:
      `A company got in touch through the landing page.\n\n` +
      line("Company", v.company) +
      line("Contact person", v.name) +
      line("Email", v.email) +
      line("Website", v.website) +
      line("Via", [v.attribution.source, v.attribution.campaign, v.referrer].filter(Boolean).join(" / ") || null) +
      line("Language of the page", v.lang) +
      (v.message ? `\nMessage:\n${v.message}\n` : "") +
      `\nAll enquiries: Admin → Sign-ups.`,
  });
}

/* ------------------------------------------------------------------------------------------ *
 * What the landing page shows
 * ------------------------------------------------------------------------------------------ */

let countCache: { at: number; n: number } | null = null;

/** How many people are on the list (cached for a minute). Null when the table cannot be read, e.g. before the migration was applied. */
export async function userSignupCount(env: Env): Promise<number | null> {
  if (countCache && Date.now() - countCache.at < 60_000) return countCache.n;
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM signups WHERE kind = 'user' AND unsubscribed_at IS NULL").first<{ n: number }>();
    countCache = { at: Date.now(), n: row?.n ?? 0 };
    return countCache.n;
  } catch {
    return null;
  }
}

/** "1,234 people are already on the list" once there are enough people for it to mean something; otherwise null. */
export function socialProofText(n: number | null, lang: Lang = "en"): string | null {
  if (n == null || n < SOCIAL_PROOF_MIN) return null;
  const c = copyFor(lang);
  const locale = lang === "en" ? "en-GB" : `${lang}-BE`;
  return n === 1 ? c.proofOne : c.proofMany.replace("{n}", n.toLocaleString(locale));
}

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|embed|monitor|uptime|lighthouse|headless|curl|wget|python-requests|go-http|okhttp|java\//i;
/** Link-preview fetchers, search engines and scripts do not count as a visit. */
export function isProbablyBot(userAgent: string | undefined | null): boolean {
  return !userAgent || BOT.test(userAgent);
}

/** Anyone can invent utm tags in the address bar: past this many different advertisements in one day, new ones are counted under OTHER_SOURCE. */
export const LANDING_COMBOS_PER_DAY = 200;
export const OTHER_SOURCE = "(overig)";

/** Count one visit of the landing page for its advertisement. Counts only: no person, no cookie. Never throws. */
export async function recordLandingView(env: Env, source: string, campaign: string): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const s = source.slice(0, 80);
    const c = campaign.slice(0, 80);
    const known = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM landing_daily WHERE day = ?1) AS n, EXISTS (SELECT 1 FROM landing_daily WHERE day = ?1 AND source = ?2 AND campaign = ?3) AS has",
    )
      .bind(day, s, c)
      .first<{ n: number; has: number }>();
    const overflow = !known?.has && (known?.n ?? 0) >= LANDING_COMBOS_PER_DAY;
    await env.DB.prepare("INSERT INTO landing_daily (day, source, campaign, views) VALUES (?1, ?2, ?3, 1) ON CONFLICT(day, source, campaign) DO UPDATE SET views = views + 1")
      .bind(day, overflow ? OTHER_SOURCE : s, overflow ? "" : c)
      .run();
  } catch {
    /* counting a visit must never get in the way of showing the page */
  }
}

/** Is the flood guard tripped? More than this many sign-ups in an hour is not people. */
export const SIGNUPS_PER_HOUR_CAP = 1500;
export async function tooManyRecently(env: Env): Promise<boolean> {
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM signups WHERE created_at > unixepoch() - 3600").first<{ n: number }>();
    return (row?.n ?? 0) >= SIGNUPS_PER_HOUR_CAP;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------------------------------ *
 * The owner's view (Admin → Aanmeldingen)
 * ------------------------------------------------------------------------------------------ */

export interface SignupDto {
  id: string;
  kind: SignupKind;
  email: string;
  name: string | null;
  company: string | null;
  website: string | null;
  message: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  referrer: string | null;
  status: "new" | "handled";
  handledAt: number | null;
  /** People only: when the welcome mail went out (null = not yet), how often a send was started, the last error, and when they removed themselves. */
  welcomeSentAt: number | null;
  welcomeAttempts: number;
  welcomeError: string | null;
  unsubscribedAt: number | null;
  language: string;
  interests: string[];
  wish: string | null;
  answeredAt: number | null;
  createdAt: number;
  /** People only: the place in the order of sign-up (1 = the very first person on the list). Null for companies and for people who removed themselves. */
  rank: number | null;
}

/** The stored JSON array of interest keys, whitelisted again on the way out. */
export function parseInterests(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && (INTEREST_KEYS as readonly string[]).includes(x)) : [];
  } catch {
    return [];
  }
}

type Row = typeof signups.$inferSelect;
const dto = (r: Row, rank: number | null = null): SignupDto => ({
  id: r.id,
  kind: r.kind,
  email: r.email,
  name: r.name,
  company: r.company,
  // Re-checked on the way out: only a plain http(s) address is ever handed to the page as a link.
  website: r.website && /^https?:\/\//i.test(r.website) ? r.website : null,
  message: r.message,
  source: r.utmSource,
  medium: r.utmMedium,
  campaign: r.utmCampaign,
  content: r.utmContent,
  referrer: r.referrer,
  status: r.status,
  handledAt: r.handledAt,
  welcomeSentAt: r.welcomeSentAt,
  welcomeAttempts: r.welcomeAttempts,
  welcomeError: r.welcomeError,
  unsubscribedAt: r.unsubscribedAt,
  language: r.language,
  interests: parseInterests(r.interests),
  wish: r.wish,
  answeredAt: r.answeredAt,
  createdAt: r.createdAt,
  rank,
});

export interface ListQuery {
  kind: SignupKind;
  q?: string;
  status?: "new" | "handled";
  /** People only: who has had the welcome mail, who is still waiting, who ran out of tries, who removed themselves. */
  mail?: "sent" | "waiting" | "failed" | "unsubscribed";
  /** "old" = the first to sign up first (the order of an invitation wave); the default is the newest first. */
  order?: "old" | "new";
  limit: number;
  offset: number;
}

function whereFor(q: ListQuery) {
  const parts = [eq(signups.kind, q.kind)];
  if (q.status) parts.push(eq(signups.status, q.status));
  if (q.mail === "sent") parts.push(sql`${signups.welcomeSentAt} IS NOT NULL`);
  if (q.mail === "waiting") parts.push(sql`${signups.welcomeSentAt} IS NULL AND ${signups.unsubscribedAt} IS NULL AND ${signups.welcomeAttempts} < 5`);
  if (q.mail === "failed") parts.push(sql`${signups.welcomeSentAt} IS NULL AND ${signups.unsubscribedAt} IS NULL AND ${signups.welcomeAttempts} >= 5 AND coalesce(${signups.welcomeError}, '') NOT LIKE 'Skipped%'`);
  if (q.mail === "unsubscribed") parts.push(sql`${signups.unsubscribedAt} IS NOT NULL`);
  const text = oneLine(q.q, 80).toLowerCase();
  if (text) {
    const pat = likeContains(text, true); // D1 refuses a pattern longer than 50 bytes: this one is cut to fit
    const any = or(
      sql`lower(${signups.email}) LIKE ${pat} ESCAPE '\\'`,
      sql`lower(coalesce(${signups.company}, '')) LIKE ${pat} ESCAPE '\\'`,
      sql`lower(coalesce(${signups.name}, '')) LIKE ${pat} ESCAPE '\\'`,
      sql`lower(coalesce(${signups.utmCampaign}, '')) LIKE ${pat} ESCAPE '\\'`,
      sql`lower(coalesce(${signups.utmSource}, '')) LIKE ${pat} ESCAPE '\\'`,
    );
    if (any) parts.push(any);
  }
  return and(...parts);
}

/**
 * The place of each person in the order they signed up (oldest first, ties broken by id so it never changes): 1 = the first person on the list.
 * People who removed themselves have no place, and do not take one from anybody.
 */
export async function ranksFor(env: Env, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const marks = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT s.id AS id,
            (SELECT COUNT(*) FROM signups o
              WHERE o.kind = 'user' AND o.unsubscribed_at IS NULL
                AND (o.created_at < s.created_at OR (o.created_at = s.created_at AND o.id <= s.id))) AS rank
       FROM signups s
      WHERE s.kind = 'user' AND s.unsubscribed_at IS NULL AND s.id IN (${marks})`,
  )
    .bind(...ids)
    .all<{ id: string; rank: number }>();
  for (const r of results ?? []) out.set(r.id, r.rank);
  return out;
}

export async function listSignups(env: Env, q: ListQuery): Promise<{ rows: SignupDto[]; total: number }> {
  const db = createDb(env);
  const where = whereFor(q);
  const order = q.order === "old" ? [asc(signups.createdAt), asc(signups.id)] : [desc(signups.createdAt), desc(signups.id)];
  const rows = await db.select().from(signups).where(where).orderBy(...order).limit(q.limit).offset(q.offset);
  const total = await db
    .select({ n: sql<number>`count(*)` })
    .from(signups)
    .where(where);
  const ranks = q.kind === "user" ? await ranksFor(env, rows.map((r) => r.id)) : new Map<string, number>();
  return { rows: rows.map((r) => dto(r, ranks.get(r.id) ?? null)), total: total[0]?.n ?? 0 };
}

/** Everything of one kind as a spreadsheet-safe CSV (formula characters are neutralised by the shared cell escaper). */
export async function exportSignupsCsv(env: Env, kind: SignupKind): Promise<string> {
  const db = createDb(env);
  // Whoever removed themselves is left out: this file is what a mailing is made from, and they must not be mailed.
  const rows = await db
    .select()
    .from(signups)
    .where(kind === "user" ? and(eq(signups.kind, kind), sql`${signups.unsubscribedAt} IS NULL`) : eq(signups.kind, kind))
    // people: the order they signed up in (the first row is number 1, the first person to invite); companies: newest first
    .orderBy(...(kind === "user" ? [asc(signups.createdAt), asc(signups.id)] : [desc(signups.createdAt)]));
  const iso = (s: number | null) => (s ? new Date(s * 1000).toISOString() : "");
  const head =
    kind === "user"
      ? ["Nummer", "E-mailadres", "Aangemeld op", "Welkomstmail verstuurd", "Taal", "Interesses", "Gewenste activiteit", "Bron", "Medium", "Campagne", "Advertentie", "Via site", "Versie melding"]
      : ["Bedrijf", "Contactpersoon", "E-mailadres", "Website", "Bericht", "Aangemeld op", "Status", "Bron", "Campagne", "Via site"];
  const lines = [toCsvLine(head)];
  let n = 0;
  for (const r of rows) {
    n++;
    lines.push(
      toCsvLine(
        kind === "user"
          ? [n, r.email, iso(r.createdAt), iso(r.welcomeSentAt), r.language, parseInterests(r.interests).join(", "), r.wish, r.utmSource, r.utmMedium, r.utmCampaign, r.utmContent, r.referrer, r.consentVersion]
          : [r.company, r.name, r.email, r.website, r.message, iso(r.createdAt), r.status === "handled" ? "afgehandeld" : "nieuw", r.utmSource, r.utmCampaign, r.referrer],
      ),
    );
  }
  return CSV_BOM + lines.join("\r\n") + "\r\n";
}

export interface SignupStats {
  users: { total: number; today: number; week: number };
  businesses: { total: number; open: number; week: number };
  perDay: { day: string; users: number; businesses: number }[];
  sources: { source: string; campaign: string; views: number; users: number; businesses: number }[];
  views: { total: number; week: number };
  /** What the people on the list said they want (only the ones who answered and are still on the list). */
  answers: { total: number; interests: { key: string; count: number }[]; wishes: { text: string; at: number }[]; languages: { lang: string; count: number }[] };
  tableReady: boolean;
}

/** Totals, the last 30 days, and per advertisement: how many visited the page and how many signed up (the share that did). */
export async function signupStats(env: Env): Promise<SignupStats> {
  const empty: SignupStats = { users: { total: 0, today: 0, week: 0 }, businesses: { total: 0, open: 0, week: 0 }, perDay: [], sources: [], views: { total: 0, week: 0 }, answers: { total: 0, interests: [], wishes: [], languages: [] }, tableReady: false };
  try {
    const [tot, days, src, views, ints, wishes, langs] = await env.DB.batch([
      env.DB.prepare(
        `SELECT
           SUM(kind = 'user') AS users, SUM(kind = 'user' AND created_at > unixepoch() - 86400) AS users_today, SUM(kind = 'user' AND created_at > unixepoch() - 7 * 86400) AS users_week,
           SUM(kind = 'business') AS biz, SUM(kind = 'business' AND status = 'new') AS biz_open, SUM(kind = 'business' AND created_at > unixepoch() - 7 * 86400) AS biz_week
         FROM signups`,
      ),
      env.DB.prepare(
        `SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS day, SUM(kind = 'user') AS users, SUM(kind = 'business') AS businesses
         FROM signups WHERE created_at > unixepoch() - 30 * 86400 GROUP BY day ORDER BY day`,
      ),
      env.DB.prepare(
        `SELECT coalesce(nullif(utm_source, ''), nullif(referrer, ''), '') AS source, coalesce(utm_campaign, '') AS campaign, SUM(kind = 'user') AS users, SUM(kind = 'business') AS businesses
         FROM signups WHERE created_at > unixepoch() - 30 * 86400 GROUP BY source, campaign ORDER BY users + businesses DESC LIMIT 40`,
      ),
      env.DB.prepare(
        `SELECT source, campaign, SUM(views) AS views, SUM(CASE WHEN day >= date('now', '-6 days') THEN views ELSE 0 END) AS week
         FROM landing_daily WHERE day >= date('now', '-29 days') GROUP BY source, campaign`,
      ),
      env.DB.prepare(
        `SELECT j.value AS k, COUNT(*) AS n FROM signups s, json_each(s.interests) j
          WHERE s.kind = 'user' AND s.interests IS NOT NULL AND s.unsubscribed_at IS NULL GROUP BY j.value ORDER BY n DESC`,
      ),
      env.DB.prepare(
        `SELECT wish, answered_at AS at FROM signups WHERE kind = 'user' AND wish IS NOT NULL AND wish <> '' AND unsubscribed_at IS NULL ORDER BY answered_at DESC LIMIT 100`,
      ),
      env.DB.prepare(`SELECT language AS lang, COUNT(*) AS n FROM signups WHERE kind = 'user' AND unsubscribed_at IS NULL GROUP BY language ORDER BY n DESC`),
    ]);
    const t = (tot!.results[0] ?? {}) as Record<string, number | null>;
    const viewRows = (views!.results ?? []) as { source: string; campaign: string; views: number; week: number }[];
    const viewKey = (s: string, c: string) => `${s}\u0000${c}`;
    const viewMap = new Map(viewRows.map((v) => [viewKey(v.source, v.campaign), v.views]));
    const seen = new Set<string>();
    const sources = ((src!.results ?? []) as { source: string; campaign: string; users: number; businesses: number }[]).map((s) => {
      seen.add(viewKey(s.source, s.campaign));
      return { source: s.source, campaign: s.campaign, views: viewMap.get(viewKey(s.source, s.campaign)) ?? 0, users: s.users ?? 0, businesses: s.businesses ?? 0 };
    });
    for (const v of viewRows) if (!seen.has(viewKey(v.source, v.campaign))) sources.push({ source: v.source, campaign: v.campaign, views: v.views, users: 0, businesses: 0 });
    sources.sort((a, b) => b.views + b.users * 5 - (a.views + a.users * 5));
    return {
      users: { total: t.users ?? 0, today: t.users_today ?? 0, week: t.users_week ?? 0 },
      businesses: { total: t.biz ?? 0, open: t.biz_open ?? 0, week: t.biz_week ?? 0 },
      perDay: ((days!.results ?? []) as { day: string; users: number; businesses: number }[]).map((d) => ({ day: d.day, users: d.users ?? 0, businesses: d.businesses ?? 0 })),
      sources: sources.slice(0, 40),
      views: { total: viewRows.reduce((s, v) => s + v.views, 0), week: viewRows.reduce((s, v) => s + (v.week ?? 0), 0) },
      answers: {
        total: ((await env.DB.prepare("SELECT COUNT(*) AS n FROM signups WHERE kind = 'user' AND answered_at IS NOT NULL AND unsubscribed_at IS NULL").first<{ n: number }>())?.n ?? 0),
        interests: ((ints!.results ?? []) as { k: string; n: number }[]).filter((i) => (INTEREST_KEYS as readonly string[]).includes(i.k)).map((i) => ({ key: i.k, count: i.n })),
        wishes: ((wishes!.results ?? []) as { wish: string; at: number }[]).map((w) => ({ text: w.wish, at: w.at })),
        languages: ((langs!.results ?? []) as { lang: string; n: number }[]).map((l) => ({ lang: l.lang, count: l.n })),
      },
      tableReady: true,
    };
  } catch {
    return empty;
  }
}

/**
 * The optional answers after signing up: what they would like to do with friends, and the one activity they want to see. Whitelisted and cut to
 * length here, once. Returns false when nobody is there to take them (the person removed themselves, or the sign-up is gone).
 */
export async function saveAnswers(env: Env, signupId: string, input: { interests?: unknown; wish?: unknown }): Promise<boolean> {
  const wanted = Array.isArray(input.interests) ? input.interests : [];
  const interests = [...new Set(wanted.filter((x): x is InterestKey => typeof x === "string" && (INTEREST_KEYS as readonly string[]).includes(x)))];
  const wish = oneLine(input.wish, 300);
  const res = await env.DB.prepare("UPDATE signups SET interests = ?2, wish = ?3, answered_at = ?4 WHERE id = ?1 AND kind = 'user' AND unsubscribed_at IS NULL")
    .bind(signupId, interests.length ? JSON.stringify(interests) : null, wish || null, Math.floor(Date.now() / 1000))
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Does this look like an id this module made? Used before touching a row by the id in the address. */
export const isSignupId = (v: string): boolean => /^[A-Za-z0-9_-]{10,40}$/.test(v);
