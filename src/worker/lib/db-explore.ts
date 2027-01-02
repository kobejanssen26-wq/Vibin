/**
 * The developer overview of the database (Admin → Developer → Database): every table with its columns, relations, indexes and
 * row count, and a READ-ONLY look at the rows. Editing stays in lib/db-admin.ts, which is a fixed list of a few tables.
 *
 * Two rules keep it safe:
 *  - table and column names that reach a query come from the database's own structure (sqlite_master / pragma), never from the
 *    request, and every value is a bound parameter;
 *  - secrets, codes and private content are never read out of the database: a hidden column is queried as "is there something?"
 *    only, so the value never leaves the database. Which columns are hidden is decided by name AND by the list below, and a new
 *    column that smells like a secret is hidden until someone says otherwise.
 */
import type { Env } from "../env";

/* ------------------------------------------------------------------------------------------ *
 * What is never shown
 * ------------------------------------------------------------------------------------------ */

/** A column whose name looks like this is hidden, unless it is listed as harmless below. */
const SUSPICIOUS = /(password|passwd|secret|token|hash|salt|cipher|_enc$|p256dh|^auth$|endpoint|code|key|credential|private|config|^data$|body|recovery)/i;

/** Names that match SUSPICIOUS but hold nothing secret (reviewed one by one). "*" = in every table. */
const HARMLESS = new Set([
  "*.dedupe_key",
  "*.credential_id",
  "feature_flags.key",
  "system_settings.key",
  "owner_activity_decisions.title_key",
  "owner_activity_decisions.url_key",
  "doc_files.name_key",
  "doc_folders.name_key",
  "doc_folders.parent_key",
  "doc_folders.system_key",
  "profiles.avatar_key",
  "partner_companies.postal_code",
  "events.dedupe_hash",
  "contract_versions.body_text",
  "outreach_events.body",
  "outreach_messages.body_text",
  "support_messages.body",
]);

/** Extra columns to hide that the pattern above does not catch. */
const ALSO_HIDDEN = new Set([
  // a private group chat: nobody reads it in the admin
  "messages.meta",
  // may carry personal links or tokens
  // (notifications.body is hidden by its name: a "we removed your message" notice quotes the private chat message)
  "outbox.data",
  "notifications.data",
  // the credential vault: its own screen shows these, and writes down who looked
  "credentials.username",
  "credentials.email",
  "credentials.url",
  "credentials.notes",
]);

/** Settings whose VALUE is a secret (the key says so). */
export const isSecretSettingKey = (key: string): boolean => /(code|secret|password|token|key|salt)/i.test(key);

export function isHiddenColumn(table: string, column: string): boolean {
  if (ALSO_HIDDEN.has(`${table}.${column}`)) return true;
  if (!SUSPICIOUS.test(column)) return false;
  return !HARMLESS.has(`${table}.${column}`) && !HARMLESS.has(`*.${column}`);
}

/* ------------------------------------------------------------------------------------------ *
 * Grouping
 * ------------------------------------------------------------------------------------------ */

/** The order of the groups on the screen (English: the screen translates them). */
export const GROUP_ORDER = [
  "Accounts & people",
  "Groups & swiping",
  "Plans, points & deals",
  "Activities & events",
  "Provider outreach",
  "Companies & finance",
  "Support",
  "Files & backups",
  "Team & security",
  "Site & statistics",
  "Other",
] as const;
export type GroupName = (typeof GROUP_ORDER)[number];

