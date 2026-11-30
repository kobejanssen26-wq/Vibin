import { ROLE_LABELS } from "@shared/constants";
import { Badge } from "./ui";

/** Account roles: owner (fixed, highest), admin ("beheerder"), developer, and plain users. */
type RoleKey = keyof typeof ROLE_LABELS;
const TONE: Record<RoleKey, "lime" | "violet" | "blue" | "slate"> = {
  owner: "lime",
  admin: "violet",
  developer: "blue",
  user: "slate",
};

export const roleLabel = (role: string): string => ROLE_LABELS[role as RoleKey] ?? role;

export function RoleBadge({ role }: { role: string }) {
  return <Badge tone={TONE[role as RoleKey] ?? "slate"}>{roleLabel(role)}</Badge>;
}
