import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAdminAuth, useCan } from "./auth";
import { LogoMark } from "../components/Logo";
import { GlobalSearch } from "./components/GlobalSearch";
import { cc } from "./api";
import { roleLabel } from "./roles";
import { Icon } from "./icons";
import { locate, NAV_GROUPS, visibleHubs } from "./nav";
import { ADMIN_LANGS, t, useAdminLang } from "./i18n";

/** The owner sees, on every page, when there is no recent back-up or the last attempt failed. Silent when all is well. */
function BackupBanner() {
  const [note, setNote] = useState<string | null>(null);
  const location = useLocation();
  useEffect(() => {
    let live = true;
    cc<{ status: { keyConfigured: boolean; stale: boolean; lastOk: { at: number } | null; lastFailed: { error: string | null } | null; autoEnabled: boolean } }>("/backups/status")
      .then(({ status }) => {
        if (!live) return;
        if (!status.keyConfigured) setNote(t("No backup can be made: the ENCRYPTION_KEY is missing."));
        else if (status.lastFailed) setNote(t("The last backup failed. See Backups for the reason."));
        else if (status.stale) setNote(status.lastOk ? t("Your last backup is more than a day and a half old.") : t("No backup has been made yet."));
        else setNote(null);
      })
      .catch(() => live && setNote(null));
    return () => {
      live = false;
    };
  }, [location.pathname]);
  if (!note || location.pathname.startsWith("/admin/backups")) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[13px] text-amber-900">
      <span className="min-w-0 break-words">{note}</span>
      <NavLink to="/admin/backups" className="shrink-0 font-semibold underline underline-offset-2">
        {t("Go to the backups")}
      </NavLink>
    </div>
  );
}

const initials = (name: string | undefined, email: string | undefined): string => {
  const words = (name || email || "?").trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? "?").slice(0, 2)).toUpperCase();
};

const itemClass = (active: boolean): string =>
  `group relative flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 lg:py-2 ${
    active
      ? "bg-white/10 text-white before:absolute before:-left-3 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-lime-400"
      : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
  }`;

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAdminAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const can = useCan();
  const hubs = visibleHubs(can);
  const isOwner = user?.role === "owner";
  const here = locate(location.pathname);
  const hereTabs = here ? (hubs.find((h) => h.hub.id === here.hub.id)?.tabs ?? []) : [];
  const onHome = location.pathname.replace(/\/+$/, "") === "/admin";
  const { lang, setLang } = useAdminLang();
  const crumb = onHome
    ? t("Home")
    : here
      ? hereTabs.length > 1
        ? `${t(here.hub.label)} \u203a ${t(here.tab.label)}`
        : t(here.hub.label)
      : location.pathname.startsWith("/admin/sessions")
        ? t("My sessions")
        : "";

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="flex min-h-screen">
        {/* sidebar: a few sections, not thirty pages (the pages of a section are tabs on top of it) */}
        <aside
          className={`fixed inset-y-0 left-0 z-30 flex w-64 shrink-0 flex-col bg-navy text-slate-300 transition-transform lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:translate-x-0 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <Link
            to="/admin"
            aria-label={t("VIBIN admin, go to Home")}
            onClick={() => setOpen(false)}
            className="flex min-h-[44px] items-center gap-2.5 px-4 pt-4 pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 lg:min-h-0"
          >
            <LogoMark className="h-7 w-7 shrink-0" onDark />
            <span className="leading-tight">
              <span className="block text-sm font-bold tracking-wide text-white">VIBIN</span>
              <span className="block text-[11px] font-medium text-slate-500">{t("Admin")}</span>
            </span>
          </Link>

          <nav aria-label={t("Main menu")} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
            <NavLink to="/admin" end onClick={() => setOpen(false)} className={({ isActive }) => itemClass(isActive)}>
              <Icon name="home" className="h-[18px] w-[18px] shrink-0" />
              {t("Home")}
            </NavLink>
            {NAV_GROUPS.map((group) => {
              const inGroup = hubs.filter((h) => h.hub.group === group);
              if (inGroup.length === 0) return null;
              return (
                <div key={group} className="mt-4">
                  <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t(group)}</p>
                  {inGroup.map(({ hub, tabs }) => (
                    <Link
                      key={hub.id}
                      to={tabs[0]!.to}
                      onClick={() => setOpen(false)}
                      aria-current={here?.hub.id === hub.id ? "page" : undefined}
                      className={itemClass(here?.hub.id === hub.id)}
                    >
                      <Icon name={hub.icon} className="h-[18px] w-[18px] shrink-0" />
                      {t(hub.label)}
                    </Link>
                  ))}
                </div>
              );
            })}
          </nav>

          <div className="border-t border-white/10 p-3">
            <div className="flex items-center gap-2.5 px-1">
              <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-lime-400 text-xs font-bold text-navy">
                {initials(user?.displayName, user?.email)}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-semibold text-white">{user?.displayName || user?.email}</span>
                <span className="block truncate text-[11px] text-slate-500">{roleLabel(user?.role ?? "developer")}</span>
              </span>
            </div>
            <div className="mt-2 flex gap-1.5">
              <Link
                to="/admin/sessions"
                onClick={() => setOpen(false)}
                className="flex-1 rounded-md px-2 py-1.5 text-center text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {t("My sessions")}
              </Link>
              <button
                type="button"
                className="flex-1 rounded-md px-2 py-1.5 text-center text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                onClick={async () => {
                  await logout();
                  nav("/admin");
                }}
              >
                {t("Sign out")}
              </button>
            </div>
            <label className="mt-2 flex items-center gap-2 px-1 text-[11px] text-slate-500">
              <span>{t("Language")}</span>
              <select
                aria-label={t("Language")}
                value={lang}
                onChange={(e) => setLang(e.target.value as "en" | "nl")}
                className="min-w-0 flex-1 rounded-md border border-white/10 bg-navy px-1.5 py-1 text-xs text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {ADMIN_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </aside>

        {open && <button aria-label={t("Close menu")} className="fixed inset-0 z-20 animate-fade-in bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}

        {/* main */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
            <button
              className="rounded p-1 text-lg leading-none text-slate-500 transition-colors hover:bg-slate-100 active:scale-95 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label={t("Open menu")}
            >
              ☰
            </button>
            <p className="min-w-0 truncate text-[13px] font-semibold text-slate-700" data-crumb>
              {crumb}
            </p>
            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-3">
              {isOwner && <GlobalSearch />}
              <span className="hidden shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 sm:inline">
                {import.meta.env.DEV ? "development" : "live"}
              </span>
            </div>
          </header>
          {isOwner && <BackupBanner />}
          <main className="flex-1 p-4 sm:p-6">
            <div className="mx-auto w-full max-w-[1280px]">
              {here && hereTabs.length > 1 && (
                <nav aria-label={t("Parts of {name}", { name: t(here.hub.label) })} className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" data-hub-tabs>
                  {hereTabs.map((tab) => (
                    <NavLink
                      key={tab.to}
                      to={tab.to}
                      className={({ isActive }) =>
                        `-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                          isActive ? "border-brand-500 text-brand-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                        }`
                      }
                    >
                      {t(tab.label)}
                    </NavLink>
                  ))}
                </nav>
              )}
              <div key={location.pathname} className="animate-float-up">
                {children}
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
