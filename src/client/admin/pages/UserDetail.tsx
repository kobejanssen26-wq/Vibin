import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cc } from "../api";
import { useCan } from "../auth";
import { useResource } from "../lib";
import { RolePanel } from "../components/RolePanel";
import { RoleBadge } from "../roles";
import {
  Badge,
  Btn,
  ErrorNote,
  Field,
  Input,
  Loading,
  Panel,
  PageTitle,
  StatTile,
  Table,
  Td,
  Th,
  Tr,
  fmtDate,
  fmtDay,
  fmtNum,
} from "../ui";

import { t, word } from "../i18n";
interface Detail {
  user: {
    id: string;
    email: string;
    role: string;
    status: string;
    emailVerifiedAt: number | null;
    createdAt: number;
    updatedAt: number;
    displayName?: string | null;
    age?: number | null;
    locationLabel?: string | null;
    bio?: string | null;
  };
  /** Since when this person has two-step verification on; null when off. */
  twoStepSince: number | null;
  /** Admin/developer accounts: what they may open right now. Null for normal users and the owner. */
  staff: { permissions: string[] } | null;
  groups: {
    id: string;
    name: string;
    status: string;
    memberRole: string;
    memberStatus: string;
    joinedAt: number;
  }[];
  activity: { likes: number; passes: number; superlikes: number; total: number };
  plans: number;
  createdGroups: number;
  recentSwipes: {
    value: string;
    createdAt: number;
    title: string;
    category: string;
  }[];
  timeline: {
    name: string;
    activityId: string | null;
    groupId: string | null;
    createdAt: number;
  }[];
  moderationHistory: {
    action: string;
    reason: string | null;
    actorEmail: string | null;
    createdAt: number;
  }[];
}

const voteTone = (v: string) =>
  v === "like" ? "green" : v === "superlike" ? "lime" : "slate";

