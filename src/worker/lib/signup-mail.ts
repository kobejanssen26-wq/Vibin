/**
 * The welcome mail for everyone who signs up on the landing page ("You're on the list").
 *
 * - One mail per person, ever: the sign-up itself sends it, and a 30-minute cron sends it to everyone who has not had it yet (people who signed up
 *   before this mail existed, and mails that failed). A claim on the row (`welcome_claimed_at`, `welcome_attempts`) makes sure two runs never
 *   mail the same person, and the provider's idempotency key covers a crash between "sent" and "written down".
 * - Every mail carries a link to remove the address (HMAC-signed, nothing to store), also as a one-click List-Unsubscribe header. Someone who
 *   removed themselves is never mailed again, and a later sign-up with that address does not bring them back (nobody can re-add somebody else).
 * - Never in a test or development setup: outside production no external system is contacted (see deliverEmail), the result is mocked.
 * - The owner can switch it off (Admin → Aanmeldingen), send themselves a test copy and send the waiting mails right away.
 */
import { companyLine } from "@shared/company";
import type { Env } from "../env";
import { deliverEmail } from "./email";
import { signOptOut, verifyOptOut } from "./outreach-core";
import { fill, MAIL, normLang, type Lang } from "./landing-i18n";
import { CONTACT_EMAIL } from "./signups";
import { getSetting, SETTINGS } from "./system-settings";

/** After this many failed tries the cron stops; the owner can still retry from the admin page. */
export const WELCOME_MAX_ATTEMPTS = 5;
/** Mails per run. Small on purpose: a Worker run may only make so many requests (a free plan allows 50, a mail takes three). */
export const WELCOME_BATCH = 12;
const CLAIM_TTL_SECONDS = 600;

export const WELCOME_SUBJECT = MAIL.en.subject;
/** The thank-you for being early. One line, so it is easy to change (per language: see MAIL in landing-i18n.ts). */
export const EARLY_ACCESS_LINE = MAIL.en.bonus;

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Our own texts: an apostrophe may stay. */
const tx = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface WelcomeMail {
  subject: string;
  text: string;
  html: string;
}

