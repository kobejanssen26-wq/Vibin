import { useEffect, useState } from "react";
import {
  ADMIN_PERMISSIONS,
  ALL_ADMIN_PERMISSIONS,
  ROLE_PRESETS,
  isDelegatedRole,
  type DelegatedRole,
} from "@shared/constants";
import { AdminApiError, cc } from "../api";
import { Btn, Panel, Select } from "../ui";
import { RoleBadge, roleLabel } from "../roles";
import { PermPicker } from "./PermPicker";

import { t } from "../i18n";
type RoleValue = "user" | DelegatedRole;

/**
 * Owner-only control on a user's detail page: give the account a role. "User" is a normal account;
 * "Admin" (beheerder) and "Developer" may sign in to /admin and see only the permissions ticked here.
 * The server (PUT /users/:id/role) enforces all of it — the owner can't be changed, only the owner
 * can call it — this is just the form. It re-syncs with the saved role/permissions after a reload.
 */
export function RolePanel({
  userId,
  email,
  role,
  status,
  emailVerified = true,
  permissions,
  onChanged,
}: {
  userId: string;
  email: string;
  role: string;
  status: string;
  /** false = the account's address was never confirmed, so anyone may have registered it. */
  emailVerified?: boolean;
  permissions: string[] | null;
  onChanged: () => void;
}) {
  const current: RoleValue = isDelegatedRole(role) ? role : "user";
  const [next, setNext] = useState<RoleValue>(current);
  const [perms, setPerms] = useState<string[]>(permissions ?? (current === "user" ? [] : [...ROLE_PRESETS[current]]));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // After a save the page reloads the account: show what was stored (the message above stays visible).
  const saved = permissions === null ? "null" : permissions.join(",");
  useEffect(() => {
    setNext(current);
    setPerms(saved === "null" ? (current === "user" ? [] : [...ROLE_PRESETS[current]]) : saved ? saved.split(",") : []);
  }, [current, saved]);

  const changeRole = (v: RoleValue) => {
    setNext(v);
    setMsg(null);
    // Becoming staff from a normal account starts from that role's preset; staff→staff keeps the ticks.
    if (v !== "user" && current === "user") setPerms([...ROLE_PRESETS[v]]);
  };

  const dirty =
    next !== current || (next !== "user" && [...perms].sort().join() !== [...(permissions ?? [])].sort().join());
  const blocked = next !== "user" && status !== "active";
  const unverifiedPromotion = next !== "user" && current === "user" && !emailVerified;

  const save = async () => {
    if (
      unverifiedPromotion &&
      !window.confirm(
        t("The email address {email} was never verified, so someone other than its owner may have registered this account. Give it {next} access anyway? (Safer: cancel and send an invitation from the Team page — the link goes to the real person.)", { email, next: roleLabel(next) }),
      )
    )
      return;
    if (next === "user" && current !== "user" && !window.confirm(t("Remove {current} access for {email}? They keep their normal VIBIN account but lose admin access immediately.", { current: roleLabel(current), email }))) return;
    setBusy(true);
    setMsg(null);
    try {
      await cc(`/users/${userId}/role`, {
        method: "PUT",
        body: next === "user" ? { role: "user" } : { role: next, permissions: perms },
      });
      setMsg({
        tone: "ok",
        text:
          next === "user"
            ? t("Role removed. Their admin sessions were ended.")
            : t("Saved. {email} can sign in at /admin with their normal email and password; on first sign-in they link an authenticator app.", { email }),
      });
      onChanged();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof AdminApiError || e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={t("Role & access")}
      subtitle={t("Admins (beheerders) and developers can sign in to the admin panel, but only see what is ticked below. Users, settings, the vault and other owner areas always stay with the owner.")}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-[13px] font-medium text-slate-700" htmlFor="role-select">
            {t("Role")}
          </label>
          <Select id="role-select" value={next} onChange={(e) => changeRole(e.target.value as RoleValue)}>
            <option value="user">{t("User (normal account)")}</option>
            <option value="admin">{t("Admin (beheerder)")}</option>
            <option value="developer">{t("Developer")}</option>
          </Select>
          <span className="text-xs text-slate-500">
            {t("Now:")} <RoleBadge role={current} />
          </span>
        </div>

        {next !== "user" && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("What they can open")}</p>
            <PermPicker catalogue={ADMIN_PERMISSIONS} assignable={ALL_ADMIN_PERMISSIONS} value={perms} onChange={setPerms} />
            <p className="mt-2 text-xs text-slate-500">
              {t("Protected files (login, permissions, deployment) stay owner-only even with “Files: edit”. Changes apply on their next click, no sign-out needed.")}
            </p>
          </div>
        )}

        {blocked && <p className="text-xs text-amber-700">{t("This account is")} {status}{t(": reactivate it before giving it a role.")}</p>}
        {unverifiedPromotion && !blocked && (
          <p role="note" className="text-xs text-amber-700">
            {t("Careful: this account's email address was never verified, so anyone could have registered it. Only continue if you are sure the account belongs to that person (an invitation from the Team page is safer).")}
          </p>
        )}
        {msg && (
          <p role={msg.tone === "error" ? "alert" : "status"} className={`text-[13px] ${msg.tone === "ok" ? "text-emerald-700" : "text-rose-600"}`}>
            {msg.text}
          </p>
        )}
        <div>
          <Btn variant="primary" disabled={!dirty || blocked} loading={busy} onClick={() => void save()}>
            {t("Save role")}
          </Btn>
        </div>
      </div>
    </Panel>
  );
}
