/**
 * Sign-ups from the public landing page: POST /api/waitlist.
 *
 * Open to everyone and reachable while the site is in "binnenkort" mode (see the maintenance middleware in index.ts). It takes the page's plain form
 * post (answered with a redirect back to the page) and JSON from the page's script alike, so it works with and without JavaScript.
 *
 * Careful by design: the answer never tells whether an address was already on the list; a hidden field catches robots; one address may try a
 * handful of times per ten minutes; and an hour with an absurd number of sign-ups is refused as a whole.
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { checkSignup, FIELD_MESSAGES, notifyOwnerOfBusiness, storeSignup, tooManyRecently, type SignupField } from "../lib/signups";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { sendWelcomeToEmail } from "../lib/signup-mail";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

type Outcome = { type: "ok" } | { type: "fout"; field: SignupField } | { type: "wacht" } | { type: "storing" };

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
  const kindWord = raw.kind === "business" ? "bedrijf" : "gebruiker";
  const anchor = kindWord === "bedrijf" ? "#zakelijk" : "#aanmelden";

  const answer = (o: Outcome) => {
    if (isForm) {
      const q = new URLSearchParams({ aangemeld: o.type, soort: kindWord });
      if (o.type === "fout") q.set("veld", o.field);
      return c.redirect(`/?${q.toString()}${anchor}`, 303);
    }
    if (o.type === "ok") return c.json({ ok: true });
    if (o.type === "fout") return c.json({ error: "invalid", field: o.field, message: FIELD_MESSAGES[o.field] }, 400);
    if (o.type === "wacht") return c.json({ error: "rate_limited", message: "Too many attempts from this device. Please try again in a few minutes." }, 429);
    return c.json({ error: "unavailable", message: "Something went wrong on our side. Please try again in a few minutes." }, 503);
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

  try {
    if (await tooManyRecently(c.env)) return answer({ type: "wacht" });
    const added = await storeSignup(c.env, checked.value);
    if (checked.value.kind === "business") {
      // Tell the owner about every company message, also a repeat one (it carries a new message).
      const job = notifyOwnerOfBusiness(c.env, checked.value).catch((e) => console.error("business notice failed", e instanceof Error ? e.message : String(e)));
      try {
        c.executionCtx.waitUntil(job);
      } catch {
        void job; // no execution context (a test): let it run on its own
      }
    }
    if (checked.value.kind === "user") {
      // The welcome mail goes out right away, after the answer. A repeat sign-up finds nothing left to send, and one that fails here is
      // picked up by the 30-minute cron, so the visitor never waits for it and never sees whether it worked.
      const mail = sendWelcomeToEmail(c.env, checked.value.email);
      try {
        c.executionCtx.waitUntil(mail);
      } catch {
        void mail;
      }
    }
    void added; // a repeat sign-up looks exactly like a first one: nobody can use this to find out who is on the list
    return answer({ type: "ok" });
  } catch (e) {
    console.error("sign-up failed", e instanceof Error ? e.message : String(e));
    return answer({ type: "storing" });
  }
});

export default app;