const GROUP_OF: Record<string, GroupName> = {};
const inGroup = (g: GroupName, names: string) => names.split(" ").forEach((n) => (GROUP_OF[n] = g));
inGroup("Accounts & people", "users profiles user_identities passkeys two_step two_step_codes auth_challenges guest_tokens email_tokens notification_prefs push_tokens web_push_subs notifications outbox user_blocks payout_accounts");
inGroup("Groups & swiping", "groups group_members group_settings group_invites group_activity_pool activity_votes matches date_options date_votes messages group_expenses group_expense_shares group_payments");
inGroup("Plans, points & deals", "plans plan_roles plan_swap_votes plan_visits plan_addons reviews deals rewards redemptions venue_access points_ledger");
inGroup("Activities & events", "activities activity_categories activity_images activity_audits activity_research providers events event_sources owner_activity_decisions owner_decision_log catalogue_cleanup_backup");
inGroup("Provider outreach", "outreach_orgs outreach_org_activities outreach_contacts outreach_campaigns outreach_messages outreach_message_activities outreach_suppressions outreach_events provider_contacts provider_communications activity_contact_links");
inGroup("Companies & finance", "partner_companies partner_contacts contracts contract_versions contract_events finance_entries");
inGroup("Support", "support_tickets support_messages reports");
inGroup("Files & backups", "doc_folders doc_files doc_file_chunks backup_snapshots backup_parts db_change_sets db_changes");
inGroup("Team & security", "admin_sessions admin_totp admin_recovery_codes developer_access developer_invites audit_log audit_undo credentials credential_access_log");
inGroup("Site & statistics", "analytics_events landing_daily signups milestones milestone_seen feature_flags system_settings d1_migrations");

export const groupOf = (table: string): GroupName => GROUP_OF[table] ?? "Other";

/* ------------------------------------------------------------------------------------------ *
 * The structure
 * ------------------------------------------------------------------------------------------ */

export interface ColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  /** Position in the primary key (1-based); 0 = not part of it. */
  pk: number;
  hidden: boolean;
}
export interface ForeignKey {
  column: string;
  refTable: string;
  refColumn: string;
  onDelete: string;
}
export interface IndexInfo {
  name: string;
  unique: boolean;
  columns: string[];
}
export interface TableStructure {
  name: string;
  group: GroupName;
  columns: ColumnInfo[];
  foreignKeys: ForeignKey[];
  indexes: IndexInfo[];
  /** CREATE TABLE and CREATE INDEX statements, as the database keeps them. */
  sql: string;
}

const PLAIN_NAME = /^[A-Za-z0-9_]+$/;
const USER_TABLES = "m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'";

/**
 * Four queries, whatever the number of tables: the structure comes from table-valued pragmas joined with the table list.
 * `only` limits it to one table (the name is then bound, not spliced).
 */
