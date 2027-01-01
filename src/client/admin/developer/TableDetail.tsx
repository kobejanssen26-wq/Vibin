import { useEffect, useState } from "react";
import { cc } from "../api";
import { useDebounced, useResource } from "../lib";
import { adminLocale, t, tr } from "../i18n";
import { Dialog } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Pager, Panel, Table, Td, Th, Tr } from "../ui";
import { Diagram } from "./Diagram";
import type { DevCell, DevColumn, DevRows, DevTable } from "./types";

export const DETAIL_TABS = ["structure", "data", "sql"] as const;
export type DetailTab = (typeof DETAIL_TABS)[number];
const TAB_LABELS: Record<DetailTab, () => string> = { structure: () => t("Structure"), data: () => t("Data"), sql: () => "SQL" };
const PAGE = 25;

export interface Follow {
  table: string;
  column: string;
  value: string;
}

/** One table: what it looks like (columns, relations), what is in it, and the SQL that made it. */
export function TableDetail({ table, all, tab, onTab, onOpen, follow, onClearFollow }: { table: DevTable; all: Map<string, DevTable>; tab: DetailTab; onTab: (t: DetailTab) => void; onOpen: (name: string, follow?: Follow) => void; follow: Follow | null; onClearFollow: () => void }) {
  return (
    <div className="min-w-0 space-y-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="break-all font-mono text-lg font-bold text-slate-900">{table.name}</h2>
          <Badge tone="slate">{tr(table.group)}</Badge>
          <span className="text-xs tabular-nums text-slate-500">{table.rows === 1 ? t("1 row") : t("{n} rows", { n: table.rows.toLocaleString(adminLocale()) })}</span>
          <span className="ml-auto flex items-center gap-2 text-xs text-slate-500">
            {t("Download this table")}
            <Download table={table.name} rows={table.rows} />
          </span>
        </div>
        {table.note && <p className="mt-0.5 text-xs text-slate-500">{tr(table.note)}</p>}
      </div>
      <div role="tablist" aria-label={t("Parts of {name}", { name: table.name })} className="flex flex-wrap gap-1.5">
        {DETAIL_TABS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)} className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${tab === id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {TAB_LABELS[id]()}
          </button>
        ))}
      </div>
      {tab === "structure" && <Structure table={table} all={all} onOpen={onOpen} />}
      {tab === "data" && <Data key={table.name} table={table} onOpen={onOpen} follow={follow && follow.table === table.name ? follow : null} onClearFollow={onClearFollow} />}
      {tab === "sql" && <Sql table={table} />}
    </div>
  );
}

/** Excel is built in one go, so the server refuses larger tables for it (EXCEL_MAX_ROWS in routes/admin-developer.ts). */
const EXCEL_MAX_ROWS = 20_000;

const downloadBtn = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50";

/** Buttons that fetch the whole table, or the rows a search or relation shows. Hidden columns stay hidden in the file. */
function Download({ table, rows, filter }: { table: string; rows: number; filter?: Record<string, string> }) {
  const url = (format: string) => `/api/admin/cc/developer/database/${encodeURIComponent(table)}/export?${new URLSearchParams({ ...filter, format }).toString()}`;
  return (
    <span className="flex items-center gap-1.5">
      {rows <= EXCEL_MAX_ROWS ? (
        <a className={downloadBtn} href={url("xlsx")} download>
          Excel
        </a>
      ) : (
        <span className="text-slate-400">{t("Too large for Excel, use CSV.")}</span>
      )}
      <a className={downloadBtn} href={url("csv")} download>
        CSV
      </a>
    </span>
  );
}

/** More tables than this make the picture a tangle (users has dozens): then it is drawn only when asked. */
const PICTURE_LIMIT = 14;

const link = "font-mono text-xs font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800";

