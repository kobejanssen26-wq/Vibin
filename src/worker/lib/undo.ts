/**
 * "Put this back": the way a change made by somebody on the team can be undone from the team log (owner only).
 *
 * A change that can be undone writes a small descriptor into its audit row (meta.undo) at the moment it happens: what the thing looked like before and
 * what it looked like after. Undoing is only done when the thing STILL looks like "after": if somebody changed it again in between, nothing is
 * overwritten, the owner is told, and can first undo the later change. Nothing here deletes anything for good.
 *
 *  - "fields": columns of one row of a whitelisted table (an activity, a category, a company, the rights of a team member, a sign-up's status)
 *  - "storage.*": files and folders (trash, rename, move) go through the same functions the File Manager itself uses, so every rule there still applies
 */
import type { Env } from "../env";
import * as store from "./doc-db";
import type { Who } from "./doc-store";

export type Json = string | number | null;

export interface TableRule {
  /** The column that holds the row's key. */
  key: string;
  /** Set to the current time when the row is put back. */
  touch?: string;
  /** Only these columns are looked at (everything else is left alone). */
  only?: readonly string[];
  /** Never looked at or put back. */
  skip?: readonly string[];
}

/** The only tables a row can be put back in, and which columns of them. Anything else is refused. */
export const UNDO_TABLES = {
  activities: { key: "id", touch: "updated_at", skip: ["id", "created_at", "updated_at"] },
  activity_categories: { key: "id", skip: ["id"] },
  signups: { key: "id", only: ["status", "handled_at"] },
  partner_companies: { key: "id", touch: "updated_at", skip: ["id", "created_at", "updated_at", "created_by"] },
  deals: { key: "id", touch: "updated_at", skip: ["id", "created_at", "updated_at", "created_by"] },
  rewards: { key: "id", touch: "updated_at", skip: ["id", "created_at", "updated_at", "created_by"] },
  developer_access: { key: "user_id", touch: "updated_at", only: ["permissions"] },
} as const satisfies Record<string, TableRule>;
export type UndoTable = keyof typeof UNDO_TABLES;

export type UndoDescriptor =
  | { kind: "fields"; table: UndoTable; id: string; before: Record<string, Json>; after: Record<string, Json> }
  | { kind: "storage.restore"; type: "file" | "folder"; id: string }
  | { kind: "storage.rename"; type: "file" | "folder"; id: string; from: string; to: string }
  | { kind: "storage.move"; type: "file" | "folder"; id: string; fromId: string; toId: string };

/** A descriptor bigger than this is not kept (the action is still in the log, it just cannot be undone with one click). */
const MAX_DESCRIPTOR_BYTES = 60_000;
const COLUMN = /^[a-z][a-z0-9_]{0,48}$/;

const isTable = (t: unknown): t is UndoTable => typeof t === "string" && Object.prototype.hasOwnProperty.call(UNDO_TABLES, t);

function wanted(table: UndoTable, column: string): boolean {
  const rule: TableRule = UNDO_TABLES[table];
  if (!COLUMN.test(column) || column === rule.key) return false;
  if (rule.only) return rule.only.includes(column);
  return !(rule.skip ?? []).includes(column);
}

