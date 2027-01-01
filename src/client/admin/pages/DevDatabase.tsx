import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { cc } from "../api";
import { useResource } from "../lib";
import { adminLocale, t, tr } from "../i18n";
import { Diagram } from "../developer/Diagram";
import { DETAIL_TABS, TableDetail, type DetailTab, type Follow } from "../developer/TableDetail";
import type { DevDatabase as Resp, DevTable } from "../developer/types";
import { ErrorNote, Input, Loading, PageTitle, Panel, Select, StatTile } from "../ui";

/**
 * The developer's view of the database: every table with its columns, relations, rows and SQL, plus a drawing of how they hang together.
 * Read only (Data & backups → Database is where a few fields can be changed). The server decides what is hidden.
 */
export function DevDatabase() {
  const [sp, setSp] = useSearchParams();
  const db = useResource<Resp>(() => cc<Resp>("/developer/database"), "developer-database");
  const all = useMemo(() => new Map((db.data?.tables ?? []).map((x) => [x.name, x])), [db.data]);

  if (db.error) return <ErrorNote message={db.error} />;
  if (!db.data) return <Loading label={t("Reading the database…")} />;

  const view = sp.get("view") === "diagram" ? "diagram" : "tables";
  const name = sp.get("t") ?? "users";
  const table = all.get(name) ?? db.data.tables[0];
  const tab: DetailTab = DETAIL_TABS.find((x) => x === sp.get("tab")) ?? "structure";
  const col = sp.get("col");
  const follow: Follow | null = col && table ? { table: table.name, column: col, value: sp.get("val") ?? "" } : null;

  const go = (next: Record<string, string>) => setSp(new URLSearchParams(next));
  const openTable = (to: string, f?: Follow) => {
    go({ t: to, tab: f ? "data" : view === "diagram" ? "structure" : tab, ...(f ? { col: f.column, val: f.value } : {}) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const rows = db.data.tables.reduce((s, x) => s + x.rows, 0);
  const relations = db.data.tables.reduce((s, x) => s + x.foreignKeys.length, 0);
  const num = (n: number) => n.toLocaleString(adminLocale());

  return (
    <div>
      <PageTitle
        title={t("Database overview")}
        right={
          <div role="tablist" aria-label={t("View")} className="flex gap-1.5">
            {(["tables", "diagram"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => go(v === "diagram" ? { view: "diagram" } : { t: table?.name ?? "users", tab })} className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${view === v ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                {v === "tables" ? t("Tables") : t("Diagram")}
              </button>
            ))}
          </div>
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">
        {t("The whole VIBIN database (Cloudflare D1, SQLite). You can only look here, nothing can be changed. Passwords, codes and private messages are never shown.")}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label={t("Tables")} value={num(db.data.tables.length)} />
        <StatTile label={t("Rows")} value={num(rows)} />
        <StatTile label={t("Relations")} value={num(relations)} />
        <StatTile label={t("Size")} value={db.data.sizeBytes === null ? "—" : `${(db.data.sizeBytes / 1_048_576).toLocaleString(adminLocale(), { maximumFractionDigits: 1 })} MB`} />
        <StatTile label={t("Migrations")} value={num(db.data.migrations)} />
      </div>

      {view === "diagram" ? (
        <WholeDiagram data={db.data} all={all} onPick={openTable} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <TableList data={db.data} selected={table?.name ?? ""} onPick={(n) => openTable(n)} />
          {table && <TableDetail table={table} all={all} tab={tab} onTab={(x) => go({ t: table.name, tab: x })} onOpen={openTable} follow={follow} onClearFollow={() => go({ t: table.name, tab: "data" })} />}
        </div>
      )}
    </div>
  );
}

function TableList({ data, selected, onPick }: { data: Resp; selected: string; onPick: (name: string) => void }) {
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const found = (x: DevTable): string[] | null => {
    if (!q) return [];
    if (x.name.toLowerCase().includes(q)) return [];
    const cols = x.columns.filter((c) => c.name.toLowerCase().includes(q)).map((c) => c.name);
    return cols.length ? cols : null;
  };
  const groups = data.groups.map((g) => ({ g, tables: data.tables.filter((x) => x.group === g).flatMap((x) => (found(x) ? [{ x, cols: found(x)! }] : [])) })).filter((s) => s.tables.length);

  return (
    <Panel bodyClassName="p-0" className="lg:sticky lg:top-3">
      <div className="border-b border-slate-200 p-2">
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search table or column…")} aria-label={t("Search table or column")} className="w-full" />
      </div>
      {/* phone: a plain list to choose from, computer: the grouped list */}
      <div className="p-2 lg:hidden">
        <Select value={selected} onChange={(e) => onPick(e.target.value)} aria-label={t("Table")} className="w-full">
          {groups.map((s) => (
            <optgroup key={s.g} label={tr(s.g)}>
              {s.tables.map(({ x }) => (
                <option key={x.name} value={x.name}>
                  {x.name} ({x.rows})
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        {groups.length === 0 && <p className="pt-2 text-xs text-slate-500">{t("Nothing found.")}</p>}
      </div>
      <nav aria-label={t("Tables")} className="hidden max-h-[70vh] overflow-y-auto p-1.5 lg:block">
        {groups.length === 0 && <p className="p-2 text-xs text-slate-500">{t("Nothing found.")}</p>}
        {groups.map((s) => (
          <div key={s.g} className="mb-2">
            <p className="px-2 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{tr(s.g)}</p>
            <ul>
              {s.tables.map(({ x, cols }) => (
                <li key={x.name}>
                  <button type="button" onClick={() => onPick(x.name)} aria-current={x.name === selected ? "true" : undefined} className={`flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1 text-left ${x.name === selected ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100"}`}>
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-xs font-medium">{x.name}</span>
                      {cols.length > 0 && <span className="block truncate font-mono text-[10.5px] text-slate-400">{cols.join(", ")}</span>}
                    </span>
                    <span className="shrink-0 text-[10.5px] tabular-nums text-slate-400">{x.rows.toLocaleString(adminLocale())}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </Panel>
  );
}

function WholeDiagram({ data, all, onPick }: { data: Resp; all: Map<string, DevTable>; onPick: (name: string) => void }) {
  const [group, setGroup] = useState("Groups & swiping");
  const [allColumns, setAllColumns] = useState(false);
  const [userLinks, setUserLinks] = useState(false);
  const tables = useMemo(() => (group === "" ? data.tables : data.tables.filter((x) => x.group === group)), [data, group]);

  return (
    <Panel title={t("How the tables hang together")} subtitle={t("Arrows go from a foreign key to the table it points to. Point at a box to follow its lines, click it to open the table.")}>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
        <label className="flex items-center gap-1.5 font-semibold">
          {t("Part")}
          <Select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{t("Everything ({n} tables)", { n: data.tables.length })}</option>
            {data.groups
              .filter((g) => data.tables.some((x) => x.group === g))
              .map((g) => (
                <option key={g} value={g}>
                  {tr(g)}
                </option>
              ))}
          </Select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={allColumns} onChange={(e) => setAllColumns(e.target.checked)} />
          {t("All columns (not only the keys)")}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={userLinks} onChange={(e) => setUserLinks(e.target.checked)} />
          {t("Arrows to users")}
        </label>
      </div>
      <Diagram key={`${group}-${allColumns}-${userLinks}`} tables={tables} all={all} onPick={onPick} allColumns={allColumns} hideUserLinks={!userLinks} />
    </Panel>
  );
}
