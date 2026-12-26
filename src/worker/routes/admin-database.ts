/**
 * Databasebeheer API — mounted at /api/admin/cc/database. The paths are not in the permission table on purpose: anything not
 * listed there is the OWNER's alone (default deny), which is the right default for "look into and change the data".
 *
 * Only the tables in lib/db-admin.ts can be reached; only columns marked editable can change; every value is checked by the same
 * rules whether it comes from the panel or from an Excel file; every change is written to `db_changes` with its old and new value,
 * so it can be undone; and nothing here can add or delete a row.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { AppError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { rateLimitLocal } from "../lib/ratelimit";
import { audit } from "../lib/audit";
import { newId } from "../lib/id";
import { sha256Hex } from "../lib/doc-store";
import { TABLES, TABLE_NAMES, exportCell, isTable, parseValue, planImport, resolveTable, rowRev, sameValue, searchVariants, toShown, type Col, type PlannedChange, type Resolved } from "../lib/db-admin";
import { XlsxError, buildXlsx, readXlsx, type Cell, type SheetColumn } from "../lib/xlsx";
import { offsetParam } from "../lib/query";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const MAX_EXPORT_ROWS = 7000;
const MAX_APPLY_ROWS = 2000;
const PREVIEW_LIFETIME_S = 60 * 60;
const nowSec = () => Math.floor(Date.now() / 1000);
const quote = (identifier: string) => `"${identifier}"`; // identifiers only ever come from the table list (checked against the real structure)

async function tableOr404(env: Env, name: string): Promise<Resolved> {
  if (!isTable(name)) throw notFound("Die tabel bestaat niet of is niet beschikbaar in Databasebeheer.");
  const t = await resolveTable(env, name);
  if (!t) throw notFound("Die tabel is niet beschikbaar.");
  return t;
}
const canEdit = (t: Resolved) => t.cols.some((c) => c.editable);
const exportProblem = (t: Resolved): string | null => (t.rule.exportable === undefined || t.rule.exportable === true ? null : typeof t.rule.exportable === "string" ? t.rule.exportable : "Voor deze tabel is exporteren uitgezet.");

/* ------------------------------ reading rows ------------------------------ */

function buildWhere(t: Resolved, sp: URLSearchParams): { sql: string; binds: unknown[] } {
  const parts: string[] = [];
  const binds: unknown[] = [];
  const text = (sp.get("q") ?? "").trim();
  if (text && t.searchCols.length) {
    const ors: string[] = [];
    for (const k of t.searchCols) {
      ors.push(`instr(lower(CAST(${quote(k)} AS TEXT)), ?) > 0`);
      binds.push(text.slice(0, 60).toLowerCase());
      for (const v of searchVariants(text)) {
        ors.push(`instr(CAST(${quote(k)} AS TEXT), ?) > 0`);
        binds.push(v);
      }
    }
    parts.push(`(${ors.join(" OR ")})`);
  }
  for (const [key, value] of sp) {
    if (!key.startsWith("f_")) continue;
    const col = t.byKey.get(key.slice(2));
    if (!col || !col.filter) throw badRequest(`Op "${key.slice(2)}" kun je niet filteren.`);
    if (col.type === "enum" && !col.values?.includes(value)) throw badRequest(`Ongeldige waarde voor ${col.label}.`);
    if (col.type === "bool" && value !== "0" && value !== "1") throw badRequest(`Ongeldige waarde voor ${col.label}.`);
    if (value.length > 100) throw badRequest("Die filterwaarde is te lang.");
    parts.push(`${quote(col.key)} = ?`);
    binds.push(col.type === "bool" ? Number(value) : value);
  }
  return { sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", binds };
}

type Raw = Record<string, unknown>;

/** Rows by id. With few ids one query with IN (…); with many, the whole table once (a single query keeps us far below the per-request limits). */
async function loadRows(env: Env, t: Resolved, keys: string[], ids: string[] | null): Promise<Map<string, Raw>> {
  const cols = [...new Set([t.pk, ...keys])].map(quote).join(", ");
  const out = new Map<string, Raw>();
  const wanted = ids ? new Set(ids) : null;
  if (ids && ids.length <= 90) {
    if (ids.length === 0) return out;
    const r = await env.DB.prepare(`SELECT ${cols} FROM ${quote(t.name)} WHERE ${quote(t.pk)} IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<Raw>();
    for (const row of r.results) out.set(String(row[t.pk]), row);
    return out;
  }
  const r = await env.DB.prepare(`SELECT ${cols} FROM ${quote(t.name)}`).all<Raw>();
  for (const row of r.results) {
    const id = String(row[t.pk]);
    if (!wanted || wanted.has(id)) out.set(id, row);
  }
  return out;
}

const shown = (t: Resolved, row: Raw, keys: string[]) => Object.fromEntries(keys.map((k) => [k, toShown(t.byKey.get(k)!, row[k])]));
const colMeta = (c: Col) => ({ key: c.key, label: c.label, type: c.type, editable: c.editable, nullable: c.nullable, values: c.values, min: c.min, max: c.max, multiline: c.multiline, filter: c.filter, list: c.list, pk: c.pk, note: c.note ?? null });

/* --------------------------------- tables --------------------------------- */
app.get("/tables", async (c) => {
  const resolved = (await Promise.all(TABLE_NAMES.map((n) => resolveTable(c.env, n)))).filter((t): t is Resolved => !!t);
  const counts = await c.env.DB.batch(resolved.map((t) => c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${quote(t.name)}`)));
  return c.json({
    tables: resolved.map((t, i) => ({
      name: t.name,
      label: t.rule.label,
      description: t.rule.description,
      rows: (counts[i]?.results?.[0] as { n: number } | undefined)?.n ?? 0,
      editable: canEdit(t),
      exportable: exportProblem(t) === null,
      exportProblem: exportProblem(t),
    })),
  });
});

