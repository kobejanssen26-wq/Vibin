/**
 * Back-ups (Fase 9).
 *
 * A snapshot is a copy of the tables that matter, made inside the Worker and kept in the database itself, in tables the app never shows to anyone:
 *   - every table of the database except `NEVER_BACKED_UP` (live sign-ins and one-time links — restoring those would revive old sessions —,
 *     the file bytes — too big for a row dump; they are covered by the file check and by D1 Time Travel —, and the back-ups themselves);
 *   - per table the rows are written as lines of JSON (one array per row), cut in parts of ~400 KB, compressed (gzip) and sealed with AES-256-GCM
 *     under the site's ENCRYPTION_KEY (so a downloaded back-up is useless without that key), bound to its table and part number;
 *   - a manifest that says what is in it (tables, columns, row counts, hashes, the migrations that had been applied) — no data and no secrets.
 * The same bytes can be written to ONE file (`.vibinbackup`, a stored zip) and read back by another copy of the site that has the same key:
 * that is the off-site copy and the way to rebuild after a disaster.
 *
 * Restoring never deletes a table and never replaces the database: the snapshot is first loaded into staging tables (nothing live is touched),
 * compared with what is there, and only then applied in ONE transaction that removes the rows that are not in the snapshot and writes the rows
 * that are (same primary key = overwritten). The logs (`NEVER_RESTORED`) are never rewritten. If anything in that transaction fails, nothing changed.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";
import type { Env } from "../env";
import { hasEncryptionKey, openBytes, sealBytes } from "./crypto-box";
import { sha256Hex } from "./doc-store";
import { auditSystem } from "./audit";
import { AppError, badRequest, notFound } from "./errors";
import { newId } from "./id";

export type BackupKind = "daily" | "manual" | "pre_restore" | "imported" | "pre_change";
export type BackupStatus = "running" | "ok" | "failed";

export const FORMAT_VERSION = 1;
/** Never in a snapshot: sessions + one-time links (restoring them would revive old sign-ins), file bytes (too big for a row dump), and the back-ups themselves. */
export const NEVER_BACKED_UP: ReadonlySet<string> = new Set(["admin_sessions", "email_tokens", "guest_tokens", "auth_challenges", "doc_file_chunks", "backup_snapshots", "backup_parts"]);
/** In a snapshot (for reading) but never written back by a restore: a restore must never rewrite history. */
export const NEVER_RESTORED: ReadonlySet<string> = new Set(["audit_log", "audit_undo", "credential_access_log", "db_change_sets", "db_changes"]);

const PAGE_ROWS = 500;
const RAW_PART_BYTES = 400 * 1024;
/** What a part may weigh in the database (a D1 row may hold 2 MB; we stay far below it). */
export const MAX_PART_BYTES = 900 * 1024;
const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STALE_RUNNING_SECONDS = 15 * 60;
const nowSec = () => Math.floor(Date.now() / 1000);
const quote = (name: string) => `"${name}"`;
const stagingOf = (table: string) => `_restore_${table}`;

export const maxBackupBytes = (env: { BACKUP_MAX_MB?: string }): number => Math.max(5, Math.min(500, Number(env.BACKUP_MAX_MB) || 150)) * 1024 * 1024;

/* ------------------------------------------------------------------------------------------ *
 * Manifest
 * ------------------------------------------------------------------------------------------ */

