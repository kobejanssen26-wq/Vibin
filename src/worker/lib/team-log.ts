/**
 * "What is my team doing?": the audit trail, read per person, in plain sentences, with a way to put a change back.
 *
 * The audit trail itself (lib/audit.ts) is written by the routes. This file only READS it: the people who work in the admin with how much they did lately,
 * and a timeline (newest first) that can be narrowed to one person, to changes that can still be undone, to things that were opened or downloaded, or to
 * attempts that were refused. Owner only (the routes are not in the permission map).
 */
import type { Env } from "../env";
import { likeContains } from "./query";
import { parseDescriptor, previewUndo, type UndoDescriptor } from "./undo";

export const STAFF_ROLES = ["owner", "admin", "developer"] as const;

export interface PersonSummary {
  id: string;
  name: string;
  role: string;
  status: string;
  lastAt: number | null;
  week: number;
  month: number;
  denied: number;
}

const DAY = 86400;

/** Everybody who works in the admin, with what they did in the last 7 and 30 days. The owner first, then whoever was active most recently. */
export async function listPeople(env: Env, now = Math.floor(Date.now() / 1000)): Promise<PersonSummary[]> {
  const { results } = await env.DB.prepare(
    `SELECT u.id AS id, COALESCE(p.display_name, '—') AS name, u.role AS role, u.status AS status,
            (SELECT MAX(a.created_at) FROM audit_log a WHERE a.actor_id = u.id) AS lastAt,
            (SELECT COUNT(*) FROM audit_log a WHERE a.actor_id = u.id AND a.created_at > ?1 - 7 * ?2) AS week,
            (SELECT COUNT(*) FROM audit_log a WHERE a.actor_id = u.id AND a.created_at > ?1 - 30 * ?2) AS month,
            (SELECT COUNT(*) FROM audit_log a WHERE a.actor_id = u.id AND a.created_at > ?1 - 30 * ?2 AND a.action LIKE '%denied%') AS denied
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
      WHERE u.role IN ('owner', 'admin', 'developer') AND u.status <> 'deleted'
      ORDER BY CASE u.role WHEN 'owner' THEN 0 ELSE 1 END, lastAt DESC, name`,
  )
    .bind(now, DAY)
    .all<PersonSummary>();
  return results ?? [];
}

export type EntryKind = "change" | "delete" | "read" | "send" | "security" | "other";

const READ = /(^|\.)(view|viewed|download|read|export|exported|open|opened)$|\.(view|download|export)_/;
const DELETE = /(trash|delete|deleted|remove|removed|purge|purged|archive|archived|revoked|cancel|cancelled|wipe|empty)/;
const SEND = /(^|\.)(send|sent|send_selected|campaign_started|welcome_send|approved_by_owner|bulk_approved)/;
const SECURITY = /(denied|rbac|role|permission|access|invite|recovery|mfa|login|logout|owner\.|team\.|vault|credential)/;

/** What kind of thing an action is, for the little label and the filters. */
export function kindOf(action: string): EntryKind {
  if (action === "admin.request") return "change"; // the safety net: a change whose route writes no line of its own
  if (/denied/.test(action)) return "security";
  if (READ.test(action)) return "read";
  if (SEND.test(action)) return "send";
  if (DELETE.test(action)) return "delete";
  if (SECURITY.test(action)) return "security";
  if (/(update|create|add|added|edit|edited|rename|move|restore|set|toggle|import|apply|applied|change|changed|link|verify|status|note|reorder)/.test(action)) return "change";
  return "other";
}

const SKIP_DETAIL = new Set(["undo", "label", "undone"]);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function plain(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return cut(v, 90);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return cut(v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", "), 90);
  return null;
}

/** A short, safe list of what the audit row says (no nested data, nothing long, nothing that was redacted). */
export function detailsOf(meta: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SKIP_DETAIL.has(k) || Object.keys(out).length >= 6) continue;
    const s = plain(v);
    if (s !== null && s !== "[redacted]" && s !== "") out[k] = s;
  }
  return out;
}

/** What to call the thing the action was about: written down when the change was made, or the best name the row carries. */
export function labelOf(meta: Record<string, unknown>, targetId: string | null): string {
  for (const k of ["label", "name", "title", "company", "email", "to"]) {
    const v = meta[k];
    if (typeof v === "string" && v.trim()) return cut(v.trim(), 80);
  }
  return targetId ? cut(targetId, 24) : "";
}

export interface Entry {
  id: string;
  at: number;
  person: { id: string; name: string; role: string } | null;
  action: string;
  kind: EntryKind;
  targetType: string | null;
  targetId: string | null;
  label: string;
  details: Record<string, string>;
  /** A change that can be put back with one click (and has not been yet). */
  undoable: boolean;
  undone: { at: number; by: string | null } | null;
}

