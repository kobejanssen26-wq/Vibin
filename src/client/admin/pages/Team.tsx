import { useState } from "react";
import { cc } from "../api";
import { AdminApiError } from "../api";
import { useResource } from "../lib";
import { PermPicker, type Perm } from "../components/PermPicker";
import { RoleBadge } from "../roles";
import { HUBS } from "../nav";
import { t, tr } from "../i18n";
import {
  Badge,
  Btn,
  ErrorNote,
  Field,
  Input,
  Loading,
  PageTitle,
  Panel,
  Select,
  Table,
  Td,
  Th,
  Tr,
  fmtDate,
} from "../ui";

/**
 * Team / Developers. The owner (and any admin/developer the owner explicitly authorised with
 * "Manage developers") can see who has access, invite or add team members, change what they may
 * do and remove their access. Roles (user / admin / developer) are set by the owner under Users.
 * The server enforces every rule; the owner row is never editable.
 */
interface Member {
  id: string;
  email: string;
  displayName: string;
  role: "owner" | "admin" | "developer";
  status: string;
  createdAt: number;
  permissions: string[];
  isYou: boolean;
  manageable: boolean;
}
interface Invite {
  id: string;
  email: string;
  permissions: string[];
  createdAt: number;
  expiresAt: number;
}
interface TeamResponse {
  you: { id: string; role: "owner" | "admin" | "developer"; permissions: string[] };
  assignable: string[];
  defaults: string[];
  presets: Record<string, string[]>;
  permissionCatalogue: Perm[];
  members: Member[];
  invites: Invite[];
}

const errText = (e: unknown) =>
  e instanceof AdminApiError || e instanceof Error ? e.message : "Something went wrong.";