app.get("/tables/:t", async (c) => {
  const t = await tableOr404(c.env, c.req.param("t"));
  return c.json({
    name: t.name,
    label: t.rule.label,
    description: t.rule.description,
    editable: canEdit(t),
    exportable: exportProblem(t) === null,
    exportProblem: exportProblem(t),
    columns: t.cols.map(colMeta),
    defaultSort: { key: t.sortCol, dir: t.rule.dir ?? "asc" },
  });
});

app.get("/tables/:t/rows", async (c) => {
  const t = await tableOr404(c.env, c.req.param("t"));
  const sp = new URL(c.req.url).searchParams;
  const { sql, binds } = buildWhere(t, sp);
  const sortKey = sp.get("sort") ?? "";
  const sort = t.byKey.has(sortKey) ? sortKey : t.sortCol;
  const dir = (sp.get("dir") ?? t.rule.dir ?? "asc") === "desc" ? "DESC" : "ASC";
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 25) || 25, 1), 100);
  const offset = offsetParam(sp.get("offset"));
  const keys = [t.pk, ...t.cols.filter((x) => x.list && !x.pk).map((x) => x.key)];
  const [rows, total] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${keys.map(quote).join(", ")} FROM ${quote(t.name)}${sql} ORDER BY ${quote(sort)} ${dir}, ${quote(t.pk)} LIMIT ${limit} OFFSET ${offset}`).bind(...binds),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${quote(t.name)}${sql}`).bind(...binds),
  ]);
  return c.json({
    columns: keys.map((k) => colMeta(t.byKey.get(k)!)),
    rows: (rows!.results as Raw[]).map((r) => shown(t, r, keys)),
    total: (total!.results[0] as { n: number }).n,
    offset,
    limit,
    sort,
    dir: dir.toLowerCase(),
  });
});

app.get("/tables/:t/rows/:id", async (c) => {
  const t = await tableOr404(c.env, c.req.param("t"));
  const all = t.cols.map((x) => x.key);
  const row = (await loadRows(c.env, t, all, [c.req.param("id")])).get(c.req.param("id"));
  if (!row) throw notFound("Die rij bestaat niet (meer).");
  return c.json({ id: c.req.param("id"), values: shown(t, row, all), rev: await rowRev(t.cols, row), editable: canEdit(t) });
});

