import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdminApiError, cc } from "../api";
import { useDebounced, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, MiniBars, PageTitle, Pager, Panel, StatTile, Table, Td, Th, Tr, fmtNum } from "../ui";

interface Row {
  id: string;
  kind: "user" | "business";
  email: string;
  name: string | null;
  company: string | null;
  website: string | null;
  message: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  referrer: string | null;
  status: "new" | "handled";
  handledAt: number | null;
  createdAt: number;
}
interface Stats {
  users: { total: number; today: number; week: number };
  businesses: { total: number; open: number; week: number };
  perDay: { day: string; users: number; businesses: number }[];
  sources: { source: string; campaign: string; views: number; users: number; businesses: number }[];
  views: { total: number; week: number };
  tableReady: boolean;
}
type Tab = "user" | "business";
const PAGE = 25;

const via = (r: Row): string => [r.source, r.campaign].filter(Boolean).join(" · ") || r.referrer || "direct";
/** A share, but only when it can be one: more sign-ups than visits means the visits were not counted (yet), and then "—" is the honest answer. */
const pct = (n: number, of: number): string => (of > 0 && n <= of ? `${((n / of) * 100).toFixed(1).replace(".", ",")}%` : "—");
const nlDate = (sec: number): string => new Date(sec * 1000).toLocaleString("nl-BE", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The last 30 days, one number per day (a day without sign-ups counts as 0, so the chart shows the real timeline). */
function lastThirtyDays(perDay: { day: string; users: number }[]): { day: string; users: number }[] {
  const byDay = new Map(perDay.map((d) => [d.day, d.users]));
  const out: { day: string; users: number }[] = [];
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10);
    out.push({ day, users: byDay.get(day) ?? 0 });
  }
  return out;
}