interface Raw {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: string;
  createdAt: number;
  undoneAt: number | null;
  undoneByName: string | null;
}

function parseMeta(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toEntry(r: Raw): Entry {
  const meta = parseMeta(r.meta);
  const undoable = !!parseDescriptor(meta.undo) && r.undoneAt === null;
  return {
    id: r.id,
    at: r.createdAt,
    person: r.actorId ? { id: r.actorId, name: r.actorName ?? "—", role: r.actorRole ?? "" } : null,
    action: r.action,
    kind: kindOf(r.action),
    targetType: r.targetType,
    targetId: r.targetId,
    label: labelOf(meta, r.targetId),
    details: detailsOf(meta),
    undoable,
    undone: r.undoneAt !== null ? { at: r.undoneAt, by: r.undoneByName } : null,
  };
}

export type Only = "" | "undoable" | "reads" | "denied" | "changes";
export interface TimelineQuery {
  person?: string;
  q?: string;
  only?: Only;
  /** The `at` and `id` of the last row of the previous page. */
  before?: { at: number; id: string };
  limit: number;
}

const FROM = `FROM audit_log a
  LEFT JOIN users u ON u.id = a.actor_id
  LEFT JOIN profiles pu ON pu.user_id = a.actor_id
  LEFT JOIN audit_undo un ON un.audit_id = a.id
  LEFT JOIN profiles pv ON pv.user_id = un.undone_by`;

export async function timeline(env: Env, q: TimelineQuery): Promise<{ entries: Entry[]; more: boolean }> {
  const where: string[] = ["a.actor_type <> 'system'"];
  const args: unknown[] = [];
  const add = (sql: string, ...vals: unknown[]) => {
    let i = args.length;
    where.push(sql.replace(/\?/g, () => `?${++i}`));
    args.push(...vals);
  };
  if (q.person) add("a.actor_id = ?", q.person);
  if (q.only === "undoable") where.push(`a.meta LIKE '%"undo":{%' AND un.audit_id IS NULL`);
  if (q.only === "reads") where.push(`(a.action LIKE '%.view' OR a.action LIKE '%.viewed' OR a.action LIKE '%download' OR a.action LIKE '%export%' OR a.action LIKE '%.read')`);
  if (q.only === "denied") where.push(`a.action LIKE '%denied%'`);
  if (q.only === "changes") where.push(`a.action NOT LIKE '%denied%' AND a.action NOT LIKE '%.view' AND a.action NOT LIKE '%.viewed' AND a.action NOT LIKE '%download' AND a.action NOT LIKE '%export%'`);
  const text = (q.q ?? "").trim().toLowerCase().slice(0, 60);
  if (text) {
    const pat = likeContains(text, true);
    add(`(lower(a.action) LIKE ? ESCAPE '\\' OR lower(a.meta) LIKE ? ESCAPE '\\' OR lower(coalesce(pu.display_name, '')) LIKE ? ESCAPE '\\')`, pat, pat, pat);
  }
  if (q.before) add("(a.created_at < ? OR (a.created_at = ? AND a.id < ?))", q.before.at, q.before.at, q.before.id);
  const limit = Math.max(1, Math.min(100, q.limit));
  const { results } = await env.DB.prepare(
    `SELECT a.id AS id, a.actor_id AS actorId, pu.display_name AS actorName, u.role AS actorRole, a.action AS action, a.target_type AS targetType,
            a.target_id AS targetId, a.meta AS meta, a.created_at AS createdAt, un.undone_at AS undoneAt, pv.display_name AS undoneByName
       ${FROM}
      WHERE ${where.join(" AND ")}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${limit + 1}`,
  )
    .bind(...args)
    .all<Raw>();
  const rows = results ?? [];
  return { entries: rows.slice(0, limit).map(toEntry), more: rows.length > limit };
}

/** One entry with what putting it back would change (for the confirmation). */
export async function entryWithPreview(env: Env, id: string): Promise<{ entry: Entry; preview: { field: string; from: string; to: string }[]; descriptor: UndoDescriptor | null } | null> {
  const r = await env.DB.prepare(
    `SELECT a.id AS id, a.actor_id AS actorId, pu.display_name AS actorName, u.role AS actorRole, a.action AS action, a.target_type AS targetType,
            a.target_id AS targetId, a.meta AS meta, a.created_at AS createdAt, un.undone_at AS undoneAt, pv.display_name AS undoneByName
       ${FROM}
      WHERE a.id = ?1`,
  )
    .bind(id)
    .first<Raw>();
  if (!r) return null;
  const descriptor = parseDescriptor(parseMeta(r.meta).undo);
  return { entry: toEntry(r), preview: descriptor ? previewUndo(descriptor) : [], descriptor };
}
