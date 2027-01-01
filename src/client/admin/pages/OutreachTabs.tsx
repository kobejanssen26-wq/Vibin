import { useEffect, useState } from "react";
import { AdminApiError, cc } from "../api";
import { useResource } from "../lib";
import { MSG_LABEL, MSG_TONE } from "./OutreachShared";
import { Badge, Btn, ErrorNote, Field, Input, Loading, Pager, Panel, Select, Table, Td, Th, Tr, fmtDate, fmtNum } from "../ui";

import { t, tr, word } from "../i18n";
function errText(e: unknown): string {
  if (e instanceof AdminApiError) {
    const d = e.details as { blockers?: string[]; reasons?: { message: string }[] } | undefined;
    const extra = d?.blockers?.join(" ") || d?.reasons?.map((r) => r.message).join(" ");
    return extra ? `${e.message} ${extra}` : e.message;
  }
  return e instanceof Error ? e.message : t("Failed.");
}

/* ------------------------------- campaign -------------------------------- */

interface CampaignPreview {
  mode: "test" | "live";
  approvedTotal: number;
  checked: number;
  ready: number;
  skippedCount: number;
  skipped: { id: string; toEmail: string; org: string | null; reasons: { code: string; message: string }[] }[];
  sample: { id: string; toEmail: string; org: string | null }[];
  warnings: string[];
  pace: { perRun: number; everyMinutes: number; dailyCap: number; perDay: number };
  estimatedDays: number;
}
interface CampaignRow {
  id: string;
  name: string;
  status: string;
  testMode: boolean;
  total: number;
  sent: number;
  pending: number;
  failed: number;
  cancelled: number;
  createdAt: number;
}

