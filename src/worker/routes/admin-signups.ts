/**
 * Aanmeldingen: the people who put themselves on the list on the public landing page, and the companies that wrote in.
 * Mounted at /api/admin/cc/signups. Not listed in the permission table (lib/admin-rbac.ts), so it is the OWNER's alone: the list holds
 * e-mail addresses of people who have no account, and nobody else needs them.
 */
import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { signups } from "../db/schema";
import { audit } from "../lib/audit";
import { captureChange } from "../lib/undo";
import { badRequest, conflict, notFound } from "../lib/errors";
import { intParam } from "../lib/query";
import { parseBody } from "../lib/validate";
import { exportSignupsCsv, isSignupId, listSignups, signupStats, type ListQuery, type SignupKind } from "../lib/signups";
import { renderWelcomeMail, sendPendingWelcomes, sendWelcomeTest, welcomeStatus, WELCOME_BATCH } from "../lib/signup-mail";
import { setSetting, SETTINGS } from "../lib/system-settings";
import { LANGS } from "../lib/landing-i18n";
import { rateLimitLocal } from "../lib/ratelimit";
import { ensureSafetySnapshot } from "../lib/backup";
import { PURGE_MAX_AGE } from "../lib/backup-policy";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const kindOf = (raw: string | undefined): SignupKind => (raw === "business" ? "business" : "user");

app.get("/stats", async (c) => c.json(await signupStats(c.env)));

app.get("/", async (c) => {
  const kind = kindOf(c.req.query("kind"));
  const status = c.req.query("status");
  const out = await listSignups(c.env, {
    kind,
    q: c.req.query("q") ?? "",
    status: status === "new" || status === "handled" ? status : undefined,
    mail: (["sent", "waiting", "failed", "unsubscribed"] as const).find((m) => m === c.req.query("mail")) as ListQuery["mail"],
    order: c.req.query("order") === "old" ? "old" : "new",
    limit: intParam(c.req.query("limit"), 1, 100, 25),
    offset: intParam(c.req.query("offset"), 0, 1_000_000, 0),
  });
  return c.json(out);
});

const actor = (c: import("hono").Context<Ctx>) => c.get("adminUserId") ?? "";

/* The welcome mail every new person gets (see lib/signup-mail.ts): state, the text, on/off, a test copy for the owner, and "send the waiting ones now". */
app.get("/mail", async (c) => {
  const site = (c.env.APP_URL || "https://vibin.be").replace(/\/+$/, "");
  const previews = Object.fromEntries(
    LANGS.map((lang) => {
      const sample = renderWelcomeMail({ email: "name@example.com", optoutUrl: `${site}/optout/s/…`, answersUrl: `${site}/answers/…`, shareUrl: `${site}/?utm_source=share&utm_medium=mail`, siteUrl: site, lang });
      return [lang, { subject: sample.subject, text: sample.text }];
    }),
  );
  return c.json({ ...(await welcomeStatus(c.env)), preview: previews.en, previews });
});

app.put("/mail", async (c) => {
  const body = await parseBody(c, z.object({ enabled: z.boolean() }));
  await setSetting(c.env, SETTINGS.signupWelcomeMail, body.enabled ? "1" : "0", actor(c) || null);
  await audit(c, { action: "signups.welcome_toggle", targetType: "signups", meta: { enabled: body.enabled } });
  return c.json(await welcomeStatus(c.env));
});

app.post("/mail/send-pending", async (c) => {
  rateLimitLocal("welcome-send", actor(c) || "anon", 30, 60 * 60, c.env);
  const run = await sendPendingWelcomes(c.env, { limit: WELCOME_BATCH, retryFailed: true });
  await audit(c, { action: "signups.welcome_send", targetType: "signups", meta: { sent: run.sent, failed: run.failed, skipped: run.skipped, left: run.left, blocked: run.blocked } });
  return c.json({ ...run, status: await welcomeStatus(c.env) });
});

