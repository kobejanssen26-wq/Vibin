/**
 * Back-ups API — mounted at /api/admin/cc/backups. OWNER ONLY: the path is not in the permission table (lib/admin-rbac.ts), so the gate
 * answers 403 to everybody else, and every handler checks it again. A back-up holds password hashes, authenticator secrets and every
 * contact; it is sealed with the site's ENCRYPTION_KEY, but nobody except the owner gets near it.
 * What a back-up contains, what it does not, and how a restore works: lib/backup.ts and docs/backups.md.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { AppError, badRequest, conflict, forbidden } from "../lib/errors";
import { audit } from "../lib/audit";
import { rateLimitLocal } from "../lib/ratelimit";
import {
  NEVER_BACKED_UP,
  NEVER_RESTORED,
  backupStatus,
  checkFiles,
  createSnapshot,
  exportSnapshot,
  importSnapshot,
  loadSnapshot,
  parseManifest,
  pruneSnapshots,
  restoreSnapshot,
  summarise,
  verifySnapshot,
  type SnapshotRow,
} from "../lib/backup";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
app.use("*", async (c, next) => {
  if (c.get("adminRole") !== "owner") throw forbidden("Back-ups zijn alleen voor de eigenaar.");
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const nowSec = () => Math.floor(Date.now() / 1000);

async function guardNotRunning(env: Env): Promise<void> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM backup_snapshots WHERE status = 'running' AND created_at > ?1").bind(nowSec() - 15 * 60).first<{ n: number }>();
  if ((r?.n ?? 0) > 0) throw conflict("Er loopt al een back-up. Wacht tot die klaar is.");
}

/* ------------------------------- overview ------------------------------- */
app.get("/", async (c) => {
  const [status, rows] = await Promise.all([
    backupStatus(c.env),
    c.env.DB.prepare("SELECT * FROM backup_snapshots ORDER BY created_at DESC, rowid DESC LIMIT 60").all<SnapshotRow>(),
  ]);
  return c.json({
    status,
    snapshots: rows.results.map(summarise),
    notIncluded: [...NEVER_BACKED_UP],
    neverRestored: [...NEVER_RESTORED],
  });
});

/** Just the traffic light (the banner on every admin page for the owner asks for this). */
app.get("/status", async (c) => c.json({ status: await backupStatus(c.env) }));

app.put("/settings", async (c) => {
  const body = await parseBody(c, z.object({ auto: z.boolean() }));
  await c.env.DB.prepare("INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES ('backup_auto', ?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(body.auto ? "1" : "0", nowSec(), actor(c) || null)
    .run();
  await audit(c, { action: "backup.settings", targetType: "backup", meta: { auto: body.auto } });
  return c.json({ ok: true, auto: body.auto });
});

/* ------------------------------- make one ------------------------------- */
app.post("/", async (c) => {
  rateLimitLocal("backup-create", actor(c) || "anon", 12, 60 * 60, c.env);
  const body = await parseBody(c, z.object({ kind: z.enum(["manual", "pre_restore"]).default("manual"), note: z.string().trim().max(300).optional() }));
  await guardNotRunning(c.env);
  try {
    const made = await createSnapshot(c.env, { kind: body.kind, actorId: actor(c) || null, note: body.note || (body.kind === "pre_restore" ? "Herstelpunt vóór het terugzetten van een back-up" : null) });
    const dropped = await pruneSnapshots(c.env);
    await audit(c, { action: "backup.create", targetType: "backup", targetId: made.id, meta: { kind: body.kind, tables: made.manifest.tables.length, rows: made.manifest.tables.reduce((n, t) => n + t.rows, 0), pruned: dropped.length } });
    return c.json({ id: made.id, verify: made.verify, snapshot: summarise(await loadSnapshot(c.env.DB, made.id)) }, 201);
  } catch (e) {
    await audit(c, { action: "backup.create_failed", targetType: "backup", meta: { kind: body.kind, error: e instanceof Error ? e.message.slice(0, 200) : "onbekend" } });
    throw e;
  }
});

/* ------------------------------- the stored files ------------------------------- */
app.get("/files-check", async (c) => {
  rateLimitLocal("backup-files-check", actor(c) || "anon", 60, 10 * 60, c.env);
  const after = c.req.query("after") ?? null;
  const result = await checkFiles(c.env, after && /^[\w-]{1,64}$/.test(after) ? after : null, 100);
  if (!after) await audit(c, { action: "backup.files_check", targetType: "backup", meta: { firstBatch: result.checked, problems: result.problems.length } });
  return c.json(result);
});

/* ------------------------------- import a file ------------------------------- */
app.put("/import", async (c) => {
  rateLimitLocal("backup-import", actor(c) || "anon", 6, 60 * 60, c.env);
  await guardNotRunning(c.env);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) throw badRequest("Er is geen bestand ontvangen.");
  const made = await importSnapshot(c.env, bytes, actor(c) || null);
  await audit(c, { action: "backup.import", targetType: "backup", targetId: made.id, meta: { tables: made.manifest.tables.length, alreadyThere: made.alreadyThere } });
  return c.json({ id: made.id, alreadyThere: made.alreadyThere, verify: made.verify, snapshot: summarise(await loadSnapshot(c.env.DB, made.id)) }, made.alreadyThere ? 200 : 201);
});

