import type { IconName } from "./icons";

import { t } from "./i18n";
/**
 * The admin's menu: a handful of sections ("hubs"), each with the pages that belong together as tabs. The sidebar lists the hubs, the Home page
 * shows them as big buttons, and every page of a hub shows the hub's tabs on top. All pages keep their own address.
 *
 * Labels and blurbs are ENGLISH: the screens show them through t() (see i18n.tsx), so Dutch is a dictionary away.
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

export const NAV_GROUPS = ["Work", "People", "Numbers and system"] as const;

export const HUBS: NavHub[] = [
  {
    id: "signups",
    label: "Sign-ups",
    group: "Work",
    icon: "mail",
    blurb: "Who signed up on the landing page, what they want, and the welcome mail they get.",
    tabs: [{ to: "/admin/signups", label: "Sign-ups", need: "owner" }],
  },
  {
    id: "activities",
    label: "Catalogue",
    group: "Work",
    icon: "compass",
    blurb: "Browse and edit activities, categories and the quality of the data.",
    tabs: [
      { to: "/admin/activities", label: "Activities", need: "catalogue" },
      { to: "/admin/categories", label: "Categories", need: "catalogue" },
      { to: "/admin/swipe", label: "Swipe Manager", need: "owner" },
      { to: "/admin/data-quality", label: "Data quality", need: "catalogue" },
      { to: "/admin/quality", label: "Catalogue quality", need: "owner" },
    ],
  },
  {
    id: "events",
    label: "Events & providers",
    group: "Work",
    icon: "calendar",
    blurb: "The live events and the providers behind the activities.",
    tabs: [
      { to: "/admin/events", label: "Live events", need: "events" },
      { to: "/admin/providers", label: "Providers", need: "owner" },
    ],
  },
  {
    id: "companies",
    label: "Companies",
    group: "Work",
    icon: "briefcase",
    blurb: "Companies and partners, their contracts and the finances.",
    tabs: [
      { to: "/admin/partners", label: "Companies & Partners", need: "partners.read" },
      { to: "/admin/deals", label: "Deals & points", need: "partners.read" },
      { to: "/admin/contracts", label: "Contracts", need: "contracts.read" },
      { to: "/admin/finance", label: "Finance", need: "finance.read" },
      { to: "/admin/outreach", label: "Outreach", need: "owner" },
    ],
  },
  {
    id: "files",
    label: "Files",
    group: "Work",
    icon: "folder",
    blurb: "Documents, contracts and logos, and the files of the project itself.",
    tabs: [
      { to: "/admin/storage", label: "File storage", need: "storage.read" },
      { to: "/admin/documents", label: "Documents", need: "documents.read" },
      { to: "/admin/files", label: "Project files (code)", need: "files.read" },
      { to: "/admin/file-access", label: t("File access"), need: "owner" },
    ],
  },
  {
    id: "support",
    label: "Support",
    group: "Work",
    icon: "lifebuoy",
    blurb: "Questions from users and reports that need a look.",
    tabs: [
      { to: "/admin/support", label: "Support", need: "support" },
      { to: "/admin/reports", label: "Reports", need: "support" },
    ],
  },
  {
    id: "people",
    label: "Users & groups",
    group: "People",
    icon: "users",
    blurb: "All users and groups, and who has which role.",
    tabs: [
      { to: "/admin/users", label: "Users", need: "owner" },
      { to: "/admin/groups", label: "Groups", need: "owner" },
      { to: "/admin/guests", label: "Guests & origin", need: "owner" },
      { to: "/admin/reviews", label: "How was it", need: "owner" },
    ],
  },
  {
    id: "team",
    label: "Team & security",
    group: "People",
    icon: "shield",
    blurb: "Invite team members and set their rights, see what they do, and keep the keys safe.",
    tabs: [
      { to: "/admin/team", label: "Team / Developers", need: "team.manage" },
      { to: "/admin/team-activity", label: "Team activity", need: "owner" },
      { to: "/admin/audit", label: "Audit log", need: "owner" },
      { to: "/admin/vault", label: "Credential vault", need: "owner" },
    ],
  },
  {
    id: "stats",
    label: "Statistics",
    group: "Numbers and system",
    icon: "chart",
    blurb: "How many people come, stay and take part.",
    tabs: [
      { to: "/admin/dashboard", label: "Dashboard", need: "owner" },
      { to: "/admin/analytics", label: "Analytics", need: "owner" },
      { to: "/admin/funnel", label: "Funnel & retention", need: "owner" },
    ],
  },
  {
    id: "data",
    label: "Data & backups",
    group: "Numbers and system",
    icon: "database",
    blurb: "The database, Excel in and out, and making and restoring backups.",
    tabs: [
      { to: "/admin/backups", label: "Backups", need: "owner" },
      { to: "/admin/database", label: "Database", need: "owner" },
    ],
  },
  {
    id: "developer",
    label: "Developer",
    group: "Numbers and system",
    icon: "code",
    blurb: "How VIBIN is built: the whole database, the website files, the server and what is live.",
    tabs: [
      { to: "/admin/developer/database", label: "Database overview", need: "owner" },
      { to: "/admin/developer/code", label: "Frontend & backend", need: "owner" },
      { to: "/admin/developer/live", label: "What is live", need: "owner" },
    ],
  },
  {
    id: "system",
    label: "System",
    group: "Numbers and system",
    icon: "sliders",
    blurb: "Whether the site is healthy, errors, switches and settings.",
    tabs: [
      { to: "/admin/system", label: "System health", need: "owner" },
      { to: "/admin/errors", label: "Errors", need: "owner" },
      { to: "/admin/flags", label: "Feature flags", need: "owner" },
      { to: "/admin/system-info", label: "System information", need: "owner" },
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
