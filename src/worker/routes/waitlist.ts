/**
 * Sign-ups from the public landing page: POST /api/waitlist (and POST /api/waitlist/answers for the two optional questions after it).
 *
 * Open to everyone and reachable while the site is in "binnenkort" mode (see the maintenance middleware in index.ts). It takes the page's plain form
 * post (answered with a redirect back to the page) and JSON from the page's script alike, so it works with and without JavaScript.
 *
 * Careful by design: the answer never tells whether an address was already on the list (a repeat sign-up gets a token that works like a real one and
 * saves nothing); a hidden field catches robots; one address may try a handful of times per ten minutes; and an hour with an absurd number of sign-ups
 * is refused as a whole. Messages come in the language of the page (the `lang` field).
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { checkSignup, fieldMessage, isSignupId, notifyOwnerOfBusiness, saveAnswers, storeSignup, tooManyRecently, type SignupField } from "../lib/signups";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { answersToken, readAnswersToken, sendWelcomeToEmail } from "../lib/signup-mail";
import { copyFor, normLang } from "../lib/landing-i18n";
import { newId } from "../lib/id";
import { CAPTCHA_HEADER, checkCaptcha } from "../lib/captcha";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

type Outcome = { type: "ok"; token?: string } | { type: "fout"; field: SignupField } | { type: "wacht" } | { type: "storing" } | { type: "robot" };

app.post("/", async (c) => {
  const isForm = !(c.req.header("content-type") ?? "").includes("application/json");
  let raw: Record<string, unknown> = {};
  try {
    if (isForm) {
      const body = await c.req.parseBody();
      for (const [k, v] of Object.entries(body)) if (typeof v === "string") raw[k] = v;
    } else {
      const body = (await c.req.json()) as unknown;
      if (body && typeof body === "object" && !Array.isArray(body)) raw = body as Record<string, unknown>;
    }
  } catch {
    raw = {};
  }
  const lang = normLang(raw.lang);
  const say = copyFor(lang);
  const kindWord = raw.kind === "business" ? "bedrijf" : "gebruiker";
  const anchor = kindWord === "bedrijf" ? "#zakelijk" : "#aanmelden";

  const answer = (o: Outcome) => {
    if (isForm) {
      const q = new URLSearchParams({ aangemeld: o.type, soort: kindWord });
      if (o.type === "fout") q.set("veld", o.field);
      if (o.type === "ok" && o.token) q.set("t", o.token);
      if (lang !== "en") q.set("lang", lang);
      return c.redirect(`/?${q.toString()}${anchor}`, 303);
    }
    if (o.type === "ok") return c.json(o.token ? { ok: true, token: o.token } : { ok: true });
    if (o.type === "fout") return c.json({ error: "invalid", field: o.field, message: fieldMessage(o.field, lang) }, 400);
    if (o.type === "wacht") return c.json({ error: "rate_limited", message: say.tooMany }, 429);
    if (o.type === "robot") return c.json({ error: "captcha", message: say.robotCheck }, 400);
    return c.json({ error: "unavailable", message: say.serverTrouble }, 503);
  };

  // A robot fills in every field it sees, including the one people never see: thank it and keep nothing.
  if (typeof raw.nickname === "string" && raw.nickname.trim() !== "") return answer({ type: "ok" });

  try {
    await rateLimit(c.env, "waitlist", clientIp(c.req.raw), 6, 600);
  } catch {
    return answer({ type: "wacht" });
  }

  let own = "";
  try {
    own = new URL(c.env.APP_URL).hostname;
  } catch {
    /* a missing APP_URL only means "no own host to ignore" */
  }
  const checked = checkSignup(raw, own);
  if (!checked.ok) return answer({ type: "fout", field: checked.field });

  // the widget's answer travels in the form itself (its hidden field); the header is for other callers
  const proof = typeof raw["cf-turnstile-response"] === "string" ? raw["cf-turnstile-response"] : c.req.header(CAPTCHA_HEADER);
  if ((await checkCaptcha(c.env, proof, clientIp(c.req.raw), "waitlist")) !== "ok") return answer({ type: "robot" });

  try {
    if (await tooManyRecently(c.env)) return answer({ type: "wacht" });
    const addedId = await storeSignup(c.env, checked.value);
    if (checked.value.kind === "business") {
      // Tell the owner about every company message, also a repeat one (it carries a new message).
      const job = notifyOwnerOfBusiness(c.env, checked.value).catch((e) => console.error("business notice failed", e instanceof Error ? e.message : String(e)));
      try {
        c.executionCtx.waitUntil(job);
      } catch {
        void job; // no execution context (a test): let it run on its own
      }
      return answer({ type: "ok" });
    }
    // The welcome mail goes out right away, after the answer. A repeat sign-up finds nothing left to send, and one that fails here is
    // picked up by the 30-minute cron, so the visitor never waits for it and never sees whether it worked.
    const mail = sendWelcomeToEmail(c.env, checked.value.email);
    try {
      c.executionCtx.waitUntil(mail);
    } catch {
      void mail;
    }
    // The token for the two optional questions. A repeat sign-up gets one that looks the same and saves nothing: nobody can use this to find out who is on the list.
    const token = c.env.ENCRYPTION_KEY ? await answersToken(c.env.ENCRYPTION_KEY, addedId ?? newId()) : undefined;
    return answer({ type: "ok", token });
  } catch (e) {
    console.error("sign-up failed", e instanceof Error ? e.message : String(e));
    return answer({ type: "storing" });
  }
});

/** The two optional questions after a sign-up: what they would like to do with friends, and the one activity they want to see. */
app.post("/answers", async (c) => {
  const isForm = !(c.req.header("content-type") ?? "").includes("application/json");
  let raw: Record<string, unknown> = {};
  try {
    if (isForm) {
      const body = await c.req.parseBody({ all: true });
      raw = body as Record<string, unknown>;
    } else {
      const body = (await c.req.json()) as unknown;
      if (body && typeof body === "object" && !Array.isArray(body)) raw = body as Record<string, unknown>;
    }
  } catch {
    raw = {};
  }
  const lang = normLang(raw.lang);
  const back = (ok: boolean) => {
    const q = new URLSearchParams(ok ? { aangemeld: "ok", soort: "gebruiker", antwoord: "ok" } : {});
    if (lang !== "en") q.set("lang", lang);
    const s = q.toString();
    return c.redirect(`/${s ? `?${s}` : ""}${ok ? "#aanmelden" : ""}`, 303);
  };
  try {
    await rateLimit(c.env, "waitlist-answers", clientIp(c.req.raw), 20, 600);
  } catch {
    return isForm ? back(false) : c.json({ error: "rate_limited", message: copyFor(lang).tooMany }, 429);
  }
  const token = typeof raw.token === "string" ? raw.token : "";
  const id = c.env.ENCRYPTION_KEY && token.length <= 120 ? await readAnswersToken(c.env.ENCRYPTION_KEY, token) : null;
  if (!id) return isForm ? back(false) : c.json({ error: "invalid" }, 400);
  // A token of a sign-up that is not there (a repeat sign-up) answers the same and saves nothing.
  if (isSignupId(id)) {
    try {
      await saveAnswers(c.env, id, { interests: ([] as unknown[]).concat(raw.interests ?? []), wish: raw.wish });
    } catch (e) {
      console.error("saving answers failed", e instanceof Error ? e.message : String(e));
    }
  }
  return isForm ? back(true) : c.json({ ok: true });
});

export default app;