/** The mail, as plain text and as HTML (inline styles and tables only, the way mail programs want it), in the person's language. `email` and the links are escaped. */
export function renderWelcomeMail(o: { email: string; optoutUrl: string; siteUrl: string; lang?: Lang; answersUrl?: string; shareUrl?: string; testNote?: boolean }): WelcomeMail {
  const m = MAIL[normLang(o.lang)];
  const site = o.siteUrl.replace(/\/+$/, "");
  const subject = (o.testNote ? "[TEST] " : "") + m.subject;
  const why = fill(m.why, { email: o.email });
  const text = [
    m.title,
    "",
    m.thanks,
    "",
    `${m.bonusLabel} ${m.bonus}`,
    "",
    ...(o.shareUrl ? [m.shareLine, o.shareUrl, ""] : []),
    ...(o.answersUrl ? [m.askLine, o.answersUrl, ""] : []),
    m.bye,
    "",
    m.team,
    "vibin.be",
    "",
    "--",
    `${why} ${m.remove} ${m.removeHere}: ${o.optoutUrl}`,
    ...(companyLine() ? [companyLine()] : []),
    "",
  ].join("\n");

  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const para = (inner: string): string => `<p style="margin:0 0 18px">${inner}</p>`;
  const link = (href: string, label: string): string => `<a href="${esc(href)}" style="color:#3155ff;font-weight:600">${tx(label)}</a>`;
  const html = `<!doctype html>
<html lang="${normLang(o.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${tx(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f3fa">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f1f3fa">${tx(m.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3fa"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#101426;padding:20px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px"><img src="${esc(site)}/icons/icon-192.png" width="40" height="40" alt="" style="display:block;border-radius:10px;border:0"></td>
<td style="font:700 22px/1 ${font};letter-spacing:.5px;color:#f7f8fc">VIBIN</td></tr></table></td></tr>
<tr><td style="padding:30px 28px 10px;font:16px/1.6 ${font};color:#2a3050">
<h1 style="margin:0 0 14px;font:800 26px/1.2 ${font};color:#0b0e1c">${tx(m.title)}</h1>
${para(tx(m.thanks))}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td style="background:#f3fbd9;border-left:4px solid #b8f23d;border-radius:8px;padding:13px 16px;font:16px/1.5 ${font};color:#1c2410"><b>${tx(m.bonusLabel)}</b> ${tx(m.bonus)}</td></tr></table>
${o.shareUrl ? para(`${tx(m.shareLine)}<br>${link(o.shareUrl, m.shareLink)}`) : ""}
${o.answersUrl ? para(`${tx(m.askLine)}<br>${link(o.answersUrl, m.askLink)}`) : ""}
${para(tx(m.bye))}
<p style="margin:0 0 6px;font-weight:700;color:#0b0e1c">${tx(m.team)}</p>
</td></tr>
<tr><td style="padding:18px 28px 26px;font:12px/1.55 ${font};color:#6b7194;border-top:1px solid #eceff8">
${esc(why).replace("vibin.be", `<a href="${esc(site)}" style="color:#3155ff">vibin.be</a>`)} ${tx(m.remove)} <a href="${esc(o.optoutUrl)}" style="color:#3155ff">${tx(m.removeHere)}</a>.${companyLine() ? `<br>${tx(companyLine())}` : ""}
</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/* ------------------------------------------------------------------------------------------ *
 * The remove-me link
 * ------------------------------------------------------------------------------------------ */

/** The token in the link: the sign-up's id, domain-separated from the outreach tokens, signed with the site's key. */
export const optoutToken = (secret: string, signupId: string): Promise<string> => signOptOut(secret, `su-${signupId}`);

export async function readOptoutToken(secret: string, token: string): Promise<string | null> {
  const id = await verifyOptOut(secret, token);
  return id && id.startsWith("su-") && id.length > 3 ? id.slice(3) : null;
}

/** The token in the "answer two questions" link of the mail and of the page: the sign-up's id, domain-separated again. */
export const answersToken = (secret: string, signupId: string): Promise<string> => signOptOut(secret, `an-${signupId}`);

export async function readAnswersToken(secret: string, token: string): Promise<string | null> {
  const id = await verifyOptOut(secret, token);
  return id && id.startsWith("an-") && id.length > 3 ? id.slice(3) : null;
}

const RESERVED_DOMAIN = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;

/** Not a real mailbox for sure (reserved test domains): mailing these only hurts the sender's reputation. */
export function isMailableAddress(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  return !RESERVED_DOMAIN.test(email.slice(at + 1));
}

/* ------------------------------------------------------------------------------------------ *
 * Sending
 * ------------------------------------------------------------------------------------------ */

export type Blocker = "off" | "no_provider" | "not_configured";

/** Why nothing can be sent right now (null = all well). */
export async function welcomeBlocker(env: Env): Promise<Blocker | null> {
  if (!env.ENCRYPTION_KEY || !env.APP_URL) return "not_configured";
  if (env.APP_ENV === "production" && !env.EMAIL_API_KEY) return "no_provider";
  if ((await getSetting(env, SETTINGS.signupWelcomeMail)) === "0") return "off";
  return null;
}

const from = (env: Env): string => env.EMAIL_FROM || `VIBIN <${CONTACT_EMAIL}>`;
const base = (env: Env): string => env.APP_URL.replace(/\/+$/, "");
const nowSec = (): number => Math.floor(Date.now() / 1000);

const unsubscribeHeaders = (url: string): Record<string, string> => ({
  "List-Unsubscribe": `<${url}>, <mailto:${CONTACT_EMAIL}?subject=Unsubscribe>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

export type SendResult = "sent" | "failed" | "skipped" | "busy" | "blocked";

/** A row this run holds the claim on. */
type Claimed = { id: string; email: string; language: string };

/**
 * Take the claim on one person (by id or by address): only a person who is on the list, not mailed yet, not removed, not given up on,
 * and not being mailed by another run right now. `welcome_attempts` counts every start, so "1" means "mailed at the first try".
 */
async function claim(env: Env, by: { id: string } | { email: string }): Promise<Claimed | null> {
  const col = "id" in by ? "id" : "email";
  const val = "id" in by ? by.id : by.email;
  const now = nowSec();
  return env.DB.prepare(
    `UPDATE signups SET welcome_claimed_at = ?1, welcome_attempts = welcome_attempts + 1
      WHERE ${col} = ?2 AND kind = 'user' AND welcome_sent_at IS NULL AND unsubscribed_at IS NULL
        AND welcome_attempts < ?3 AND (welcome_claimed_at IS NULL OR welcome_claimed_at < ?4)
      RETURNING id, email, language`,
  )
    .bind(now, val, WELCOME_MAX_ATTEMPTS, now - CLAIM_TTL_SECONDS)
    .first<Claimed>();
}

async function sendClaimed(env: Env, row: Claimed): Promise<SendResult> {
  if (!isMailableAddress(row.email)) {
    await env.DB.prepare("UPDATE signups SET welcome_claimed_at = NULL, welcome_attempts = ?2, welcome_error = ?3 WHERE id = ?1")
      .bind(row.id, WELCOME_MAX_ATTEMPTS, "Skipped: not a real mailbox (reserved test domain)")
      .run();
    return "skipped";
  }
  const lang = normLang(row.language);
  const optoutUrl = `${base(env)}/optout/s/${await optoutToken(env.ENCRYPTION_KEY!, row.id)}`;
  const answersUrl = `${base(env)}/answers/${await answersToken(env.ENCRYPTION_KEY!, row.id)}?lang=${lang}`;
  const shareUrl = `${base(env)}/?utm_source=share&utm_medium=mail&lang=${lang}`;
  const mail = renderWelcomeMail({ email: row.email, optoutUrl, siteUrl: base(env), lang, answersUrl, shareUrl });
  let result: Awaited<ReturnType<typeof deliverEmail>>;
  try {
    result = await deliverEmail(env, {
      from: from(env),
      to: row.email,
      originalTo: row.email,
      replyTo: CONTACT_EMAIL,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: unsubscribeHeaders(optoutUrl),
      idempotencyKey: `welcome-${row.id}`,
    });
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message.slice(0, 120) : "unknown error", retryable: true };
  }
  if (result.ok) {
    await env.DB.prepare("UPDATE signups SET welcome_sent_at = ?2, welcome_claimed_at = NULL, welcome_error = NULL WHERE id = ?1").bind(row.id, nowSec()).run();
    return "sent";
  }
  await env.DB.prepare("UPDATE signups SET welcome_claimed_at = NULL, welcome_error = ?2 WHERE id = ?1").bind(row.id, result.error.slice(0, 200)).run();
  return "failed";
}

