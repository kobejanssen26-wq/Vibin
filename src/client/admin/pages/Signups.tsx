import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdminApiError, cc } from "../api";
import { useDebounced, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, MiniBars, PageTitle, Pager, Panel, StatTile, Table, Td, Th, Tr, fmtNum } from "../ui";

import { t, adminLocale } from "../i18n";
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
  sport: t("Sport & active"),
  adventure: t("Adventure & outdoors"),
  games: t("Games & escape rooms"),
  fun: t("Fun & entertainment"),
  creative: t("Creative workshops"),
  food: t("Food & drink experiences"),
  culture: t("Culture & museums"),
  nature: t("Nature & animals"),
  wellness: t("Relax & wellness"),
};
const LANG_NAME: Record<string, string> = { en: t("English"), nl: t("Dutch"), fr: t("French"), de: t("German") };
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
const nlDate = (sec: number): string => new Date(sec * 1000).toLocaleString(adminLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Day, month, year, hours, minutes and seconds: the exact moment someone signed up (this decides who is first). */
const exactDate = (sec: number): string =>
  new Date(sec * 1000).toLocaleString(adminLocale(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** What happened with the welcome mail of one person, as a small label. */
function MailState({ r }: { r: Row }) {
  if (r.unsubscribedAt) return <Badge tone="slate">{t("Unsubscribed")}</Badge>;
  if (r.welcomeSentAt) return <span title={t("Sent on {welcomeSentAt}", { welcomeSentAt: nlDate(r.welcomeSentAt) })}><Badge tone="green">{t("Sent")}</Badge></span>;
  if (r.welcomeAttempts >= 5) return <span title={r.welcomeError ?? t("Failed")}><Badge tone="red">{r.welcomeError?.startsWith("Skipped") ? t("Skipped") : t("Failed")}</Badge></span>;
  return <span title={r.welcomeError ?? t("Goes out by itself")}><Badge tone="amber">{t("Waiting")}</Badge></span>;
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
      ? t("Sending e-mail has not been set up yet (the key EMAIL_API_KEY is missing on the site). As soon as that is done, all waiting mails go out by themselves.")
      : info.blocker === "not_configured"
        ? t("The site is missing a setting (ENCRYPTION_KEY or APP_URL), so no mail with an unsubscribe link can be sent.")
        : info.blocker === "off"
          ? t("The welcome mail is off: nothing is sent, not even to those who are waiting.")
          : null;
  return (
    <Panel
      title={t("Welcome mail")}
      subtitle={t("Whoever signs up gets a thank-you mail with an unsubscribe link straight away. Whoever signed up earlier gets it too, as soon as sending e-mail is set up.")}
      className="mb-3"
      right={
        <Btn
          variant="ghost"
          disabled={busy !== null}
          onClick={() =>
            run("toggle", async () => {
              await cc("/signups/mail", { method: "PUT", body: { enabled: !info.enabled } });
              onNotice({ tone: "ok", text: info.enabled ? t("The welcome mail is now off.") : t("The welcome mail is now on.") });
            })
          }
        >
          {info.enabled ? t("Turn off") : t("Turn on")}
        </Btn>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px]" data-mail-counts>
        <Badge tone="green">{fmtNum(info.sent)} {t("sent")}</Badge>
        <Badge tone="amber">{fmtNum(info.waiting)} {t("waiting")}</Badge>
        <Badge tone={info.failed > 0 ? "red" : "slate"}>{fmtNum(info.failed)} {t("failed")}</Badge>
        {info.skipped > 0 && <Badge tone="slate">{fmtNum(info.skipped)} {t("skipped (fake address)")}</Badge>}
        <Badge tone="slate">{fmtNum(info.unsubscribed)} {t("unsubscribed")}</Badge>
        <span className="text-slate-500">{info.enabled ? t("The mail is on.") : t("The mail is off.")}</span>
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
              onNotice(out.ok ? { tone: "ok", text: out.mock ? t("Test mail ready (on this test version nothing is really sent).") : t("Test mail sent to your own e-mail address. Check your inbox (and your spam).") } : { tone: "err", text: out.error ?? t("Sending failed.") });
            })
          }
        >
          {t("Send a test mail to myself")}
        </Btn>
        <Btn
          variant="primary"
          disabled={busy !== null || waiting === 0 || !!info.blocker}
          onClick={() =>
            run("send", async () => {
              const out = await cc<{ sent: number; failed: number; skipped: number; left: number }>("/signups/mail/send-pending", { method: "POST", body: {} });
              onNotice({ tone: out.failed > 0 ? "err" : "ok", text: `${t("{sent} sent", { sent: out.sent })}${out.failed ? t(", {failed} failed", { failed: out.failed }) : ""}${out.skipped ? t(", {skipped} skipped", { skipped: out.skipped }) : ""}. ${out.left > 0 ? t("{left} to go: click again, or wait: they also go out by themselves.", { left: out.left }) : t("Everyone has been served.")}` });
            })
          }
        >
          {t("Send waiting mails now (")}{fmtNum(waiting)})
        </Btn>
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer font-semibold text-slate-700">{t("View the text of the mail")}</summary>
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Language of the mail")}>
          {Object.keys(LANG_NAME).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${lang === l ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}>
              {LANG_NAME[l]}
            </button>
          ))}
          <span className="text-xs text-slate-500">{t("Everyone gets the mail in the language they used on the page (English by default). The test mail goes in the language you choose here.")}</span>
        </div>
        <p className="mt-2 text-xs text-slate-500">{t("Subject:")} {(info.previews?.[lang] ?? info.preview).subject}</p>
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
    <Panel title={t("What do they want?")} subtitle={t("Two short questions after signing up (also through the mail). Only people who are still on the list count.")} className="mb-3" data-wants>
      {answers.total === 0 ? (
        <p className="text-[13px] text-slate-500">{t("Nobody has answered the questions yet. They appear after signing up and are in the welcome mail.")}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("What they like to do with friends ·")} {fmtNum(answers.total)} {t("answers")}</p>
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
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("They definitely want to see this activity")}</p>
            {answers.wishes.length === 0 ? (
              <p className="text-[13px] text-slate-500">{t("No wishes yet.")}</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-auto text-[13px]" aria-label={t("Wished activities")}>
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
          {t("Language of the page:")} {answers.languages.map((l) => `${LANG_NAME[l.lang] ?? l.lang} ${l.count}`).join(" · ")}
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
      const notes = [r.message, t("Signed up through the landing page on {createdAt} ({r}).", { createdAt: nlDate(r.createdAt), r: via(r) })].filter(Boolean).join("\n\n").slice(0, 4000);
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
        title={t("Sign-ups")}
        right={
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => (window.location.href = "/api/admin/cc/signups/export?kind=user")}>{t("Download waiting list (CSV)")}</Btn>
            <Btn onClick={() => (window.location.href = "/api/admin/cc/signups/export?kind=business")}>{t("Download companies (CSV)")}</Btn>
          </div>
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">
        {t("Who signed up on the landing page: people who want to stay updated about VIBIN, and companies looking for contact. Only you see this. A CSV file opens in Excel.")}
      </p>

      {notice && (
        <div role="status" className={`mb-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-[13px] ${notice.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          <span className="min-w-0 break-words">{notice.text}</span>
          <button type="button" aria-label={t("Close")} className="shrink-0 font-semibold" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {stats.error && <ErrorNote message={stats.error} />}
      {s && !s.tableReady && (
        <div role="status" className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          {t("The table for sign-ups does not exist in the database yet. Double-click")} <strong>deploy.bat</strong>{t(": it runs the database update and then puts the new version online.")}
        </div>
      )}

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t("On the waiting list")} value={fmtNum(s?.users.total)} hint={s ? t("+{today} today · +{week} this week", { today: s.users.today, week: s.users.week }) : undefined} />
        <StatTile label={t("Companies")} value={fmtNum(s?.businesses.total)} hint={s ? t("{open} new, still to review", { open: s.businesses.open }) : undefined} />
        <StatTile label={t("Landing page visits")} value={fmtNum(s?.views.total)} hint={s ? t("{week} in the last 7 days", { week: fmtNum(s.views.week) }) : t("last 30 days")} />
        <StatTile label={t("Sign-ups per visit")} value={s ? pct(users30, s.views.total) : "—"} hint={t("waiting list, last 30 days")} />
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-2" role="tablist" aria-label={t("Type of sign-up")}>
        {(
          [
            ["user", t("Waiting list"), s?.users.total],
            ["business", t("Companies"), s?.businesses.total],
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
          placeholder={tab === "user" ? t("Search by e-mail address or campaign…") : t("Search by company, name or e-mail address…")}
          aria-label={t("Search")}
          className="min-w-0 flex-1 sm:max-w-sm"
        />
        <Btn variant="ghost" className="ml-auto" disabled={total === 0} onClick={() => setPurging(true)}>
          {t("Erase all…")}
        </Btn>
        {tab === "user" && (
          <div className="flex gap-1.5" role="group" aria-label={t("Order")}>
            {(
              [
                ["new", t("Newest first")],
                ["old", t("Oldest first")],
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
              title={t("The first 50 people who signed up, in order, with their number and the exact moment")}
              onClick={() => {
                setOrder("old");
                setPageSize(WAVE);
                setMailFilter("");
                setText("");
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${order === "old" && pageSize === WAVE ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
            >
              {t("First 50")}
            </button>
          </div>
        )}
        {tab === "user" && (
          <div className="flex gap-1.5" role="group" aria-label={t("Filter by welcome mail")}>
            {(
              [
                ["", t("All")],
                ["sent", t("Sent")],
                ["waiting", t("Waiting")],
                ["failed", t("Failed")],
                ["unsubscribed", t("Unsubscribed")],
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
          <div className="flex gap-1.5" role="group" aria-label={t("Filter by status")}>
            {(
              [
                ["", t("All")],
                ["new", t("New")],
                ["handled", t("Handled")],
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
            {q || status || mailFilter ? t("Nothing found with these filters.") : tab === "user" ? t("Nobody on the waiting list yet. As soon as somebody signs up on the landing page, you see it here.") : t("No companies that got in touch yet.")}
          </p>
        ) : tab === "user" ? (
          <Table>
            <thead>
              <tr>
                <Th className="text-right">{t("No.")}</Th>
                <Th>E-mailadres</Th>
                <Th>{t("Signed up (date and time)")}</Th>
                <Th>{t("Welcome mail")}</Th>
                <Th>{t("Language")}</Th>
                <Th>{t("Answers")}</Th>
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
                      <span className="text-xs text-slate-400">{t("not yet")}</span>
                    )}
                  </Td>
                  <Td className="text-slate-500">{via(r)}</Td>
                  <Td className="text-right">
                    <Btn variant="ghost" aria-label={t("Remove {email} from the list", { email: r.email })} onClick={() => setRemoving(r)}>
                      {t("Delete")}
                    </Btn>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100" aria-label={t("Company requests")}>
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
                    <Badge tone={r.status === "new" ? "amber" : "green"}>{r.status === "new" ? t("New") : t("Handled")}</Badge>
                    <span className="text-xs text-slate-500">{nlDate(r.createdAt)}</span>
                  </div>
                </div>
                {r.message && <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700">{r.message}</p>}
                <p className="mt-2 text-xs text-slate-400">Via: {via(r)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn variant="primary" loading={busyId === r.id} onClick={() => void toCompany(r)}>
                    {t("Put in Companies & Partners")}
                  </Btn>
                  {r.status === "new" ? (
                    <Btn disabled={busyId === r.id} onClick={() => void mark(r, "handled")}>
                      {t("Mark as handled")}
                    </Btn>
                  ) : (
                    <Btn disabled={busyId === r.id} onClick={() => void mark(r, "new")}>
                      {t("Set back to new")}
                    </Btn>
                  )}
                  <Btn variant="ghost" onClick={() => setRemoving(r)}>
                    {t("Delete")}
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
        )}
        {total > pageSize && <Pager page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} total={total} onPage={setPage} />}
      </Panel>

      <h2 className="mb-2 mt-6 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{t("More: the welcome mail and the numbers")}</h2>

      <WantsPanel answers={s?.answers} />
      <MailPanel info={mail.data ?? null} onChange={refresh} onNotice={setNotice} />

      <div className="mb-3 grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <Panel title={t("Last 30 days")} subtitle={t("New people on the waiting list per day")}>
          {stats.loading && !s ? (
            <Loading />
          ) : (
            <>
              <MiniBars data={days.map((d) => d.users)} height={64} color="#3155ff" />
              <p className="mt-2 flex justify-between text-[11px] text-slate-400">
                <span>{days[0]!.day}</span>
                <span>
                  {fmtNum(days.reduce((n, d) => n + d.users, 0))} {t("in total · today")} {fmtNum(days[days.length - 1]!.users)}
                </span>
              </p>
            </>
          )}
        </Panel>
        <LinkMaker />
      </div>

      <Panel
        title={t("Where do they come from?")}
        subtitle={t("Per ad or link, last 30 days. Visits only count people, no robots or link previews, and store no person or cookie.")}
        className="mb-3"
        bodyClassName="p-0"
      >
        {s && s.sources.length === 0 ? (
          <p className="p-4 text-[13px] text-slate-500">
            {t("No data yet. Use the link maker above for your ads: then you see here which ad brings how many visitors and sign-ups.")}
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("Source")}</Th>
                <Th>{t("Campaign")}</Th>
                <Th className="text-right">{t("Visits")}</Th>
                <Th className="text-right">{t("Waiting list")}</Th>
                <Th className="text-right">{t("Companies")}</Th>
                <Th className="text-right">{t("Per visit")}</Th>
              </tr>
            </thead>
            <tbody>
              {(s?.sources ?? []).map((r, i) => (
                <Tr key={`${r.source}|${r.campaign}|${i}`}>
                  <Td>{r.source || <span className="text-slate-400">{t("direct / unknown")}</span>}</Td>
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
          title={removing.kind === "user" ? t("Remove from the waiting list?") : t("Delete request?")}
          confirmLabel={t("Delete")}
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await cc(`/signups/${removing.id}`, { method: "DELETE" });
            setRemoving(null);
            setNotice({ tone: "ok", text: t("Deleted.") });
            refresh();
          }}
        >
          <p>
            <strong className="break-all">{removing.kind === "user" ? removing.email : removing.company}</strong> {t("will be deleted for good. That cannot be undone. Also use this when somebody asks for their data to be erased.")}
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
            setNotice({ tone: "ok", text: n === 1 ? t("1 sign-up erased.") : t("{n} sign-ups erased.", { n }) });
            setPage(1);
            refresh();
          }}
        />
      )}
      {forcing && (
        <ConfirmDialog
          title={t("This company may already exist")}
          confirmLabel={t("Add anyway")}
          onClose={() => setForcing(null)}
          onConfirm={async () => {
            const r = forcing;
            setForcing(null);
            await toCompany(r, true);
          }}
        >
          <p>{t("A company with the same website is already in Companies & Partners. If this is a different company, add it anyway.")}</p>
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
    <Panel title={t("Link for your ad")} subtitle={t("Paste this link in your ad. That way you see below which ad brings visitors and sign-ups.")}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          {t("Where is the ad?")}
          <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-900">
            {SOURCES.map((x) => (
              <option key={x} value={x}>
                {x.charAt(0).toUpperCase() + x.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-slate-600">
          {t("Name of the campaign")}
          <Input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={60} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input readOnly value={url} aria-label={t("The link for your ad")} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700" />
        <Btn variant="primary" onClick={() => void copy()}>
          {copied ? t("Copied!") : t("Copy link")}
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
      title={kind === "user" ? t("Erase the whole waiting list?") : t("Erase all company requests?")}
      onClose={onClose}
      footer={
        <>
          <Btn type="button" onClick={onClose}>
            {t("Cancel")}
          </Btn>
          <Btn type="button" variant="danger" loading={busy} disabled={typed.trim().toUpperCase() !== t("ERASE")} onClick={() => void go()}>
            {t("Erase all")}
          </Btn>
        </>
      }
    >
      <div className="space-y-3 text-[13px] leading-relaxed text-slate-700">
        <p>
          {t("This erases")} <strong>{count}</strong> {kind === "user" ? t("e-mail addresses from the waiting list") : t("company requests")} {t("for good. That cannot be undone. Download the CSV file first if you still need the list (e.g. to mail the launch).")}
        </p>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          {t("Type {word} to confirm", { word: t("ERASE") })}
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </label>
        {error && <ErrorNote message={error} />}
      </div>
    </Dialog>
  );
}