export async function readStructure(env: Env, only?: string): Promise<TableStructure[]> {
  const where = only ? `${USER_TABLES} AND m.name = ?` : USER_TABLES;
  const bind = (sql: string) => (only ? env.DB.prepare(sql).bind(only) : env.DB.prepare(sql));
  const [cols, fks, idx, ddl] = await env.DB.batch<Record<string, unknown>>([
    bind(`SELECT m.name AS tbl, p.name AS col, p.type AS type, p."notnull" AS nn, p.dflt_value AS def, p.pk AS pk FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE ${where} ORDER BY m.name, p.cid`),
    bind(`SELECT m.name AS tbl, f."from" AS col, f."table" AS ref, f."to" AS refcol, f.on_delete AS del FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE ${where} ORDER BY m.name, f.id, f.seq`),
    bind(`SELECT m.name AS tbl, il.name AS idx, il."unique" AS uniq, ii.name AS col FROM sqlite_master m JOIN pragma_index_list(m.name) il JOIN pragma_index_info(il.name) ii WHERE ${where} ORDER BY m.name, il.name, ii.seqno`),
    bind(`SELECT m.tbl_name AS tbl, m.type AS type, m.sql AS sql FROM sqlite_master m WHERE m.sql IS NOT NULL AND ${only ? "m.tbl_name = ?" : "m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'"} ORDER BY CASE m.type WHEN 'table' THEN 0 ELSE 1 END, m.name`),
  ]);

  const tables = new Map<string, TableStructure>();
  for (const r of cols!.results) {
    const name = String(r.tbl);
    if (!PLAIN_NAME.test(name) || !PLAIN_NAME.test(String(r.col))) continue; // names are spliced into SQL later: only plain ones
    let t = tables.get(name);
    if (!t) tables.set(name, (t = { name, group: groupOf(name), columns: [], foreignKeys: [], indexes: [], sql: "" }));
    t.columns.push({
      name: String(r.col),
      type: String(r.type ?? "").toUpperCase(),
      notNull: Number(r.nn) === 1,
      defaultValue: r.def === null || r.def === undefined ? null : String(r.def),
      pk: Number(r.pk) || 0,
      hidden: isHiddenColumn(name, String(r.col)),
    });
  }
  for (const r of fks!.results) tables.get(String(r.tbl))?.foreignKeys.push({ column: String(r.col), refTable: String(r.ref), refColumn: String(r.refcol ?? "id"), onDelete: String(r.del ?? "") });
  for (const r of idx!.results) {
    const t = tables.get(String(r.tbl));
    if (!t) continue;
    const name = String(r.idx);
    let i = t.indexes.find((x) => x.name === name);
    if (!i) t.indexes.push((i = { name, unique: Number(r.uniq) === 1, columns: [] }));
    i.columns.push(String(r.col ?? "?"));
  }
  for (const r of ddl!.results) {
    const t = tables.get(String(r.tbl));
    if (t) t.sql += `${t.sql ? "\n\n" : ""}${String(r.sql)};`;
  }
  return [...tables.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Row counts, many tables per query (D1 refuses long UNION chains, so these are scalar sub-selects). */
export async function countRows(env: Env, names: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const safe = names.filter((n) => PLAIN_NAME.test(n));
  for (let i = 0; i < safe.length; i += 40) {
    const chunk = safe.slice(i, i + 40);
    const row = await env.DB.prepare(`SELECT ${chunk.map((n, j) => `(SELECT COUNT(*) FROM "${n}") AS c${j}`).join(", ")}`).first<Record<string, number>>();
    chunk.forEach((n, j) => out.set(n, Number(row?.[`c${j}`] ?? 0)));
  }
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * The rows
 * ------------------------------------------------------------------------------------------ */

/** Longest text kept per cell. */
export const CELL_LIMIT = 500;
const SORT_COLUMNS = ["created_at", "updated_at", "decided_at", "added_at", "occurred_at", "reached_at", "researched_at", "audited_at", "checked_at", "joined_at", "last_run_at", "found_at", "seq", "day"];

export interface Cell {
  /** null = empty in the database. */
  v: string | number | null;
  /** Something is there, but this column is never shown. */
  hidden?: true;
  /** Cut off at CELL_LIMIT. */
  cut?: true;
}

export interface RowsQuery {
  offset: number;
  limit: number;
  /** Text searched for in every shown column. */
  q?: string;
  /** Exact match on one shown column (used to follow a relation). */
  column?: string;
  value?: string;
}

export interface RowsResult {
  columns: string[];
  rows: Cell[][];
  total: number;
  sortedBy: string[];
}

const q = (id: string) => `"${id}"`;

/** What the search box and a followed relation ask for. */
export type RowsFilter = Pick<RowsQuery, "q" | "column" | "value">;

/** The WHERE of a search / relation filter, on shown columns only. Throws RangeError for a column that may not be filtered on. */
function filterOf(t: TableStructure, query: RowsFilter): { clause: string; binds: unknown[] } {
  const visible = t.columns.filter((c) => !c.hidden);
  // a secret setting can hide in system_settings.value: it may not be searched or filtered on either (a search would give it away)
  const searchable = t.name === "system_settings" ? visible.filter((c) => c.name !== "value") : visible;
  const binds: unknown[] = [];
  const where: string[] = [];
  const needle = (query.q ?? "").trim().slice(0, 100).toLowerCase();
  if (needle && searchable.length) {
    binds.push(needle);
    where.push(`(${searchable.slice(0, 60).map((c) => `instr(lower(CAST(${q(c.name)} AS TEXT)), ?1) > 0`).join(" OR ")})`);
  }
  if (query.column !== undefined && query.column !== "") {
    const col = searchable.find((c) => c.name === query.column);
    if (!col) throw new RangeError("column");
    binds.push((query.value ?? "").slice(0, 200));
    where.push(`CAST(${q(col.name)} AS TEXT) = ?${binds.length}`);
  }
  return { clause: where.length ? ` WHERE ${where.join(" AND ")}` : "", binds };
}

/** Hidden columns are asked only "is there something?", so their value never leaves the database. `cut`: keep this many characters. */
function selectOf(t: TableStructure, cut: number | null): string {
  return t.columns
    .map((c) =>
      c.hidden
        ? `CASE WHEN ${q(c.name)} IS NULL THEN NULL ELSE 1 END AS ${q(c.name)}`
        : `CASE typeof(${q(c.name)}) WHEN 'blob' THEN '(binary)'${cut == null ? "" : ` WHEN 'text' THEN substr(${q(c.name)}, 1, ${cut + 1})`} ELSE ${q(c.name)} END AS ${q(c.name)}`,
    )
    .join(", ");
}

function cellsOf(t: TableStructure, r: Record<string, unknown>, cut: number | null): Cell[] {
  return t.columns.map((c): Cell => {
    const raw = r[c.name];
    if (raw === null || raw === undefined) return { v: null };
    if (c.hidden) return { v: null, hidden: true };
    // one setting is a secret by its name (e.g. the hash of the preview code)
    if (t.name === "system_settings" && c.name === "value" && isSecretSettingKey(String(r["key"] ?? ""))) return { v: null, hidden: true };
    if (typeof raw === "number") return { v: raw };
    const text = String(raw);
    return cut != null && text.length > cut ? { v: text.slice(0, cut), cut: true } : { v: text };
  });
}

export async function readRows(env: Env, t: TableStructure, query: RowsQuery): Promise<RowsResult> {
  const { clause, binds } = filterOf(t, query);
  const pk = t.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  const newest = SORT_COLUMNS.find((s) => t.columns.some((c) => c.name === s));
  const sortedBy = [...(newest ? [newest] : []), ...pk.filter((k) => k !== newest)];
  const order = sortedBy.length ? ` ORDER BY ${sortedBy.map((c) => `${q(c)} DESC`).join(", ")}` : "";
  const limit = Math.min(Math.max(Math.trunc(query.limit) || 25, 1), 100);
  const offset = Math.max(Math.trunc(query.offset) || 0, 0);
  const [found, total] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(`SELECT ${selectOf(t, CELL_LIMIT)} FROM ${q(t.name)}${clause}${order} LIMIT ${limit} OFFSET ${offset}`).bind(...binds),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM ${q(t.name)}${clause}`).bind(...binds),
  ]);

  const columns = t.columns.map((c) => c.name);
  const rows = found!.results.map((r) => cellsOf(t, r, CELL_LIMIT));
  return { columns, rows, total: Number(total!.results[0]?.["n"] ?? 0), sortedBy };
}

/* ------------------------------------------------------------------------------------------ *
 * Everything, for the download buttons
 * ------------------------------------------------------------------------------------------ */

export const EXPORT_BATCH = 500;

export async function countFiltered(env: Env, t: TableStructure, query: RowsFilter): Promise<number> {
  const { clause, binds } = filterOf(t, query);
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${q(t.name)}${clause}`).bind(...binds).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/**
 * Every row (oldest first), in portions, with the same rules as on screen: a hidden column's value never leaves the database.
 * Pages by rowid, so a large table is not read again for every portion (a table WITHOUT ROWID falls back to OFFSET).
 */
export async function* exportRows(env: Env, t: TableStructure, query: RowsFilter): AsyncGenerator<Cell[][]> {
  const { clause, binds } = filterOf(t, query);
  const select = selectOf(t, null);
  const byRowid = !/WITHOUT\s+ROWID/i.test(t.sql);
  let last = Number.MIN_SAFE_INTEGER;
  let offset = 0;
  for (;;) {
    const statement = byRowid
      ? env.DB.prepare(`SELECT rowid AS "__rowid", ${select} FROM ${q(t.name)}${clause ? `${clause} AND` : " WHERE"} rowid > ?${binds.length + 1} ORDER BY rowid LIMIT ${EXPORT_BATCH}`).bind(...binds, last)
      : env.DB.prepare(`SELECT ${select} FROM ${q(t.name)}${clause} LIMIT ${EXPORT_BATCH} OFFSET ${offset}`).bind(...binds);
    const rows = (await statement.all<Record<string, unknown>>()).results;
    if (!rows.length) return;
    yield rows.map((r) => cellsOf(t, r, null));
    if (rows.length < EXPORT_BATCH) return;
    if (byRowid) last = Number(rows[rows.length - 1]!["__rowid"]);
    else offset += rows.length;
  }
}