/** The columns of one row that an undo may touch, as plain values (or null when the row is not there). */
export async function snapshot(env: Env, table: UndoTable, id: string): Promise<Record<string, Json> | null> {
  const rule: TableRule = UNDO_TABLES[table];
  const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE ${rule.key} = ?1`).bind(id).first<Record<string, unknown>>();
  if (!row) return null;
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!wanted(table, k)) continue;
    if (v === null || typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return out;
}

/** What changed between two snapshots, as an undo descriptor (null when nothing changed, or the change is too big to keep). */
export function diffSnapshots(table: UndoTable, id: string, before: Record<string, Json> | null, after: Record<string, Json> | null): UndoDescriptor | null {
  if (!before || !after) return null;
  const b: Record<string, Json> = {};
  const a: Record<string, Json> = {};
  for (const k of Object.keys(before)) {
    if (k in after && before[k] !== after[k]) {
      b[k] = before[k]!;
      a[k] = after[k]!;
    }
  }
  if (Object.keys(b).length === 0) return null;
  const d: UndoDescriptor = { kind: "fields", table, id, before: b, after: a };
  return JSON.stringify(d).length > MAX_DESCRIPTOR_BYTES ? null : d;
}

/** Look at a row, run the change, look again: the change as an undo descriptor. */
export async function captureChange(env: Env, table: UndoTable, id: string, run: () => Promise<unknown>): Promise<{ undo: UndoDescriptor | null; result: unknown }> {
  const before = await snapshot(env, table, id);
  const result = await run();
  const after = await snapshot(env, table, id);
  return { undo: diffSnapshots(table, id, before, after), result };
}

/** A descriptor read back from an audit row: shape-checked again, because it is about to run SQL. */
export function parseDescriptor(raw: unknown): UndoDescriptor | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const idOk = typeof d.id === "string" && d.id.length > 0 && d.id.length <= 80;
  if (d.kind === "fields") {
    if (!isTable(d.table) || !idOk || !d.before || !d.after || typeof d.before !== "object" || typeof d.after !== "object") return null;
    const before = d.before as Record<string, unknown>;
    const after = d.after as Record<string, unknown>;
    const cols = Object.keys(before);
    if (cols.length === 0 || cols.length > 80 || cols.length !== Object.keys(after).length) return null;
    for (const c of cols) {
      if (!wanted(d.table, c) || !(c in after)) return null;
      for (const v of [before[c], after[c]]) if (!(v === null || typeof v === "string" || typeof v === "number")) return null;
    }
    return { kind: "fields", table: d.table, id: d.id as string, before: before as Record<string, Json>, after: after as Record<string, Json> };
  }
  const type = d.type === "file" || d.type === "folder" ? d.type : null;
  if (!type || !idOk) return null;
  const id = d.id as string;
  if (d.kind === "storage.restore") return { kind: "storage.restore", type, id };
  if (d.kind === "storage.rename" && typeof d.from === "string" && typeof d.to === "string") return { kind: "storage.rename", type, id, from: d.from, to: d.to };
  if (d.kind === "storage.move" && typeof d.fromId === "string" && typeof d.toId === "string") return { kind: "storage.move", type, id, fromId: d.fromId, toId: d.toId };
  return null;
}

/** For the confirmation: what would change, in a few plain lines (long values are cut). */
export function previewUndo(d: UndoDescriptor): { field: string; from: string; to: string }[] {
  const cut = (v: Json | undefined): string => {
    if (v === null || v === undefined || v === "") return "—";
    const s = String(v);
    return s.length > 120 ? `${s.slice(0, 117)}…` : s;
  };
  if (d.kind === "fields") return Object.keys(d.before).slice(0, 12).map((k) => ({ field: k, from: cut(d.after[k]), to: cut(d.before[k]) }));
  if (d.kind === "storage.rename") return [{ field: "name", from: cut(d.to), to: cut(d.from) }];
  if (d.kind === "storage.move") return [{ field: "folder", from: "—", to: "—" }];
  return [];
}

export type UndoResult = { ok: true } | { ok: false; code: "conflict" | "gone" | "refused"; message: string };

/** The owner, acting from the team log: what the File Manager's own functions need to know about the person. */
const OWNER: Who = { role: "owner", perms: [] };

export async function applyUndo(env: Env, d: UndoDescriptor): Promise<UndoResult> {
  if (d.kind === "fields") return applyFields(env, d);
  try {
    return await applyStorage(env, d);
  } catch (e) {
    return { ok: false, code: "refused", message: e instanceof Error ? e.message : "That could not be put back." };
  }
}

async function applyFields(env: Env, d: Extract<UndoDescriptor, { kind: "fields" }>): Promise<UndoResult> {
  const rule: TableRule = UNDO_TABLES[d.table];
  const cols = Object.keys(d.before);
  const n = cols.length;
  const set = cols.map((c, i) => `${c} = ?${i + 1}`);
  if (rule.touch) set.push(`${rule.touch} = unixepoch()`);
  const where = cols.map((c, i) => `${c} IS ?${n + 2 + i}`);
  const sql = `UPDATE ${d.table} SET ${set.join(", ")} WHERE ${rule.key} = ?${n + 1} AND ${where.join(" AND ")}`;
  const res = await env.DB.prepare(sql)
    .bind(...cols.map((c) => d.before[c]!), d.id, ...cols.map((c) => d.after[c]!))
    .run();
  if ((res.meta?.changes ?? 0) > 0) return { ok: true };
  const there = await env.DB.prepare(`SELECT 1 AS x FROM ${d.table} WHERE ${rule.key} = ?1`).bind(d.id).first();
  return there
    ? { ok: false, code: "conflict", message: "It was changed again after this. Put the later change back first, or fix it by hand." }
    : { ok: false, code: "gone", message: "It no longer exists." };
}

async function applyStorage(env: Env, d: Exclude<UndoDescriptor, { kind: "fields" }>): Promise<UndoResult> {
  const table = d.type === "file" ? "doc_files" : "doc_folders";
  const row = await env.DB.prepare(`SELECT name, deleted_at AS deletedAt, ${d.type === "file" ? "folder_id" : "parent_id"} AS place FROM ${table} WHERE id = ?1`)
    .bind(d.id)
    .first<{ name: string; deletedAt: number | null; place: string | null }>();
  if (!row) return { ok: false, code: "gone", message: "It no longer exists (it was deleted for good)." };
  if (d.kind === "storage.restore") {
    if (row.deletedAt === null) return { ok: false, code: "conflict", message: "It is not in the bin any more." };
    if (d.type === "file") await store.restoreFile(env, OWNER, d.id);
    else await store.restoreFolder(env, OWNER, d.id);
    return { ok: true };
  }
  if (row.deletedAt !== null) return { ok: false, code: "conflict", message: "It is in the bin now. Put it back from there first." };
  if (d.kind === "storage.rename") {
    if (row.name !== d.to) return { ok: false, code: "conflict", message: "It was renamed again after this." };
    if (d.type === "file") await store.renameFile(env, OWNER, d.id, d.from);
    else await store.renameFolder(env, OWNER, d.id, d.from);
    return { ok: true };
  }
  if (row.place !== d.toId) return { ok: false, code: "conflict", message: "It was moved again after this." };
  if (d.type === "file") await store.moveFile(env, OWNER, d.id, d.fromId, "fail");
  else await store.moveFolder(env, OWNER, d.id, d.fromId);
  return { ok: true };
}
