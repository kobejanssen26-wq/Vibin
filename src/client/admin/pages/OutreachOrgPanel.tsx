import { useEffect, useState } from "react";
import { AdminApiError, cc } from "../api";
import { useResource } from "../lib";
import { Badge, Btn, ErrorNote, Field, Input, Loading, Select, fmtDate } from "../ui";
import { MSG_LABEL, MSG_TONE, VERIFY_LABEL, VERIFY_TONE } from "./OutreachShared";
import { safeHref } from "../../lib/safe-url";

import { t, tr } from "../i18n";
interface Detail {
  org: {
    id: string;
    name: string;
    domain: string;
    websiteUrl: string;
    activityCount: number;
    discoveryStatus: string;
    discoveryNote: string | null;
    excluded: boolean;
    excludedReason: string | null;
    groupConfidence: "unchecked" | "high" | "medium" | "low";
    groupConfirmed: boolean;
  };
  group: { confidence: string; note: string | null; confirmed: boolean; reasons: { code: string; message: string }[] } | null;
  activities: {
    id: string;
    title: string;
    city: string | null;
    websiteUrl: string | null;
    webStatus: string | null;
    confidence: string;
    source: "domain" | "manual";
    included: boolean;
  }[];
  contacts: {
    id: string;
    email: string;
    kind: string;
    verification: string;
    sourceType: string;
    sourceUrl: string | null;
    domainMatches: number;
    mxOk: number | null;
    isPrimary: number;
    suppressed: boolean;
    note: string | null;
    role: string;
    activityId: string | null;
  }[];
  messages: {
    id: string;
    contactId: string | null;
    toEmail: string;
    subject: string;
    status: string;
    testMode: number;
    approvedAt: number | null;
    sentAt: number | null;
    error: string | null;
    createdAt: number;
  }[];
  events: { id: string; kind: string; body: string; createdAt: number }[];
  warnings: string[];
}
interface Preview {
  id: string;
  status: string;
  testMode: boolean;
  toEmail: string;
  subject: string;
  bodyText: string;
  finalText: string;
  hash: string;
  mode: "test" | "live";
  testInbox: string | null;
  blockers: { code: string; message: string }[];
  canApprove: boolean;
  context?: {
    scope?: { kind: string; activities: number; cities: string[] };
    activities: { id: string; title: string; websiteUrl: string | null; city: string | null }[];
    priorMessages: { id: string; toEmail: string; status: string; testMode: number; sentAt: number | null; createdAt: number }[];
    group: { confidence: string; confirmed: boolean; reasons: { code: string; message: string }[] } | null;
    sources: { contact: string | null; website: string | null; role: string | null };
  };
}

const EVENT_LABEL: Record<string, string> = {
  reply: t("Reply received"),
  note: t("Note"),
  bounce: "Bounce",
  complaint: t("Complaint"),
  opt_out: t("Objection / unsubscribe"),
  excluded: t("Exclusion"),
  contact_edited: t("Contact changed"),
};

const ROLE_LABEL: Record<string, string> = {
  unknown: t("Role unknown"),
  general: t("General (info@)"),
  sales: t("Commercial"),
  groups: t("Groups / events"),
  reservations: t("Reservations"),
  other: t("Other"),
};
const GROUP_LABEL: Record<string, string> = { high: t("Certainly one organisation"), medium: t("Probably one organisation"), low: t("Uncertain"), unchecked: t("Not reviewed yet") };
const GROUP_TONE: Record<string, string> = { high: "green", medium: "blue", low: "amber", unchecked: "slate" };

function errText(e: unknown): string {
  if (e instanceof AdminApiError) {
    const r = (e.details as { reasons?: { message: string }[]; blockers?: string[] } | undefined);
    const extra = r?.reasons?.map((x) => x.message).join(" ") || r?.blockers?.join(" ");
    return extra && !e.message.includes(extra) ? `${e.message} ${extra}` : e.message;
  }
  return e instanceof Error ? e.message : t("Failed.");
}