const partMeta = z.object({ table: z.string().regex(SAFE_NAME), part: z.number().int().min(0), rows: z.number().int().min(0), bytes: z.number().int().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const tableMeta = z.object({ name: z.string().regex(SAFE_NAME), columns: z.array(z.string().regex(SAFE_NAME)).min(1).max(100), pk: z.array(z.string().regex(SAFE_NAME)), rows: z.number().int().min(0) });
export const manifestSchema = z.object({
  format: z.literal(FORMAT_VERSION),
  uid: z.string().min(8).max(64),
  createdAt: z.number().int(),
  kind: z.enum(["daily", "manual", "pre_restore", "imported", "pre_change"]),
  migrations: z.array(z.string()).max(2000),
  tables: z.array(tableMeta).max(500),
  parts: z.array(partMeta).max(20000),
  secretsPresent: z.array(z.string()).max(100),
  note: z.string().max(300).nullable(),
});
export type Manifest = z.infer<typeof manifestSchema>;

export interface SnapshotRow {
  id: string;
  uid: string;
  kind: BackupKind;
  status: BackupStatus;
  created_at: number;
  finished_at: number | null;
  created_by: string | null;
  size_bytes: number;
  manifest: string | null;
  error: string | null;
  verified_at: number | null;
  verify_ok: number | null;
  note: string | null;
}

export interface SnapshotSummary {
  id: string;
  kind: BackupKind;
  status: BackupStatus;
  createdAt: number;
  finishedAt: number | null;
  sizeBytes: number;
  tables: number;
  rows: number;
  verifiedAt: number | null;
  verifyOk: boolean | null;
  note: string | null;
  error: string | null;
}

const toArrayBuffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const fromBlob = (v: unknown): Uint8Array => (Array.isArray(v) ? Uint8Array.from(v as number[]) : new Uint8Array((v as ArrayBuffer | null) ?? new ArrayBuffer(0)));
const aadOf = (uid: string, table: string, part: number) => `vibin-backup:${uid}:${table}:${part}`;

export function parseManifest(text: string | null): Manifest {
  if (!text) throw new AppError(409, "backup_no_manifest", "Van deze back-up is geen inhoudsopgave bewaard.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AppError(409, "backup_bad_manifest", "De inhoudsopgave van deze back-up is beschadigd.");
  }
  const parsed = manifestSchema.safeParse(json);
  if (!parsed.success) throw new AppError(409, "backup_bad_manifest", "De inhoudsopgave van deze back-up klopt niet (onbekend formaat).");
  return parsed.data;
}

export function summarise(row: SnapshotRow): SnapshotSummary {
  let tables = 0;
  let rows = 0;
  if (row.manifest) {
    try {
      const m = JSON.parse(row.manifest) as { tables?: Array<{ rows?: number }> };
      tables = m.tables?.length ?? 0;
      rows = (m.tables ?? []).reduce((n, t) => n + (t.rows ?? 0), 0);
    } catch {
      /* summary only */
    }
  }
  const stuck = row.status === "running" && nowSec() - row.created_at > STALE_RUNNING_SECONDS;
  return {
    id: row.id,
    kind: row.kind,
    status: stuck ? "failed" : row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    sizeBytes: row.size_bytes,
    tables,
    rows,
    verifiedAt: row.verified_at,
    verifyOk: row.verify_ok === null ? null : row.verify_ok === 1,
    note: row.note,
    error: stuck ? "De back-up is halverwege gestopt (de server werd onderbroken)." : row.error,
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Tables and parts
 * ------------------------------------------------------------------------------------------ */

export async function listBackupTables(db: D1Database): Promise<string[]> {
  const r = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'd1\\_%' ESCAPE '\\' AND name NOT LIKE '\\_restore\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all<{ name: string }>();
  return r.results.map((x) => x.name).filter((n) => SAFE_NAME.test(n) && !NEVER_BACKED_UP.has(n));
}

export async function tableInfo(db: D1Database, name: string): Promise<{ columns: string[]; pk: string[] }> {
  if (!SAFE_NAME.test(name)) throw new Error("unsafe table name");
  const r = await db.prepare("SELECT name, pk FROM pragma_table_info(?1) ORDER BY cid").bind(name).all<{ name: string; pk: number }>();
  return {
    columns: r.results.map((x) => x.name),
    pk: r.results.filter((x) => x.pk > 0).sort((a, b) => a.pk - b.pk).map((x) => x.name),
  };
}

interface SealedPart {
  rows: number;
  sha256: string;
  sealed: Uint8Array;
}

async function sealPart(env: Env, uid: string, table: string, part: number, lines: string[]): Promise<SealedPart> {
  const gz = gzipSync(strToU8(lines.join("\n")));
  const sha256 = await sha256Hex(gz);
  const sealed = await sealBytes(env, gz, aadOf(uid, table, part));
  if (sealed.length > MAX_PART_BYTES) throw new Error(`a part of ${table} is larger than expected (${sealed.length} bytes)`);
  return { rows: lines.length, sha256, sealed };
}

/** Rows of one table, page by page (rowid cursor — no OFFSET, so a big table stays cheap), as sealed parts. */
async function* dumpTable(env: Env, uid: string, table: string, columns: string[]): AsyncGenerator<SealedPart> {
  const cols = columns.map(quote).join(", ");
  let cursor = Number.MIN_SAFE_INTEGER;
  let part = 0;
  let lines: string[] = [];
  let bytes = 0;
  for (;;) {
    const page = await env.DB.prepare(`SELECT rowid AS __rid, ${cols} FROM ${quote(table)} WHERE rowid > ?1 ORDER BY rowid LIMIT ${PAGE_ROWS}`).bind(cursor).raw<unknown[]>();
    if (page.length === 0) break;
    for (const row of page) {
      const values = row.slice(1);
      for (const v of values) {
        if (Array.isArray(v) || v instanceof ArrayBuffer) throw new Error(`${table} has a binary column; those are not part of a snapshot`);
      }
      const line = JSON.stringify(values);
      lines.push(line);
      bytes += line.length + 1;
      if (bytes >= RAW_PART_BYTES) {
        yield await sealPart(env, uid, table, part++, lines);
        lines = [];
        bytes = 0;
      }
    }
    cursor = Number(page[page.length - 1]![0]);
    if (page.length < PAGE_ROWS) break;
  }
  if (lines.length > 0) yield await sealPart(env, uid, table, part++, lines);
}

async function insertParts(db: D1Database, snapshotId: string, table: string, parts: Array<{ part: number; rows: number; sha256: string; sealed: Uint8Array }>): Promise<void> {
  for (let i = 0; i < parts.length; i += 3) {
    await db.batch(
      parts.slice(i, i + 3).map((p) =>
        db.prepare("INSERT INTO backup_parts (snapshot_id, table_name, part, rows, sha256, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(snapshotId, table, p.part, p.rows, p.sha256, toArrayBuffer(p.sealed)),
      ),
    );
  }
}

async function readPart(db: D1Database, snapshotId: string, table: string, part: number): Promise<Uint8Array | null> {
  const r = await db.prepare("SELECT data FROM backup_parts WHERE snapshot_id = ?1 AND table_name = ?2 AND part = ?3").bind(snapshotId, table, part).first<{ data: unknown }>();
  return r ? fromBlob(r.data) : null;
}

/* ------------------------------------------------------------------------------------------ *
 * Making a snapshot
 * ------------------------------------------------------------------------------------------ */

export interface VerifyResult {
  ok: boolean;
  parts: number;
  rows: number;
  problems: string[];
}

export async function createSnapshot(env: Env, opts: { kind: BackupKind; actorId: string | null; note?: string | null }): Promise<{ id: string; manifest: Manifest; verify: VerifyResult }> {
  if (!hasEncryptionKey(env)) throw new AppError(503, "backup_no_key", "Er is geen ENCRYPTION_KEY ingesteld; zonder die sleutel maak ik geen back-up (hij zou onversleuteld zijn).");
  const db = env.DB;
  const id = newId();
  const created = nowSec();
  const note = opts.note ? opts.note.slice(0, 300) : null;
  await db
    .prepare("INSERT INTO backup_snapshots (id, uid, kind, status, created_at, created_by, note) VALUES (?1, ?1, ?2, 'running', ?3, ?4, ?5)")
    .bind(id, opts.kind, created, opts.actorId, note)
    .run();
  try {
    const limit = maxBackupBytes(env);
    let total = 0;
    const tables: Manifest["tables"] = [];
    const parts: Manifest["parts"] = [];
    for (const name of await listBackupTables(db)) {
      const info = await tableInfo(db, name);
      if (info.columns.length === 0 || info.columns.length > 100) continue;
      let rows = 0;
      let buffer: Array<{ part: number; rows: number; sha256: string; sealed: Uint8Array }> = [];
      let n = 0;
      for await (const p of dumpTable(env, id, name, info.columns)) {
        total += p.sealed.length;
        if (total > limit) throw new AppError(413, "backup_too_big", `De database is groter dan de ingestelde limiet voor een back-up (${Math.round(limit / 1024 / 1024)} MB). Gebruik Cloudflare D1 Time Travel, of verhoog BACKUP_MAX_MB.`);
        rows += p.rows;
        parts.push({ table: name, part: n, rows: p.rows, bytes: p.sealed.length, sha256: p.sha256 });
        buffer.push({ part: n++, ...p });
        if (buffer.length === 3) {
          await insertParts(db, id, name, buffer);
          buffer = [];
        }
      }
      if (buffer.length) await insertParts(db, id, name, buffer);
      tables.push({ name, columns: info.columns, pk: info.pk, rows });
    }
    const manifest: Manifest = {
      format: FORMAT_VERSION,
      uid: id,
      createdAt: created,
      kind: opts.kind,
      migrations: await appliedMigrations(db),
      tables,
      parts,
      secretsPresent: secretNamesPresent(env),
      note,
    };
    await db.prepare("UPDATE backup_snapshots SET manifest = ?2, size_bytes = ?3 WHERE id = ?1").bind(id, JSON.stringify(manifest), total).run();
    // what is stored is read back and checked, so "ok" always means "I have read this back and it is intact"
    const verify = await verifySnapshot(env, id);
    if (!verify.ok) throw new AppError(500, "backup_verify_failed", `De back-up is gemaakt maar de controle klopt niet: ${verify.problems[0] ?? "onbekend"}`);
    await db.prepare("UPDATE backup_snapshots SET status = 'ok', finished_at = ?2 WHERE id = ?1").bind(id, nowSec()).run();
    return { id, manifest, verify };
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    try {
      await db.batch([db.prepare("DELETE FROM backup_parts WHERE snapshot_id = ?1").bind(id), db.prepare("UPDATE backup_snapshots SET status = 'failed', finished_at = ?2, error = ?3 WHERE id = ?1").bind(id, nowSec(), message)]);
    } catch {
      /* the original error is the one that matters */
    }
    throw e;
  }
}

async function appliedMigrations(db: D1Database): Promise<string[]> {
  try {
    return (await db.prepare("SELECT name FROM d1_migrations ORDER BY id").all<{ name: string }>()).results.map((r) => r.name);
  } catch {
    return [];
  }
}

/** Names of the secrets that are set (never their values) — so a restore on another site knows what to set up again. */
export function secretNamesPresent(env: Env): string[] {
  return Object.entries(env as unknown as Record<string, unknown>)
    .filter(([k, v]) => typeof v === "string" && v.length > 0 && /(KEY|TOKEN|SECRET|PASSWORD)/i.test(k))
    .map(([k]) => k)
    .sort();
}

/* ------------------------------------------------------------------------------------------ *
 * Reading a snapshot back (verification, restore)
 * ------------------------------------------------------------------------------------------ */

export async function loadSnapshot(db: D1Database, id: string): Promise<SnapshotRow> {
  const row = await db.prepare("SELECT * FROM backup_snapshots WHERE id = ?1").bind(id).first<SnapshotRow>();
  if (!row) throw notFound("Die back-up bestaat niet.");
  return row;
}

/** Decrypt + decompress one part and check its hash and row count. Throws a Dutch message that says what is wrong. */
export async function openPart(env: Env, snapshot: { id: string; uid: string }, meta: Manifest["parts"][number]): Promise<string[]> {
  const sealed = await readPart(env.DB, snapshot.id, meta.table, meta.part);
  if (!sealed) throw new Error(`deel ${meta.table}/${meta.part} ontbreekt`);
  let gz: Uint8Array;
  try {
    gz = await openBytes(env, sealed, aadOf(snapshot.uid, meta.table, meta.part));
  } catch {
    throw new Error(`deel ${meta.table}/${meta.part} kan niet geopend worden (andere sleutel of beschadigd)`);
  }
  if ((await sha256Hex(gz)) !== meta.sha256) throw new Error(`deel ${meta.table}/${meta.part} heeft een andere vingerafdruk dan genoteerd`);
  const text = strFromU8(gunzipSync(gz));
  const lines = text === "" ? [] : text.split("\n");
  if (lines.length !== meta.rows) throw new Error(`deel ${meta.table}/${meta.part} heeft ${lines.length} rijen in plaats van ${meta.rows}`);
  return lines;
}

export async function verifySnapshot(env: Env, id: string): Promise<VerifyResult> {
  const row = await loadSnapshot(env.DB, id);
  const result: VerifyResult = { ok: true, parts: 0, rows: 0, problems: [] };
  let manifest: Manifest;
  try {
    manifest = parseManifest(row.manifest);
  } catch (e) {
    result.ok = false;
    result.problems.push(e instanceof Error ? e.message : String(e));
    await recordVerify(env.DB, id, false);
    return result;
  }
  const perTable = new Map<string, number>();
  for (const meta of manifest.parts) {
    try {
      const lines = await openPart(env, row, meta);
      for (const line of lines) JSON.parse(line); // every row must be readable
      result.parts++;
      result.rows += lines.length;
      perTable.set(meta.table, (perTable.get(meta.table) ?? 0) + lines.length);
    } catch (e) {
      result.ok = false;
      result.problems.push(e instanceof Error ? e.message : String(e));
      if (result.problems.length >= 20) break;
    }
  }
  if (result.ok) {
    for (const t of manifest.tables) {
      if ((perTable.get(t.name) ?? 0) !== t.rows) {
        result.ok = false;
        result.problems.push(`tabel ${t.name} heeft ${perTable.get(t.name) ?? 0} rijen in plaats van ${t.rows}`);
      }
    }
  }
  await recordVerify(env.DB, id, result.ok);
  return result;
}

async function recordVerify(db: D1Database, id: string, ok: boolean): Promise<void> {
  await db.prepare("UPDATE backup_snapshots SET verified_at = ?2, verify_ok = ?3 WHERE id = ?1").bind(id, nowSec(), ok ? 1 : 0).run();
}

/* ------------------------------------------------------------------------------------------ *
 * One file: export and import
 * ------------------------------------------------------------------------------------------ */

const FILE_MAGIC = "vibin-backup";

export async function exportSnapshot(env: Env, id: string): Promise<Uint8Array> {
  const row = await loadSnapshot(env.DB, id);
  if (row.status !== "ok") throw new AppError(409, "backup_not_ok", "Alleen een geslaagde back-up kan gedownload worden.");
  const manifest = parseManifest(row.manifest);
  if (row.size_bytes > 60 * 1024 * 1024) throw new AppError(413, "backup_too_big_to_download", "Deze back-up is te groot om in één bestand te downloaden. Gebruik Cloudflare D1 Time Travel voor zo'n grote database.");
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(JSON.stringify({ magic: FILE_MAGIC, ...manifest }, null, 1)),
  };
  for (const meta of manifest.parts) {
    const sealed = await readPart(env.DB, row.id, meta.table, meta.part);
    if (!sealed) throw new AppError(409, "backup_part_missing", `Deel ${meta.table}/${meta.part} van deze back-up ontbreekt.`);
    files[`parts/${meta.table}.${meta.part}.bin`] = sealed;
  }
  // stored, not compressed: the parts are compressed and sealed already, and a stored zip can never be a decompression bomb when it is read back
  return zipSync(files, { level: 0 });
}

export async function importSnapshot(env: Env, bytes: Uint8Array, actorId: string | null): Promise<{ id: string; manifest: Manifest; verify: VerifyResult; alreadyThere: boolean }> {
  if (!hasEncryptionKey(env)) throw new AppError(503, "backup_no_key", "Er is geen ENCRYPTION_KEY ingesteld; zonder de sleutel van de oorspronkelijke site kan een back-up niet gelezen worden.");
  const limit = maxBackupBytes(env);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw badRequest("Dit is geen VIBIN-back-upbestand.");
  let entries: Record<string, Uint8Array>;
  try {
    let count = 0;
    let declared = 0;
    entries = unzipSync(bytes, {
      filter: (f) => {
        count++;
        declared += f.originalSize;
        // only stored entries (that is how we write them): a "compressed" entry could unpack to anything
        if (f.compression !== 0) throw new Error("compressed entry");
        if (count > 20_500 || f.originalSize > MAX_PART_BYTES + 1024 * 1024 || declared > limit + 2 * 1024 * 1024) throw new Error("too large");
        return /^(manifest\.json|parts\/[A-Za-z0-9_]+\.\d+\.bin)$/.test(f.name);
      },
    });
  } catch {
    throw badRequest("Dit is geen geldig VIBIN-back-upbestand (of het is te groot of is aangepast).");
  }
  const manifestBytes = entries["manifest.json"];
  if (!manifestBytes) throw badRequest("In dit bestand ontbreekt de inhoudsopgave (manifest.json).");
  let manifest: Manifest;
  try {
    const json = JSON.parse(strFromU8(manifestBytes)) as { magic?: string };
    if (json.magic !== FILE_MAGIC) throw new Error("magic");
    manifest = parseManifest(JSON.stringify(json));
  } catch {
    throw badRequest("De inhoudsopgave in dit bestand klopt niet. Is het een VIBIN-back-up?");
  }
  const existing = await env.DB.prepare("SELECT id FROM backup_snapshots WHERE uid = ?1 AND status = 'ok' LIMIT 1").bind(manifest.uid).first<{ id: string }>();
  if (existing) return { id: existing.id, manifest, verify: await verifySnapshot(env, existing.id), alreadyThere: true };

  // every part must be there, the right size and open with THIS site's key — before anything is stored
  const id = newId();
  const sealedByPart = new Map<string, Uint8Array>();
  for (const meta of manifest.parts) {
    const sealed = entries[`parts/${meta.table}.${meta.part}.bin`];
    if (!sealed) throw badRequest(`In dit bestand ontbreekt deel ${meta.table}/${meta.part}.`);
    if (sealed.length !== meta.bytes) throw badRequest(`Deel ${meta.table}/${meta.part} heeft de verkeerde grootte: het bestand is beschadigd of aangepast.`);
    let gz: Uint8Array;
    try {
      gz = await openBytes(env, sealed, aadOf(manifest.uid, meta.table, meta.part));
    } catch {
      throw new AppError(422, "backup_wrong_key", "Deze back-up kan niet geopend worden: hij is met een andere ENCRYPTION_KEY gemaakt of beschadigd. Zet op deze site dezelfde sleutel als op de site waar de back-up gemaakt is.");
    }
    if ((await sha256Hex(gz)) !== meta.sha256) throw badRequest(`Deel ${meta.table}/${meta.part} is beschadigd (andere vingerafdruk dan genoteerd).`);
    sealedByPart.set(`${meta.table}/${meta.part}`, sealed);
  }
  let total = 0;
  for (const s of sealedByPart.values()) total += s.length;
  await env.DB
    .prepare("INSERT INTO backup_snapshots (id, uid, kind, status, created_at, finished_at, created_by, manifest, size_bytes, note) VALUES (?1, ?2, 'imported', 'running', ?3, ?3, ?4, ?5, ?6, ?7)")
    .bind(id, manifest.uid, manifest.createdAt, actorId, JSON.stringify({ ...manifest, kind: "imported" }), total, "Geïmporteerd uit een bestand" + (manifest.note ? ` — ${manifest.note}` : ""))
    .run();
  try {
    const byTable = new Map<string, Array<{ part: number; rows: number; sha256: string; sealed: Uint8Array }>>();
    for (const meta of manifest.parts) {
      const list = byTable.get(meta.table) ?? [];
      list.push({ part: meta.part, rows: meta.rows, sha256: meta.sha256, sealed: sealedByPart.get(`${meta.table}/${meta.part}`)! });
      byTable.set(meta.table, list);
    }
    for (const [table, parts] of byTable) await insertParts(env.DB, id, table, parts);
    const verify = await verifySnapshot(env, id);
    if (!verify.ok) throw new AppError(422, "backup_verify_failed", `De geïmporteerde back-up klopt niet: ${verify.problems[0] ?? "onbekend"}`);
    await env.DB.prepare("UPDATE backup_snapshots SET status = 'ok' WHERE id = ?1").bind(id).run();
    return { id, manifest, verify, alreadyThere: false };
  } catch (e) {
    await env.DB.batch([env.DB.prepare("DELETE FROM backup_parts WHERE snapshot_id = ?1").bind(id), env.DB.prepare("DELETE FROM backup_snapshots WHERE id = ?1").bind(id)]).catch(() => undefined);
    throw e;
  }
}

/* ------------------------------------------------------------------------------------------ *
 * Keeping the number of snapshots in check
 * ------------------------------------------------------------------------------------------ */

export interface PruneItem {
  id: string;
  kind: BackupKind;
  status: BackupStatus;
  createdAt: number;
  sizeBytes: number;
}
export const RETENTION = { daily: 7, weekly: 4, manual: 10, preRestore: 5, preChange: 5, imported: 5, failedDays: 14, maxDays: 90 } as const;

/** Which snapshots may be deleted now. The newest good one is never among them. Pure: easy to test. */
export function pickPrunable(items: PruneItem[], now: number, maxTotalBytes: number): string[] {
  const byNewest = [...items].sort((a, b) => b.createdAt - a.createdAt);
  const good = byNewest.filter((i) => i.status === "ok");
  const protectedIds = new Set<string>(good.length ? [good[0]!.id] : []);
  const drop = new Set<string>();
  const keepNewest = (kind: BackupKind, n: number) => {
    for (const i of good.filter((x) => x.kind === kind).slice(n)) drop.add(i.id);
  };
  // failed or interrupted ones: only worth keeping while someone may want to read the error
  for (const i of byNewest) {
    if (i.status === "failed" && now - i.createdAt > RETENTION.failedDays * 86400) drop.add(i.id);
    if (i.status === "running" && now - i.createdAt > STALE_RUNNING_SECONDS && now - i.createdAt > RETENTION.failedDays * 86400) drop.add(i.id);
  }
  // automatic ones: the newest 7, plus the newest of each of the 4 weeks before that
  const dailies = good.filter((x) => x.kind === "daily");
  const keepDaily = new Set(dailies.slice(0, RETENTION.daily).map((x) => x.id));
  const weeks = new Set<number>();
  for (const d of dailies.slice(RETENTION.daily)) {
    const week = Math.floor(d.createdAt / (7 * 86400));
    if (!weeks.has(week) && weeks.size < RETENTION.weekly) {
      weeks.add(week);
      keepDaily.add(d.id);
    }
  }
  for (const d of dailies) if (!keepDaily.has(d.id)) drop.add(d.id);
  keepNewest("manual", RETENTION.manual);
  keepNewest("pre_restore", RETENTION.preRestore);
  keepNewest("pre_change", RETENTION.preChange);
  keepNewest("imported", RETENTION.imported);
  // the privacy statement promises that deleted data leaves the back-ups too: nothing older than three months stays (but the newest good one)
  for (const i of good) if (now - i.createdAt > RETENTION.maxDays * 86400) drop.add(i.id);
  // too much in total: remove the oldest of what is left (automatic first), never the protected one
  let total = good.filter((i) => !drop.has(i.id)).reduce((n, i) => n + i.sizeBytes, 0);
  if (total > maxTotalBytes) {
    const order: BackupKind[] = ["daily", "imported", "manual", "pre_change", "pre_restore"];
    const candidates = [...good].filter((i) => !drop.has(i.id) && !protectedIds.has(i.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.createdAt - b.createdAt);
    for (const c of candidates) {
      if (total <= maxTotalBytes) break;
      drop.add(c.id);
      total -= c.sizeBytes;
    }
  }
  for (const id of protectedIds) drop.delete(id);
  return [...drop];
}

/**
 * A safety back-up right before something risky (someone gets access to the admin, a whole list is wiped). When a good back-up is already
 * younger than `maxAgeSeconds` that one is as good, and nothing new is made. Throws when a back-up was needed and could not be made.
 */
export async function ensureSafetySnapshot(env: Env, opts: { actorId: string | null; note: string; maxAgeSeconds: number }): Promise<{ made: boolean; id: string }> {
  const newest = await env.DB.prepare("SELECT id, created_at FROM backup_snapshots WHERE status = 'ok' ORDER BY created_at DESC, rowid DESC LIMIT 1").first<{ id: string; created_at: number }>();
  if (newest && nowSec() - newest.created_at < opts.maxAgeSeconds) return { made: false, id: newest.id };
  const made = await createSnapshot(env, { kind: "pre_change", actorId: opts.actorId, note: opts.note });
  try {
    await pruneSnapshots(env);
  } catch {
    /* clearing out old ones can wait for the next run */
  }
  return { made: true, id: made.id };
}

export async function pruneSnapshots(env: Env): Promise<string[]> {
  const rows = (await env.DB.prepare("SELECT id, kind, status, created_at, size_bytes FROM backup_snapshots ORDER BY created_at DESC, rowid DESC").all<{ id: string; kind: BackupKind; status: BackupStatus; created_at: number; size_bytes: number }>()).results;
  const drop = pickPrunable(
    rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, createdAt: r.created_at, sizeBytes: r.size_bytes })),
    nowSec(),
    maxBackupBytes(env) * 2,
  );
  for (const id of drop) await env.DB.batch([env.DB.prepare("DELETE FROM backup_parts WHERE snapshot_id = ?1").bind(id), env.DB.prepare("DELETE FROM backup_snapshots WHERE id = ?1").bind(id)]);
  return drop;
}

/* ------------------------------------------------------------------------------------------ *
 * Status for the screen (and the system overview)
 * ------------------------------------------------------------------------------------------ */

export const STALE_AFTER_HOURS = 36;

export interface BackupStatusInfo {
  keyConfigured: boolean;
  autoEnabled: boolean;
  count: number;
  totalBytes: number;
  lastOk: { id: string; at: number; kind: BackupKind; verified: boolean } | null;
  lastFailed: { at: number; error: string | null } | null;
  running: boolean;
  stale: boolean;
  ageHours: number | null;
}

export async function backupStatus(env: Env): Promise<BackupStatusInfo> {
  const [setting, counts, lastOk, lastFailed, running] = await Promise.all([
    env.DB.prepare("SELECT value FROM system_settings WHERE key = 'backup_auto'").first<{ value: string }>(),
    env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size_bytes), 0) AS bytes FROM backup_snapshots WHERE status = 'ok'").first<{ n: number; bytes: number }>(),
    env.DB.prepare("SELECT id, created_at, kind, verify_ok FROM backup_snapshots WHERE status = 'ok' ORDER BY created_at DESC, rowid DESC LIMIT 1").first<{ id: string; created_at: number; kind: BackupKind; verify_ok: number | null }>(),
    env.DB.prepare("SELECT created_at, error FROM backup_snapshots WHERE status = 'failed' ORDER BY created_at DESC, rowid DESC LIMIT 1").first<{ created_at: number; error: string | null }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM backup_snapshots WHERE status = 'running' AND created_at > ?1").bind(nowSec() - STALE_RUNNING_SECONDS).first<{ n: number }>(),
  ]);
  const ageHours = lastOk ? (nowSec() - lastOk.created_at) / 3600 : null;
  // an error only matters while it is newer than the last good back-up
  const failure = lastFailed && (!lastOk || lastFailed.created_at > lastOk.created_at) ? { at: lastFailed.created_at, error: lastFailed.error } : null;
  return {
    keyConfigured: hasEncryptionKey(env),
    autoEnabled: setting?.value !== "0",
    count: counts?.n ?? 0,
    totalBytes: counts?.bytes ?? 0,
    lastOk: lastOk ? { id: lastOk.id, at: lastOk.created_at, kind: lastOk.kind, verified: lastOk.verify_ok === 1 } : null,
    lastFailed: failure,
    running: (running?.n ?? 0) > 0,
    stale: ageHours === null || ageHours > STALE_AFTER_HOURS,
    ageHours,
  };
}

