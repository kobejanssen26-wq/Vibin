import type { IconName } from "./icons";

/**
 * The admin's menu: a handful of sections ("hubs"), each with the pages that belong together as tabs. The sidebar lists the hubs, the Home page
 * shows them as big buttons, and every page of a hub shows the hub's tabs on top. All pages keep their own address.
 *
 * `need`: who sees the page. "owner" = the owner only, "any" = any signed-in staff, otherwise a permission key (an admin or developer holding it).
 * This only decides what is SHOWN: the API checks the same on every request.
 */
export interface NavTab {
  to: string;
  label: string;
  need: string;
}
export interface NavHub {
  id: string;
  label: string;
  group: (typeof NAV_GROUPS)[number];
  icon: IconName;
  /** One plain sentence for the Home button. */
  blurb: string;
  tabs: NavTab[];
}

export const NAV_GROUPS = ["Werk", "Mensen", "Cijfers en systeem"] as const;

export const HUBS: NavHub[] = [
  {
    id: "signups",
    label: "Aanmeldingen",
    group: "Werk",
    icon: "mail",
    blurb: "Wie zich heeft aangemeld op de beginpagina, en de welkomstmail die zij krijgen.",
    tabs: [{ to: "/admin/signups", label: "Aanmeldingen", need: "owner" }],
  },
  {
    id: "activities",
    label: "Activiteiten",
    group: "Werk",
    icon: "compass",
    blurb: "Activiteiten bekijken en aanpassen, categorieën en de kwaliteit van de gegevens.",
    tabs: [
      { to: "/admin/activities", label: "Activities", need: "catalogue" },
      { to: "/admin/categories", label: "Categories", need: "catalogue" },
      { to: "/admin/swipe", label: "Swipe Manager", need: "owner" },
      { to: "/admin/data-quality", label: "Data quality", need: "catalogue" },
      { to: "/admin/quality", label: "Catalogus-kwaliteit", need: "owner" },
    ],
  },
  {
    id: "events",
    label: "Events en aanbieders",
    group: "Werk",
    icon: "calendar",
    blurb: "De live events en de aanbieders achter de activiteiten.",
    tabs: [
      { to: "/admin/events", label: "Live events", need: "events" },
      { to: "/admin/providers", label: "Providers", need: "owner" },
    ],
  },
  {
    id: "companies",
    label: "Bedrijven",
    group: "Werk",
    icon: "briefcase",
    blurb: "Bedrijven en partners, hun contracten en de financiën.",
    tabs: [
      { to: "/admin/partners", label: "Bedrijven & Partners", need: "partners.read" },
      { to: "/admin/contracts", label: "Contracten", need: "contracts.read" },
      { to: "/admin/finance", label: "Financiën", need: "finance.read" },
      { to: "/admin/outreach", label: "Outreach", need: "owner" },
    ],
  },
  {
    id: "files",
    label: "Bestanden",
    group: "Werk",
    icon: "folder",
    blurb: "Documenten, contracten en logo's, en de bestanden van het project zelf.",
    tabs: [
      { to: "/admin/storage", label: "Bestanden", need: "storage.read" },
      { to: "/admin/documents", label: "Documents", need: "documents.read" },
      { to: "/admin/files", label: "Project files (code)", need: "files.read" },
      { to: "/admin/file-access", label: "File access", need: "owner" },
    ],
  },
  {
    id: "support",
    label: "Support",
    group: "Werk",
    icon: "lifebuoy",
    blurb: "Vragen van gebruikers en meldingen die bekeken moeten worden.",
    tabs: [
      { to: "/admin/support", label: "Support", need: "support" },
      { to: "/admin/reports", label: "Reports", need: "support" },
    ],
  },
  {
    id: "people",
    label: "Gebruikers",
    group: "Mensen",
    icon: "users",
    blurb: "Alle gebruikers en groepen, en wie welke rol heeft.",
    tabs: [
      { to: "/admin/users", label: "Users", need: "owner" },
      { to: "/admin/groups", label: "Groups", need: "owner" },
    ],
  },
  {
    id: "team",
    label: "Team en beveiliging",
    group: "Mensen",
    icon: "shield",
    blurb: "Teamleden uitnodigen en hun rechten instellen, het logboek en de sleutels.",
    tabs: [
      { to: "/admin/team", label: "Team / Developers", need: "team.manage" },
      { to: "/admin/audit", label: "Audit log", need: "owner" },
      { to: "/admin/vault", label: "Credential vault", need: "owner" },
    ],
  },
  {
    id: "stats",
    label: "Cijfers",
    group: "Cijfers en systeem",
    icon: "chart",
    blurb: "Hoeveel mensen komen, blijven en meedoen.",
    tabs: [
      { to: "/admin/dashboard", label: "Dashboard", need: "owner" },
      { to: "/admin/analytics", label: "Analytics", need: "owner" },
      { to: "/admin/funnel", label: "Funnel & retention", need: "owner" },
    ],
  },
  {
    id: "data",
    label: "Gegevens en back-ups",
    group: "Cijfers en systeem",
    icon: "database",
    blurb: "De database, Excel erin en eruit, en back-ups maken en terugzetten.",
    tabs: [
      { to: "/admin/backups", label: "Back-ups", need: "owner" },
      { to: "/admin/database", label: "Databasebeheer", need: "owner" },
    ],
  },
  {
    id: "system",
    label: "Systeem",
    group: "Cijfers en systeem",
    icon: "sliders",
    blurb: "Of de site gezond is, fouten, schakelaars en instellingen.",
    tabs: [
      { to: "/admin/system", label: "System health", need: "owner" },
      { to: "/admin/errors", label: "Errors", need: "owner" },
      { to: "/admin/flags", label: "Feature flags", need: "owner" },
      { to: "/admin/system-info", label: "Systeeminformatie", need: "owner" },
      { to: "/admin/settings", label: "Settings", need: "owner" },
    ],
  },
];

export interface VisibleHub {
  hub: NavHub;
  tabs: NavTab[];
}

/** The hubs this person may open, each with only the tabs they may open. A hub without any tab is left out. */
export function visibleHubs(can: (need: string) => boolean): VisibleHub[] {
  return HUBS.map((hub) => ({ hub, tabs: hub.tabs.filter((t) => can(t.need)) })).filter((v) => v.tabs.length > 0);
}

/** Which hub and tab an address belongs to (a detail page such as /admin/partners/123 belongs to its list page). */
export function locate(pathname: string): { hub: NavHub; tab: NavTab } | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  let best: { hub: NavHub; tab: NavTab } | null = null;
  for (const hub of HUBS) {
    for (const tab of hub.tabs) {
      if ((path === tab.to || path.startsWith(`${tab.to}/`)) && (!best || tab.to.length > best.tab.to.length)) best = { hub, tab };
    }
  }
  return best;
}
