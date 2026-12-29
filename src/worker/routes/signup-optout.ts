/**
 * "Remove me from the list": GET /optout/s/:token shows a confirm button, POST /optout/s/:token removes the address.
 *
 * The link is in every welcome mail. A GET never changes anything (mail scanners and link previews open every URL in a mail); the one-click
 * `List-Unsubscribe-Post` of mail programs sends the POST. The token is an HMAC over the sign-up's id, so it cannot be guessed or forged.
 * The row stays as a "do not mail" note (no new welcome mail, not counted on the page); only the owner can delete it for good.
 * The page speaks the language the person used when they signed up.
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { readOptoutToken } from "../lib/signup-mail";
import { isSignupId } from "../lib/signups";
import { fill, normLang, PAGES, type Lang } from "../lib/landing-i18n";
import { shell } from "./signup-pages";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

async function languageOf(env: Env, id: string): Promise<Lang> {
  try {
    const row = await env.DB.prepare("SELECT language FROM signups WHERE id = ?1").bind(id).first<{ language: string }>();
    return normLang(row?.language);
  } catch {
    return "en";
  }
}

async function handle(c: import("hono").Context<Ctx>, commit: boolean): Promise<Response> {
  const html = (lang: Lang, title: string, body: string, status = 200) =>
    c.html(shell(lang, title, body), status as 200, { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
  await rateLimit(c.env, "optout-s", clientIp(c.req.raw), 40, 3600);

  const token = c.req.param("token") ?? "";
  const id = c.env.ENCRYPTION_KEY && token.length <= 120 ? await readOptoutToken(c.env.ENCRYPTION_KEY, token) : null;
  if (!id || !isSignupId(id)) {
    const p = PAGES[normLang(c.req.query("lang"))];
    return html(normLang(c.req.query("lang")), p.invalidTitle, `<h1>${p.invalidTitle}</h1><p>${p.invalidText}</p>`, 400);
  }
  const lang = await languageOf(c.env, id);
  const p = PAGES[lang];
  if (!commit) {
    return html(lang, p.removeTitle, `<h1>${p.removeTitle}</h1><p>${p.removeText}</p>\n<form method="post"><button type="submit">${p.removeButton}</button></form>`);
  }
  // Idempotent: a second click, or a person the owner already deleted, gets the same answer.
  await c.env.DB.prepare("UPDATE signups SET unsubscribed_at = coalesce(unsubscribed_at, ?2) WHERE id = ?1 AND kind = 'user'")
    .bind(id, Math.floor(Date.now() / 1000))
    .run();
  return html(lang, p.removedTitle, `<h1>${p.removedTitle}</h1><p>${p.removedText}</p><p>${fill(p.removedMistake, { mail: '<a href="mailto:contact@vibin.be">contact@vibin.be</a>' })}</p>`);
}

app.get("/:token", (c) => handle(c, false));
app.post("/:token", (c) => handle(c, true));

export default app;