/** Aanmeldingen: the people who put themselves on the list on the public landing page, and the companies that wrote in. */
export function Signups() {
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>("user");
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [status, setStatus] = useState<"" | "new" | "handled">("");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [forcing, setForcing] = useState<Row | null>(null);
  const [purging, setPurging] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const stats = useResource<Stats>(() => cc<Stats>("/signups/stats"), "signups-stats");
  const list = useResource<{ rows: Row[]; total: number }>(() => {
    const p = new URLSearchParams({ kind: tab, limit: String(PAGE), offset: String((page - 1) * PAGE) });
    if (q) p.set("q", q);
    if (tab === "business" && status) p.set("status", status);
    return cc<{ rows: Row[]; total: number }>(`/signups?${p.toString()}`);
  }, `signups:${tab}:${q}:${status}:${page}`);

  const s = stats.data;
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const days = lastThirtyDays(s?.perDay ?? []);
  const users30 = days.reduce((n, d) => n + d.users, 0);
  const refresh = () => {
    stats.reload();
    list.reload();
  };
  const choose = (t: Tab) => {
    setTab(t);
    setPage(1);
    setText("");
    setStatus("");
  };

  const mark = async (r: Row, next: "new" | "handled") => {
    setBusyId(r.id);
    try {
      await cc(`/signups/${r.id}`, { method: "PATCH", body: { status: next } });
      refresh();
    } catch (e) {
      setNotice({ tone: "err", text: errText(e) });
    } finally {
      setBusyId(null);
    }
  };

  /** A company that wrote in becomes a company in "Bedrijven & Partners" (status: prospect), with its contact person, and the request is marked as dealt with. */
  const toCompany = async (r: Row, force = false) => {
    setBusyId(r.id);
    try {
      const notes = [r.message, `Aangemeld via de beginpagina op ${nlDate(r.createdAt)} (${via(r)}).`].filter(Boolean).join("\n\n").slice(0, 4000);
      const { company } = await cc<{ company: { id: string } }>("/partners/companies", {
        method: "POST",
        body: { name: r.company ?? r.email, email: r.email, website: r.website, notes, status: "prospect", force },
      });
      try {
        await cc(`/partners/companies/${company.id}/contacts`, { method: "POST", body: { name: r.name ?? r.company ?? r.email, email: r.email, isPrimary: true } });
      } catch {
        /* the company exists; the contact person can be added by hand */
      }
      await cc(`/signups/${r.id}`, { method: "PATCH", body: { status: "handled" } });
      nav(`/admin/partners/${company.id}`);
    } catch (e) {
      if (e instanceof AdminApiError && e.status === 409 && (e.details as { canForce?: boolean } | undefined)?.canForce) setForcing(r);
      else setNotice({ tone: "err", text: errText(e) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageTitle
        title="Aanmeldingen"
        right={
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => (window.location.href = "/api/admin/cc/signups/export?kind=user")}>Wachtlijst downloaden (CSV)</Btn>
            <Btn onClick={() => (window.location.href = "/api/admin/cc/signups/export?kind=business")}>Bedrijven downloaden (CSV)</Btn>
          </div>
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">
        Wie zich heeft aangemeld op de beginpagina: mensen die op de hoogte willen blijven van VIBIN, en bedrijven die contact zoeken. Alleen jij ziet dit. Een CSV-bestand opent in Excel.
      </p>

      {notice && (
        <div role="status" className={`mb-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-[13px] ${notice.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          <span className="min-w-0 break-words">{notice.text}</span>
          <button type="button" aria-label="Sluiten" className="shrink-0 font-semibold" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {stats.error && <ErrorNote message={stats.error} />}
      {s && !s.tableReady && (
        <div role="status" className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          De tabel voor aanmeldingen bestaat nog niet in de database. Dubbelklik <strong>deploy.bat</strong>: die voert de database-update uit en zet daarna de nieuwe versie online.
        </div>
      )}

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Op de wachtlijst" value={fmtNum(s?.users.total)} hint={s ? `+${s.users.today} vandaag · +${s.users.week} deze week` : undefined} />
        <StatTile label="Bedrijven" value={fmtNum(s?.businesses.total)} hint={s ? `${s.businesses.open} nieuw, nog te bekijken` : undefined} />
        <StatTile label="Bezoeken beginpagina" value={fmtNum(s?.views.total)} hint={s ? `${fmtNum(s.views.week)} in de laatste 7 dagen` : "laatste 30 dagen"} />
        <StatTile label="Aanmeldingen per bezoek" value={s ? pct(users30, s.views.total) : "—"} hint="wachtlijst, laatste 30 dagen" />
      </div>

      <div className="mb-3 grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <Panel title="Laatste 30 dagen" subtitle="Nieuwe mensen op de wachtlijst per dag">
          {stats.loading && !s ? (
            <Loading />
          ) : (
            <>
              <MiniBars data={days.map((d) => d.users)} height={64} color="#3155ff" />
              <p className="mt-2 flex justify-between text-[11px] text-slate-400">
                <span>{days[0]!.day}</span>
                <span>
                  {fmtNum(days.reduce((n, d) => n + d.users, 0))} in totaal · vandaag {fmtNum(days[days.length - 1]!.users)}
                </span>
              </p>
            </>
          )}
        </Panel>
        <LinkMaker />
      </div>

      <Panel
        title="Waar komen ze vandaan?"
        subtitle="Per advertentie of link, laatste 30 dagen. Bezoeken tellen alleen mensen, geen robots of linkvoorbeelden, en slaan geen persoon of cookie op."
        className="mb-3"
        bodyClassName="p-0"
      >
        {s && s.sources.length === 0 ? (
          <p className="p-4 text-[13px] text-slate-500">
            Nog geen gegevens. Gebruik hierboven de linkmaker voor je advertenties: dan zie je hier welke advertentie hoeveel bezoekers en aanmeldingen oplevert.
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Bron</Th>
                <Th>Campagne</Th>
                <Th className="text-right">Bezoeken</Th>
                <Th className="text-right">Wachtlijst</Th>
                <Th className="text-right">Bedrijven</Th>
                <Th className="text-right">Per bezoek</Th>
              </tr>
            </thead>
            <tbody>
              {(s?.sources ?? []).map((r, i) => (
                <Tr key={`${r.source}|${r.campaign}|${i}`}>
                  <Td>{r.source || <span className="text-slate-400">direct / onbekend</span>}</Td>
                  <Td>{r.campaign || <span className="text-slate-400">—</span>}</Td>
                  <Td className="text-right tabular-nums">{fmtNum(r.views)}</Td>
                  <Td className="text-right tabular-nums">{fmtNum(r.users)}</Td>
                  <Td className="text-right tabular-nums">{fmtNum(r.businesses)}</Td>
                  <Td className="text-right tabular-nums">{r.views > 0 ? pct(r.users + r.businesses, r.views) : "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      <div className="mb-2 flex flex-wrap items-center gap-2" role="tablist" aria-label="Soort aanmelding">
        {(
          [
            ["user", "Wachtlijst", s?.users.total],
            ["business", "Bedrijven", s?.businesses.total],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => choose(id)}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold ring-1 ring-inset transition-colors ${tab === id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}
          >
            {label}
            {n != null && <span className="ml-1.5 tabular-nums opacity-70">{fmtNum(n)}</span>}
          </button>
        ))}
        <Input
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPage(1);
          }}
          placeholder={tab === "user" ? "Zoek op e-mailadres of campagne…" : "Zoek op bedrijf, naam of e-mailadres…"}
          aria-label="Zoeken"
          className="min-w-0 flex-1 sm:max-w-sm"
        />
        <Btn variant="ghost" className="ml-auto" disabled={total === 0} onClick={() => setPurging(true)}>
          Alles wissen…
        </Btn>
        {tab === "business" && (
          <div className="flex gap-1.5" role="group" aria-label="Filter op status">
            {(
              [
                ["", "Alle"],
                ["new", "Nieuw"],
                ["handled", "Afgehandeld"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id || "all"}
                type="button"
                aria-pressed={status === id}
                onClick={() => {
                  setStatus(id);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${status === id ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {list.error && <ErrorNote message={list.error} />}
      <Panel bodyClassName="p-0">
        {list.loading && !list.data ? (
          <Loading />
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-slate-500">
            {q || status ? "Niets gevonden met deze filters." : tab === "user" ? "Nog niemand op de wachtlijst. Zodra iemand zich aanmeldt op de beginpagina, zie je dat hier." : "Nog geen bedrijven die contact zochten."}
          </p>
        ) : tab === "user" ? (
          <Table>
            <thead>
              <tr>
                <Th>E-mailadres</Th>
                <Th>Aangemeld</Th>
                <Th>Via</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="break-all">{r.email}</Td>
                  <Td className="whitespace-nowrap text-slate-500">{nlDate(r.createdAt)}</Td>
                  <Td className="text-slate-500">{via(r)}</Td>
                  <Td className="text-right">
                    <Btn variant="ghost" aria-label={`Verwijder ${r.email} van de lijst`} onClick={() => setRemoving(r)}>
                      Verwijderen
                    </Btn>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100" aria-label="Aanvragen van bedrijven">
            {rows.map((r) => (
              <li key={r.id} className="p-4" data-signup={r.company ?? r.email}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-[15px] font-semibold text-slate-900">{r.company}</p>
                    <p className="mt-0.5 break-all text-xs text-slate-500">
                      {r.name ? `${r.name} · ` : ""}
                      <a className="text-brand-600 underline underline-offset-2" href={`mailto:${r.email}`}>
                        {r.email}
                      </a>
                      {r.website && (
                        <>
                          {" · "}
                          <a className="text-brand-600 underline underline-offset-2" href={r.website} target="_blank" rel="noopener noreferrer nofollow">
                            {r.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={r.status === "new" ? "amber" : "green"}>{r.status === "new" ? "Nieuw" : "Afgehandeld"}</Badge>
                    <span className="text-xs text-slate-500">{nlDate(r.createdAt)}</span>
                  </div>
                </div>
                {r.message && <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700">{r.message}</p>}
                <p className="mt-2 text-xs text-slate-400">Via: {via(r)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn variant="primary" loading={busyId === r.id} onClick={() => void toCompany(r)}>
                    Zet in Bedrijven &amp; Partners
                  </Btn>
                  {r.status === "new" ? (
                    <Btn disabled={busyId === r.id} onClick={() => void mark(r, "handled")}>
                      Markeer als afgehandeld
                    </Btn>
                  ) : (
                    <Btn disabled={busyId === r.id} onClick={() => void mark(r, "new")}>
                      Zet terug op nieuw
                    </Btn>
                  )}
                  <Btn variant="ghost" onClick={() => setRemoving(r)}>
                    Verwijderen
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
        )}
        {total > PAGE && <Pager page={page} pageCount={Math.max(1, Math.ceil(total / PAGE))} total={total} onPage={setPage} />}
      </Panel>

      {removing && (
        <ConfirmDialog
          title={removing.kind === "user" ? "Van de wachtlijst halen?" : "Aanvraag verwijderen?"}
          confirmLabel="Verwijderen"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await cc(`/signups/${removing.id}`, { method: "DELETE" });
            setRemoving(null);
            setNotice({ tone: "ok", text: "Verwijderd." });
            refresh();
          }}
        >
          <p>
            <strong className="break-all">{removing.kind === "user" ? removing.email : removing.company}</strong> wordt definitief verwijderd. Dat kan niet ongedaan gemaakt worden. Gebruik dit ook als iemand vraagt om zijn of haar gegevens te wissen.
          </p>
        </ConfirmDialog>
      )}
      {purging && (
        <PurgeDialog
          kind={tab}
          count={total}
          onClose={() => setPurging(false)}
          onDone={(n) => {
            setPurging(false);
            setNotice({ tone: "ok", text: `${n} ${n === 1 ? "aanmelding" : "aanmeldingen"} gewist.` });
            setPage(1);
            refresh();
          }}
        />
      )}
      {forcing && (
        <ConfirmDialog
          title="Dit bedrijf bestaat misschien al"
          confirmLabel="Toch toevoegen"
          onClose={() => setForcing(null)}
          onConfirm={async () => {
            const r = forcing;
            setForcing(null);
            await toCompany(r, true);
          }}
        >
          <p>Er staat al een bedrijf met dezelfde website in Bedrijven &amp; Partners. Is dit een ander bedrijf, voeg het dan toch toe.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

const SOURCES = ["instagram", "facebook", "tiktok", "google", "snapchat", "linkedin", "youtube", "nieuwsbrief", "anders"] as const;
const slug = (t: string): string =>
  t
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Builds the link for an advertisement, with the tags the landing page reads (utm_source, utm_medium, utm_campaign). */
function LinkMaker() {
  const [source, setSource] = useState<string>("instagram");
  const [campaign, setCampaign] = useState("lancering");
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/?utm_source=${encodeURIComponent(slug(source) || "anders")}&utm_medium=advertentie&utm_campaign=${encodeURIComponent(slug(campaign) || "campagne")}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link stays selectable below */
    }
  };
  return (
    <Panel title="Link voor je advertentie" subtitle="Plak deze link in je advertentie. Zo zie je hieronder welke advertentie bezoekers en aanmeldingen oplevert.">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Waar staat de advertentie?
          <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-900">
            {SOURCES.map((x) => (
              <option key={x} value={x}>
                {x.charAt(0).toUpperCase() + x.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-slate-600">
          Naam van de campagne
          <Input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={60} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input readOnly value={url} aria-label="De link voor je advertentie" onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700" />
        <Btn variant="primary" onClick={() => void copy()}>
          {copied ? "Gekopieerd!" : "Kopieer link"}
        </Btn>
      </div>
    </Panel>
  );
}

/** Wiping a whole list is final: the owner has to type the word. */
function PurgeDialog({ kind, count, onClose, onDone }: { kind: Tab; count: number; onClose: () => void; onDone: (deleted: number) => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await cc<{ deleted: number }>("/signups/purge", { method: "POST", body: { kind, confirm: "WISSEN" } });
      onDone(r.deleted);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={kind === "user" ? "Hele wachtlijst wissen?" : "Alle aanvragen van bedrijven wissen?"}
      onClose={onClose}
      footer={
        <>
          <Btn type="button" onClick={onClose}>
            Annuleren
          </Btn>
          <Btn type="button" variant="danger" loading={busy} disabled={typed.trim().toUpperCase() !== "WISSEN"} onClick={() => void go()}>
            Alles wissen
          </Btn>
        </>
      }
    >
      <div className="space-y-3 text-[13px] leading-relaxed text-slate-700">
        <p>
          Dit wist <strong>{count}</strong> {kind === "user" ? "e-mailadressen van de wachtlijst" : "aanvragen van bedrijven"} definitief. Dat kan niet ongedaan gemaakt worden. Download eerst het CSV-bestand als je de lijst nog nodig hebt (bv. om de lancering te mailen).
        </p>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Typ WISSEN om te bevestigen
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </label>
        {error && <ErrorNote message={error} />}
      </div>
    </Dialog>
  );
}