function Structure({ table, all, onOpen }: { table: DevTable; all: Map<string, DevTable>; onOpen: (name: string) => void }) {
  const fkOf = (column: string) => table.foreignKeys.find((f) => f.column === column);
  const uniqueAlone = new Set(table.indexes.filter((i) => i.unique && i.columns.length === 1).map((i) => i.columns[0]));
  const usedBy = [...all.values()].flatMap((other) => other.foreignKeys.filter((f) => f.refTable === table.name).map((f) => ({ table: other.name, column: f.column, refColumn: f.refColumn })));
  const related = [table, ...[...new Set(usedBy.map((u) => u.table))].filter((n) => n !== table.name).map((n) => all.get(n)!)];
  const [drawAnyway, setDrawAnyway] = useState<string | null>(null);

  return (
    <>
      <Panel title={t("Columns")} subtitle={t("{n} columns. Hidden ones hold passwords, codes or private text: their content is never shown.", { n: table.columns.length })} bodyClassName="p-0">
        <Table>
          <thead>
            <tr>
              <Th>{t("Column")}</Th>
              <Th>{t("Type")}</Th>
              <Th>{t("Key")}</Th>
              <Th>{t("Required")}</Th>
              <Th>{t("Default")}</Th>
            </tr>
          </thead>
          <tbody>
            {table.columns.map((c) => {
              const fk = fkOf(c.name);
              return (
                <Tr key={c.name}>
                  <Td mono>
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    {c.hidden && (
                      <span className="ml-2">
                        <Badge tone="amber">{t("hidden")}</Badge>
                      </span>
                    )}
                  </Td>
                  <Td mono>{c.type || "—"}</Td>
                  <Td>
                    <span className="flex flex-wrap items-center gap-1">
                      {c.pk > 0 && <Badge tone="blue">PK</Badge>}
                      {uniqueAlone.has(c.name) && c.pk === 0 && <Badge tone="slate">{t("unique")}</Badge>}
                      {fk && (
                        <button type="button" className={link} onClick={() => onOpen(fk.refTable)}>
                          → {fk.refTable}.{fk.refColumn}
                        </button>
                      )}
                    </span>
                  </Td>
                  <Td>{c.notNull ? t("yes") : ""}</Td>
                  <Td mono>{c.defaultValue ?? ""}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2">
        <Panel title={t("Points to")} subtitle={t("Rows here refer to rows in these tables.")}>
          {table.foreignKeys.length === 0 ? (
            <p className="text-xs text-slate-500">{t("This table does not point to another table.")}</p>
          ) : (
            <ul className="space-y-1.5">
              {table.foreignKeys.map((f) => (
                <li key={`${f.column}-${f.refTable}`} className="text-xs text-slate-600">
                  <code className="font-mono">{f.column}</code> →{" "}
                  <button type="button" className={link} onClick={() => onOpen(f.refTable)}>
                    {f.refTable}.{f.refColumn}
                  </button>
                  {f.onDelete && f.onDelete !== "NO ACTION" && <span className="ml-1.5 text-[11px] text-slate-400">ON DELETE {f.onDelete}</span>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("Used by")} subtitle={t("Tables that point to rows in this one.")}>
          {usedBy.length === 0 ? (
            <p className="text-xs text-slate-500">{t("Nothing points to this table.")}</p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto">
              {usedBy.map((u) => (
                <li key={`${u.table}.${u.column}`} className="text-xs text-slate-600">
                  <button type="button" className={link} onClick={() => onOpen(u.table)}>
                    {u.table}.{u.column}
                  </button>{" "}
                  → <code className="font-mono">{u.refColumn}</code>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {(table.foreignKeys.length > 0 || usedBy.length > 0) && (
        <Panel title={t("Picture of the relations")} subtitle={t("This table with the ones it points to and the ones that point to it.")}>
          {related.length <= PICTURE_LIMIT || drawAnyway === table.name ? (
            <Diagram key={table.name} tables={related} all={all} onPick={onOpen} allColumns={false} hideUserLinks={false} height="420px" />
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span>{t("{n} tables hang on this one, too many for a tidy picture. The list above has them all.", { n: related.length - 1 })}</span>
              <Btn onClick={() => setDrawAnyway(table.name)}>{t("Draw it anyway")}</Btn>
            </div>
          )}
        </Panel>
      )}

      <Panel title={t("Indexes")} subtitle={t("What makes searching this table fast.")}>
        {table.indexes.length === 0 ? (
          <p className="text-xs text-slate-500">{t("No indexes.")}</p>
        ) : (
          <ul className="space-y-1">
            {table.indexes.map((i) => (
              <li key={i.name} className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-600">
                <span className="break-all">{i.name}</span>
                <span className="text-slate-400">({i.columns.join(", ")})</span>
                {i.unique && <Badge tone="slate">{t("unique")}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

/** A value as people read it: times as dates, empty as NULL. */
function show(col: string, cell: DevCell): string {
  if (cell.v === null) return "NULL";
  if (/_at$/.test(col) && typeof cell.v === "number" && cell.v > 1e8) {
    return new Date(cell.v > 1e11 ? cell.v : cell.v * 1000).toLocaleString(adminLocale(), { dateStyle: "medium", timeStyle: "short" });
  }
  return String(cell.v) + (cell.cut ? "…" : "");
}

function CellValue({ col, cell, fk, onOpen }: { col: DevColumn; cell: DevCell; fk?: { refTable: string; refColumn: string }; onOpen: (name: string, follow?: Follow) => void }) {
  if (cell.hidden) return <span className="text-slate-400">••• {t("hidden")}</span>;
  if (cell.v === null) return <span className="italic text-slate-300">NULL</span>;
  if (fk)
    return (
      <button
        type="button"
        className={link}
        title={t("Open in {table}", { table: fk.refTable })}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(fk.refTable, { table: fk.refTable, column: fk.refColumn, value: String(cell.v) });
        }}
      >
        {show(col.name, cell)}
      </button>
    );
  return <span title={/_at$/.test(col.name) && typeof cell.v === "number" ? String(cell.v) : undefined}>{show(col.name, cell)}</span>;
}

function Data({ table, onOpen, follow, onClearFollow }: { table: DevTable; onOpen: (name: string, follow?: Follow) => void; follow: Follow | null; onClearFollow: () => void }) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => setPage(1), [q, follow?.column, follow?.value]);

  const params = new URLSearchParams({ offset: String((page - 1) * PAGE), limit: String(PAGE) });
  if (q) params.set("q", q);
  if (follow) {
    params.set("column", follow.column);
    params.set("value", follow.value);
  }
  const rows = useResource<DevRows>(() => cc<DevRows>(`/developer/database/${encodeURIComponent(table.name)}?${params.toString()}`), `${table.name}?${params.toString()}`);
  const cols = table.columns;
  const fkOf = (column: string) => table.foreignKeys.find((f) => f.column === column);
  const data = rows.data?.table === table.name ? rows.data : null;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  const current = open === null ? null : data?.rows[open];

  return (
    <Panel bodyClassName="p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search in this table…")} aria-label={t("Search in this table")} className="min-w-[12rem] flex-1 sm:max-w-xs" />
        {follow && (
          <span className="flex items-center gap-1 rounded-md bg-brand-50 px-2 py-1 font-mono text-xs text-brand-700">
            {follow.column} = {follow.value}
            <button type="button" onClick={onClearFollow} aria-label={t("Show all rows again")} className="ml-1 font-sans font-bold">
              ×
            </button>
          </span>
        )}
        <span className="ml-auto text-xs text-slate-500">{data?.sortedBy.length ? t("Newest first (by {column})", { column: data.sortedBy[0]! }) : ""}</span>
        {(q || follow) && data && data.total > 0 && (
          <span className="flex basis-full items-center gap-2 text-xs text-slate-500">
            {data.total === 1 ? t("Download this row") : t("Download these {n} rows", { n: data.total.toLocaleString(adminLocale()) })}
            <Download table={table.name} rows={data.total} filter={{ ...(q ? { q } : {}), ...(follow ? { column: follow.column, value: follow.value } : {}) }} />
          </span>
        )}
      </div>
      {rows.error ? (
        <div className="p-3">
          <ErrorNote message={rows.error} />
        </div>
      ) : !data ? (
        <Loading />
      ) : data.rows.length === 0 ? (
        <p className="p-10 text-center text-sm text-slate-500">{q || follow ? t("No rows match.") : t("This table is empty.")}</p>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <Th key={c.name} className="normal-case">
                    <span className="font-mono">{c.name}</span>
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
                <Tr key={i} onClick={() => setOpen(i)}>
                  {cols.map((c, j) => (
                    <Td key={c.name} mono className="max-w-[16rem] truncate whitespace-nowrap">
                      <CellValue col={c} cell={r[j]!} fk={fkOf(c.name)} onOpen={onOpen} />
                    </Td>
                  ))}
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pager page={page} pageCount={pages} total={data.total} onPage={setPage} />
        </>
      )}
      {current && (
        <Dialog title={`${table.name} — ${t("one row")}`} onClose={() => setOpen(null)} wide>
          <dl className="space-y-2">
            {cols.map((c, j) => (
              <div key={c.name} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-2 border-b border-slate-100 pb-2 text-xs">
                <dt className="break-all font-mono text-slate-500">{c.name}</dt>
                <dd className="whitespace-pre-wrap break-all font-mono text-slate-900">
                  <CellValue
                    col={c}
                    cell={current[j]!}
                    fk={fkOf(c.name)}
                    onOpen={(name, f) => {
                      setOpen(null);
                      onOpen(name, f);
                    }}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
    </Panel>
  );
}

function Sql({ table }: { table: DevTable }) {
  const [copied, setCopied] = useState(false);
  return (
    <Panel
      title={t("How this table is made")}
      subtitle={t("The SQL the database keeps. Changes to it are made with a migration in the folder migrations, never here.")}
      right={
        <Btn
          onClick={() => {
            void navigator.clipboard?.writeText(table.sql).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? t("Copied") : t("Copy")}
        </Btn>
      }
    >
      <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">{table.sql}</pre>
    </Panel>
  );
}
