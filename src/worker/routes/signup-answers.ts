/**
 * "Two quick questions": GET /answers/:token shows them, POST /answers/:token saves the answers. The link is in the welcome mail, so people who
 * skipped the questions on the page (and everyone who signed up before they existed) can still answer. The token is an HMAC over the sign-up's id.
 * Both questions are optional; the page is in the language the person used.
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { readAnswersToken } from "../lib/signup-mail";
import { isSignupId, parseInterests, saveAnswers } from "../lib/signups";
import { copyFor, INTEREST_KEYS, normLang, PAGES, type Lang } from "../lib/landing-i18n";
import { shell } from "./signup-pages";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

async function handle(c: import("hono").Context<Ctx>, commit: boolean): Promise<Response> {
  const page = (lang: Lang, title: string, body: string, status = 200) =>
    c.html(shell(lang, title, body), status as 200, { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
  await rateLimit(c.env, "answers-page", clientIp(c.req.raw), 40, 3600);

  const token = c.req.param("token") ?? "";
  const id = c.env.ENCRYPTION_KEY && token.length <= 120 ? await readAnswersToken(c.env.ENCRYPTION_KEY, token) : null;
  const asked = normLang(c.req.query("lang"));
  if (!id || !isSignupId(id)) {
    const p = PAGES[asked];
    return page(asked, p.invalidTitle, `<h1>${p.invalidTitle}</h1><p>${p.invalidText}</p>`, 400);
  }
  const row = await c.env.DB.prepare("SELECT language, interests, wish FROM signups WHERE id = ?1").bind(id).first<{ language: string; interests: string | null; wish: string | null }>();
  const lang = c.req.query("lang") ? asked : normLang(row?.language);
  const copy = copyFor(lang);
  const p = PAGES[lang];

  if (commit) {
    const body = await c.req.parseBody({ all: true }).catch(() => ({}) as Record<string, string | File | (string | File)[]>);
    const interests = ([] as unknown[]).concat(body.interests ?? []);
    await saveAnswers(c.env, id, { interests, wish: typeof body.wish === "string" ? body.wish : "" });
    return page(lang, p.answersThanksTitle, `<h1>${esc(p.answersThanksTitle)}</h1><p>${esc(p.answersThanksText)}</p><p class="back"><a href="/?lang=${lang}">${esc(p.home)}</a></p>`);
  }
  const have = new Set(parseInterests(row?.interests ?? null));
  const chips = INTEREST_KEYS.map((k) => `<label class="chip"><input type="checkbox" name="interests" value="${k}"${have.has(k) ? " checked" : ""}><span>${esc(copy.interests[k])}</span></label>`).join("");
  return page(
    lang,
    p.answersTitle,
    `<h1>${esc(p.answersTitle)}</h1><p>${esc(copy.askIntro)}</p>
<form method="post"><fieldset><legend>${esc(copy.askInterests)}</legend><div class="chips">${chips}</div></fieldset>
<label class="l" for="wish">${esc(copy.askWish)}</label><input id="wish" name="wish" type="text" maxlength="300" placeholder="${esc(copy.askWishPlaceholder)}" value="${esc(row?.wish ?? "")}" autocomplete="off">
<button type="submit">${esc(copy.askSend)}</button></form>`,
  );
}

app.get("/:token", (c) => handle(c, false));
app.post("/:token", (c) => handle(c, true));

export default app;
