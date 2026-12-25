import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { cc } from "../api";
import { History } from "../database/History";
import { ImportDialog } from "../database/ImportDialog";
import { RowDialog } from "../database/RowDialog";
import {
  fmtCell,
  type ColMeta,
  type RowsResp,
  type TableDetail,
  type TableInfo,
} from "../database/types";
import { useDebounced, useMedia, useResource } from "../lib";
import { errText } from "../storage/dialogs";
import {
  Badge,
  Btn,
  ErrorNote,
  Input,
  Loading,
  PageTitle,
  Pager,
  Panel,
  Select,
  Table,
  Td,
  Th,
  Tr,
} from "../ui";

/**
 * Databasebeheer (owner only): look into the data of VIBIN, change the few fields that may be changed, and update many rows at once
 * through Excel. It can only reach the tables the server lists, only change the columns the server marks as editable, never add or
 * delete a row, and keeps the old value of everything it changes so it can be undone. The server enforces all of that; this page
 * only shows what the server offers.
 */

const TABS = [
  { id: "gegevens", label: "Gegevens" },
  { id: "geschiedenis", label: "Geschiedenis" },
  { id: "uitleg", label: "Uitleg" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const PAGE = 25;

export function Database() {
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<TabId>(() =>
    TABS.some((t) => t.id === window.location.hash.slice(1))
      ? (window.location.hash.slice(1) as TabId)
      : "gegevens",
  );
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.slice(1) as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [version, setVersion] = useState(0); // bumped after any change, so lists reload

  return (
    <div>
      <PageTitle title="Databasebeheer" />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">
        Kijk in de gegevens van VIBIN, pas een paar velden veilig aan, of werk
        veel rijen tegelijk bij met Excel. Alles wat je wijzigt wordt bewaard
        met de oude en de nieuwe waarde en kan ongedaan worden gemaakt. Rijen
        toevoegen of verwijderen kan hier niet.
      </p>
      <div
        role="tablist"
        aria-label="Onderdelen"
        className="mb-3 flex flex-wrap gap-1.5"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              window.location.hash = t.id;
            }}
            className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${tab === t.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "gegevens" && (
        <Browser
          sp={sp}
          setSp={setSp}
          version={version}
          onChanged={() => setVersion((v) => v + 1)}
        />
      )}
      {tab === "geschiedenis" && (
        <History version={version} onChanged={() => setVersion((v) => v + 1)} />
      )}
      {tab === "uitleg" && <Explain />}
    </div>
  );
}

/* --------------------------------- browsing --------------------------------- */