/** A copy to the owner's own address only (never a typed-in one: this button must not be a way to send mail to anybody). */
app.post("/mail/test", async (c) => {
  rateLimitLocal("welcome-test", actor(c) || "anon", 10, 60 * 60, c.env);
  const body = await parseBody(c, z.object({ lang: z.enum(LANGS).optional() }));
  const me = await c.env.DB.prepare("SELECT email FROM users WHERE id = ?1").bind(actor(c)).first<{ email: string }>();
  if (!me?.email) throw badRequest("Your account has no email address.");
  const out = await sendWelcomeTest(c.env, me.email, body.lang ?? "en");
  await audit(c, { action: "signups.welcome_test", targetType: "signups", meta: { ok: out.ok, lang: body.lang ?? "en" } });
  return c.json(out);
});

app.get("/export", async (c) => {
  const kind = kindOf(c.req.query("kind"));
  const csv = await exportSignupsCsv(c.env, kind);
  await audit(c, { action: "signups.export", targetType: "signups", meta: { kind, bytes: csv.length } });
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="vibin-${kind === "user" ? "wachtlijst" : "bedrijven"}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});

/** Wipe a whole list (all people, or all companies) after the launch message was sent, or after a flood of rubbish. Asks for the word WISSEN so it cannot happen by accident. */
app.post("/purge", async (c) => {
  const body = await parseBody(c, z.object({ kind: z.enum(["user", "business"]), confirm: z.literal("WISSEN") }));
  // Wiping a list cannot be undone, so a back-up comes first: no back-up, no wiping.
  try {
    await ensureSafetySnapshot(c.env, { actorId: actor(c) || null, note: `Veiligheids-back-up vóór het wissen van alle ${body.kind === "user" ? "wachtlijst-aanmeldingen" : "bedrijfsaanvragen"}`, maxAgeSeconds: PURGE_MAX_AGE });
  } catch (e) {
    await audit(c, { action: "signups.purge_refused", targetType: "signups", meta: { kind: body.kind, why: "no safety back-up" } });
    throw conflict(`Er kon geen veiligheids-back-up gemaakt worden, dus er is niets gewist. ${e instanceof Error ? e.message : ""}`.trim());
  }
  const res = await c.env.DB.prepare("DELETE FROM signups WHERE kind = ?1").bind(body.kind).run();
  const deleted = res.meta?.changes ?? 0;
  await audit(c, { action: "signups.purge", targetType: "signups", meta: { kind: body.kind, deleted } });
  return c.json({ ok: true, deleted });
});

app.patch("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isSignupId(id)) throw notFound("Die aanmelding bestaat niet.");
  const body = await parseBody(c, z.object({ status: z.enum(["new", "handled"]) }));
  const db = createDb(c.env);
  const row = await db.query.signups.findFirst({ where: eq(signups.id, id), columns: { id: true, kind: true, company: true } });
  if (!row) throw notFound("Die aanmelding bestaat niet.");
  if (row.kind !== "business") throw badRequest("Alleen aanvragen van bedrijven hebben een status.");
  const { undo } = await captureChange(c.env, "signups", id, async () => {
    await db
      .update(signups)
      .set({ status: body.status, handledAt: body.status === "handled" ? Math.floor(Date.now() / 1000) : null })
      .where(eq(signups.id, id));
  });
  await audit(c, { action: "signups.status", targetType: "signup", targetId: id, label: row.company ?? "", undo, meta: { status: body.status } });
  return c.json({ ok: true });
});

/** Remove a person from the list (their request, or a mistake). The e-mail address is not written to the log. */
app.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isSignupId(id)) throw notFound("Die aanmelding bestaat niet.");
  const db = createDb(c.env);
  const row = await db.query.signups.findFirst({ where: eq(signups.id, id), columns: { id: true, kind: true } });
  if (!row) throw notFound("Die aanmelding bestaat niet.");
  await db.delete(signups).where(eq(signups.id, id));
  await audit(c, { action: "signups.delete", targetType: "signup", targetId: id, meta: { kind: row.kind } });
  return c.json({ ok: true });
});

export default app;