export function Team() {
  const { data, loading, error, reload } = useResource<TeamResponse>(() => cc<TeamResponse>("/team"), "team");
  const [email, setEmail] = useState("");
  const [addRole, setAddRole] = useState<"developer" | "admin">("developer");
  const [perms, setPerms] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [link, setLink] = useState<{ url: string; email: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editPerms, setEditPerms] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  if (loading && !data) return <Loading label={t("Loading team…")} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  const chosen = perms ?? data.defaults.filter((p) => data.assignable.includes(p));
  const label = (key: string) => tr(data.permissionCatalogue.find((p) => p.key === key)?.label ?? key);
  const isOwner = data.you.role === "owner";

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    } finally {
      setBusy(null);
    }
  };

  const invite = () =>
    run("invite", async () => {
      const r = await cc<{ link: string; expiresAt: number }>("/team/invite", {
        method: "POST",
        body: { email, permissions: chosen },
      });
      setLink({ url: r.link, email });
      setCopied(false);
      setEmail("");
      reload();
    });

  const addExisting = () =>
    run("add", async () => {
      await cc("/team/developers", { method: "POST", body: { email, role: addRole, permissions: chosen } });
      setMsg({ tone: "ok", text: t("{email} is now {role}. They sign in at /admin with their normal VIBIN password and set up an authenticator.", { email, role: addRole === "admin" ? t("an admin") : t("a developer") }) });
      setEmail("");
      setLink(null);
      reload();
    });

  const savePerms = (m: Member) =>
    run(`save:${m.id}`, async () => {
      await cc(`/team/developers/${m.id}`, { method: "PATCH", body: { permissions: editPerms } });
      setEditing(null);
      setMsg({ tone: "ok", text: t("Permissions updated for {email}.", { email: m.email }) });
      reload();
    });

  const remove = (m: Member) => {
    if (!window.confirm(t("Remove {role} access for {email}? They keep their normal VIBIN account but lose admin access immediately.", { role: m.role, email: m.email }))) return;
    void run(`rm:${m.id}`, async () => {
      await cc(`/team/developers/${m.id}`, { method: "DELETE" });
      setMsg({ tone: "ok", text: t("{email} no longer has admin access.", { email: m.email }) });
      reload();
    });
  };

  /** Lock someone out right now (every session ends, they cannot sign in) without taking their settings away: the owner can undo it. */
  const pause = (m: Member) => {
    if (!window.confirm(t("Pause {name} now? They are signed out everywhere at once and cannot sign in again until you switch them back on. Their settings are kept.", { name: m.displayName }))) return;
    void run(`pause:${m.id}`, async () => {
      await cc(`/users/${m.id}/status`, { method: "POST", body: { status: "suspended", reason: "Paused by the owner from Team & security" } });
      setMsg({ tone: "ok", text: t("{name} is paused and signed out at once.", { name: m.displayName }) });
      reload();
    });
  };
  const resume = (m: Member) =>
    run(`resume:${m.id}`, async () => {
      await cc(`/users/${m.id}/status`, { method: "POST", body: { status: "active" } });
      setMsg({ tone: "ok", text: t("{name} can sign in again.", { name: m.displayName }) });
      reload();
    });

  /** What no team member can ever open, whatever the owner ticks: the pages the menu marks "owner" (read from the menu itself, so it cannot go out of date). */
  const ownerOnly = HUBS.flatMap((h) => h.tabs.filter((tab) => tab.need === "owner").map((tab) => t(tab.label)));

  const revokeInvite = (i: Invite) =>
    run(`inv:${i.id}`, async () => {
      await cc(`/team/invites/${i.id}`, { method: "DELETE" });
      reload();
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <PageTitle title={t("Team / Developers")} />
      {msg && (
        <div
          role={msg.tone === "error" ? "alert" : "status"}
          className={`mb-4 rounded-md border px-3 py-2 text-[13px] ${
            msg.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {msg.text}
        </div>
      )}

      {isOwner && (
        <Panel
          title={t("No team member can do this, whatever you tick")}
          subtitle={t("Admins and developers only get what you tick for them. The following is never for them: the server checks this on every request, not just the buttons on screen.")}
          className="mb-5"
        >
          <ul className="flex flex-wrap gap-1.5" data-owner-only>
            {ownerOnly.map((x) => (
              <li key={x}>
                <Badge tone="slate">{x}</Badge>
              </li>
            ))}
            <li>
              <Badge tone="slate">{t("The server code and the admin screens")}</Badge>
            </li>
            <li>
              <Badge tone="slate">{t("All keys and passwords of the site")}</Badge>
            </li>
          </ul>
          <p className="mt-3 text-[13px] text-slate-600">
            {t("Team members cannot make their own rights bigger and can never change yours.")} {t("You can always pause someone (out at once, you can switch them back on later) or remove them.")} {t("Before someone gets access, the site makes a safety backup by itself.")}
          </p>
        </Panel>
      )}

      <Panel
        title={t("People with admin access")}
        subtitle={t("The owner always has full control and can't be changed here. Admins and developers only get what is ticked. Roles are set per account under Users.")}
        bodyClassName="p-0"
        className="mb-5"
      >
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>{t("Person")}</Th>
                <Th>{t("Role")}</Th>
                <Th>{t("Can do")}</Th>
                <Th>{t("Since")}</Th>
                <Th>{""}</Th>
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => (
                <Tr key={m.id}>
                  <Td>
                    <div className="font-medium text-slate-900">
                      {m.displayName} {m.isYou && <span className="text-xs font-normal text-slate-400">{t("(you)")}</span>}
                    </div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                    {m.status !== "active" && (
                      <div className="mt-1">
                        <Badge tone="amber">{t("Paused")}</Badge>
                      </div>
                    )}
                  </Td>
                  <Td>
                    <RoleBadge role={m.role} />
                  </Td>
                  <Td>
                    {m.role === "owner" ? (
                      <span className="text-xs text-slate-500">{t("Everything")}</span>
                    ) : editing === m.id ? (
                      <div className="min-w-[280px] py-1">
                        <PermPicker catalogue={data.permissionCatalogue} assignable={data.assignable} value={editPerms} onChange={setEditPerms} />
                      </div>
                    ) : m.permissions.length ? (
                      <div className="flex flex-wrap gap-1">
                        {m.permissions.map((p) => (
                          <Badge key={p} tone="slate">
                            {label(p)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">{t("No permissions: can sign in but sees nothing")}</span>
                    )}
                  </Td>
                  <Td>{fmtDate(m.createdAt)}</Td>
                  <Td>
                    {m.role !== "owner" && m.manageable && (
                      <div className="flex justify-end gap-1.5">
                        {editing === m.id ? (
                          <>
                            <Btn variant="primary" className="!py-1 !text-xs" loading={busy === `save:${m.id}`} onClick={() => void savePerms(m)}>
                              {t("Save")}
                            </Btn>
                            <Btn className="!py-1 !text-xs" onClick={() => setEditing(null)}>
                              {t("Cancel")}
                            </Btn>
                          </>
                        ) : (
                          <>
                            <Btn
                              className="!py-1 !text-xs"
                              onClick={() => {
                                setEditing(m.id);
                                setEditPerms(m.permissions);
                              }}
                            >
                              {t("Permissions")}
                            </Btn>
                            {isOwner &&
                              (m.status === "active" ? (
                                <Btn className="!py-1 !text-xs" loading={busy === `pause:${m.id}`} onClick={() => pause(m)}>
                                  {t("Pause")}
                                </Btn>
                              ) : (
                                <Btn className="!py-1 !text-xs" loading={busy === `resume:${m.id}`} onClick={() => void resume(m)}>
                                  {t("Resume")}
                                </Btn>
                              ))}
                            <Btn variant="danger" className="!py-1 !text-xs" loading={busy === `rm:${m.id}`} onClick={() => remove(m)}>
                              {t("Remove")}
                            </Btn>
                          </>
                        )}
                      </div>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Panel>

      <Panel
        title={t("Invite or add a team member")}
        subtitle={
          isOwner
            ? t("Create a one-time link to send them, or add someone who already has a VIBIN account.")
            : t("You can only hand out permissions you hold yourself.")
        }
        className="mb-5"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("Email address")}>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="developer@example.com"
                className="w-full min-w-[260px]"
                autoComplete="off"
              />
            </Field>
            <Field label={t("Role (for “Add existing account”)")}>
              <Select
                value={addRole}
                onChange={(e) => {
                  const r = e.target.value as "developer" | "admin";
                  setAddRole(r);
                  setPerms((data.presets[r] ?? []).filter((p) => data.assignable.includes(p)));
                }}
              >
                <option value="developer">{t("Developer")}</option>
                <option value="admin">{t("Admin (beheerder)")}</option>
              </Select>
            </Field>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Permissions")}</p>
            <PermPicker catalogue={data.permissionCatalogue} assignable={data.assignable} value={chosen} onChange={setPerms} />
            <p className="mt-2 text-xs text-slate-500">
              {t("Admins and developers never get access to users, settings, the credential vault, outreach or analytics, and they can't change the owner. Invitation links always create a developer; the owner can change anyone's role under Users. Protected files (login, permissions, deployment) stay owner-only even with \"Files: edit\".")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" disabled={!email.includes("@")} loading={busy === "invite"} onClick={() => void invite()}>
              {t("Create invite link")}
            </Btn>
            <Btn disabled={!email.includes("@")} loading={busy === "add"} onClick={() => void addExisting()}>
              {t("Add existing account")}
            </Btn>
          </div>

          {link && (
            <div className="rounded-md border border-brand-200 bg-brand-50 p-3 text-[13px]">
              <p className="font-semibold text-slate-800">{t("Invitation for")} {link.email}</p>
              <p className="mt-0.5 text-xs text-slate-600">
                {t("Send them this link yourself. It is shown only once, works once and expires in 7 days. No email is sent automatically.")}
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <code className="block min-w-0 flex-1 break-all rounded bg-white px-2 py-1.5 font-mono text-xs ring-1 ring-slate-200">
                  {link.url}
                </code>
                <Btn onClick={() => void copy()}>{copied ? t("Copied ✓") : "Copy link"}</Btn>
              </div>
            </div>
          )}
        </div>
      </Panel>

      <Panel title={t("Pending invitations")} bodyClassName="p-0">
        {data.invites.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-slate-500">{t("No open invitations.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t("Email")}</Th>
                  <Th>{t("Permissions")}</Th>
                  <Th>{t("Sent")}</Th>
                  <Th>{t("Expires")}</Th>
                  <Th>{""}</Th>
                </tr>
              </thead>
              <tbody>
                {data.invites.map((i) => (
                  <Tr key={i.id}>
                    <Td>{i.email}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {i.permissions.map((p) => (
                          <Badge key={p} tone="slate">
                            {label(p)}
                          </Badge>
                        ))}
                      </div>
                    </Td>
                    <Td>{fmtDate(i.createdAt)}</Td>
                    <Td>{fmtDate(i.expiresAt)}</Td>
                    <Td>
                      <div className="flex justify-end">
                        <Btn className="!py-1 !text-xs" loading={busy === `inv:${i.id}`} onClick={() => void revokeInvite(i)}>
                          {t("Revoke")}
                        </Btn>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
