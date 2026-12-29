import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAdminAuth, useCan } from "./auth";
import { LogoMark } from "../components/Logo";
import { GlobalSearch } from "./components/GlobalSearch";
import { cc } from "./api";
import { Btn } from "./ui";
import { roleLabel } from "./roles";

/** `need`: who sees the entry. "owner" = owner only, "any" = any signed-in staff, else a permission (admin/developer). */
const NAV: { to: string; label: string; group: string; need: string }[] = [
  // Six sections, in the order a person thinks in: what needs me, the activities, the companies, the files, the data, the system itself.
  { to: "/admin", label: "Dashboard", group: "Dashboard", need: "any" },
  { to: "/admin/reports", label: "Reports", group: "Dashboard", need: "support" },
  { to: "/admin/support", label: "Support", group: "Dashboard", need: "support" },
  { to: "/admin/signups", label: "Aanmeldingen", group: "Dashboard", need: "owner" },
  { to: "/admin/analytics", label: "Analytics", group: "Dashboard", need: "owner" },
  { to: "/admin/funnel", label: "Funnel & retention", group: "Dashboard", need: "owner" },
  { to: "/admin/activities", label: "Activities", group: "Activiteiten", need: "catalogue" },
  { to: "/admin/swipe", label: "Swipe Manager", group: "Activiteiten", need: "owner" },
  { to: "/admin/events", label: "Live events", group: "Activiteiten", need: "events" },
  { to: "/admin/providers", label: "Providers", group: "Activiteiten", need: "owner" },
  { to: "/admin/categories", label: "Categories", group: "Activiteiten", need: "catalogue" },
  { to: "/admin/quality", label: "Catalogus-kwaliteit", group: "Activiteiten", need: "owner" },
  { to: "/admin/data-quality", label: "Data quality", group: "Activiteiten", need: "catalogue" },
  { to: "/admin/partners", label: "Bedrijven & Partners", group: "Bedrijven", need: "partners.read" },
  { to: "/admin/contracts", label: "Contracten", group: "Bedrijven", need: "contracts.read" },
  { to: "/admin/finance", label: "Financiën", group: "Bedrijven", need: "finance.read" },
  { to: "/admin/outreach", label: "Outreach", group: "Bedrijven", need: "owner" },
  { to: "/admin/storage", label: "Bestanden", group: "Bestanden", need: "storage.read" },
  { to: "/admin/documents", label: "Documents", group: "Bestanden", need: "documents.read" },
  { to: "/admin/files", label: "Project files (code)", group: "Bestanden", need: "files.read" },
  { to: "/admin/file-access", label: "File access", group: "Bestanden", need: "owner" },
  { to: "/admin/database", label: "Databasebeheer", group: "Database", need: "owner" },
  { to: "/admin/users", label: "Users", group: "Database", need: "owner" },
  { to: "/admin/groups", label: "Groups", group: "Database", need: "owner" },
  { to: "/admin/backups", label: "Back-ups", group: "Systeem", need: "owner" },
  { to: "/admin/system-info", label: "Systeeminformatie", group: "Systeem", need: "owner" },
  { to: "/admin/system", label: "System health", group: "Systeem", need: "owner" },
  { to: "/admin/errors", label: "Errors", group: "Systeem", need: "owner" },
  { to: "/admin/flags", label: "Feature flags", group: "Systeem", need: "owner" },
  { to: "/admin/team", label: "Team / Developers", group: "Systeem", need: "team.manage" },
  { to: "/admin/audit", label: "Audit log", group: "Systeem", need: "owner" },
  { to: "/admin/sessions", label: "My sessions", group: "Systeem", need: "any" },
  { to: "/admin/vault", label: "Credential vault", group: "Systeem", need: "owner" },
  { to: "/admin/settings", label: "Settings", group: "Systeem", need: "owner" },
];

/** The owner sees, on every page, when there is no recent back-up or the last attempt failed. Silent when all is well. */
function BackupBanner() {
  const [note, setNote] = useState<string | null>(null);
  const location = useLocation();
  useEffect(() => {
    let live = true;
    cc<{ status: { keyConfigured: boolean; stale: boolean; lastOk: { at: number } | null; lastFailed: { error: string | null } | null; autoEnabled: boolean } }>("/backups/status")
      .then(({ status }) => {
        if (!live) return;
        if (!status.keyConfigured) setNote("Er kan geen back-up gemaakt worden: de ENCRYPTION_KEY ontbreekt.");
        else if (status.lastFailed) setNote("De laatste back-up is mislukt. Kijk bij Back-ups voor de reden.");
        else if (status.stale) setNote(status.lastOk ? "Je laatste back-up is meer dan een dag en een half oud." : "Er is nog geen back-up gemaakt.");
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
        Naar de back-ups
      </NavLink>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAdminAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const can = useCan();
  const visible = NAV.filter((n) => can(n.need));
  const groups = [...new Set(visible.map((n) => n.group))];
  const isOwner = user?.role === "owner";

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto flex max-w-[1400px]">
        {/* sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-30 w-56 shrink-0 overflow-y-auto bg-navy px-3 py-4 text-slate-300 transition-transform lg:static lg:translate-x-0 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <NavLink
            to="/admin"
            end
            aria-label="Command Center home"
            className="mb-4 flex min-h-[44px] items-center gap-2 rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 lg:min-h-0"
          >
            <LogoMark className="h-6 w-6 shrink-0" onDark />
            <span className="text-xs font-semibold text-white">
              Command Center
            </span>
          </NavLink>
          {groups.map((g) => (
            <div key={g} className="mb-3">
              {g && (
                <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {g}
                </p>
              )}
              {visible.filter((n) => n.group === g).map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === "/admin"}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `relative block rounded-md px-2 py-2.5 text-[13px] font-medium lg:py-1.5 transition-colors duration-150 ${
                      isActive
                        ? "bg-white/10 text-white before:absolute before:-left-3 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-lime-400"
                        : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                    }`
                  }
                >
                  {n.label}
                </NavLink>
              ))}
            </div>
          ))}
        </aside>

        {open && (
          <button
            aria-label="Close menu"
            className="fixed inset-0 z-20 animate-fade-in bg-black/30 lg:hidden"
            onClick={() => setOpen(false)}
          />
        )}

        {/* main */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2">
            <div className="flex items-center gap-2">
              <button
                className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 active:scale-95 lg:hidden"
                onClick={() => setOpen(true)}
                aria-label="Open menu"
              >
                ☰
              </button>
              <span className="hidden text-xs text-slate-500 sm:inline">
                {import.meta.env.DEV ? "development" : "production"}
              </span>
            </div>
            {isOwner ? <GlobalSearch /> : <span />}
            <div className="flex items-center gap-3">
              <span className="hidden text-xs text-slate-500 sm:inline">{user?.email}</span>
              {!isOwner && (
                <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                  {roleLabel(user?.role ?? "developer")}
                </span>
              )}
              <Btn
                variant="ghost"
                className="!py-1 !text-xs"
                onClick={async () => {
                  await logout();
                  nav("/admin");
                }}
              >
                Sign out
              </Btn>
            </div>
          </header>
          {isOwner && <BackupBanner />}
          <main className="flex-1 p-4 sm:p-6">
            <div key={location.pathname} className="animate-float-up">
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