/** The mail for one person who just signed up (a repeat sign-up finds nothing to claim and sends nothing). Never throws. */
export async function sendWelcomeToEmail(env: Env, email: string): Promise<SendResult> {
  try {
    if (await welcomeBlocker(env)) return "blocked";
    const row = await claim(env, { email });
    return row ? await sendClaimed(env, row) : "busy";
  } catch (e) {
    console.error("welcome mail failed", e instanceof Error ? e.message : String(e));
    return "failed";
  }
}

export interface PendingRun {
  sent: number;
  failed: number;
  skipped: number;
  /** How many are still waiting after this run. */
  left: number;
  blocked: Blocker | null;
}

/** Send to the people who have not had the mail yet, oldest first, at most `limit` per run. `retryFailed` also gives the ones that ran out of tries another go. */
export async function sendPendingWelcomes(env: Env, opts: { limit?: number; retryFailed?: boolean } = {}): Promise<PendingRun> {
  const run: PendingRun = { sent: 0, failed: 0, skipped: 0, left: 0, blocked: null };
  run.blocked = await welcomeBlocker(env);
  if (run.blocked) {
    run.left = (await welcomeStatus(env)).waiting;
    return run;
  }
  if (opts.retryFailed) {
    await env.DB.prepare(
      `UPDATE signups SET welcome_attempts = 0, welcome_error = NULL
        WHERE kind = 'user' AND welcome_sent_at IS NULL AND unsubscribed_at IS NULL AND welcome_attempts >= ?1 AND coalesce(welcome_error, '') NOT LIKE 'Skipped%'`,
    )
      .bind(WELCOME_MAX_ATTEMPTS)
      .run();
  }
  const limit = Math.max(1, Math.min(opts.limit ?? WELCOME_BATCH, 50));
  const { results } = await env.DB.prepare(
    `SELECT id FROM signups
      WHERE kind = 'user' AND welcome_sent_at IS NULL AND unsubscribed_at IS NULL AND welcome_attempts < ?1
        AND (welcome_claimed_at IS NULL OR welcome_claimed_at < ?2)
      ORDER BY created_at, id LIMIT ?3`,
  )
    .bind(WELCOME_MAX_ATTEMPTS, nowSec() - CLAIM_TTL_SECONDS, limit)
    .all<{ id: string }>();
  let first = true;
  for (const { id } of results ?? []) {
    const row = await claim(env, { id });
    if (!row) continue;
    // The mail provider allows about two requests a second: with the real provider, leave a little room between two mails.
    if (!first && env.APP_ENV === "production") await new Promise((done) => setTimeout(done, 600));
    first = false;
    const r = await sendClaimed(env, row);
    if (r === "sent") run.sent++;
    else if (r === "skipped") run.skipped++;
    else run.failed++;
  }
  run.left = (await welcomeStatus(env)).waiting;
  return run;
}

