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
  welcomeSentAt: number | null;
  welcomeAttempts: number;
  welcomeError: string | null;
  unsubscribedAt: number | null;
  language: string;
  interests: string[];
  wish: string | null;
  answeredAt: number | null;
  createdAt: number;
  /** People: the place in the order of sign-up (1 = first). */
  rank: number | null;
}
/** What people tick on the sign-up page (keys as stored; the words as the owner reads them). */
const INTEREST_LABEL: Record<string, string> = {
  sport: "Sport & actief",
  adventure: "Avontuur & buiten",
  games: "Spelletjes & escape rooms",
  fun: "Plezier & entertainment",
  creative: "Creatieve workshops",
  food: "Eten & drinken beleven",
  culture: "Cultuur & musea",
  nature: "Natuur & dieren",
  wellness: "Ontspannen & wellness",
};
const LANG_NAME: Record<string, string> = { en: "Engels", nl: "Nederlands", fr: "Frans", de: "Duits" };
interface MailInfo {
  enabled: boolean;
  blocker: "off" | "no_provider" | "not_configured" | null;
  sent: number;
  waiting: number;
  failed: number;
  skipped: number;
  unsubscribed: number;
  batch: number;
  preview: { subject: string; text: string };
  previews: Record<string, { subject: string; text: string }>;
}
type MailFilter = "" | "sent" | "waiting" | "failed" | "unsubscribed";
interface Stats {
  users: { total: number; today: number; week: number };
  businesses: { total: number; open: number; week: number };
  perDay: { day: string; users: number; businesses: number }[];
  sources: { source: string; campaign: string; views: number; users: number; businesses: number }[];
  views: { total: number; week: number };
  answers: { total: number; interests: { key: string; count: number }[]; wishes: { text: string; at: number }[]; languages: { lang: string; count: number }[] };
  tableReady: boolean;
}
type Tab = "user" | "business";
const PAGE = 25;
/** The first fifty people (the first invitation wave) fit on one page. */
const WAVE = 50;