/** The twice-an-hour cron calls this: one automatic back-up a day, retried at most once an hour after a failure. */
export async function runBackupTick(env: Env): Promise<"made" | "skipped" | "failed"> {
  if (!hasEncryptionKey(env)) return "skipped";
  const status = await backupStatus(env);
  if (!status.autoEnabled || status.running) return "skipped";
  const now = nowSec();
  if (status.lastOk && now - status.lastOk.at < 23 * 3600) return "skipped";
  const lastAttempt = await env.DB.prepare("SELECT created_at FROM backup_snapshots WHERE kind = 'daily' ORDER BY created_at DESC LIMIT 1").first<{ created_at: number }>();
  if (lastAttempt && now - lastAttempt.created_at < 55 * 60) return "skipped";
  try {
    const made = await createSnapshot(env, { kind: "daily", actorId: null });
    const pruned = await pruneSnapshots(env);
    await auditSystem(env, { action: "backup.auto", targetType: "backup", targetId: made.id, meta: { tables: made.manifest.tables.length, rows: made.manifest.tables.reduce((n, t) => n + t.rows, 0), pruned: pruned.length } });
    return "made";
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    console.error("automatic back-up failed:", error);
    await auditSystem(env, { action: "backup.auto_failed", targetType: "backup", meta: { error } });
    return "failed";
  }
}