export function OrgPanel({ orgId, onClose, onChanged }: { orgId: string; onClose: () => void; onChanged: () => void }) {
  const { data, loading, error, reload } = useResource<Detail>(() => cc<Detail>(`/outreach/orgs/${orgId}`), `org-${orgId}`);
  const [msgId, setMsgId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setNotice(null);
    try {
      const m = await fn();
      if (m) setNotice(m);
      reload();
      onChanged();
    } catch (e) {
      setNotice(errText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // open the most recent actionable message automatically
  useEffect(() => {
    if (!data || msgId) return;
    const m = data.messages.find((x) => ["draft", "approved", "failed", "queued"].includes(x.status));
    if (m) setMsgId(m.id);
  }, [data, msgId]);

  const [newEmail, setNewEmail] = useState("");
  const [newSource, setNewSource] = useState("");
  const [eventKind, setEventKind] = useState("reply");
  const [eventBody, setEventBody] = useState("");
  const [exclReason, setExclReason] = useState("");

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside
        className="h-full w-full max-w-3xl overflow-y-auto bg-slate-50 p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={t("Provider")}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-900">{data?.org.name ?? "…"}</h2>
            {data && (
              <a
                href={/^https?:/i.test(data.org.websiteUrl) ? data.org.websiteUrl : `https://${data.org.websiteUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-brand-600 hover:underline"
              >
                {data.org.domain} ↗
              </a>
            )}
          </div>
          <Btn variant="ghost" onClick={onClose}>{t("Close ✕")}</Btn>
        </div>

        {error && <ErrorNote message={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {notice && <p className="mb-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800">{notice}</p>}

        {data && (
          <div className="space-y-4">
            {data.warnings.length > 0 && (
              <ul className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
                {data.warnings.map((w) => <li key={w}>⚠ {tr(w)}</li>)}
              </ul>
            )}

            <Section title={t("Grouping and activities")}>
              <GroupBox data={data} orgId={orgId} busy={busy} act={act} />
            </Section>

            <Section title={t("Contact addresses")}>
              {data.contacts.length === 0 && (
                <p className="text-[13px] text-slate-500">
                  {t("No address known (")}{tr(data.org.discoveryNote ?? data.org.discoveryStatus)}{t("). Add one below with the source.")}
                </p>
              )}
              <div className="space-y-2">
                {data.contacts.map((c) => (
                  <div key={c.id} className="rounded-md border border-slate-200 bg-white p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px]">{c.email}</span>
                      {c.isPrimary ? <Badge tone="blue">{t("primary")}</Badge> : null}
                      {c.suppressed ? <Badge tone="red">{t("on exclusion list")}</Badge> : null}
                      {c.mxOk === 0 ? <Badge tone="red">{t("domain receives no mail")}</Badge> : null}
                      {!c.domainMatches ? <Badge tone="amber">{t("different domain than website")}</Badge> : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <Select value={c.kind} onChange={(e) => act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "PUT", body: { kind: e.target.value } }); })}>
                        <option value="generic">{t("General business address")}</option>
                        <option value="personal">{t("Personal address")}</option>
                        <option value="unknown">{t("Unknown")}</option>
                      </Select>
                      <Select
                        value={c.verification}
                        onChange={(e) => act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "PUT", body: { verification: e.target.value } }); })}
                      >
                        {Object.entries(VERIFY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                      <Badge tone={(VERIFY_TONE[c.verification] ?? "slate") as never}>{VERIFY_LABEL[c.verification]}</Badge>
                      <Select value={c.role} title={t("What is this address for?")} onChange={(e) => act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "PUT", body: { role: e.target.value } }); })}>
                        {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                      {data.activities.length > 1 && (
                        <Select
                          value={c.activityId ?? ""}
                          title={t("Only mention this activity in the mail to this address")}
                          onChange={(e) => act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "PUT", body: { activityId: e.target.value || null } }); })}
                        >
                          <option value="">{t("All chosen activities")}</option>
                          {data.activities.map((a) => <option key={a.id} value={a.id}>{t("Only:")} {a.title}</option>)}
                        </Select>
                      )}
                      {c.sourceUrl && (
                        <a href={safeHref(c.sourceUrl)} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">
                          {t("Open source ↗")}
                        </a>
                      )}
                      {!c.isPrimary && (
                        <Btn variant="ghost" className="!px-2 !py-0.5" onClick={() => act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "PUT", body: { isPrimary: true } }); })}>
                          {t("Make primary")}
                        </Btn>
                      )}
                      <Btn
                        variant="ghost"
                        className="!px-2 !py-0.5 text-rose-600"
                        onClick={() => window.confirm(t("Delete address {email}? Drafts for this address will be cancelled.", { email: c.email })) && act(async () => { await cc(`/outreach/contacts/${c.id}`, { method: "DELETE" }); })}
                      >
                        {t("Delete")}
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                <Input placeholder="e-mailadres" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                <Input placeholder={t("source URL (page where you saw the address)")} value={newSource} onChange={(e) => setNewSource(e.target.value)} />
                <Btn
                  disabled={!newEmail || !newSource || busy}
                  onClick={() => act(async () => {
                    await cc(`/outreach/orgs/${orgId}/contacts`, { method: "POST", body: { email: newEmail, sourceUrl: newSource } });
                    setNewEmail("");
                    setNewSource("");
                    return t("Address added (unverified: check the source and then mark it as checked).");
                  })}
                >
                  {t("Add")}
                </Btn>
              </div>
            </Section>

            <Section title="E-mail">
              {msgId ? (
                <MessagePreview
                  key={msgId}
                  messageId={msgId}
                  onChanged={() => { reload(); onChanged(); }}
                  onGone={() => setMsgId(null)}
                />
              ) : (
                <div className="space-y-2">
                  <p className="text-[13px] text-slate-600">{t("No draft for this provider yet.")}</p>
                  <Btn
                    variant="primary"
                    disabled={busy || data.contacts.length === 0 || data.org.excluded}
                    onClick={() => act(async () => {
                      const r = await cc<{ messageId: string }>(`/outreach/orgs/${orgId}/prepare`, { method: "POST", body: {} });
                      setMsgId(r.messageId);
                    })}
                  >
                    {t("Prepare draft")}
                  </Btn>
                </div>
              )}
            </Section>

            <Section title={t("Send history and replies")}>
              <ul className="space-y-1.5 text-[13px]">
                {data.messages.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={(MSG_TONE[m.status] ?? "slate") as never}>{MSG_LABEL[m.status]}{m.testMode ? " (test)" : ""}</Badge>
                    <span className="font-mono text-xs">{m.toEmail}</span>
                    <span className="text-xs text-slate-400">{fmtDate(m.sentAt ?? m.createdAt)}</span>
                    {m.error && <span className="text-xs text-rose-600">{tr(m.error)}</span>}
                    <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setMsgId(m.id)}>{t("view")}</button>
                  </li>
                ))}
                {data.events.map((ev) => (
                  <li key={ev.id} className="text-slate-700">
                    <span className="font-semibold">{EVENT_LABEL[ev.kind] ?? ev.kind}</span>{" "}
                    <span className="text-xs text-slate-400">{fmtDate(ev.createdAt)}</span>
                    {ev.body && <div className="whitespace-pre-wrap text-xs text-slate-600">{tr(ev.body)}</div>}
                  </li>
                ))}
                {data.messages.length === 0 && data.events.length === 0 && <li className="text-slate-400">{t("Nothing yet.")}</li>}
              </ul>
              <div className="mt-3 grid gap-2 md:grid-cols-[170px_1fr_auto]">
                <Select value={eventKind} onChange={(e) => setEventKind(e.target.value)}>
                  <option value="reply">{t("Reply received")}</option>
                  <option value="note">{t("Note")}</option>
                  <option value="bounce">Bounce</option>
                  <option value="complaint">{t("Complaint")}</option>
                  <option value="opt_out">{t("Objection / unsubscribe")}</option>
                </Select>
                <Input placeholder={t("what was said / what happened?")} value={eventBody} onChange={(e) => setEventBody(e.target.value)} />
                <Btn
                  disabled={busy}
                  onClick={() => {
                    if (["bounce", "complaint", "opt_out"].includes(eventKind) &&
                      !window.confirm(t("This puts the address on the exclusion list and cancels open messages. Continue?"))) return;
                    void act(async () => {
                      await cc(`/outreach/events`, { method: "POST", body: { orgId, kind: eventKind, body: eventBody } });
                      setEventBody("");
                      return t("Recorded.");
                    });
                  }}
                >
                  {t("Record")}
                </Btn>
              </div>
            </Section>

            <Section title={t("Exclude")}>
              {data.org.excluded ? (
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <Badge tone="red">{t("excluded")}</Badge> {data.org.excludedReason}
                  <Btn onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/exclude`, { method: "PUT", body: { excluded: false } }); })}>
                    {t("Lift exclusion")}
                  </Btn>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Input placeholder={t("reason (optional)")} value={exclReason} onChange={(e) => setExclReason(e.target.value)} className="w-64" />
                  <Btn
                    variant="danger"
                    disabled={busy}
                    onClick={() => act(async () => {
                      const r = await cc<{ cancelled: number }>(`/outreach/orgs/${orgId}/exclude`, { method: "PUT", body: { excluded: true, reason: exclReason } });
                      return t("Excluded. {cancelled} open message(s) cancelled.", { cancelled: r.cancelled });
                    })}
                  >
                    {t("Exclude from outreach")}
                  </Btn>
                </div>
              )}
              <div className="mt-2">
                <Btn variant="ghost" disabled={busy || data.org.excluded} onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/recheck`, { method: "POST", body: {} }); return t("Back in the queue for a new check of the website."); })}>
                  {t("Check the website again")}
                </Btn>
              </div>
            </Section>
          </div>
        )}
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function MessagePreview({ messageId, onChanged, onGone }: { messageId: string; onChanged: () => void; onGone: () => void }) {
  const { data, loading, error, reload } = useResource<Preview>(() => cc<Preview>(`/outreach/messages/${messageId}`), `msg-${messageId}`);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setSubject(data.subject);
      setBody(data.bodyText);
    }
  }, [data?.id, data?.hash]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const editable = data.status === "draft" || data.status === "approved";
  const dirty = subject !== data.subject || body !== data.bodyText;
  const sendable = editable && data.canApprove && !dirty;

  const act = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setNotice(null);
    try {
      const m = await fn();
      if (m) setNotice(m);
      reload();
      onChanged();
    } catch (e) {
      setNotice(errText(e));
      reload();
    } finally {
      setBusy(false);
    }
  };

  const target =
    data.mode === "live"
      ? t("REAL to {toEmail}", { toEmail: data.toEmail })
      : data.testInbox
        ? t("TEST: to {testInbox} (never to {toEmail})", { testInbox: data.testInbox, toEmail: data.toEmail })
        : t("DRY RUN: nothing is sent");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Badge tone={(MSG_TONE[data.status] ?? "slate") as never}>{MSG_LABEL[data.status]}</Badge>
        {data.testMode ? <Badge tone="blue">{t("test message")}</Badge> : <Badge tone="red">{t("real message")}</Badge>}
        <span className="text-slate-600">{t("To:")} <span className="font-mono">{data.toEmail}</span></span>
      </div>

      {data.blockers.length > 0 && (
        <ul className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">
          {data.blockers.map((b) => <li key={b.code + b.message}>⛔ {tr(b.message)}</li>)}
        </ul>
      )}

      {data.context && <MessageContext ctx={data.context} />}

      <Field label={t("Subject")}>
        <Input value={subject} disabled={!editable} onChange={(e) => setSubject(e.target.value)} className="w-full" />
      </Field>
      <Field label={t("Text (the unsubscribe line and your company details are added automatically)")}>
        <textarea
          value={body}
          disabled={!editable}
          onChange={(e) => setBody(e.target.value)}
          rows={12}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px] text-slate-900 disabled:bg-slate-50"
        />
      </Field>
      <details className="rounded-md border border-slate-200 bg-white p-2.5">
        <summary className="cursor-pointer text-[13px] font-semibold text-slate-700">{t("Full e-mail as the recipient gets it")}</summary>
        <pre className="mt-2 whitespace-pre-wrap text-[12px] text-slate-700">{data.finalText}</pre>
      </details>

      {notice && <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-800">{notice}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <Btn
            disabled={busy || !dirty}
            onClick={() => act(async () => {
              await cc(`/outreach/messages/${messageId}`, { method: "PUT", body: { subject, bodyText: body } });
              return t("Saved. Earlier approval was withdrawn; review and approve again.");
            })}
          >
            {t("Save changes")}
          </Btn>
        )}
        {editable && data.status === "draft" && (
          <Btn
            disabled={busy || !sendable}
            onClick={() => act(async () => {
              await cc(`/outreach/messages/${messageId}/approve`, { method: "POST", body: { hash: data.hash } });
              return t("Approved. Nothing has been sent yet.");
            })}
          >
            {t("Approve")}
          </Btn>
        )}
        {data.status === "approved" && (
          <Btn disabled={busy} onClick={() => act(async () => { await cc(`/outreach/messages/${messageId}/unapprove`, { method: "POST", body: {} }); })}>
            {t("Withdraw approval")}
          </Btn>
        )}
        {editable && (
          <Btn
            variant="primary"
            disabled={busy || !sendable}
            onClick={() => {
              if (!window.confirm(t("Approve and send? {target} Subject: {subject}", { target, subject: data.subject }))) return;
              void act(async () => {
                const r = await cc<{ test: boolean; dryRun: boolean; queued?: boolean }>(`/outreach/messages/${messageId}/send`, { method: "POST", body: { hash: data.hash } });
                if (r.queued) return t("Daily limit reached: the message is in the queue and will be sent automatically as soon as it can.");
                return r.dryRun ? t("Dry run finished: nothing was sent.") : r.test ? t("Test message sent to the test inbox.") : t("Sent.");
              });
            }}
          >
            {t("Approve and send")}
          </Btn>
        )}
        {data.status === "failed" && (
          <Btn disabled={busy} onClick={() => act(async () => { await cc(`/outreach/messages/${messageId}/retry`, { method: "POST", body: {} }); return t("Ready for a new attempt: review and send again."); })}>
            {t("Try again")}
          </Btn>
        )}
        {["draft", "approved", "queued", "failed"].includes(data.status) && (
          <Btn variant="ghost" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/messages/${messageId}/cancel`, { method: "POST", body: {} }); onGone(); })}>
            {t("Cancel")}
          </Btn>
        )}
      </div>
      <p className="text-[12px] text-slate-500">{t("Sending mode:")} {target}</p>
    </div>
  );
}