/* ---------------------------------- editing --------------------------------- */

/** UPDATE one row, but only if it still has the value we last saw: an edit never silently overwrites a newer one. */
function guardedUpdate(env: Env, t: Resolved, id: string, from: Record<string, unknown>, to: Record<string, unknown>) {
  const keys = Object.keys(to);
  const set = [...keys.map((k) => `${quote(k)} = ?`), ...(t.hasUpdatedAt ? [`"updated_at" = unixepoch()`] : [])].join(", ");
  const where = [`${quote(t.pk)} = ?`, ...keys.map((k) => `${quote(k)} IS ?`)].join(" AND ");
  return env.DB.prepare(`UPDATE ${quote(t.name)} SET ${set} WHERE ${where}`).bind(...keys.map((k) => to[k] ?? null), id, ...keys.map((k) => from[k] ?? null));
}

const insertSet = (env: Env, s: { id: string; kind: "edit" | "import"; table: string; status: string; fileName?: string | null; sha?: string | null; summary: unknown; by: string; appliedAt?: number | null }) =>
  env.DB.prepare("INSERT INTO db_change_sets (id, kind, table_name, status, file_name, file_sha256, summary, created_by, created_at, applied_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
    s.id, s.kind, s.table, s.status, s.fileName ?? null, s.sha ?? null, JSON.stringify(s.summary), s.by, nowSec(), s.appliedAt ?? null,
  );
const insertChange = (env: Env, setId: string, ch: PlannedChange) =>
  env.DB.prepare("INSERT INTO db_changes (set_id, row_id, old_json, new_json, conflict) VALUES (?, ?, ?, ?, ?)").bind(setId, ch.rowId, JSON.stringify(ch.old), JSON.stringify(ch.next), ch.conflict ? 1 : 0);

const editBody = z.object({ changes: z.record(z.string().max(64), z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()])), rev: z.string().max(40).optional() });

app.patch("/tables/:t/rows/:id", async (c) => {
  const t = await tableOr404(c.env, c.req.param("t"));
  const id = c.req.param("id");
  const body = await parseBody(c, editBody);
  const keys = Object.keys(body.changes);
  if (keys.length === 0) throw badRequest("Er is niets om te wijzigen.");
  const row = (await loadRows(c.env, t, t.cols.map((x) => x.key), [id])).get(id);
  if (!row) throw notFound("Die rij bestaat niet (meer).");
  if (body.rev && body.rev !== (await rowRev(t.cols, row))) throw conflict("Deze rij is intussen door iemand anders gewijzigd. Laad de rij opnieuw en pas dan aan.");

  const next: Record<string, string | number | null> = {};
  const old: Record<string, string | number | null> = {};
  const problems: string[] = [];
  for (const k of keys) {
    const col = t.byKey.get(k);
    if (!col) {
      problems.push(`De kolom "${k}" bestaat niet.`);
      continue;
    }
    if (!col.editable) {
      problems.push(`${col.label}: deze kolom kan hier niet aangepast worden.`);
      continue;
    }
    const parsed = parseValue(col, body.changes[k]);
    if (!parsed.ok) {
      problems.push(parsed.error);
      continue;
    }
    if (!sameValue(parsed.value, row[k])) {
      old[k] = (row[k] ?? null) as string | number | null;
      next[k] = parsed.value;
    }
  }
  if (problems.length) throw badRequest(problems.join(" "), { problems });
  if (Object.keys(next).length === 0) throw badRequest("Er is niets veranderd.");
  const cross = t.rule.check?.({ ...row, ...next });
  if (cross) throw badRequest(cross);

  const setId = newId();
  const [res] = await c.env.DB.batch([
    guardedUpdate(c.env, t, id, old, next),
    insertSet(c.env, { id: setId, kind: "edit", table: t.name, status: "applied", summary: { rows: 1, columns: Object.keys(next) }, by: actor(c), appliedAt: nowSec() }),
    insertChange(c.env, setId, { rowId: id, old, next, conflict: false }),
  ]);
  if ((res?.meta?.changes ?? 0) !== 1) {
    await c.env.DB.batch([c.env.DB.prepare("DELETE FROM db_changes WHERE set_id = ?").bind(setId), c.env.DB.prepare("DELETE FROM db_change_sets WHERE id = ?").bind(setId)]);
    throw conflict("Deze rij is net door iemand anders gewijzigd. Laad de rij opnieuw en pas dan aan.");
  }
  await audit(c, { action: "database.edit", targetType: t.name, targetId: id, meta: { table: t.name, columns: Object.keys(next), changeSet: setId } });
  const fresh = (await loadRows(c.env, t, t.cols.map((x) => x.key), [id])).get(id)!;
  return c.json({ ok: true, changeSet: setId, values: shown(t, fresh, t.cols.map((x) => x.key)), rev: await rowRev(t.cols, fresh) });
});

