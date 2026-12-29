import { Link } from "react-router-dom";
import { cc } from "../api";
import { useAdminAuth, useCan } from "../auth";
import { Icon } from "../icons";
import { t } from "../i18n";
import { useResource } from "../lib";
import { MilestoneParty, RecentMilestones, type MilestoneView } from "../milestones";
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
  if (hours == null) return t("none yet");
  if (hours < 1) return t("less than an hour ago");
  if (hours < 24) return t("{n} hours ago", { n: Math.floor(hours) });
  const days = Math.floor(hours / 24);
  return days === 1 ? t("1 day ago") : t("{n} days ago", { n: days });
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

  const recent = useResource<{ recent: MilestoneView[] } | null>(() => cc<{ recent: MilestoneView[] }>("/milestones").catch(() => null), "home-milestones");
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
        ? t("{n} people are waiting for their welcome mail, but sending is not possible right now.", { n: m.waiting + m.failed })
        : t("{n} people are still waiting for their welcome mail. It will go out by itself.", { n: m.waiting + m.failed }),
      href: "/admin/signups",
    });
  }
  const b = backups.data?.status;
  const s = signups.data;
  const o = overview.data;

  return (
    <>
      <MilestoneParty />
      <PageTitle title={t("Welcome, {name}", { name: user?.displayName ?? t("there") })} right={<RoleBadge role={user?.role ?? "developer"} />} />

      {owner ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-home-numbers>
            <Tile to="/admin/signups" label={t("On the wait list")} value={s?.tableReady ? fmtNum(s.users.total) : "—"} hint={s?.tableReady ? t("+{n} today", { n: s.users.today }) : undefined} />
            <Tile
              to="/admin/signups"
              label={t("Companies to review")}
              value={s?.tableReady ? fmtNum(s.businesses.open) : "—"}
              hint={s?.tableReady ? t("{n} in total", { n: s.businesses.total }) : undefined}
              warn={!!s && s.businesses.open > 0}
            />
            <Tile to="/admin/users" label={t("Users")} value={o ? fmtNum(o.users.total) : "—"} hint={o ? t("+{n} new ({range})", { n: fmtNum(o.users.newInRange.value), range: o.range.label }) : undefined} />
            <Tile
              to="/admin/backups"
              label={t("Last backup")}
              value={b ? (b.lastOk ? ageText(b.ageHours) : t("none yet")) : "—"}
              hint={b ? (b.keyConfigured ? t("made automatically every day") : t("key missing")) : undefined}
              warn={!!b && (b.stale || !!b.lastFailed || !b.keyConfigured)}
            />
          </div>

          <Panel title={t("Needs attention")} className="mb-4" bodyClassName="divide-y divide-slate-100">
            {attention.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-slate-600">{overview.loading && !o ? t("Taking a look…") : t("All calm. Nothing is waiting for you.")}</p>
            ) : (
              attention.slice(0, 6).map((a, i) => (
                <div key={i} className="flex items-center gap-2 px-4 py-2.5 text-[13px]">
                  <Badge tone={a.level === "crit" ? "red" : a.level === "warn" ? "amber" : "blue"}>{a.level === "crit" ? t("urgent") : a.level === "warn" ? t("heads up") : t("info")}</Badge>
                  <span className="min-w-0 text-slate-700">{a.text}</span>
                  {a.href && (
                    <Link to={a.href} className="ml-auto shrink-0 text-xs font-semibold text-brand-600 hover:underline">
                      {t("View")} →
                    </Link>
                  )}
                </div>
              ))
            )}
          </Panel>
        </>
      ) : (
        <p className="-mt-2 mb-4 text-[13px] text-slate-500">{t("You only see what the owner gave you. Everything else is not meant for you.")}</p>
      )}

      {(recent.data?.recent.length ?? 0) > 0 && (
        <Panel title={t("Milestones reached")} className="mb-4" bodyClassName="">
          <RecentMilestones items={recent.data!.recent} />
        </Panel>
      )}

      {hubs.length === 0 ? (
        <Panel>
          <p className="text-[13px] text-slate-600">{t("You are signed in, but you have not been given any rights yet. Ask the owner to switch a few on.")}</p>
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
                <span className="min-w-0 flex-1 text-[15px] font-semibold text-slate-900">{t(hub.label)}</span>
                <Icon name="arrow" className="h-4 w-4 shrink-0 text-slate-300 transition-[transform,color] group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </span>
              <span className="mt-2.5 block text-[13px] leading-snug text-slate-500">{t(hub.blurb)}</span>
              {(tabs.length > 1 || tabs[0]!.label !== hub.label) && (
                <span className="mt-3 flex flex-wrap gap-1.5">
                  {tabs.map((tab) => (
                    <span key={tab.to} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {t(tab.label)}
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
