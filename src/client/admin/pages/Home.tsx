import { Link } from "react-router-dom";
import { cc } from "../api";
import { useAdminAuth, useCan } from "../auth";
import { Icon } from "../icons";
import { useResource } from "../lib";
import { visibleHubs } from "../nav";
import { RoleBadge } from "../roles";
import { Badge, PageTitle, Panel, fmtNum } from "../ui";

interface Overview {
  range: { label: string };
  users: { total: number; newInRange: { value: number } };
  attention: { level: "info" | "warn" | "crit"; text: string; href?: string }[];
}
interface SignupStats {
  users: { total: number; today: number; week: number };
  businesses: { total: number; open: number };
  tableReady: boolean;
}
interface BackupStatus {
  status: { keyConfigured: boolean; stale: boolean; ageHours: number | null; lastOk: { at: number } | null; lastFailed: unknown };
}
interface MailStatus {
  blocker: string | null;
  waiting: number;
  failed: number;
}

const ageText = (hours: number | null): string => {
  if (hours == null) return "nog geen";
  if (hours < 1) return "minder dan een uur geleden";
  if (hours < 24) return `${Math.floor(hours)} uur geleden`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 dag geleden" : `${days} dagen geleden`;
};

/** A number with a label that opens the page it comes from. */
function Tile({ to, label, value, hint, warn }: { to: string; label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <Link
      to={to}
      className="block rounded-xl border border-slate-200 bg-white p-4 transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${warn ? "text-amber-600" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
    </Link>
  );
}

/**
 * Home: where to go. Big buttons for every section this person may open (the same list as the menu, with a sentence about what is in it),
 * and for the owner what needs attention and a few numbers on top. Staff see only their own sections.
 */
export function Home() {
  const { user } = useAdminAuth();
  const can = useCan();
  const owner = user?.role === "owner";
  const hubs = visibleHubs(can);

  const overview = useResource<Overview | null>(() => (owner ? cc<Overview>("/overview") : Promise.resolve(null)), `home-overview:${owner}`);
  const signups = useResource<SignupStats | null>(() => (owner ? cc<SignupStats>("/signups/stats") : Promise.resolve(null)), `home-signups:${owner}`);
  const backups = useResource<BackupStatus | null>(() => (owner ? cc<BackupStatus>("/backups/status") : Promise.resolve(null)), `home-backups:${owner}`);
  const mail = useResource<MailStatus | null>(() => (owner ? cc<MailStatus>("/signups/mail") : Promise.resolve(null)), `home-mail:${owner}`);

  const attention: { level: "info" | "warn" | "crit"; text: string; href?: string }[] = [...(overview.data?.attention ?? [])];
  const m = mail.data;
  if (m && m.blocker !== "off" && m.waiting + m.failed > 0) {
    attention.push({
      level: m.blocker || m.failed > 0 ? "warn" : "info",
      text: m.blocker
        ? `${m.waiting + m.failed} mensen wachten op hun welkomstmail, maar versturen kan nu niet.`
        : `${m.waiting + m.failed} mensen wachten nog op hun welkomstmail. Die gaat vanzelf de deur uit.`,
      href: "/admin/signups",
    });
  }
  const b = backups.data?.status;
  const s = signups.data;
  const o = overview.data;

  return (
    <>
      <PageTitle title={`Welkom, ${user?.displayName ?? "daar"}`} right={<RoleBadge role={user?.role ?? "developer"} />} />

      {owner ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-home-numbers>
            <Tile to="/admin/signups" label="Op de wachtlijst" value={s?.tableReady ? fmtNum(s.users.total) : "—"} hint={s?.tableReady ? `+${s.users.today} vandaag` : undefined} />
            <Tile
              to="/admin/signups"
              label="Bedrijven te bekijken"
              value={s?.tableReady ? fmtNum(s.businesses.open) : "—"}
              hint={s?.tableReady ? `${s.businesses.total} in totaal` : undefined}
              warn={!!s && s.businesses.open > 0}
            />
            <Tile to="/admin/users" label="Gebruikers" value={o ? fmtNum(o.users.total) : "—"} hint={o ? `+${fmtNum(o.users.newInRange.value)} nieuw (${o.range.label})` : undefined} />
            <Tile
              to="/admin/backups"
              label="Laatste back-up"
              value={b ? (b.lastOk ? ageText(b.ageHours) : "nog geen") : "—"}
              hint={b ? (b.keyConfigured ? "wordt elke dag vanzelf gemaakt" : "sleutel ontbreekt") : undefined}
              warn={!!b && (b.stale || !!b.lastFailed || !b.keyConfigured)}
            />
          </div>

          <Panel title="Dit heeft aandacht nodig" className="mb-4" bodyClassName="divide-y divide-slate-100">
            {attention.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-slate-600">{overview.loading && !o ? "Even kijken…" : "Alles rustig. Er is niets dat op jou wacht."}</p>
            ) : (
              attention.slice(0, 6).map((a, i) => (
                <div key={i} className="flex items-center gap-2 px-4 py-2.5 text-[13px]">
                  <Badge tone={a.level === "crit" ? "red" : a.level === "warn" ? "amber" : "blue"}>{a.level === "crit" ? "dringend" : a.level === "warn" ? "let op" : "info"}</Badge>
                  <span className="min-w-0 text-slate-700">{a.text}</span>
                  {a.href && (
                    <Link to={a.href} className="ml-auto shrink-0 text-xs font-semibold text-brand-600 hover:underline">
                      Bekijk →
                    </Link>
                  )}
                </div>
              ))
            )}
          </Panel>
        </>
      ) : (
        <p className="-mt-2 mb-4 text-[13px] text-slate-500">Je ziet hier alleen wat de eigenaar je heeft gegeven. Al het andere is niet voor jou bedoeld.</p>
      )}

      {hubs.length === 0 ? (
        <Panel>
          <p className="text-[13px] text-slate-600">Je bent ingelogd, maar je hebt nog geen rechten gekregen. Vraag de eigenaar om er een paar aan te zetten.</p>
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-home-sections>
          {hubs.map(({ hub, tabs }) => (
            <Link
              key={hub.id}
              to={tabs[0]!.to}
              className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <span className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 transition-colors group-hover:bg-brand-500 group-hover:text-white">
                  <Icon name={hub.icon} />
                </span>
                <span className="min-w-0 flex-1 text-[15px] font-semibold text-slate-900">{hub.label}</span>
                <Icon name="arrow" className="h-4 w-4 shrink-0 text-slate-300 transition-[transform,color] group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </span>
              <span className="mt-2.5 block text-[13px] leading-snug text-slate-500">{hub.blurb}</span>
              {(tabs.length > 1 || tabs[0]!.label !== hub.label) && (
                <span className="mt-3 flex flex-wrap gap-1.5">
                  {tabs.map((t) => (
                    <span key={t.to} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {t.label}
                    </span>
                  ))}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