/* ------------------------------------------------------------------------------------------ *
 * Restoring
 * ------------------------------------------------------------------------------------------ */

export interface RestoreTablePlan {
  name: string;
  snapshotRows: number;
  currentRows: number;
  add: number;
  change: number;
  remove: number;
  columnsLost: string[];
  columnsNew: string[];
}
export interface RestorePlan {
  dryRun: boolean;
  snapshotId: string;
  snapshotAt: number;
  tables: RestoreTablePlan[];
  skipped: Array<{ name: string; reason: string }>;
  warnings: string[];
  totals: { add: number; change: number; remove: number };
  restorePointId?: string;
}

/** Parents before children, from the foreign keys the database itself reports. */
export async function parentFirstOrder(db: D1Database, tables: string[]): Promise<string[]> {
  const set = new Set(tables);
  const deps = new Map<string, Set<string>>(tables.map((t) => [t, new Set<string>()]));
  const r = await db
    .prepare("SELECT m.name AS child, f.\"table\" AS parent FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table'")
    .all<{ child: string; parent: string }>();
  for (const { child, parent } of r.results) if (set.has(child) && set.has(parent) && child !== parent) deps.get(child)!.add(parent);
  return orderByDependencies(deps);
}

/** Kahn's algorithm. A cycle is broken by taking the rest in alphabetical order (deferred foreign-key checks make that safe). */
export function orderByDependencies(deps: Map<string, Set<string>>): string[] {
  const out: string[] = [];
  const left = new Map([...deps].map(([k, v]) => [k, new Set(v)]));
  while (left.size) {
    const ready = [...left].filter(([, d]) => d.size === 0).map(([k]) => k).sort();
    const batch = ready.length ? ready : [[...left.keys()].sort()[0]!];
    for (const k of batch) {
      out.push(k);
      left.delete(k);
      for (const d of left.values()) d.delete(k);
    }
  }
  return out;
}