/* ------------------------------- one back-up ------------------------------- */
app.get("/:id", async (c) => {
  const row = await loadSnapshot(c.env.DB, c.req.param("id"));
  const summary = summarise(row);
  let tables: Array<{ name: string; rows: number; restored: boolean }> = [];
  let migrations = 0;
  try {
    const m = parseManifest(row.manifest);
    tables = m.tables.map((t) => ({ name: t.name, rows: t.rows, restored: !NEVER_RESTORED.has(t.name) }));
    migrations = m.migrations.length;
  } catch {
    /* a failed back-up has no manifest */
  }
  return c.json({ snapshot: summary, tables, migrations });
});

app.post("/:id/verify", async (c) => {
  rateLimitLocal("backup-verify", actor(c) || "anon", 30, 10 * 60, c.env);
  const id = c.req.param("id");
  await loadSnapshot(c.env.DB, id);
  const result = await verifySnapshot(c.env, id);
  await audit(c, { action: "backup.verify", targetType: "backup", targetId: id, meta: { ok: result.ok, parts: result.parts, rows: result.rows, problems: result.problems.length } });
  return c.json(result);
});

app.get("/:id/download", async (c) => {
  rateLimitLocal("backup-download", actor(c) || "anon", 10, 60 * 60, c.env);
  const id = c.req.param("id");
  const row = await loadSnapshot(c.env.DB, id);
  const bytes = await exportSnapshot(c.env, id);
  const d = new Date(row.created_at * 1000);
  const stamp = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}`;
  await audit(c, { action: "backup.download", targetType: "backup", targetId: id, meta: { bytes: bytes.length } });
  return new Response(bytes, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(bytes.length),
      "content-disposition": `attachment; filename="vibin-backup-${stamp}.vibinbackup"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "cross-origin-resource-policy": "same-origin",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
});

/** `dryRun: true` loads the back-up next to the live data and says what would change; nothing live is touched. Applying needs the typed word and a recent restore point. */
app.post("/:id/restore", async (c) => {
  rateLimitLocal("backup-restore", actor(c) || "anon", 12, 60 * 60, c.env);
  const id = c.req.param("id");
  const body = await parseBody(c, z.object({ dryRun: z.boolean(), confirm: z.string().max(40).optional(), restorePointId: z.string().max(64).optional() }));
  if (!body.dryRun && body.confirm !== "HERSTEL") throw badRequest('Typ het woord HERSTEL om te bevestigen dat je de gegevens wilt terugzetten.');
  await guardNotRunning(c.env);
  try {
    const plan = await restoreSnapshot(c.env, id, { dryRun: body.dryRun, restorePointId: body.restorePointId ?? null });
    await audit(c, {
      action: body.dryRun ? "backup.restore_preview" : "backup.restore",
      targetType: "backup",
      targetId: id,
      meta: { ...plan.totals, tables: plan.tables.length, restorePoint: plan.restorePointId ?? null },
    });
    return c.json(plan);
  } catch (e) {
    if (!body.dryRun) await audit(c, { action: "backup.restore_failed", targetType: "backup", targetId: id, meta: { error: e instanceof Error ? e.message.slice(0, 200) : "onbekend" } });
    throw e instanceof AppError ? e : e;
  }
});

app.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await loadSnapshot(c.env.DB, id);
  if (row.status === "running" && nowSec() - row.created_at < 15 * 60) throw conflict("Deze back-up wordt nog gemaakt.");
  if (row.status === "ok") {
    const other = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM backup_snapshots WHERE status = 'ok' AND id <> ?1").bind(id).first<{ n: number }>();
    if ((other?.n ?? 0) === 0) throw conflict("Dit is je enige geslaagde back-up; die bewaar ik.");
  }
  await c.env.DB.batch([c.env.DB.prepare("DELETE FROM backup_parts WHERE snapshot_id = ?1").bind(id), c.env.DB.prepare("DELETE FROM backup_snapshots WHERE id = ?1").bind(id)]);
  await audit(c, { action: "backup.delete", targetType: "backup", targetId: id, meta: { kind: row.kind } });
  return c.json({ ok: true });
});

export default app;