function Browser({
  sp,
  setSp,
  version,
  onChanged,
}: {
  sp: URLSearchParams;
  setSp: (p: URLSearchParams, o?: { replace?: boolean }) => void;
  version: number;
  onChanged: () => void;
}) {
  const tables = useResource<{ tables: TableInfo[] }>(
    () => cc<{ tables: TableInfo[] }>("/database/tables"),
    `tables:${version}`,
  );
  const selected = sp.get("t") ?? tables.data?.tables[0]?.name ?? "activities";
  const info = tables.data?.tables.find((t) => t.name === selected);
  const detail = useResource<TableDetail>(
    () => cc<TableDetail>(`/database/tables/${encodeURIComponent(selected)}`),
    `detail:${selected}`,
  );

  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(
    null,
  );
  const [page, setPage] = useState(1);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [saved, setSaved] = useState<{ id: string; table: string } | null>(
    null,
  );
  const [undoError, setUndoError] = useState<string | null>(null);

  // changing table (or search / filters / sort) starts again at page 1 with a clean slate
  useEffect(() => {
    setText("");
    setFilters({});
    setSort(null);
    setPage(1);
    setSaved(null);
  }, [selected]);
  useEffect(() => setPage(1), [q, filters, sort]);

  const filterQuery = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    for (const [k, v] of Object.entries(filters)) if (v) p.set(`f_${k}`, v);
    return p.toString();
  }, [q, filters]);
  const rowsKey = `rows:${selected}:${filterQuery}:${sort?.key}:${sort?.dir}:${page}:${version}`;
  const rows = useResource<RowsResp>(() => {
    const p = new URLSearchParams(filterQuery);
    if (sort) {
      p.set("sort", sort.key);
      p.set("dir", sort.dir);
    }
    p.set("limit", String(PAGE));
    p.set("offset", String((page - 1) * PAGE));
    return cc<RowsResp>(
      `/database/tables/${encodeURIComponent(selected)}/rows?${p.toString()}`,
    );
  }, rowsKey);

  const cols: ColMeta[] = detail.data?.columns ?? [];
  // the overview reads better with the name first and the technical id last
  const shownCols = (rows.data?.columns ?? [])
    .slice()
    .sort((a, b) => Number(a.pk) - Number(b.pk));
  const filterCols = cols.filter(
    (c) => c.filter && (c.type === "enum" || c.type === "bool"),
  );
  const exportUrl = `/api/admin/cc/database/tables/${encodeURIComponent(selected)}/export${filterQuery ? `?${filterQuery}` : ""}`;
  const pageCount = Math.max(1, Math.ceil((rows.data?.total ?? 0) / PAGE));
  const wide = useMedia("(min-width: 768px)");

  const headerClick = (key: string) =>
    setSort((s) =>
      s?.key === key
        ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
  const activeSort =
    sort ?? (rows.data ? { key: rows.data.sort, dir: rows.data.dir } : null);

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* table list: a menu on the left (computer) or a drop-down (phone) */}
      <div className="lg:hidden">
        <label
          htmlFor="table-pick"
          className="mb-1 block text-xs font-semibold text-slate-600"
        >
          Tabel
        </label>
        <Select
          id="table-pick"
          value={selected}
          onChange={(e) => setSp(new URLSearchParams({ t: e.target.value }))}
          className="w-full"
        >
          {(tables.data?.tables ?? []).map((t) => (
            <option key={t.name} value={t.name}>
              {t.label} ({t.rows.toLocaleString("nl-BE")})
            </option>
          ))}
        </Select>
      </div>
      <aside className="hidden lg:block">
        <Panel title="Tabellen" bodyClassName="p-1.5">
          {tables.loading && !tables.data ? (
            <Loading label="Laden…" />
          ) : tables.error ? (
            <ErrorNote message={tables.error} onRetry={tables.reload} />
          ) : (
            <nav aria-label="Tabellen">
              <ul className="space-y-0.5">
                {(tables.data?.tables ?? []).map((t) => (
                  <li key={t.name}>
                    <button
                      type="button"
                      onClick={() => setSp(new URLSearchParams({ t: t.name }))}
                      aria-current={selected === t.name ? "true" : undefined}
                      className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] ${selected === t.name ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                      <span className="min-w-0 truncate">{t.label}</span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-slate-400">
                        {t.editable && (
                          <span
                            title="Een paar velden zijn aan te passen"
                            className="h-1.5 w-1.5 rounded-full bg-brand-500"
                          />
                        )}
                        {t.rows.toLocaleString("nl-BE")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="px-2.5 pb-1.5 pt-2 text-[11px] text-slate-400">
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-brand-500 align-middle" />{" "}
                = er zijn velden aan te passen. De rest is alleen lezen.
              </p>
            </nav>
          )}
        </Panel>
      </aside>

      <div className="min-w-0 space-y-3">
        {saved && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800"
          >
            <span>Opgeslagen.</span>
            <Btn
              onClick={async () => {
                try {
                  await cc(`/database/changes/${saved.id}/undo`, {
                    method: "POST",
                  });
                  setSaved(null);
                  setUndoError(null);
                  onChanged();
                } catch (e) {
                  setUndoError(errText(e));
                }
              }}
            >
              Ongedaan maken
            </Btn>
          </div>
        )}
        {undoError && (
          <div role="alert">
            <ErrorNote message={undoError} />
          </div>
        )}
        <Panel
          title={info?.label ?? detail.data?.label ?? selected}
          subtitle={detail.data?.description}
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Zoeken…"
              aria-label="Zoeken in deze tabel"
              className="min-w-[10rem] flex-1 sm:max-w-xs"
            />
            {filterCols.map((c) => (
              <Select
                key={c.key}
                value={filters[c.key] ?? ""}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, [c.key]: e.target.value }))
                }
                aria-label={`Filter op ${c.label}`}
              >
                <option value="">{c.label}: alle</option>
                {c.type === "bool" ? (
                  <>
                    <option value="1">{c.label}: ja</option>
                    <option value="0">{c.label}: nee</option>
                  </>
                ) : (
                  (c.values ?? []).map((v) => (
                    <option key={v} value={v}>
                      {c.label}: {v}
                    </option>
                  ))
                )}
              </Select>
            ))}
            <div className="ml-auto flex flex-wrap gap-2">
              <Btn
                disabled={
                  !detail.data?.exportable || (rows.data?.total ?? 0) === 0
                }
                title={
                  detail.data?.exportProblem ??
                  "Download deze rijen (met je zoekopdracht en filters) als Excel-bestand"
                }
                onClick={() => (window.location.href = exportUrl)}
              >
                Exporteren naar Excel
              </Btn>
              {detail.data?.editable && (
                <Btn variant="primary" onClick={() => setImporting(true)}>
                  Importeren uit Excel
                </Btn>
              )}
            </div>
          </div>
          {detail.data &&
            !detail.data.exportable &&
            detail.data.exportProblem && (
              <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Exporteren naar Excel staat hier uit.{" "}
                {detail.data.exportProblem}
              </p>
            )}

          {rows.loading && !rows.data ? (
            <div className="p-6">
              <Loading label="Gegevens laden…" />
            </div>
          ) : rows.error ? (
            <div className="p-4">
              <ErrorNote message={rows.error} onRetry={rows.reload} />
            </div>
          ) : rows.data && rows.data.rows.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">
              {q || Object.values(filters).some(Boolean)
                ? "Niets gevonden met deze zoekopdracht of filters."
                : "Deze tabel is leeg."}
            </p>
          ) : rows.data ? (
            <>
              {wide ? (
                <Table>
                  <thead>
                    <tr>
                      {shownCols.map((c) => (
                        <Th key={c.key}>
                          <button
                            type="button"
                            onClick={() => headerClick(c.key)}
                            className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800"
                            aria-label={`Sorteer op ${c.label}`}
                          >
                            {c.label}
                            {activeSort?.key === c.key && (
                              <span aria-hidden="true">
                                {activeSort.dir === "asc" ? "↑" : "↓"}
                              </span>
                            )}
                          </button>
                        </Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.data.rows.map((r) => {
                      const id = String(
                        r[rows.data!.columns.find((c) => c.pk)?.key ?? "id"],
                      );
                      return (
                        <Tr key={id} onClick={() => setOpenRow(id)}>
                          {shownCols.map((c, i) => (
                            <Td
                              key={c.key}
                              mono={c.pk}
                              className={`max-w-[18rem] truncate ${i === 0 ? "font-medium" : ""}`}
                            >
                              <span title={String(r[c.key] ?? "")}>
                                {fmtCell(c, r[c.key], 60)}
                              </span>
                            </Td>
                          ))}
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {rows.data.rows.map((r) => {
                    const pkKey =
                      rows.data!.columns.find((c) => c.pk)?.key ?? "id";
                    const id = String(r[pkKey]);
                    const shown = rows.data!.columns.filter((c) => !c.pk);
                    const head = shown[0] ?? rows.data!.columns[0]!;
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setOpenRow(id)}
                          className="block min-h-[56px] w-full px-4 py-2.5 text-left hover:bg-slate-50"
                        >
                          <span className="block break-words text-[13px] font-semibold text-slate-900">
                            {fmtCell(head, r[head.key], 100)}
                          </span>
                          <span className="mt-0.5 block space-y-0.5 text-xs text-slate-500">
                            {shown.slice(1, 5).map((c) => (
                              <span key={c.key} className="block truncate">
                                {c.label}: {fmtCell(c, r[c.key], 60)}
                              </span>
                            ))}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Pager
                page={page}
                pageCount={pageCount}
                total={rows.data.total}
                onPage={setPage}
              />
            </>
          ) : null}
        </Panel>
      </div>

      {openRow && detail.data && (
        <RowDialog
          table={selected}
          tableLabel={detail.data.label}
          id={openRow}
          columns={cols}
          editable={detail.data.editable}
          onClose={() => setOpenRow(null)}
          onSaved={(changeSet) => {
            setSaved({ id: changeSet, table: selected });
            setUndoError(null);
            onChanged();
          }}
        />
      )}
      {importing && detail.data && (
        <ImportDialog
          table={selected}
          tableLabel={detail.data.label}
          columns={cols}
          onClose={() => setImporting(false)}
          onChanged={() => {
            setSaved(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/* ----------------------------------- help ----------------------------------- */

function Explain() {
  return (
    <div className="max-w-3xl space-y-3">
      <Panel title="Wat kun je hier?">
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            <strong>Bekijken:</strong> alle belangrijke tabellen, met zoeken,
            filters, sorteren en bladeren. Wachtwoorden, sessies, de kluis en de
            inhoud van bestanden zijn nergens te zien.
          </li>
          <li>
            <strong>Aanpassen:</strong> bij sommige tabellen (activiteiten,
            categorieën, bedrijven, contactnotities) mag je een paar velden
            wijzigen. Elk veld wordt gecontroleerd (type, lengte, toegestane
            waarden). Een wijziging bewaart de oude waarde en is ongedaan te
            maken.
          </li>
          <li>
            <strong>Excel:</strong> exporteer een tabel (met je zoekopdracht en
            filters), pas cellen aan in de blauwe kolommen en importeer het
            bestand weer. Je krijgt eerst een overzicht van wat er <em>zou</em>{" "}
            veranderen — pas na jouw bevestiging gebeurt er iets.
          </li>
        </ul>
      </Panel>
      <Panel title="Hoe veilig gaat dat?">
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            Alleen de eigenaar heeft hier toegang. Elke actie staat in het
            logboek (zonder de gegevens zelf te kopiëren).
          </li>
          <li>
            Een Excel-import werkt alleen bestaande rijen bij (gevonden via de
            kolom <code>id</code>). Nieuwe rijen worden niet toegevoegd en er
            wordt niets verwijderd.
          </li>
          <li>
            Heeft iemand een rij in VIBIN veranderd nadat jij de Excel maakte,
            dan wordt die rij <strong>niet overschreven</strong>: ze staat als
            conflict in het overzicht.
          </li>
          <li>
            Een rij met één ongeldige waarde wordt helemaal niet gebruikt.
            Hetzelfde bestand kun je niet twee keer importeren.
          </li>
          <li>
            Ongedaan maken zet de oude waarden terug, maar alleen als die
            gegevens sindsdien niet opnieuw zijn aangepast.
          </li>
          <li>
            Voor een grote import kun je vooraf een volledig herstelpunt
            noteren: Cloudflare bewaart de database elke minuut (laatste 7 dagen
            gratis, 30 dagen betaald). Zie{" "}
            <em>Systeeminformatie → Veelgestelde vragen</em>.
          </li>
        </ul>
      </Panel>
      <Panel title="Automatisch bijhouden met OneDrive / Google Sheets?">
        <p className="text-[13px] leading-relaxed text-slate-700">
          Onderzocht, nog niet gebouwd. Handmatig exporteren en importeren is de
          betrouwbare basis, omdat jij steeds eerst ziet wat er verandert. Een
          automatische koppeling kan later: via Microsoft Graph (Excel in
          OneDrive/SharePoint) of de Google Sheets-API, met een periodieke
          controle op wijzigingen en dezelfde controles en conflictmelding als
          hierboven. Daarvoor zijn jouw eigen accounts en toestemming nodig (een
          app-registratie bij Microsoft of een Google Cloud-project); die kan
          Claude niet voor je aanmaken. Een Excel-bestand op je eigen computer
          kan een online server niet zelf volgen. Meer in{" "}
          <em>Systeeminformatie → Integraties</em>.
        </p>
      </Panel>
      <Panel title="Waarom geen SSMS?">
        <p className="text-[13px] leading-relaxed text-slate-700">
          VIBIN gebruikt geen SQL Server maar Cloudflare D1 (SQLite). SQL Server
          Management Studio kan daar niet mee verbinden. Dit scherm en het
          Cloudflare-dashboard zijn de aangewezen manieren. Zie{" "}
          <em>Systeeminformatie → Database</em>.
        </p>
      </Panel>
      <Badge tone="slate">
        Tip: begin met “Exporteren naar Excel” om te zien welke kolommen je kunt
        aanpassen.
      </Badge>
    </div>
  );
}
