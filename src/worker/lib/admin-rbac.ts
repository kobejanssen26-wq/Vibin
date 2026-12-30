/**
 * Role-based access control for the admin panel (Owner Command Center).
 *
 * Three staff roles may sign in to /admin:
 *   owner     -> highest authority, holds every permission and every owner-only area. Exactly one.
 *   admin     -> "beheerder": holds only the permissions the owner granted (`developer_access.permissions`).
 *   developer -> same mechanism, different label and default permissions (code access is opt-in).
 *
 * The check lives on the server (middleware/admin.ts) and works on the request path, so a developer
 * can never reach an area just because a button is hidden in the UI. Anything that is NOT listed in
 * RULES below is owner-only — new admin routes are safe by default.
 */
import { eq } from "drizzle-orm";
import {
  ALL_ADMIN_PERMISSIONS,
  normalizePermissions,
  type AdminPermission,
  type StaffRole,
} from "@shared/constants";
import type { Env } from "../env";
import { createDb } from "../db/client";
import { developerAccess } from "../db/schema";

/**
 * One permission, "owner", "staff" (every person who works in the admin: owner, administrators and developers, no permission needed: only for things that
 * belong to the whole team, like the milestone celebrations), or a list of which holding ANY one is enough (the Files area also serves the Documents folder).
 */
export type Need = AdminPermission | readonly AdminPermission[] | "owner" | "staff";

/** Does a person holding `perms` satisfy `need`? ("owner" is never satisfied by a permission list.) */
export function satisfies(perms: readonly string[], need: Need): boolean {
  if (need === "owner") return false;
  if (need === "staff") return true; // the gate runs after requireStaff(): whoever got this far is staff
  if (typeof need === "string") return perms.includes(need);
  return need.some((p) => perms.includes(p));
}

/** First match wins. Paths are relative to /api/admin/cc. */
const RULES: ReadonlyArray<readonly [RegExp, Need]> = [
  // The whole quality / research area is the owner's: it holds the venues' contact e-mail addresses
  // and the owner decisions (approve / exclude / restore) that the rules never overwrite. It is listed
  // explicitly although "unmapped = owner" would already catch it, so nobody "tidies" it into catalogue.
  [/^\/quality(\/|$)/, "owner"],
  [/^\/(activities|categories|data-quality|images|rankings)(\/|$)/, "catalogue"],
  [/^\/(support|reports)(\/|$)/, "support"],
  // rank-explain exposes a group's private filters and personalisation weights -> owner only (unmapped).
  [/^\/(events|event-sources|events-coverage)(\/|$)/, "events"],
  // WHO may open and change WHICH file is decided by the owner alone: this must stay above the generic files rule,
  // otherwise a developer could rewrite the very rules that fence them in.
  [/^\/files\/access(\/|$)/, "owner"],
  // The File Manager serves two areas the server tells apart per PATH: the project files (files.*) and the
  // Documents folder (documents.*). Reaching the API takes either; what a request may touch is checked per path
  // (and per role level, lib/file-access.ts) in routes/admin-files.ts.
  [/^\/files(\/|$)/, ["files.read", "documents.read"]],
  // The new document / company / contract / finance areas. Reaching an API takes the area's view permission; what a request
  // may touch inside it (write, or a contract / finance folder) is checked per request in the route.
  [/^\/storage(\/|$)/, "storage.read"],
  [/^\/partners(\/|$)/, "partners.read"],
  // Deals, rewards and the companies' confirm links belong to the company relationship; the route asks partners.write for changes
  // and keeps the point amounts for the owner.
  [/^\/deals(\/|$)/, "partners.read"],
  [/^\/contracts(\/|$)/, "contracts.read"],
  [/^\/finance(\/|$)/, "finance.read"],
  [/^\/team(\/|$)/, "team.manage"],
  // The milestone celebrations are for the whole team (see lib/milestones.ts). The numbers and the rules behind them (/milestone-rules) stay unmapped: owner only.
  [/^\/milestones(\/|$)/, "staff"],
];

/** What a request to `relPath` (relative to /api/admin/cc) requires. Default: owner only. */
export function requiredFor(relPath: string): Need {
  const p = relPath.startsWith("/") ? relPath : `/${relPath}`;
  for (const [re, need] of RULES) if (re.test(p)) return need;
  return "owner";
}

/** Permission keys currently held by an admin/developer (empty when there is no access row). */
export async function loadPermissions(env: Env, userId: string): Promise<AdminPermission[]> {
  const db = createDb(env);
  const row = await db.query.developerAccess.findFirst({
    where: eq(developerAccess.userId, userId),
    columns: { permissions: true },
  });
  if (!row) return [];
  try {
    return normalizePermissions(JSON.parse(row.permissions));
  } catch {
    return [];
  }
}

export function allPermissions(): AdminPermission[] {
  return [...ALL_ADMIN_PERMISSIONS];
}

/**
 * Is `actor` allowed to hand out exactly these permissions? The owner may grant anything; a
 * delegated manager (`team.manage`) may only grant a subset of what they hold themselves and can
 * never hand out `team.manage` — that stays with the owner.
 */
export function canGrant(
  actorRole: StaffRole,
  actorPerms: readonly string[],
  wanted: readonly AdminPermission[],
): boolean {
  if (actorRole === "owner") return true;
  return wanted.every((p) => p !== "team.manage" && actorPerms.includes(p));
}
