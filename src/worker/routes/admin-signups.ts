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
import { badRequest, notFound } from "../lib/errors";
import { intParam } from "../lib/query";
import { parseBody } from "../lib/validate";
import { exportSignupsCsv, isSignupId, listSignups, signupStats, type SignupKind } from "../lib/signups";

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
    limit: intParam(c.req.query("limit"), 1, 100, 25),
    offset: intParam(c.req.query("offset"), 0, 1_000_000, 0),
  });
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
  const row = await db.query.signups.findFirst({ where: eq(signups.id, id), columns: { id: true, kind: true } });
  if (!row) throw notFound("Die aanmelding bestaat niet.");
  if (row.kind !== "business") throw badRequest("Alleen aanvragen van bedrijven hebben een status.");
  await db
    .update(signups)
    .set({ status: body.status, handledAt: body.status === "handled" ? Math.floor(Date.now() / 1000) : null })
    .where(eq(signups.id, id));
  await audit(c, { action: "signups.status", targetType: "signup", targetId: id, meta: { status: body.status } });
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