/** The 30-minute cron: sweep up whoever has not had the mail (people from before this existed, a provider that was down). */
export async function runWelcomeTick(env: Env): Promise<void> {
  await sendPendingWelcomes(env, { limit: WELCOME_BATCH });
}

/** A copy of the mail to the owner's own address, to see exactly what people get. Marked [TEST]; its remove-me link works but changes nothing. */
export async function sendWelcomeTest(env: Env, to: string, lang: Lang = "en"): Promise<{ ok: true; mock: boolean } | { ok: false; error: string }> {
  if (!env.ENCRYPTION_KEY || !env.APP_URL) return { ok: false, error: "The site's secret key (ENCRYPTION_KEY) or address (APP_URL) is not set." };
  if (env.APP_ENV === "production" && !env.EMAIL_API_KEY) return { ok: false, error: "No mail provider is set up yet (EMAIL_API_KEY)." };
  const optoutUrl = `${base(env)}/optout/s/${await optoutToken(env.ENCRYPTION_KEY, "test-copy")}`;
  const answersUrl = `${base(env)}/answers/${await answersToken(env.ENCRYPTION_KEY, "test-copy")}`;
  const shareUrl = `${base(env)}/?utm_source=share&utm_medium=mail`;
  const mail = renderWelcomeMail({ email: to, optoutUrl, siteUrl: base(env), lang, answersUrl, shareUrl, testNote: true });
  const r = await deliverEmail(env, {
    from: from(env),
    to,
    originalTo: to,
    replyTo: CONTACT_EMAIL,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    headers: unsubscribeHeaders(optoutUrl),
    idempotencyKey: `welcome-test-${Date.now()}`,
  });
  return r.ok ? { ok: true, mock: env.APP_ENV !== "production" } : { ok: false, error: r.error };
}

export interface WelcomeStatus {
  enabled: boolean;
  blocker: Blocker | null;
  sent: number;
  waiting: number;
  failed: number;
  /** Addresses nobody can read (reserved test domains): never mailed, not a fault. */
  skipped: number;
  unsubscribed: number;
  batch: number;
}

export async function welcomeStatus(env: Env): Promise<WelcomeStatus> {
  const blocker = await welcomeBlocker(env);
  const enabled = (await getSetting(env, SETTINGS.signupWelcomeMail)) !== "0";
  try {
    const r = await env.DB.prepare(
      `SELECT SUM(welcome_sent_at IS NOT NULL) AS sent,
              SUM(welcome_sent_at IS NULL AND unsubscribed_at IS NULL AND welcome_attempts < ?1) AS waiting,
              SUM(welcome_sent_at IS NULL AND unsubscribed_at IS NULL AND welcome_attempts >= ?1 AND coalesce(welcome_error, '') NOT LIKE 'Skipped%') AS failed,
              SUM(welcome_sent_at IS NULL AND unsubscribed_at IS NULL AND welcome_attempts >= ?1 AND coalesce(welcome_error, '') LIKE 'Skipped%') AS skipped,
              SUM(unsubscribed_at IS NOT NULL) AS unsubscribed
         FROM signups WHERE kind = 'user'`,
    )
      .bind(WELCOME_MAX_ATTEMPTS)
      .first<Record<string, number | null>>();
    return { enabled, blocker, sent: r?.sent ?? 0, waiting: r?.waiting ?? 0, failed: r?.failed ?? 0, skipped: r?.skipped ?? 0, unsubscribed: r?.unsubscribed ?? 0, batch: WELCOME_BATCH };
  } catch {
    return { enabled, blocker, sent: 0, waiting: 0, failed: 0, skipped: 0, unsubscribed: 0, batch: WELCOME_BATCH };
  }
}
