import { ROLE_LABELS } from "@shared/constants";
import { activeAdminLang } from "./i18n";
import { Badge } from "./ui";

/** Account roles: owner (fixed, highest), admin ("beheerder"), developer, and plain users. */
type RoleKey = keyof typeof ROLE_LABELS;
const TONE: Record<RoleKey, "lime" | "violet" | "blue" | "slate"> = {
  owner: "lime",
  admin: "violet",
  developer: "blue",
  user: "slate",
};

/** The role names, in the language of the admin (the English ones are the ROLE_LABELS of the shared rules). */
const ROLE_NL: Record<RoleKey, string> = { user: "Gebruiker", admin: "Beheerder", developer: "Developer", owner: "Eigenaar" };
export const roleLabel = (role: string): string => (activeAdminLang() === "nl" ? ROLE_NL[role as RoleKey] : ROLE_LABELS[role as RoleKey]) ?? role;

export function RoleBadge({ role }: { role: string }) {
  return <Badge tone={TONE[role as RoleKey] ?? "slate"}>{roleLabel(role)}</Badge>;
}