/* ---------------------------------- export ---------------------------------- */

function explain(col: Col): string {
  if (!col.editable) return "Alleen ter info — wijzigingen hierin worden genegeerd.";
  switch (col.type) {
    case "enum":
      return `Kies uit: ${col.values?.join(", ")}.`;
    case "bool":
      return "ja of nee.";
    case "int":
    case "real":
      return `Getal${col.min !== undefined || col.max !== undefined ? ` tussen ${col.min ?? "−∞"} en ${col.max ?? "∞"}` : ""}${col.type === "int" ? " (geheel)" : ""}.${col.nullable ? " Leeg = leegmaken." : ""}`;
    case "url":
      return `Webadres dat met http:// of https:// begint.${col.nullable ? " Leeg = leegmaken." : ""}`;
    default:
      return `Tekst, hoogstens ${col.max ?? 500} tekens.${col.nullable ? " Leeg = leegmaken." : " Mag niet leeg zijn."}`;
  }
}

app.get("/tables/:t/export", async (c) => {
  rateLimitLocal("db-export", actor(c) || "anon", 20, 10 * 60, c.env);
  const t = await tableOr404(c.env, c.req.param("t"));
  const blocked = exportProblem(t);
  if (blocked) throw forbidden(blocked);
  const { sql, binds } = buildWhere(t, new URL(c.req.url).searchParams);
  const cnt = (await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${quote(t.name)}${sql}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
  if (cnt > MAX_EXPORT_ROWS) throw badRequest(`Dit zijn ${cnt} rijen; een Excel-export mag er hoogstens ${MAX_EXPORT_ROWS}. Zoek of filter eerst.`);
  const keys = t.exportCols;
  const rows = await c.env.DB.prepare(`SELECT ${keys.map(quote).join(", ")} FROM ${quote(t.name)}${sql} ORDER BY ${quote(t.sortCol)} ${t.rule.dir === "desc" ? "DESC" : "ASC"}, ${quote(t.pk)}`).bind(...binds).all<Raw>();
  const cols = keys.map((k) => t.byKey.get(k)!);

  const columns: SheetColumn[] = [
    ...cols.map((col) => ({ header: col.key, readOnly: !col.editable, width: col.pk ? 24 : col.type === "text" || col.type === "url" ? 32 : 14, choices: col.type === "enum" ? [...(col.values ?? [])] : col.type === "bool" ? ["ja", "nee"] : undefined })),
    { header: "_rev", readOnly: true, width: 14 },
  ];
  const data: Cell[][] = [];
  for (const r of rows.results) {
    const line: Cell[] = [];
    for (const col of cols) line.push(exportCell(col, r[col.key]));
    line.push(await rowRev(t.cols, r));
    data.push(line);
  }
  const notes: string[][] = [
    ["Kolom", "Wat is het", "Aanpassen?"],
    ...cols.map((col) => [col.key, `${col.label}${col.note ? ` — ${col.note}` : ""}`, explain(col)]),
    ["_rev", "Controlegetal van de rij op het moment van exporteren.", "Niet wijzigen. Hiermee ziet VIBIN of iemand de rij in de tussentijd heeft aangepast."],
    [],
    ["Hoe werkt het?"],
    ["1. Pas alleen cellen aan in de blauwe kolommen. Grijze kolommen zijn ter info; wijzigingen daarin worden genegeerd."],
    ["2. Laat de kolommen id en _rev ongemoeid. Rijen toevoegen of weghalen heeft geen effect: alleen bestaande rijen worden bijgewerkt."],
    ["3. Bewaar het bestand als .xlsx en kies in Databasebeheer 'Importeren uit Excel'. Je ziet eerst precies wat er zou veranderen en moet dat bevestigen."],
    ["4. Is een rij in VIBIN veranderd nadat je de Excel maakte, dan wordt die rij niet overschreven maar apart gemeld."],
    ["5. Na het toepassen kun je de hele import in één keer ongedaan maken."],
  ];
  await audit(c, { action: "database.export", targetType: t.name, meta: { table: t.name, rows: data.length } });
  const bytes = buildXlsx({ data: { name: "Data", columns, rows: data }, notes: { name: "Uitleg", rows: notes, widths: [22, 60, 60] } });
  return new Response(bytes, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="vibin-${t.name}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "content-length": String(bytes.length),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});

/* ---------------------------------- import ---------------------------------- */

const labelOf = (t: Resolved, row: Raw | undefined, id: string): string => {
  if (!row) return id;
  const pick = ["title", "name", "label", "email"].find((k) => typeof row[k] === "string" && row[k]);
  return pick ? String(row[pick]) : id;
};

/**
 * Step 1 of an import: read the Excel file and say what WOULD change. Nothing is written to the data; the result is kept as a
 * "previewed" change set that the owner confirms (or throws away) in the next step. The file body is the request body (raw).
 */
app.put("/import", async (c) => {
  rateLimitLocal("db-import", actor(c) || "anon", 20, 10 * 60, c.env);
  const t = await tableOr404(c.env, c.req.query("table") ?? "");
  if (!canEdit(t)) throw forbidden("In deze tabel kun je via Excel niets aanpassen.");
  const fileName = (c.req.query("name") ?? "import.xlsx").replace(/[^\w .()\-]/g, "_").slice(0, 120);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) throw badRequest("Er is geen bestand ontvangen.");
  const sha = await sha256Hex(bytes);
  const before = await c.env.DB.prepare("SELECT applied_at FROM db_change_sets WHERE table_name = ? AND file_sha256 = ? AND status = 'applied' ORDER BY applied_at DESC LIMIT 1").bind(t.name, sha).first<{ applied_at: number }>();
  if (before) {
    throw conflict(`Dit exacte bestand is al geïmporteerd (op ${new Date((before.applied_at ?? 0) * 1000).toLocaleString("nl-BE")}). Wil je het opnieuw doen, maak dan eerst een nieuwe export of draai die import eerst ongedaan.`);
  }

  let sheet;
  try {
    sheet = readXlsx(bytes);
  } catch (e) {
    if (e instanceof XlsxError) throw badRequest(e.message);
    throw e;
  }
  const idIndex = (sheet.rows[0] ?? []).findIndex((h) => (h ?? "").trim().toLowerCase() === t.pk);
  const ids = idIndex < 0 ? [] : [...new Set(sheet.rows.slice(1).map((r) => (r[idIndex] ?? "").trim()).filter(Boolean))];
  const editKeys = t.cols.filter((x) => x.editable).map((x) => x.key);
  const labelKeys = ["title", "name", "label", "email"].filter((k) => t.byKey.has(k));
  const current = await loadRows(c.env, t, [...new Set([...editKeys, ...labelKeys])], ids);
  const revs = new Map<string, string>();
  for (const [id, row] of current) revs.set(id, await rowRev(t.cols, row));

  const plan = planImport(t, sheet.rows, current, revs);
  if (plan.fileProblem) throw badRequest(plan.fileProblem);
  if (plan.counts.updates + plan.counts.conflicts > MAX_APPLY_ROWS) throw badRequest(`Dit bestand wijzigt ${plan.counts.updates + plan.counts.conflicts} rijen; per import mogen het er hoogstens ${MAX_APPLY_ROWS} zijn. Splits het bestand.`);

  const setId = newId();
  const summary = { counts: plan.counts, warnings: plan.warnings, ignoredColumns: plan.ignoredColumns, readOnlyColumns: plan.readOnlyColumns, problems: plan.problems, sheet: sheet.name };
  await c.env.DB.batch([insertSet(c.env, { id: setId, kind: "import", table: t.name, status: "previewed", fileName, sha, summary, by: actor(c) })]);
  for (let i = 0; i < plan.changes.length; i += 100) await c.env.DB.batch(plan.changes.slice(i, i + 100).map((ch) => insertChange(c.env, setId, ch)));
  await audit(c, { action: "database.import_preview", targetType: t.name, targetId: setId, meta: { table: t.name, file: fileName, counts: plan.counts } });
  return c.json(
    {
      id: setId,
      table: t.name,
      fileName,
      counts: plan.counts,
      warnings: plan.warnings,
      ignoredColumns: plan.ignoredColumns,
      problems: plan.problems.slice(0, 100),
      changes: plan.changes.slice(0, 100).map((ch) => ({ rowId: ch.rowId, label: labelOf(t, current.get(ch.rowId), ch.rowId), old: ch.old, next: ch.next, conflict: ch.conflict })),
      moreChanges: Math.max(0, plan.changes.length - 100),
      expiresInMinutes: PREVIEW_LIFETIME_S / 60,
    },
    201,
  );
});

interface SetRow {
  id: string;
  kind: "edit" | "import";
  table_name: string;
  status: "previewed" | "applied" | "undone" | "discarded" | "failed";
  file_name: string | null;
  file_sha256: string | null;
  summary: string;
  created_by: string | null;
  created_at: number;
  applied_at: number | null;
  undone_at: number | null;
  undone_by: string | null;
  error: string | null;
}
interface ChangeRow {
  row_id: string;
  old_json: string;
  new_json: string;
  conflict: number;
}

async function getSet(env: Env, id: string): Promise<SetRow> {
  const s = await env.DB.prepare("SELECT * FROM db_change_sets WHERE id = ?").bind(id).first<SetRow>();
  if (!s) throw notFound("Die wijziging bestaat niet (meer).");
  return s;
}
const parse = <T>(json: string, fallback: T): T => {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
};

/** Write `to` over `from` for every row (each statement checks the row still has `from`); undo what was done if any row refused. */
async function applyRows(env: Env, t: Resolved, rows: { id: string; from: Record<string, unknown>; to: Record<string, unknown> }[]): Promise<{ ok: boolean; refused: string[] }> {
  const done: typeof rows = [];
  const refused: string[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const results = await env.DB.batch(chunk.map((r) => guardedUpdate(env, t, r.id, r.from, r.to)));
    results.forEach((res, j) => {
      if ((res.meta?.changes ?? 0) === 1) done.push(chunk[j]!);
      else refused.push(chunk[j]!.id);
    });
    if (refused.length) break;
  }
  if (refused.length) {
    for (let i = 0; i < done.length; i += 100) await env.DB.batch(done.slice(i, i + 100).map((r) => guardedUpdate(env, t, r.id, r.to, r.from)));
    return { ok: false, refused };
  }
  return { ok: true, refused };
}

app.get("/changes", async (c) => {
  const table = c.req.query("table");
  if (table && !isTable(table)) throw notFound("Die tabel bestaat niet.");
  await c.env.DB.prepare("UPDATE db_change_sets SET status = 'discarded' WHERE status = 'previewed' AND created_at < ?").bind(nowSec() - 24 * 3600).run();
  const rows = await c.env.DB
    .prepare(
      `SELECT s.*, COALESCE(p.display_name, u.email) AS by_name FROM db_change_sets s LEFT JOIN users u ON u.id = s.created_by LEFT JOIN profiles p ON p.user_id = s.created_by ${table ? "WHERE s.table_name = ?" : ""} ORDER BY s.created_at DESC LIMIT 60`,
    )
    .bind(...(table ? [table] : []))
    .all<SetRow & { by_name: string | null }>();
  return c.json({
    sets: rows.results.map((s) => {
      const sum = parse<{ counts?: Record<string, number>; rows?: number; columns?: string[] }>(s.summary, {});
      return {
        id: s.id,
        kind: s.kind,
        table: s.table_name,
        tableLabel: TABLES[s.table_name]?.label ?? s.table_name,
        status: s.status,
        fileName: s.file_name,
        by: s.by_name,
        createdAt: s.created_at,
        appliedAt: s.applied_at,
        undoneAt: s.undone_at,
        rows: sum.counts ? sum.counts.updates : (sum.rows ?? 1),
        columns: sum.columns ?? null,
        error: s.error,
      };
    }),
  });
});

app.get("/changes/:id", async (c) => {
  const s = await getSet(c.env, c.req.param("id"));
  const t = await tableOr404(c.env, s.table_name);
  const offset = offsetParam(c.req.query("offset"));
  const changes = await c.env.DB.prepare("SELECT row_id, old_json, new_json, conflict FROM db_changes WHERE set_id = ? ORDER BY conflict, row_id LIMIT 100 OFFSET ?").bind(s.id, offset).all<ChangeRow>();
  const total = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM db_changes WHERE set_id = ?").bind(s.id).first<{ n: number }>())?.n ?? 0;
  const labels = await loadRows(c.env, t, ["title", "name", "label", "email"].filter((k) => t.byKey.has(k)), changes.results.map((x) => x.row_id));
  return c.json({
    id: s.id,
    kind: s.kind,
    table: s.table_name,
    tableLabel: t.rule.label,
    status: s.status,
    fileName: s.file_name,
    createdAt: s.created_at,
    appliedAt: s.applied_at,
    undoneAt: s.undone_at,
    error: s.error,
    summary: parse(s.summary, {}),
    total,
    offset,
    changes: changes.results.map((x) => ({ rowId: x.row_id, label: labelOf(t, labels.get(x.row_id), x.row_id), old: parse(x.old_json, {}), next: parse(x.new_json, {}), conflict: x.conflict === 1 })),
  });
});

app.post("/changes/:id/apply", async (c) => {
  const s = await getSet(c.env, c.req.param("id"));
  if (s.kind !== "import" || s.status !== "previewed") throw conflict("Deze controle kan niet (meer) worden toegepast.");
  if (nowSec() - s.created_at > PREVIEW_LIFETIME_S) {
    await c.env.DB.prepare("UPDATE db_change_sets SET status = 'discarded' WHERE id = ?").bind(s.id).run();
    throw new AppError(410, "expired", "Deze controle is ouder dan een uur en vervallen. Upload het bestand opnieuw.");
  }
  const t = await tableOr404(c.env, s.table_name);
  const all = await c.env.DB.prepare("SELECT row_id, old_json, new_json, conflict FROM db_changes WHERE set_id = ?").bind(s.id).all<ChangeRow>();
  const todo = all.results.filter((x) => x.conflict === 0).map((x) => ({ id: x.row_id, from: parse<Record<string, unknown>>(x.old_json, {}), to: parse<Record<string, unknown>>(x.new_json, {}) }));
  if (todo.length === 0) throw badRequest("Er is niets toe te passen: alle gevonden verschillen zijn conflicten of fouten.");
  if (todo.length > MAX_APPLY_ROWS) throw badRequest(`Te veel rijen in één import (maximaal ${MAX_APPLY_ROWS}).`);

  // has anything changed since the check? then the check no longer describes reality
  const now = await loadRows(c.env, t, [...new Set(todo.flatMap((x) => Object.keys(x.from)))], todo.map((x) => x.id));
  const moved = todo.filter((x) => { const row = now.get(x.id); return !row || Object.keys(x.from).some((k) => !sameValue(row[k], x.from[k])); }).map((x) => x.id);
  if (moved.length) {
    await c.env.DB.prepare("UPDATE db_change_sets SET status = 'discarded', error = ? WHERE id = ?").bind(`Gewijzigd sinds de controle: ${moved.slice(0, 5).join(", ")}`, s.id).run();
    throw conflict(`In VIBIN is na de controle iets veranderd (${moved.length} rij${moved.length === 1 ? "" : "en"}, bv. ${moved.slice(0, 3).join(", ")}). Er is niets toegepast. Upload het bestand opnieuw voor een nieuwe controle.`);
  }
  const result = await applyRows(c.env, t, todo);
  if (!result.ok) {
    await c.env.DB.prepare("UPDATE db_change_sets SET status = 'failed', error = ? WHERE id = ?").bind(`Geweigerd: ${result.refused.slice(0, 5).join(", ")}`, s.id).run();
    throw conflict("Tijdens het toepassen veranderde een rij. Alles is teruggezet; er is niets gewijzigd. Probeer het opnieuw met een nieuwe controle.");
  }
  await c.env.DB.prepare("UPDATE db_change_sets SET status = 'applied', applied_at = ? WHERE id = ?").bind(nowSec(), s.id).run();
  await audit(c, { action: "database.import_apply", targetType: t.name, targetId: s.id, meta: { table: t.name, rows: todo.length, file: s.file_name } });
  return c.json({ ok: true, applied: todo.length, skipped: all.results.length - todo.length });
});

app.post("/changes/:id/discard", async (c) => {
  const s = await getSet(c.env, c.req.param("id"));
  if (s.status !== "previewed") throw conflict("Alleen een controle die nog niet is toegepast kan worden weggegooid.");
  await c.env.DB.prepare("UPDATE db_change_sets SET status = 'discarded' WHERE id = ?").bind(s.id).run();
  await audit(c, { action: "database.import_discard", targetType: s.table_name, targetId: s.id, meta: { table: s.table_name } });
  return c.json({ ok: true });
});

/** Undo an applied change (an edit or a whole import): every row goes back to its old value — but only rows nobody changed since. */
app.post("/changes/:id/undo", async (c) => {
  const s = await getSet(c.env, c.req.param("id"));
  if (s.status !== "applied") throw conflict("Alleen een toegepaste wijziging kan ongedaan worden gemaakt.");
  const t = await tableOr404(c.env, s.table_name);
  const all = await c.env.DB.prepare("SELECT row_id, old_json, new_json, conflict FROM db_changes WHERE set_id = ? AND conflict = 0").bind(s.id).all<ChangeRow>();
  const todo = all.results.map((x) => ({ id: x.row_id, from: parse<Record<string, unknown>>(x.new_json, {}), to: parse<Record<string, unknown>>(x.old_json, {}) }));
  const now = await loadRows(c.env, t, [...new Set(todo.flatMap((x) => Object.keys(x.from)))], todo.map((x) => x.id));
  const changedSince = todo.filter((x) => { const row = now.get(x.id); return !row || Object.keys(x.from).some((k) => !sameValue(row[k], x.from[k])); }).map((x) => x.id);
  if (changedSince.length) {
    throw conflict(`Ongedaan maken kan niet: ${changedSince.length} rij${changedSince.length === 1 ? "" : "en"} (bv. ${changedSince.slice(0, 3).join(", ")}) ${changedSince.length === 1 ? "is" : "zijn"} sindsdien opnieuw aangepast. Er is niets teruggezet.`, { rows: changedSince.slice(0, 20) });
  }
  const result = await applyRows(c.env, t, todo);
  if (!result.ok) throw conflict("Tijdens het terugzetten veranderde een rij. Alles is weer zoals het was; probeer het opnieuw.");
  await c.env.DB.prepare("UPDATE db_change_sets SET status = 'undone', undone_at = ?, undone_by = ? WHERE id = ?").bind(nowSec(), actor(c), s.id).run();
  await audit(c, { action: "database.undo", targetType: t.name, targetId: s.id, meta: { table: t.name, rows: todo.length } });
  return c.json({ ok: true, restored: todo.length });
});

export default app;