type ActFn = (fn: () => Promise<string | void>) => Promise<void>;

/** Why these activities are grouped, which of them go in the mail, and the owner's override. */
function GroupBox({ data, orgId, busy, act }: { data: Detail; orgId: string; busy: boolean; act: ActFn }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; title: string; city: string | null; orgName: string | null }[]>([]);
  const conf = data.org.groupConfidence;
  const needsConfirm = conf === "low" && !data.org.groupConfirmed;
  const includedCount = data.activities.filter((a) => a.included).length;

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      cc<{ rows: typeof hits }>(`/outreach/activity-search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => setHits(r.rows))
        .catch(() => setHits([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Badge tone={(GROUP_TONE[conf] ?? "slate") as never}>{GROUP_LABEL[conf] ?? conf}</Badge>
        {data.org.groupConfirmed && <Badge tone="green">{t("confirmed by you")}</Badge>}
        <span className="text-slate-500">{includedCount} {t("of")} {data.activities.length} {t("activities in the mail")}</span>
      </div>
      {data.group && data.group.reasons.length > 0 && (
        <ul className="text-[13px] text-slate-600">
          {data.group.reasons.map((r) => <li key={r.code}>• {tr(r.message)}</li>)}
        </ul>
      )}
      {needsConfirm && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {t("Check the list below (untick what does not belong) and then confirm. As long as this is uncertain, no message can be approved.")}
        </p>
      )}

      <ul className="space-y-1 text-[13px]">
        {data.activities.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-slate-800">
              <input
                type="checkbox"
                checked={a.included}
                disabled={busy}
                onChange={(e) => act(async () => {
                  const r = await cc<{ refreshed: number }>(`/outreach/orgs/${orgId}/activities`, { method: "PUT", body: { included: { [a.id]: e.target.checked } } });
                  return r.refreshed ? t("Selection saved. The draft was written again: review and approve it again.") : t("Selection saved.");
                })}
              />
              {a.title}
            </label>
            {a.city ? <span className="text-slate-400">· {a.city}</span> : null}
            {a.source === "manual" && <Badge tone="blue">{t("linked by hand")}</Badge>}
            {a.confidence === "low" && <Badge tone="amber">{t("fits less well")}</Badge>}
            {a.webStatus && a.webStatus !== "alive" ? <span className="text-xs text-amber-600">({a.webStatus})</span> : null}
            {a.source === "manual" && (
              <Btn variant="ghost" className="!px-2 !py-0.5 text-rose-600" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/activities/${a.id}`, { method: "DELETE" }); })}>
                {t("Unlink")}
              </Btn>
            )}
          </li>
        ))}
        {data.org.activityCount > data.activities.length && (
          <li className="text-xs text-slate-400">+{data.org.activityCount - data.activities.length} {t("more (not shown)")}</li>
        )}
      </ul>

      <div>
        <Input placeholder={t("Link an activity: search by title or id")} value={q} onChange={(e) => setQ(e.target.value)} className="w-full" />
        {hits.length > 0 && (
          <ul className="mt-1 divide-y divide-slate-100 rounded-md border border-slate-200 bg-white text-[13px]">
            {hits.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                <span className="min-w-0 truncate">
                  {h.title}
                  <span className="text-slate-400"> · {h.city ?? "?"}{h.orgName ? t("· now at {orgName}", { orgName: h.orgName }) : ""}</span>
                </span>
                <Btn
                  className="!px-2 !py-0.5"
                  disabled={busy || data.activities.some((a) => a.id === h.id)}
                  onClick={() => act(async () => {
                    await cc(`/outreach/orgs/${orgId}/activities/link`, { method: "POST", body: { activityId: h.id } });
                    setQ("");
                    return t("Linked. The activity itself was not changed.");
                  })}
                >
                  {t("Link")}
                </Btn>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {!data.org.groupConfirmed ? (
          <Btn variant={needsConfirm ? "primary" : "neutral"} disabled={busy} onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/group`, { method: "POST", body: { action: "confirm" } }); return t("Grouping confirmed."); })}>
            {t("This is one organisation, confirm")}
          </Btn>
        ) : (
          <Btn variant="neutral" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/group`, { method: "POST", body: { action: "unconfirm" } }); return t("Confirmation withdrawn."); })}>
            {t("Withdraw confirmation")}
          </Btn>
        )}
        {!data.org.groupConfirmed && (
          <Btn variant="ghost" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/orgs/${orgId}/group`, { method: "POST", body: { action: "reassess" } }); return t("Reviewed again."); })}>
            {t("Review again")}
          </Btn>
        )}
      </div>
    </div>
  );
}

/** What the owner needs to know before approving: which activities, why grouped, sources, earlier contact. */
function MessageContext({ ctx }: { ctx: NonNullable<Preview["context"]> }) {
  const prior = ctx.priorMessages;
  return (
    <details open className="rounded-md border border-slate-200 bg-white p-2.5 text-[13px]">
      <summary className="cursor-pointer font-semibold text-slate-700">
        {t("This message mentions")} {ctx.activities.length === 0 ? t("no specific activities") : ctx.activities.length === 1 ? t("1 activity") : t("{n} activities", { n: ctx.activities.length })}
      </summary>
      <div className="mt-2 space-y-2 text-slate-700">
        {ctx.scope && (
          <p className="font-medium text-slate-800">
            {t("This mail is about:")}{" "}
            {({
              one_activity: t("one activity"),
              several_activities_one_location: t("{activities} activities at the same location", { activities: ctx.scope.activities }),
              several_locations: t("{activities} activities at different locations ({cities})", { activities: ctx.scope.activities, cities: ctx.scope.cities.join(", ") }),
              several_unknown_location: t("{activities} activities (locations unknown)", { activities: ctx.scope.activities }),
            } as Record<string, string>)[ctx.scope.kind] ?? "—"}
          </p>
        )}
        {ctx.activities.length > 0 && (
          <ul>
            {ctx.activities.map((a) => (
              <li key={a.id}>
                • {a.title}
                {a.websiteUrl && /^https?:/i.test(a.websiteUrl) ? (
                  <a href={safeHref(a.websiteUrl)} target="_blank" rel="noopener noreferrer" className="ml-1 text-brand-600 hover:underline">{t("source ↗")}</a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {ctx.group && (
          <div>
            <Badge tone={(GROUP_TONE[ctx.group.confidence] ?? "slate") as never}>{GROUP_LABEL[ctx.group.confidence] ?? ctx.group.confidence}</Badge>
            {ctx.group.confirmed && <Badge tone="green">{t("confirmed")}</Badge>}
            <ul className="mt-1 text-slate-600">{ctx.group.reasons.map((r) => <li key={r.code}>• {tr(r.message)}</li>)}</ul>
          </div>
        )}
        <p className="text-slate-600">
          {t("Address")}{ctx.sources.role ? ` (${ROLE_LABEL[ctx.sources.role] ?? ctx.sources.role})` : ""} {t("found on:")}{" "}
          {ctx.sources.contact ? (
            <a href={ctx.sources.contact} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">{ctx.sources.contact} ↗</a>
          ) : t("unknown")}
        </p>
        <p className="text-slate-600">
          {t("Earlier contact with this provider:")}{" "}
          {prior.length === 0 ? t("none.") : prior.map((m) => `${m.toEmail} (${MSG_LABEL[m.status] ?? m.status}${m.testMode ? ", test" : ""})`).join("; ")}
        </p>
      </div>
    </details>
  );
}