async function dropStaging(db: D1Database, tables: string[]): Promise<void> {
  for (let i = 0; i < tables.length; i += 20) {
    await db.batch(tables.slice(i, i + 20).map((t) => db.prepare(`DROP TABLE IF EXISTS ${quote(stagingOf(t))}`))).catch(() => undefined);
  }
}

/**
 * Load a snapshot into staging tables, compare it with what is there, and (unless `dryRun`) apply it in one transaction.
 * `restorePointId` must be a recent good snapshot of the CURRENT state: if the restore turns out to be a mistake, that is the way back.
 */
export async function restoreSnapshot(env: Env, id: string, opts: { dryRun: boolean; restorePointId?: string | null }): Promise<RestorePlan> {
  const db = env.DB;
  const row = await loadSnapshot(db, id);
  if (row.status !== "ok") throw new AppError(409, "backup_not_ok", "Alleen een geslaagde back-up kan teruggezet worden.");
  const manifest = parseManifest(row.manifest);
  if (!opts.dryRun) {
    const rp = opts.restorePointId
      ? await db.prepare("SELECT id, created_at, status FROM backup_snapshots WHERE id = ?1").bind(opts.restorePointId).first<{ id: string; created_at: number; status: string }>()
      : null;
    if (!rp || rp.status !== "ok" || nowSec() - rp.created_at > 60 * 60 || rp.id === id) {
      throw new AppError(409, "restore_point_needed", "Maak eerst een herstelpunt van de huidige situatie (hoogstens een uur oud). Dan kun je altijd terug als het terugzetten niet is wat je wilde.");
    }
  }
  const verify = await verifySnapshot(env, id);
  if (!verify.ok) throw new AppError(409, "backup_corrupt", `Deze back-up is beschadigd en wordt niet teruggezet: ${verify.problems[0] ?? "onbekend"}`);

  const existing = new Set(await listBackupTables(db));
  const plan: RestorePlan = { dryRun: opts.dryRun, snapshotId: id, snapshotAt: row.created_at, tables: [], skipped: [], warnings: [], totals: { add: 0, change: 0, remove: 0 } };
  const chosen: Array<{ meta: Manifest["tables"][number]; common: string[]; pk: string[] }> = [];
  for (const meta of manifest.tables) {
    if (NEVER_RESTORED.has(meta.name)) {
      plan.skipped.push({ name: meta.name, reason: "Logboeken worden nooit teruggezet, zodat een herstel de geschiedenis niet kan herschrijven." });
      continue;
    }
    if (!existing.has(meta.name)) {
      plan.skipped.push({ name: meta.name, reason: "Deze tabel bestaat in de huidige database niet meer." });
      continue;
    }
    const now = await tableInfo(db, meta.name);
    const common = meta.columns.filter((c) => now.columns.includes(c));
    if (now.pk.length === 0 || !now.pk.every((c) => common.includes(c))) {
      plan.skipped.push({ name: meta.name, reason: "De sleutelkolommen van deze tabel zijn veranderd sinds de back-up." });
      continue;
    }
    chosen.push({ meta, common, pk: now.pk });
  }
  if (chosen.length === 0) throw badRequest("In deze back-up zit niets wat teruggezet kan worden.");
  const migrationsNow = await appliedMigrations(db);
  const newer = migrationsNow.filter((m) => !manifest.migrations.includes(m));
  if (newer.length) plan.warnings.push(`De database is sinds deze back-up aangepast (${newer.length} nieuwe migratie${newer.length === 1 ? "" : "s"}). Kolommen die later zijn toegevoegd krijgen hun standaardwaarde.`);

  const tableNames = chosen.map((c) => c.meta.name);
  try {
    // 1. stage: nothing live is touched
    await dropStaging(db, tableNames);
    for (const c of chosen) {
      const stage = quote(stagingOf(c.meta.name));
      const cols = c.common.map(quote).join(", ");
      const colIdx = c.common.map((name) => c.meta.columns.indexOf(name));
      await db.batch([db.prepare(`CREATE TABLE ${stage} (${cols})`)]);
      const insertSql = `INSERT INTO ${stage} (${cols}) SELECT ${colIdx.map((i) => `json_extract(j.value, '$[${i}]')`).join(", ")} FROM json_each(?1) j`;
      const stmts: D1PreparedStatement[] = [];
      for (const meta of manifest.parts.filter((p) => p.table === c.meta.name)) {
        const lines = await openPart(env, row, meta);
        stmts.push(db.prepare(insertSql).bind(`[${lines.join(",")}]`));
        if (stmts.length === 4) {
          await db.batch(stmts.splice(0));
        }
      }
      if (stmts.length) await db.batch(stmts);
      const pkList = c.pk.map(quote).join(", ");
      await db.batch([db.prepare(`CREATE UNIQUE INDEX ${quote(`_ri_${c.meta.name}`)} ON ${stage} (${pkList})`)]).catch(() => {
        throw new AppError(409, "backup_duplicate_keys", `In de back-up komt een sleutel van ${c.meta.name} dubbel voor; terugzetten is veiliheidshalve geweigerd.`);
      });
      const staged = await db.prepare(`SELECT COUNT(*) AS n FROM ${stage}`).first<{ n: number }>();
      if ((staged?.n ?? -1) !== c.meta.rows) throw new AppError(409, "backup_stage_mismatch", `Tabel ${c.meta.name}: ${staged?.n ?? 0} rijen klaargezet in plaats van ${c.meta.rows}. Er is niets veranderd.`);
    }

    // 2. compare
    for (const c of chosen) {
      const stage = quote(stagingOf(c.meta.name));
      const live = quote(c.meta.name);
      const cols = c.common.map(quote).join(", ");
      const same = (a: string, b: string) => c.pk.map((p) => `${a}.${quote(p)} = ${b}.${quote(p)}`).join(" AND ");
      const now = await tableInfo(db, c.meta.name);
      const [cur, differs, adds, removes] = await db.batch<{ n: number }>([
        db.prepare(`SELECT COUNT(*) AS n FROM ${live}`),
        db.prepare(`SELECT COUNT(*) AS n FROM (SELECT ${cols} FROM ${stage} EXCEPT SELECT ${cols} FROM ${live})`),
        db.prepare(`SELECT COUNT(*) AS n FROM ${stage} s WHERE NOT EXISTS (SELECT 1 FROM ${live} t WHERE ${same("t", "s")})`),
        db.prepare(`SELECT COUNT(*) AS n FROM ${live} t WHERE NOT EXISTS (SELECT 1 FROM ${stage} s WHERE ${same("t", "s")})`),
      ]);
      const add = adds?.results?.[0]?.n ?? 0;
      const entry: RestoreTablePlan = {
        name: c.meta.name,
        snapshotRows: c.meta.rows,
        currentRows: cur?.results?.[0]?.n ?? 0,
        add,
        change: Math.max(0, (differs?.results?.[0]?.n ?? 0) - add),
        remove: removes?.results?.[0]?.n ?? 0,
        columnsLost: c.meta.columns.filter((x) => !now.columns.includes(x)),
        columnsNew: now.columns.filter((x) => !c.meta.columns.includes(x)),
      };
      plan.tables.push(entry);
      plan.totals.add += entry.add;
      plan.totals.change += entry.change;
      plan.totals.remove += entry.remove;
    }
    for (const t of plan.tables) if (t.columnsLost.length) plan.warnings.push(`${t.name}: de kolom(men) ${t.columnsLost.join(", ")} bestaan niet meer en worden overgeslagen.`);
    if (opts.dryRun) return plan;

    // 3. apply: one transaction, deferred foreign-key checks, children first for the deletions
    const order = await parentFirstOrder(db, tableNames);
    const byName = new Map(chosen.map((c) => [c.meta.name, c]));
    const stmts: D1PreparedStatement[] = [db.prepare("PRAGMA defer_foreign_keys = ON")];
    for (const name of [...order].reverse()) {
      const c = byName.get(name)!;
      const stage = quote(stagingOf(name));
      const cond = c.pk.map((p) => `s.${quote(p)} = ${quote(name)}.${quote(p)}`).join(" AND ");
      stmts.push(db.prepare(`DELETE FROM ${quote(name)} WHERE NOT EXISTS (SELECT 1 FROM ${stage} s WHERE ${cond})`));
    }
    for (const name of order) {
      const c = byName.get(name)!;
      const stage = quote(stagingOf(name));
      const cols = c.common.map(quote).join(", ");
      const nonPk = c.common.filter((x) => !c.pk.includes(x));
      const conflict = nonPk.length ? `DO UPDATE SET ${nonPk.map((x) => `${quote(x)} = excluded.${quote(x)}`).join(", ")}` : "DO NOTHING";
      stmts.push(db.prepare(`INSERT INTO ${quote(name)} (${cols}) SELECT ${cols} FROM ${stage} WHERE true ON CONFLICT (${c.pk.map(quote).join(", ")}) ${conflict}`));
    }
    for (const name of order) stmts.push(db.prepare(`DROP TABLE ${quote(stagingOf(name))}`));
    try {
      await db.batch(stmts);
    } catch (e) {
      throw new AppError(409, "restore_failed", `Het terugzetten is mislukt en daarom helemaal niet uitgevoerd (er is niets veranderd): ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    }
    plan.restorePointId = opts.restorePointId ?? undefined;
    return plan;
  } finally {
    await dropStaging(db, tableNames);
  }
}

/* ------------------------------------------------------------------------------------------ *
 * The stored files: are they still what was written?
 * ------------------------------------------------------------------------------------------ */

export interface FileCheckResult {
  checked: number;
  ok: number;
  problems: Array<{ id: string; name: string; problem: string }>;
  next: string | null;
}

/** Re-reads stored files and compares size and SHA-256 with what was recorded when they were uploaded. A batch at a time. */
export async function checkFiles(env: Env, after: string | null, batch = 100): Promise<FileCheckResult> {
  const files = (
    await env.DB.prepare("SELECT id, name, size, sha256 FROM doc_files WHERE deleted_at IS NULL AND id > ?1 ORDER BY id LIMIT ?2")
      .bind(after ?? "", batch)
      .all<{ id: string; name: string; size: number; sha256: string }>()
  ).results;
  const result: FileCheckResult = { checked: 0, ok: 0, problems: [], next: files.length === batch ? files[files.length - 1]!.id : null };
  for (const f of files) {
    result.checked++;
    try {
      const chunks = (await env.DB.prepare("SELECT data FROM doc_file_chunks WHERE file_id = ?1 ORDER BY seq").bind(f.id).all<{ data: unknown }>()).results;
      let size = 0;
      const pieces = chunks.map((c) => fromBlob(c.data));
      for (const p of pieces) size += p.length;
      if (size !== f.size) {
        result.problems.push({ id: f.id, name: f.name, problem: `bewaard: ${size} bytes, verwacht: ${f.size} bytes` });
        continue;
      }
      const all = new Uint8Array(size);
      let at = 0;
      for (const p of pieces) {
        all.set(p, at);
        at += p.length;
      }
      if ((await sha256Hex(all)) !== f.sha256) {
        result.problems.push({ id: f.id, name: f.name, problem: "de inhoud is anders dan bij het uploaden (vingerafdruk klopt niet)" });
        continue;
      }
      result.ok++;
    } catch (e) {
      result.problems.push({ id: f.id, name: f.name, problem: e instanceof Error ? e.message.slice(0, 120) : "onbekende fout" });
    }
  }
  return result;
}