const via = (r: Row): string => [r.source, r.campaign].filter(Boolean).join(" · ") || r.referrer || "direct";
/** A share, but only when it can be one: more sign-ups than visits means the visits were not counted (yet), and then "—" is the honest answer. */
const pct = (n: number, of: number): string => (of > 0 && n <= of ? `${((n / of) * 100).toFixed(1).replace(".", ",")}%` : "—");
const nlDate = (sec: number): string => new Date(sec * 1000).toLocaleString("nl-BE", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Day, month, year, hours, minutes and seconds: the exact moment someone signed up (this decides who is first). */
const exactDate = (sec: number): string =>
  new Date(sec * 1000).toLocaleString("nl-BE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** What happened with the welcome mail of one person, as a small label. */
function MailState({ r }: { r: Row }) {
  if (r.unsubscribedAt) return <Badge tone="slate">Afgemeld</Badge>;
  if (r.welcomeSentAt) return <span title={`Verstuurd op ${nlDate(r.welcomeSentAt)}`}><Badge tone="green">Verstuurd</Badge></span>;
  if (r.welcomeAttempts >= 5) return <span title={r.welcomeError ?? "Mislukt"}><Badge tone="red">{r.welcomeError?.startsWith("Skipped") ? "Overgeslagen" : "Mislukt"}</Badge></span>;
  return <span title={r.welcomeError ?? "Gaat vanzelf de deur uit"}><Badge tone="amber">Wacht</Badge></span>;
}

/**
 * The welcome mail: how many were sent, who is still waiting, a test copy for the owner, and "send the waiting ones now".
 * New people get the mail right away; everyone who signed up earlier gets it from the 30-minute cron, or from this button.
 */
function MailPanel({ info, onChange, onNotice }: { info: MailInfo | null; onChange: () => void; onNotice: (n: { tone: "ok" | "err"; text: string }) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [lang, setLang] = useState("en");
  if (!info) return null;
  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    try {
      await job();
    } catch (e) {
      onNotice({ tone: "err", text: errText(e) });
    } finally {
      setBusy(null);
      onChange();
    }
  };
  const waiting = info.waiting + info.failed;
  const why =
    info.blocker === "no_provider"
      ? "E-mail versturen is nog niet ingesteld (de sleutel EMAIL_API_KEY ontbreekt op de site). Zodra dat gedaan is, gaan alle wachtende mails vanzelf de deur uit."
      : info.blocker === "not_configured"
        ? "De site mist een instelling (ENCRYPTION_KEY of APP_URL), daarom kan er geen mail met afmeldlink verstuurd worden."
        : info.blocker === "off"
          ? "De welkomstmail staat uit: er wordt niets verstuurd, ook niet naar wie wacht."
          : null;
  return (
    <Panel
      title="Welkomstmail"
      subtitle="Wie zich aanmeldt krijgt meteen een bedankmail met een afmeldlink. Wie zich al eerder aanmeldde krijgt hem ook, zodra e-mail versturen is ingesteld."
      className="mb-3"
      right={
        <Btn
          variant="ghost"
          disabled={busy !== null}
          onClick={() =>
            run("toggle", async () => {
              await cc("/signups/mail", { method: "PUT", body: { enabled: !info.enabled } });
              onNotice({ tone: "ok", text: info.enabled ? "De welkomstmail staat nu uit." : "De welkomstmail staat nu aan." });
            })
          }
        >
          {info.enabled ? "Zet uit" : "Zet aan"}
        </Btn>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px]" data-mail-counts>
        <Badge tone="green">{fmtNum(info.sent)} verstuurd</Badge>
        <Badge tone="amber">{fmtNum(info.waiting)} wachten</Badge>
        <Badge tone={info.failed > 0 ? "red" : "slate"}>{fmtNum(info.failed)} mislukt</Badge>
        {info.skipped > 0 && <Badge tone="slate">{fmtNum(info.skipped)} overgeslagen (nepadres)</Badge>}
        <Badge tone="slate">{fmtNum(info.unsubscribed)} afgemeld</Badge>
        <span className="text-slate-500">{info.enabled ? "De mail staat aan." : "De mail staat uit."}</span>
      </div>
      {why && (
        <p role="status" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          {why}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn
          disabled={busy !== null}
          onClick={() =>
            run("test", async () => {
              const out = await cc<{ ok: boolean; error?: string; mock?: boolean }>("/signups/mail/test", { method: "POST", body: { lang } });
              onNotice(out.ok ? { tone: "ok", text: out.mock ? "Testmail klaar (op deze testversie wordt er niets echt verstuurd)." : "Testmail verstuurd naar je eigen e-mailadres. Kijk in je inbox (en bij ongewenste mail)." } : { tone: "err", text: out.error ?? "Versturen mislukt." });
            })
          }
        >
          Stuur een testmail naar mezelf
        </Btn>
        <Btn
          variant="primary"
          disabled={busy !== null || waiting === 0 || !!info.blocker}
          onClick={() =>
            run("send", async () => {
              const out = await cc<{ sent: number; failed: number; skipped: number; left: number }>("/signups/mail/send-pending", { method: "POST", body: {} });
              onNotice({ tone: out.failed > 0 ? "err" : "ok", text: `${out.sent} verstuurd${out.failed ? `, ${out.failed} mislukt` : ""}${out.skipped ? `, ${out.skipped} overgeslagen` : ""}. ${out.left > 0 ? `Nog ${out.left} te gaan: klik nog eens, of wacht: ze gaan ook vanzelf.` : "Iedereen is bediend."}` });
            })
          }
        >
          Verstuur wachtende mails nu ({fmtNum(waiting)})
        </Btn>
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer font-semibold text-slate-700">Bekijk de tekst van de mail</summary>
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Taal van de mail">
          {Object.keys(LANG_NAME).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${lang === l ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}>
              {LANG_NAME[l]}
            </button>
          ))}
          <span className="text-xs text-slate-500">Iedereen krijgt de mail in de taal die hij of zij op de pagina gebruikte (standaard Engels). De testmail gaat in de taal die je hier kiest.</span>
        </div>
        <p className="mt-2 text-xs text-slate-500">Onderwerp: {(info.previews?.[lang] ?? info.preview).subject}</p>
        <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs text-slate-700">{(info.previews?.[lang] ?? info.preview).text}</pre>
      </details>
    </Panel>
  );
}

/** What the people on the list said they want: what they like to do with friends, the one activity they want to see, and the language they use. */
function WantsPanel({ answers }: { answers: Stats["answers"] | undefined }) {
  if (!answers) return null;
  const max = Math.max(1, ...answers.interests.map((i) => i.count));
  return (
    <Panel title="Wat willen ze?" subtitle="Twee korte vragen na het aanmelden (ook via de mail). Alleen mensen die nog op de lijst staan tellen mee." className="mb-3" data-wants>
      {answers.total === 0 ? (
        <p className="text-[13px] text-slate-500">Nog niemand heeft de vragen beantwoord. Ze verschijnen na het aanmelden en staan in de welkomstmail.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Wat ze graag met vrienden doen · {fmtNum(answers.total)} antwoorden</p>
            <ul className="space-y-1.5">
              {answers.interests.map((i) => (
                <li key={i.key} className="text-[13px]">
                  <div className="flex justify-between gap-2">
                    <span>{INTEREST_LABEL[i.key] ?? i.key}</span>
                    <span className="tabular-nums text-slate-500">{fmtNum(i.count)}</span>
                  </div>
                  <div className="mt-0.5 h-1.5 rounded-full bg-slate-100">
                    <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.round((i.count / max) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Deze activiteit willen ze zeker zien</p>
            {answers.wishes.length === 0 ? (
              <p className="text-[13px] text-slate-500">Nog geen wensen.</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-auto text-[13px]" aria-label="Gewenste activiteiten">
                {answers.wishes.map((w, i) => (
                  <li key={i} className="break-words rounded bg-slate-50 px-2 py-1">
                    {w.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {answers.languages.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Taal van de pagina: {answers.languages.map((l) => `${LANG_NAME[l.lang] ?? l.lang} ${l.count}`).join(" · ")}
        </p>
      )}
    </Panel>
  );
}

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

  const [mailFilter, setMailFilter] = useState<MailFilter>("");
  /** People: "old" = the first to sign up first, with their place in the line. "Eerste 50" is that, 50 to a page. */
  const [order, setOrder] = useState<"new" | "old">("new");
  const [pageSize, setPageSize] = useState(PAGE);
  const stats = useResource<Stats>(() => cc<Stats>("/signups/stats"), "signups-stats");
  const mail = useResource<MailInfo>(() => cc<MailInfo>("/signups/mail"), "signups-mail");
  const list = useResource<{ rows: Row[]; total: number }>(() => {
    const p = new URLSearchParams({ kind: tab, limit: String(pageSize), offset: String((page - 1) * pageSize) });
    if (tab === "user" && order === "old") p.set("order", "old");
    if (q) p.set("q", q);
    if (tab === "business" && status) p.set("status", status);
    if (tab === "user" && mailFilter) p.set("mail", mailFilter);
    return cc<{ rows: Row[]; total: number }>(`/signups?${p.toString()}`);
  }, `signups:${tab}:${q}:${status}:${page}:${mailFilter}:${order}:${pageSize}`);

  const s = stats.data;
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const days = lastThirtyDays(s?.perDay ?? []);
  const users30 = days.reduce((n, d) => n + d.users, 0);
  const refresh = () => {
    stats.reload();
    list.reload();
    mail.reload();
  };
  const choose = (t: Tab) => {
    setTab(t);
    setPage(1);
    setText("");
    setStatus("");
    setMailFilter("");
    setOrder("new");
    setPageSize(PAGE);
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
        {tab === "user" && (
          <div className="flex gap-1.5" role="group" aria-label="Volgorde">
            {(
              [
                ["new", "Nieuwste eerst"],
                ["old", "Oudste eerst"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={order === id && pageSize === PAGE}
                onClick={() => {
                  setOrder(id);
                  setPageSize(PAGE);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${order === id && pageSize === PAGE ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={order === "old" && pageSize === WAVE}
              title="De eerste 50 mensen die zich aanmeldden, op volgorde, met hun nummer en het exacte moment"
              onClick={() => {
                setOrder("old");
                setPageSize(WAVE);
                setMailFilter("");
                setText("");
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${order === "old" && pageSize === WAVE ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
            >
              Eerste 50
            </button>
          </div>
        )}
        {tab === "user" && (
          <div className="flex gap-1.5" role="group" aria-label="Filter op welkomstmail">
            {(
              [
                ["", "Alle"],
                ["sent", "Verstuurd"],
                ["waiting", "Wacht"],
                ["failed", "Mislukt"],
                ["unsubscribed", "Afgemeld"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id || "all"}
                type="button"
                aria-pressed={mailFilter === id}
                onClick={() => {
                  setMailFilter(id);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${mailFilter === id ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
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
            {q || status || mailFilter ? "Niets gevonden met deze filters." : tab === "user" ? "Nog niemand op de wachtlijst. Zodra iemand zich aanmeldt op de beginpagina, zie je dat hier." : "Nog geen bedrijven die contact zochten."}
          </p>
        ) : tab === "user" ? (
          <Table>
            <thead>
              <tr>
                <Th className="text-right">Nr.</Th>
                <Th>E-mailadres</Th>
                <Th>Aangemeld (datum en tijd)</Th>
                <Th>Welkomstmail</Th>
                <Th>Taal</Th>
                <Th>Antwoorden</Th>
                <Th>Via</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="text-right tabular-nums text-slate-500">
                    <span data-rank>{r.rank ?? "—"}</span>
                  </Td>
                  <Td className="break-all">{r.email}</Td>
                  <Td className="whitespace-nowrap tabular-nums text-slate-500">{exactDate(r.createdAt)}</Td>
                  <Td>
                    <MailState r={r} />
                  </Td>
                  <Td className="uppercase text-slate-500">{r.language}</Td>
                  <Td className="max-w-[16rem] text-slate-600">
                    {r.answeredAt ? (
                      <span className="block truncate text-xs" title={r.wish ?? undefined}>
                        {r.interests.map((k) => INTEREST_LABEL[k] ?? k).join(", ") || "—"}
                        {r.wish ? ` · “${r.wish}”` : ""}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">nog niet</span>
                    )}
                  </Td>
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
        {total > pageSize && <Pager page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} total={total} onPage={setPage} />}
      </Panel>

      <h2 className="mb-2 mt-6 text-[13px] font-semibold uppercase tracking-wide text-slate-500">Meer: de welkomstmail en de cijfers</h2>

      <WantsPanel answers={s?.answers} />
      <MailPanel info={mail.data ?? null} onChange={refresh} onNotice={setNotice} />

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
