/**
 * Team log (owner only: this path is not in lib/admin-rbac.ts, so it is owner-only by default). "What is my team doing?": who did what, per person,
 * and "put this back" for the changes that can be put back (see lib/undo.ts).
 *
 *   GET  /api/admin/cc/team-log/people     everybody who works in the admin, with how much they did lately
 *   GET  /api/admin/cc/team-log            the timeline (?person= &q= &only=undoable|reads|denied|changes &before=<at>.<id> &limit=)
 *   GET  /api/admin/cc/team-log/:id        one entry with what putting it back would change
 *   POST /api/admin/cc/team-log/:id/undo   put it back (refused when the thing was changed again in the meantime)
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { audit } from "../lib/audit";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { intParam } from "../lib/query";
import { entryWithPreview, listPeople, timeline, type Only } from "../lib/team-log";
import { applyUndo } from "../lib/undo";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

const ID = /^[A-Za-z0-9_-]{8,40}$/;
const ONLY: readonly Only[] = ["undoable", "reads", "denied", "changes"];

app.get("/people", async (c) => c.json({ people: await listPeople(c.env) }));

app.get("/", async (c) => {
  const person = c.req.query("person") ?? "";
  if (person && !ID.test(person)) throw badRequest("That person is not valid.");
  const only = ONLY.find((o) => o === c.req.query("only")) ?? "";
  let before: { at: number; id: string } | undefined;
  const cursor = c.req.query("before");
  if (cursor) {
    const m = /^(\d{1,12})\.([A-Za-z0-9_-]{8,40})$/.exec(cursor);
    if (!m) throw badRequest("That page is not valid.");
    before = { at: Number(m[1]), id: m[2]! };
  }
  const out = await timeline(c.env, { person: person || undefined, q: c.req.query("q") ?? "", only, before, limit: intParam(c.req.query("limit"), 1, 100, 40) });
  const last = out.entries[out.entries.length - 1];
  return c.json({ entries: out.entries, next: out.more && last ? `${last.at}.${last.id}` : null });
});

app.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) throw notFound("That entry does not exist.");
  const got = await entryWithPreview(c.env, id);
  if (!got) throw notFound("That entry does not exist.");
  return c.json({ entry: got.entry, preview: got.preview });
});

app.post("/:id/undo", async (c) => {
  if (c.get("adminRole") !== "owner") throw forbidden("Only the owner can put a change back.");
  const id = c.req.param("id");
  if (!ID.test(id)) throw notFound("That entry does not exist.");
  const got = await entryWithPreview(c.env, id);
  if (!got) throw notFound("That entry does not exist.");
  if (got.entry.undone) throw conflict("That was already put back.", { code: "already" });
  if (!got.descriptor) throw badRequest("That cannot be put back with one click.");
  // claim it first: two clicks (or two people) can never put the same change back twice
  const me = c.get("adminUserId") ?? null;
  const claim = await c.env.DB.prepare("INSERT OR IGNORE INTO audit_undo (audit_id, undone_by) VALUES (?1, ?2)").bind(id, me).run();
  if ((claim.meta?.changes ?? 0) === 0) throw conflict("That was already put back.", { code: "already" });
  const result = await applyUndo(c.env, got.descriptor);
  if (!result.ok) {
    await c.env.DB.prepare("DELETE FROM audit_undo WHERE audit_id = ?1").bind(id).run();
    throw conflict(result.message, { code: result.code });
  }
  await audit(c, {
    action: "team.undo",
    targetType: got.entry.targetType,
    targetId: got.entry.targetId,
    meta: { label: got.entry.label, undid: got.entry.action, entry: id, by: got.entry.person?.name ?? "" },
  });
  return c.json({ ok: true });
});

export default app;