export function UserDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload } = useResource<Detail>(
    () => cc<Detail>(`/users/${id}`),
    id,
  );

  return (
    <>
      <PageTitle
        title={data?.user.displayName || t("User")}
        crumbs={
          <Link to="/admin/users" className="hover:underline">
            {t("← Users")}
          </Link>
        }
      />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-4">
          <Panel title={t("Account")}>
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
              <Row k={t("Email")}>{data.user.email}</Row>
              <Row k={t("User ID")}>
                <code className="font-mono text-xs">{data.user.id}</code>
              </Row>
              <Row k={t("Role")}>
                <RoleBadge role={data.user.role} />
              </Row>
              <Row k={t("Status")}>
                <Badge
                  tone={
                    (data.user.status === "active"
                      ? "green"
                      : data.user.status === "suspended"
                        ? "amber"
                        : "red") as never
                  }
                >
                  {data.user.status}
                </Badge>
              </Row>
              <Row k={t("Email verified")}>
                {data.user.emailVerifiedAt ? fmtDate(data.user.emailVerifiedAt) : "no"}
              </Row>
              <Row k={t("Two-step verification")}>{data.twoStepSince ? fmtDate(data.twoStepSince) : t("off")}</Row>
              <Row k={t("Joined")}>{fmtDate(data.user.createdAt)}</Row>
              <Row k={t("Location")}>{data.user.locationLabel || "—"}</Row>
              <Row k={t("Age")}>{data.user.age ?? "—"}</Row>
            </dl>
          </Panel>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatTile label={t("Groups")} value={fmtNum(data.groups.length)} />
            <StatTile label={t("Swipes")} value={fmtNum(data.activity.total)} />
            <StatTile
              label={t("Likes")}
              value={fmtNum(data.activity.likes + data.activity.superlikes)}
            />
            <StatTile label={t("Plans")} value={fmtNum(data.plans)} />
          </div>

          {data.user.role !== "owner" && (
            <RolePanel
              key={data.user.id}
              userId={data.user.id}
              email={data.user.email}
              role={data.user.role}
              status={data.user.status}
              emailVerified={!!data.user.emailVerifiedAt}
              permissions={data.staff?.permissions ?? null}
              onChanged={reload}
            />
          )}

          {data.user.role !== "owner" && (
            <UserActions
              id={data.user.id}
              email={data.user.email}
              status={data.user.status}
              createdGroups={data.createdGroups}
              twoStep={!!data.twoStepSince}
              onChanged={reload}
              onDeleted={() => nav("/admin/users")}
            />
          )}

          <Panel title={t("Groups · {groups}", { groups: data.groups.length })} bodyClassName="">
            <Table>
              <thead>
                <tr>
                  <Th>{t("Group")}</Th>
                  <Th>{t("Group status")}</Th>
                  <Th>{t("Member role")}</Th>
                  <Th>{t("Member status")}</Th>
                  <Th>{t("Joined")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.groups.length === 0 && (
                  <tr>
                    <Td className="py-4 text-center text-slate-400" >
                      {t("No memberships.")}
                    </Td>
                  </tr>
                )}
                {data.groups.map((g) => (
                  <Tr key={g.id}>
                    <Td>
                      <Link
                        to={`/admin/groups/${g.id}`}
                        className="text-brand-600 hover:underline"
                      >
                        {g.name}
                      </Link>
                    </Td>
                    <Td>{word(g.status)}</Td>
                    <Td>{g.memberRole}</Td>
                    <Td>{g.memberStatus}</Td>
                    <Td className="text-xs text-slate-500">
                      {fmtDay(g.joinedAt)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Panel>

          {data.moderationHistory.length > 0 && (
            <Panel title={t("Moderation history")} bodyClassName="">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Action")}</Th>
                    <Th>{t("Reason")}</Th>
                    <Th>{t("By")}</Th>
                    <Th>{t("When")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.moderationHistory.map((m, i) => (
                    <Tr key={i}>
                      <Td>
                        <Badge tone={m.action === "user.suspended" ? "amber" : "green"}>
                          {m.action === "user.suspended" ? "banned" : "reactivated"}
                        </Badge>
                      </Td>
                      <Td className="max-w-xs">{m.reason || "—"}</Td>
                      <Td className="text-xs text-slate-500">
                        {m.actorEmail || "—"}
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {fmtDate(m.createdAt)}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={t("Recent swipes")} bodyClassName="">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Activity")}</Th>
                    <Th>{t("Vote")}</Th>
                    <Th>{t("When")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentSwipes.length === 0 && (
                    <tr>
                      <Td className="py-4 text-center text-slate-400">
                        {t("No swipes.")}
                      </Td>
                    </tr>
                  )}
                  {data.recentSwipes.map((s, i) => (
                    <Tr key={i}>
                      <Td>{s.title}</Td>
                      <Td>
                        <Badge tone={voteTone(s.value) as never}>
                          {s.value === "nope" ? "pass" : s.value}
                        </Badge>
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {fmtDate(s.createdAt)}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>

            <Panel title={t("Event timeline")} bodyClassName="">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Event")}</Th>
                    <Th>{t("When")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.timeline.length === 0 && (
                    <tr>
                      <Td className="py-4 text-center text-slate-400">
                        {t("No tracked events yet.")}
                      </Td>
                    </tr>
                  )}
                  {data.timeline.map((t, i) => (
                    <Tr key={i}>
                      <Td className="font-mono text-xs">{t.name}</Td>
                      <Td className="text-xs text-slate-500">
                        {fmtDate(t.createdAt)}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-32 shrink-0 text-slate-500">{k}</dt>
      <dd className="text-slate-800">{children}</dd>
    </div>
  );
}

function UserActions({
  id,
  email,
  status,
  createdGroups,
  twoStep,
  onChanged,
  onDeleted,
}: {
  id: string;
  email: string;
  status: string;
  createdGroups: number;
  twoStep: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState<"status" | "delete" | "twostep" | null>(null);
  const owner = useCan()("owner");
  const [resetting, setResetting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pw, setPw] = useState("");
  const [statusAction, setStatusAction] = useState<"active" | "suspended" | null>(null);
  const [reason, setReason] = useState("");

  const setStatus = async (next: "active" | "suspended", statusReason: string) => {
    setBusy("status");
    setErr(null);
    try {
      await cc(`/users/${id}/status`, {
        method: "POST",
        body: { status: next, reason: statusReason.trim() || undefined },
      });
      setStatusAction(null);
      setReason("");
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const doTwoStepOff = async () => {
    setBusy("twostep");
    setErr(null);
    try {
      await cc(`/users/${id}/two-step-off`, { method: "POST", body: { password: pw } });
      setResetting(false);
      setPw("");
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    setBusy("delete");
    setErr(null);
    try {
      await cc(`/users/${id}`, { method: "DELETE", body: { password: pw } });
      onDeleted();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
      setBusy(null);
    }
  };

  return (
    <Panel title={t("Actions")} subtitle={t("Destructive — confirmation required")}>
      <div className="flex flex-wrap items-center gap-2">
        {status === "suspended" ? (
          <Btn
            variant="neutral"
            onClick={() => {
              setStatusAction("active");
              setReason("");
              setErr(null);
            }}
          >
            {t("Reactivate account…")}
          </Btn>
        ) : (
          <Btn
            variant="neutral"
            onClick={() => {
              setStatusAction("suspended");
              setReason("");
              setErr(null);
            }}
          >
            {t("Ban account…")}
          </Btn>
        )}
        {owner && twoStep && (
          <Btn
            variant="neutral"
            onClick={() => {
              setResetting((v) => !v);
              setConfirming(false);
              setPw("");
              setErr(null);
            }}
          >
            {t("Turn off two-step verification…")}
          </Btn>
        )}
        <Btn variant="danger" onClick={() => { setConfirming((v) => !v); setResetting(false); }}>
          {t("Delete account…")}
        </Btn>
      </div>

      {resetting && (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3">
          <p className="text-[13px] text-amber-900">
            {t("Only do this when you are sure it is really this person asking, for example because they lost their phone and their reserve codes. They get an e-mail about it.")}
          </p>
          <div className="mt-2 max-w-xs">
            <Field label={t("Confirm with your password")}>
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} className="w-full" />
            </Field>
          </div>
          <div className="mt-2 flex gap-2">
            <Btn variant="ghost" onClick={() => { setResetting(false); setPw(""); setErr(null); }}>
              {t("Cancel")}
            </Btn>
            <Btn variant="danger" loading={busy === "twostep"} disabled={!pw} onClick={() => void doTwoStepOff()}>
              {t("Turn it off")}
            </Btn>
          </div>
        </div>
      )}

      {statusAction && (
        <div
          className={`mt-3 rounded-md border p-3 ${
            statusAction === "suspended"
              ? "border-rose-200 bg-rose-50"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <p className="text-[13px] text-slate-700">
            {statusAction === "suspended" ? (
              <>
                {t("Ban")} <strong>{email}</strong>{t(". They will be unable to sign in until reactivated, and they get an e-mail with the reason you type here and how to disagree (EU Digital Services Act).")}
              </>
            ) : (
              <>
                {t("Reactivate")} <strong>{email}</strong>{t(". They will be able to sign in again.")}
              </>
            )}
          </p>
          <div className="mt-2 max-w-sm">
            <Field
              label={
                statusAction === "suspended"
                  ? t("Reason (required; mailed to this person and kept in the audit log)")
                  : t("Reason (optional, visible in the audit log)")
              }
            >
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  statusAction === "suspended"
                    ? t("e.g. harassment reported in group chat")
                    : t("e.g. appeal accepted")
                }
                className="w-full"
              />
            </Field>
          </div>
          <div className="mt-2 flex gap-2">
            <Btn
              variant="ghost"
              onClick={() => {
                setStatusAction(null);
                setReason("");
                setErr(null);
              }}
            >
              {t("Cancel")}
            </Btn>
            <Btn
              variant={statusAction === "suspended" ? "danger" : "primary"}
              loading={busy === "status"}
              disabled={statusAction === "suspended" && !reason.trim()}
              onClick={() => void setStatus(statusAction, reason)}
            >
              {statusAction === "suspended" ? t("Ban account") : t("Reactivate account")}
            </Btn>
          </div>
        </div>
      )}

      {confirming && (
        <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 p-3">
          <p className="text-[13px] text-rose-800">
            {t("Permanently delete")} <strong>{email}</strong>{t(". This also removes their memberships, votes, notifications")}
            {createdGroups > 0 && (
              <>
                {" "}
                {t("and")} <strong>{createdGroups}</strong>{" "}
                {createdGroups === 1 ? t("group they created (with that group's matches, plans and messages)") : t("groups they created (with those groups' matches, plans and messages)")}
              </>
            )}
            {t(". Analytics and audit history are kept (anonymised). This cannot be undone.")}
          </p>
          <div className="mt-2 max-w-xs">
            <Field label={t("Confirm with your password")}>
              <Input
                type="password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                className="w-full"
              />
            </Field>
          </div>
          <div className="mt-2 flex gap-2">
            <Btn
              variant="ghost"
              onClick={() => {
                setConfirming(false);
                setPw("");
                setErr(null);
              }}
            >
              {t("Cancel")}
            </Btn>
            <Btn
              variant="danger"
              loading={busy === "delete"}
              disabled={!pw}
              onClick={doDelete}
            >
              {t("Delete permanently")}
            </Btn>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-xs text-rose-600">{err}</p>}
    </Panel>
  );
}