export function OutreachCampaign({ onChanged }: { onChanged: () => void }) {
  const preview = useResource<CampaignPreview>(() => cc<CampaignPreview>("/outreach/campaign/preview"), "camp-preview");
  const list = useResource<{ rows: CampaignRow[] }>(() => cc<{ rows: CampaignRow[] }>("/outreach/campaigns"), "camp-list");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const act = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setNotice(null);
    try {
      const m = await fn();
      if (m) setNotice(m);
      preview.reload();
      list.reload();
      onChanged();
    } catch (e) {
      setNotice(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const p = preview.data;
  return (
    <div className="space-y-4">
      <Panel
        title={t("Controlled launch campaign")}
        subtitle={t("Only messages that you approved separately and that have not been sent yet go into the queue. Every message is checked again just before sending.")}
        right={<Btn onClick={() => preview.reload()}>{t("Refresh")}</Btn>}
      >
        {preview.error && <ErrorNote message={preview.error} onRetry={preview.reload} />}
        {preview.loading && !p && <Loading />}
        {p && (
          <div className="space-y-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={p.mode === "live" ? "red" : "blue"}>{p.mode === "live" ? "LIVE" : "TESTMODUS"}</Badge>
              <span>
                <b>{fmtNum(p.approvedTotal)}</b> {t("approved ·")} <b>{fmtNum(p.ready)}</b> {t("ready ·")} <b>{fmtNum(p.skippedCount)}</b> {t("skipped")}
              </span>
              <span className="text-slate-500">
                {t("Pace:")} {p.pace.perRun} per {p.pace.everyMinutes} min, max {p.pace.dailyCap} {t("per day")}
                {p.estimatedDays > 0 ? ` (${p.estimatedDays === 1 ? t("± 1 day") : t("± {n} days", { n: p.estimatedDays })})` : ""}
              </span>
            </div>
            {p.warnings.length > 0 && (
              <ul className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
                {p.warnings.map((w) => <li key={w}>⚠ {tr(w)}</li>)}
              </ul>
            )}
            {p.skipped.length > 0 && (
              <details open>
                <summary className="cursor-pointer font-semibold text-slate-700">{t("Skipped (")}{p.skippedCount})</summary>
                <ul className="mt-1 space-y-1">
                  {p.skipped.map((s) => (
                    <li key={s.id} className="text-slate-600">
                      <span className="font-mono text-xs">{s.toEmail}</span> {s.org ? `(${s.org})` : ""}:{" "}
                      <span className="text-rose-600">{s.reasons.map((r) => tr(r.message)).join(" ")}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <details>
              <summary className="cursor-pointer font-semibold text-slate-700">{t("Recipients that will be sent to (")}{p.ready})</summary>
              <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                {p.sample.map((s) => <li key={s.id}><span className="font-mono">{s.toEmail}</span> {s.org ? `· ${s.org}` : ""}</li>)}
                {p.ready > p.sample.length && <li className="text-slate-400">{t("… and")} {p.ready - p.sample.length} {t("more")}</li>}
              </ul>
            </details>
            <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
              <Field label={t("Name of the campaign")}>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Launch Flanders — wave 1")} className="w-72" />
              </Field>
              <Btn
                variant="primary"
                disabled={busy || p.approvedTotal === 0 || name.trim().length < 2}
                onClick={() => {
                  const live = p.mode === "live";
                  const msg = `${live ? t("Start the REAL campaign?") : t("Start the TEST campaign?")}\n\n${t("{approved} approved, {skipped} will be skipped.", { approved: p.approvedTotal, skipped: p.skippedCount })}\n${t("Pace: {perRun} per {minutes} min, max {cap} per day.", { perRun: p.pace.perRun, minutes: p.pace.everyMinutes, cap: p.pace.dailyCap })}`;
                  if (!window.confirm(msg)) return;
                  void act(async () => {
                    await cc("/outreach/campaign/start", { method: "POST", body: { name: name.trim(), expectedCount: p.approvedTotal } });
                    setName("");
                    return t("Campaign started. Messages are sent in doses.");
                  });
                }}
              >
                {t("Start campaign")}
              </Btn>
            </div>
          </div>
        )}
        {notice && <p className="mt-2 text-[13px] text-slate-800">{notice}</p>}
      </Panel>

      <Panel title={t("Campaigns")} bodyClassName="">
        {list.loading && !list.data && <Loading />}
        {list.data && (
          <Table>
            <thead>
              <tr><Th>{t("Name")}</Th><Th>Status</Th><Th>{t("Sent out")}</Th><Th>{t("Queued")}</Th><Th>{t("Error")}</Th><Th>{t("Started")}</Th><Th /></tr>
            </thead>
            <tbody>
              {list.data.rows.length === 0 && <tr><Td className="py-6 text-center text-slate-400">{t("No campaigns yet.")}</Td></tr>}
              {list.data.rows.map((r) => (
                <Tr key={r.id}>
                  <Td>{r.name} {r.testMode && <Badge tone="blue">test</Badge>}</Td>
                  <Td><Badge tone={r.status === "running" ? "lime" : r.status === "done" ? "green" : "slate"}>{word(r.status)}</Badge></Td>
                  <Td>{r.sent} / {r.total}</Td>
                  <Td>{r.pending}</Td>
                  <Td>{r.failed}</Td>
                  <Td className="text-xs text-slate-500">{fmtDate(r.createdAt)}</Td>
                  <Td>
                    <div className="flex gap-1">
                      {r.status === "running" && <Btn className="!px-2 !py-1" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/campaigns/${r.id}/run-now`, { method: "POST", body: {} }); return t("Batch processed."); })}>{t("Process now")}</Btn>}
                      {r.status === "running" && <Btn className="!px-2 !py-1" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/campaigns/${r.id}/pause`, { method: "POST", body: {} }); })}>{t("Pause campaign")}</Btn>}
                      {r.status === "paused" && <Btn className="!px-2 !py-1" disabled={busy} onClick={() => act(async () => { await cc(`/outreach/campaigns/${r.id}/resume`, { method: "POST", body: {} }); })}>{t("Resume campaign")}</Btn>}
                      {(r.status === "running" || r.status === "paused") && (
                        <Btn variant="danger" className="!px-2 !py-1" disabled={busy} onClick={() => window.confirm(t("Cancel the campaign? What is still in the queue will be cancelled.")) && act(async () => { await cc(`/outreach/campaigns/${r.id}/cancel`, { method: "POST", body: {} }); })}>{t("Cancel")}</Btn>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

/* ----------------------------- suppressions ------------------------------ */

interface SuppRow { id: string; kind: string; value: string; reason: string; note: string | null; createdAt: number }
const REASON_LABEL: Record<string, string> = { opt_out: t("Unsubscribe / objection"), bounce: "Bounce", complaint: t("Complaint"), manual: t("Manual"), legal: t("Legal") };

export function OutreachSuppressions() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useResource<{ rows: SuppRow[]; total: number; page: number; pageCount: number }>(
    () => cc(`/outreach/suppressions?q=${encodeURIComponent(q)}&page=${page}`),
    `supp-${q}-${page}`,
  );
  const [kind, setKind] = useState("email");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("manual");
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <Panel title={t("Add to the exclusion list")} subtitle={t("Addresses or domains on this list never get a message. Unsubscribes and complaints cannot be removed.")}>
        <div className="flex flex-wrap items-end gap-2">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="email">E-mailadres</option>
            <option value="domain">{t("Whole domain")}</option>
          </Select>
          <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "email" ? "info@voorbeeld.be" : "voorbeeld.be"} className="w-64" />
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            {Object.entries(REASON_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Btn
            variant="primary"
            disabled={value.trim().length < 3}
            onClick={async () => {
              try {
                const r = await cc<{ cancelled: number }>("/outreach/suppressions", { method: "POST", body: { kind, value, reason } });
                setValue("");
                setNotice(t("Added. {cancelled} open message(s) cancelled.", { cancelled: r.cancelled }));
                reload();
              } catch (e) {
                setNotice(errText(e));
              }
            }}
          >
            {t("Add")}
          </Btn>
        </div>
        {notice && <p className="mt-2 text-[13px] text-slate-800">{notice}</p>}
      </Panel>

      <Panel
        title={t("Exclusion list")}
        bodyClassName=""
        right={<Input placeholder={t("search…")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="w-52" />}
      >
        {error && <ErrorNote message={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && (
          <>
            <Table>
              <thead><tr><Th>{t("Value")}</Th><Th>{t("Type")}</Th><Th>{t("Reason")}</Th><Th>{t("Note")}</Th><Th>{t("Since")}</Th><Th /></tr></thead>
              <tbody>
                {data.rows.length === 0 && <tr><Td className="py-6 text-center text-slate-400">{t("The list is empty.")}</Td></tr>}
                {data.rows.map((r) => (
                  <Tr key={r.id}>
                    <Td mono>{r.value}</Td>
                    <Td>{r.kind === "email" ? "adres" : "domein"}</Td>
                    <Td><Badge tone={r.reason === "opt_out" || r.reason === "complaint" ? "red" : "slate"}>{REASON_LABEL[r.reason] ?? r.reason}</Badge></Td>
                    <Td className="text-xs text-slate-500">{r.note ?? ""}</Td>
                    <Td className="text-xs text-slate-500">{fmtDate(r.createdAt)}</Td>
                    <Td>
                      {r.reason !== "opt_out" && r.reason !== "complaint" && (
                        <Btn
                          variant="ghost"
                          className="!px-2 !py-1"
                          onClick={async () => {
                            if (!window.confirm(t("Remove {value} from the list?", { value: r.value }))) return;
                            try { await cc(`/outreach/suppressions/${r.id}`, { method: "DELETE" }); reload(); } catch (e) { setNotice(errText(e)); }
                          }}
                        >
                          {t("Delete")}
                        </Btn>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pager page={data.page} pageCount={data.pageCount} total={data.total} onPage={setPage} />
          </>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------- settings -------------------------------- */

interface Config {
  mode: "test" | "live";
  testInbox: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  contactAddress: string;
  websiteUrl: string;
  senderIdentity: string;
  subject: string;
  body: string;
  bodyMulti: string;
  subjectEn: string;
  bodyEn: string;
  bodyMultiEn: string;
  language: "both" | "nl" | "en";
  legalReview: { status: "not_reviewed" | "approved"; reviewedAt: number | null; note: string };
  dailyCap: number;
  perRun: number;
  autoDiscovery: boolean;
  discoveryPerRun: number;
}
interface ConfigResp {
  config: Config;
  readiness: { ready: boolean; blockers: string[] };
  runtime: { appEnv: string; hasProviderKey: boolean; hasSigningKey: boolean; realDeliveryPossible: boolean };
}

export function OutreachSettings({ onChanged }: { onChanged: () => void }) {
  const { data, loading, error, reload } = useResource<ConfigResp>(() => cc<ConfigResp>("/outreach/config"), "outreach-config");
  const [form, setForm] = useState<Config | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [legalNote, setLegalNote] = useState("");
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setForm(data.config);
  }, [data]);

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data || !form) return null;
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setForm({ ...form, [k]: v });
  const live = data.config.mode === "live";

  const save = async (patch: Partial<Config>, okMsg: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await cc("/outreach/config", { method: "PUT", body: patch });
      setNotice(okMsg);
      reload();
      onChanged();
    } catch (e) {
      setNotice(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {notice && <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800">{notice}</p>}

      <Panel title={t("Sending mode")} subtitle={t("Real sending is off by default. In development and test environments no external e-mail provider is ever contacted.")}>
        <div className="space-y-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={live ? "red" : "blue"}>{live ? "LIVE" : "TESTMODUS"}</Badge>
            <span>{t("Environment:")} <b>{data.runtime.appEnv}</b></span>
            <span>E-mailprovider-sleutel: <b>{data.runtime.hasProviderKey ? "aanwezig" : "ontbreekt"}</b></span>
            <span>{t("Key for unsubscribe links:")} <b>{data.runtime.hasSigningKey ? "aanwezig" : "ontbreekt"}</b></span>
          </div>
          {!data.readiness.ready && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
              <p className="font-semibold">{t("Before real sending is possible:")}</p>
              <ul className="ml-4 list-disc">{data.readiness.blockers.map((b) => <li key={b}>{tr(b)}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {!live ? (
              <Btn
                variant="danger"
                disabled={busy || !data.readiness.ready}
                onClick={() => window.confirm(t("Switch to REAL sending? Approved messages can then really be sent. Test messages prepared earlier have to be prepared again.")) &&
                  save({ mode: "live" }, t("Real sending is switched on."))}
              >
                {t("Switch on real sending")}
              </Btn>
            ) : (
              <Btn disabled={busy} onClick={() => save({ mode: "test" }, t("Back in test mode."))}>{t("Back to test mode")}</Btn>
            )}
            <Btn
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(t("Erase all test messages and test campaigns? Real messages are left alone."))) return;
                try {
                  const r = await cc<{ removed: number }>("/outreach/test-reset", { method: "POST", body: {} });
                  setNotice(t("{removed} test message(s) erased.", { removed: r.removed }));
                  onChanged();
                } catch (e) {
                  setNotice(errText(e));
                }
              }}
            >
              {t("Erase test messages")}
            </Btn>
          </div>
        </div>
      </Panel>

      <Panel title={t("Test mail")} subtitle={t("Sends one ordinary test mail from the set sender address to the address you type here — that way you check that sending works.")}>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder={t("you@example.com")} className="w-64" />
          <Btn
            variant="primary"
            disabled={busy || !testTo.includes("@")}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await cc<{ from: string; mock: boolean }>("/outreach/test-email", { method: "POST", body: { to: testTo } });
                setNotice(r.mock ? t("Test environment: nothing was really sent (mock).") : t("Test mail sent from {from} to {testTo}. Check your inbox (and spam).", { from: r.from, testTo }));
              } catch (e) {
                setNotice(errText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("Send test mail")}
          </Btn>
        </div>
      </Panel>

      <Panel title={t("Legal check")} subtitle={t("LEGAL REVIEW REQUIRED — this tool gives no legal advice and is not legally approved until you record that here.")}>
        <div className="space-y-2 text-[13px]">
          {data.config.legalReview.status === "approved" ? (
            <>
              <p>
                <Badge tone="green">{t("confirmed")}</Badge> op {fmtDate(data.config.legalReview.reviewedAt)} — {data.config.legalReview.note}
              </p>
              <Btn
                disabled={busy}
                onClick={async () => {
                  try {
                    await cc("/outreach/legal-review", { method: "POST", body: { approved: false, note: "ingetrokken" } });
                    setNotice(t("Confirmation withdrawn; real sending is off again."));
                    reload();
                    onChanged();
                  } catch (e) { setNotice(errText(e)); }
                }}
              >
                {t("Withdraw confirmation")}
              </Btn>
            </>
          ) : (
            <>
              <p className="text-slate-600">
                {t("Record here who has reviewed the rules for direct marketing by e-mail (Belgian Code of Economic Law, ePrivacy Directive, GDPR) for this type of recipient (general business addresses of organisations) and on what basis.")}
              </p>
              <Input value={legalNote} onChange={(e) => setLegalNote(e.target.value)} placeholder={t("Who, when and on what basis was this reviewed?")} className="w-full" />
              <Btn
                disabled={busy || legalNote.trim().length < 10}
                onClick={async () => {
                  try {
                    await cc("/outreach/legal-review", { method: "POST", body: { approved: true, note: legalNote } });
                    setLegalNote("");
                    setNotice(t("Legal check recorded."));
                    reload();
                    onChanged();
                  } catch (e) { setNotice(errText(e)); }
                }}
              >
                {t("Confirm legal check")}
              </Btn>
            </>
          )}
        </div>
      </Panel>

      <Panel title={t("Sender and contact details")} subtitle={t("Needed for real sending. No values are made up: leave empty what you do not know.")}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t("Sender name")}><Input className="w-full" value={form.fromName} onChange={(e) => set("fromName", e.target.value)} /></Field>
          <Field label={t("Sender address")} hint={t("Address on a validated sending domain (preferably a separate subdomain for outreach).")}><Input className="w-full" value={form.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} /></Field>
          <Field label="Reply-to"><Input className="w-full" value={form.replyTo} onChange={(e) => set("replyTo", e.target.value)} /></Field>
          <Field label={t("VIBIN's official contact address")} hint={t("Goes at the bottom of the mail.")}><Input className="w-full" value={form.contactAddress} onChange={(e) => set("contactAddress", e.target.value)} /></Field>
          <Field label={t("Official website")} hint="https://…"><Input className="w-full" value={form.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} /></Field>
          <Field label={t("Test inbox")} hint={t("Test messages go only here. Empty = dry run (nothing is sent).")}><Input className="w-full" value={form.testInbox} onChange={(e) => set("testInbox", e.target.value)} /></Field>
          <div className="md:col-span-2">
            <Field label={t("Identity of the sender")} hint={t("Company name, address and company number as they appear at the bottom of every mail. Required for real sending.")}>
              <textarea
                value={form.senderIdentity}
                onChange={(e) => set("senderIdentity", e.target.value)}
                rows={3}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[13px]"
              />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel title={t("Text of the introduction mail")} subtitle={t("{{provider}}, {{website}} and {{contact}} are filled in; {{activity}} (one activity) or {{activities}} (a list) names the activities. The unsubscribe line and your identity are always added at the bottom.")}>
        <div className="space-y-3">
          <Field label={t("Language of the mail")} hint={t("Both: one mail with the Dutch text first and the English text below it. The subject, the unsubscribe line and the page behind the unsubscribe link follow this choice.")}>
            <Select value={form.language} onChange={(e) => set("language", e.target.value as Config["language"])} className="w-full">
              <option value="both">{t("Dutch and English in one mail")}</option>
              <option value="nl">{t("Dutch only")}</option>
              <option value="en">{t("English only")}</option>
            </Select>
          </Field>
          <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Dutch version")}</p>
          <Field label={t("Subject")}><Input className="w-full" value={form.subject} onChange={(e) => set("subject", e.target.value)} /></Field>
          <Field label={t("Text for one activity ({{activity}})")}>
            <textarea
              value={form.body}
              onChange={(e) => set("body", e.target.value)}
              rows={16}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px]"
            />
          </Field>
          <Field label={t("Text for several activities ({{activities}})")}>
            <textarea
              value={form.bodyMulti}
              onChange={(e) => set("bodyMulti", e.target.value)}
              rows={16}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px]"
            />
          </Field>
          <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("English version")}</p>
          <Field label={t("Subject")}><Input className="w-full" value={form.subjectEn} onChange={(e) => set("subjectEn", e.target.value)} /></Field>
          <Field label={t("Text for one activity ({{activity}})")}>
            <textarea
              value={form.bodyEn}
              onChange={(e) => set("bodyEn", e.target.value)}
              rows={16}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px]"
            />
          </Field>
          <Field label={t("Text for several activities ({{activities}})")}>
            <textarea
              value={form.bodyMultiEn}
              onChange={(e) => set("bodyMultiEn", e.target.value)}
              rows={16}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px]"
            />
          </Field>
        </div>
      </Panel>

      <Panel title={t("Pace and limits")}>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label={t("Messages per run (30 min)")}><Input type="number" min={1} max={50} className="w-full" value={form.perRun} onChange={(e) => set("perRun", Number(e.target.value))} /></Field>
          <Field label={t("Daily limit of real messages")}><Input type="number" min={1} max={500} className="w-full" value={form.dailyCap} onChange={(e) => set("dailyCap", Number(e.target.value))} /></Field>
          <Field label={t("Websites to check per run")}><Input type="number" min={1} max={25} className="w-full" value={form.discoveryPerRun} onChange={(e) => set("discoveryPerRun", Number(e.target.value))} /></Field>
          <label className="mt-6 flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={form.autoDiscovery} onChange={(e) => set("autoDiscovery", e.target.checked)} />
            {t("Check websites automatically")}
          </label>
        </div>
      </Panel>

      <div>
        <Btn
          variant="primary"
          disabled={busy}
          onClick={() =>
            save(
              {
                testInbox: form.testInbox,
                fromName: form.fromName,
                fromEmail: form.fromEmail,
                replyTo: form.replyTo,
                contactAddress: form.contactAddress,
                websiteUrl: form.websiteUrl,
                senderIdentity: form.senderIdentity,
                subject: form.subject,
                body: form.body,
                bodyMulti: form.bodyMulti,
                subjectEn: form.subjectEn,
                bodyEn: form.bodyEn,
                bodyMultiEn: form.bodyMultiEn,
                language: form.language,
                dailyCap: form.dailyCap,
                perRun: form.perRun,
                autoDiscovery: form.autoDiscovery,
                discoveryPerRun: form.discoveryPerRun,
              },
              t("Settings saved."),
            )
          }
        >
          {t("Save settings")}
        </Btn>
      </div>
    </div>
  );
}

/* ----------------------------- import / export --------------------------- */

interface ImportPreview {
  total: number;
  willAdd: number;
  counts: Record<string, number>;
  sample: { line: number; domain: string; email: string; result: string; message: string }[];
  preview: { line: number; domain: string; email: string; sourceUrl: string }[];
}

export function OutreachImport({ onChanged }: { onChanged: () => void }) {
  const [csv, setCsv] = useState("");
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-4">
      <Panel title={t("Export")} subtitle={t("All providers with their primary address, source, verification and sending status.")}>
        <a
          href="/api/admin/cc/outreach/export.csv"
          className="inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
        >
          {t("Download CSV")}
        </a>
      </Panel>
      <Panel
        title={t("Import contact addresses")}
        subtitle={t("Columns: domain (or website), email, source_url — optional kind (generic/personal/unknown) and note. Existing data is never overwritten; imported addresses start as ‘unverified’.")}
      >
        <div className="space-y-3">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                setCsv(await f.text());
                setPrev(null);
              }
            }}
          />
          <textarea
            value={csv}
            onChange={(e) => { setCsv(e.target.value); setPrev(null); }}
            rows={6}
            placeholder={"domain,email,source_url\nvoorbeeld.be,info@voorbeeld.be,https://voorbeeld.be/contact"}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[12px]"
          />
          <div className="flex gap-2">
            <Btn
              disabled={busy || csv.trim().length < 10}
              onClick={async () => {
                setBusy(true);
                setNotice(null);
                try {
                  setPrev(await cc<ImportPreview>("/outreach/import/preview", { method: "POST", body: { csv } }));
                } catch (e) {
                  setNotice(errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("Preview")}
            </Btn>
            {prev && prev.willAdd > 0 && (
              <Btn
                variant="primary"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm(t("Add {willAdd} address(es)? Nothing is overwritten.", { willAdd: prev.willAdd }))) return;
                  setBusy(true);
                  try {
                    const r = await cc<{ added: number }>("/outreach/import/confirm", { method: "POST", body: { csv, expectedNew: prev.willAdd } });
                    setNotice(t("{added} address(es) added.", { added: r.added }));
                    setPrev(null);
                    setCsv("");
                    onChanged();
                  } catch (e) {
                    setNotice(errText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {prev.willAdd} {t("add")}
              </Btn>
            )}
          </div>
          {notice && <p className="text-[13px] text-slate-800">{notice}</p>}
          {prev && (
            <div className="space-y-2 text-[13px]">
              <p>
                {prev.total} {t("rows:")} <b>{prev.willAdd}</b> {t("new")}
                {Object.entries(prev.counts).filter(([k]) => k !== "new").map(([k, v]) => `, ${v} ${k}`).join("")}
              </p>
              {prev.sample.length > 0 && (
                <ul className="space-y-0.5 text-xs text-slate-600">
                  {prev.sample.map((s) => (
                    <li key={s.line}>{t("line")} {s.line}: <span className="font-mono">{s.email || s.domain}</span> — {s.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}


interface SentRow {
  id: string;
  toEmail: string;
  subject: string;
  status: string;
  testMode: boolean;
  sentAt: number | null;
  approvedAt: number | null;
  error: string | null;
  org: string;
  campaign: string | null;
  activities: string | null;
}

/** Who got (or will get) which mail, from which address, when, and whether it was a test. */
export function OutreachSent() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const key = `sent-${status}-${page}`;
  const { data, loading, error, reload } = useResource<{ from: string; rows: SentRow[]; total: number; page: number; pageCount: number }>(
    () => cc(`/outreach/log?status=${status}&page=${page}`),
    key,
  );
  return (
    <Panel
      title={t("Sent and ready")}
      subtitle={data ? t("Sender: {sender}. Test mails only go to your test inbox.", { sender: data.from || t("not set") }) : undefined}
      right={
        <div className="flex items-center gap-2">
        <Btn
          onClick={async () => {
            if (!window.confirm(t("Put failed real messages back in the queue? These are messages that failed before they reached the mail service (nothing of them was sent). They then go out at the set pace."))) return;
            try {
              const r = await cc<{ requeued: number }>("/outreach/retry-failed", { method: "POST", body: {} });
              window.alert(r.requeued ? t("{requeued} messages are back in the queue.", { requeued: r.requeued }) : t("No failed messages to retry."));
              reload();
            } catch (e) {
              window.alert(e instanceof Error ? e.message : t("Failed."));
            }
          }}
        >
          {t("Retry failed ones")}
        </Btn>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t("Everything")}</option>
          <option value="sent">{t("Sent out")}</option>
          <option value="queued">{t("Queued")}</option>
          <option value="approved">{t("Approved (not sent yet)")}</option>
          <option value="failed">{t("Error")}</option>
        </Select>
        </div>
      }
      bodyClassName=""
    >
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <>
          <Table>
            <thead>
              <tr><Th>{t("When")}</Th><Th>{t("To")}</Th><Th>{t("Provider")}</Th><Th>{t("Activities")}</Th><Th>Status</Th><Th>{t("Campaign")}</Th></tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && (
                <tr><Td className="py-8 text-center text-slate-400">{t("Nothing sent or prepared yet.")}</Td></tr>
              )}
              {data.rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(r.sentAt ?? r.approvedAt)}</Td>
                  <Td className="font-mono text-xs">{r.toEmail}</Td>
                  <Td className="text-xs">{r.org}</Td>
                  <Td className="max-w-[260px] text-xs text-slate-600"><div className="truncate" title={r.activities ?? ""}>{r.activities ?? "—"}</div></Td>
                  <Td className="text-xs">
                    <Badge tone={(MSG_TONE[r.status] ?? "slate") as never}>{MSG_LABEL[r.status] ?? r.status}</Badge>{" "}
                    {r.testMode ? <Badge tone="blue">test</Badge> : <Badge tone="red">{t("real")}</Badge>}
                    {r.error ? <div className="text-[11px] text-rose-600">{tr(r.error)}</div> : null}
                  </Td>
                  <Td className="text-xs text-slate-500">{r.campaign ?? "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pager page={data.page} pageCount={data.pageCount} total={data.total} onPage={setPage} />
        </>
      )}
    </Panel>
  );
}
