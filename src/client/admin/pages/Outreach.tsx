import { useState } from "react";
import { cc } from "../api";
import { useDebounced, useResource } from "../lib";
import {
  Badge,
  Btn,
  ErrorNote,
  Input,
  Loading,
  Pager,
  PageTitle,
  Panel,
  Select,
  StatTile,
  Table,
  Td,
  Th,
  Tr,
  fmtDate,
  fmtNum,
} from "../ui";
import { OrgPanel } from "./OutreachOrgPanel";
import { MSG_LABEL, MSG_TONE, VERIFY_LABEL, VERIFY_TONE } from "./OutreachShared";
import { OutreachCampaign, OutreachImport, OutreachSent, OutreachSettings, OutreachSuppressions } from "./OutreachTabs";
import { safeHref } from "../../lib/safe-url";

import { t, tr } from "../i18n";
export interface OrgRow {
  id: string;
  name: string;
  domain: string;
  websiteUrl: string;
  activityCount: number;
  discoveryStatus: string;
  discoveryNote: string | null;
  excluded: boolean;
  excludedReason: string | null;
  reviewFlag: string | null;
  groupConfidence: "unchecked" | "high" | "medium" | "low";
  groupConfirmed: boolean;
  includedCount: number;
  contactId: string | null;
  email: string | null;
  kind: string | null;
  verification: string | null;
  sourceType: string | null;
  sourceUrl: string | null;
  contactCount: number;
  messageId: string | null;
  messageStatus: string | null;
  messageTest: boolean;
  activities: string | null;
  lastAction: number | null;
}
interface ListResp {
  rows: OrgRow[];
  total: number;
  page: number;
  pageCount: number;
}
interface Summary {
  orgs: number;
  discovery: Record<string, number>;
  messages: Record<string, number>;
  usableContacts: number;
  sentLive: number;
  sentLast24h: number;
  suppressions: number;
  runningCampaigns: number;
}
interface ConfigResp {
  config: { mode: "test" | "live" };
  readiness: { ready: boolean; blockers: string[] };
}

const KIND_LABEL: Record<string, string> = { generic: "algemeen", personal: "persoonlijk", unknown: t("unknown") };
const DISC_LABEL: Record<string, string> = {
  pending: t("To be checked"),
  found: t("Address found"),
  none: t("No address on site"),
  error: t("Site not reachable"),
  skipped: t("Skipped"),
};

type Tab = "orgs" | "sent" | "campaign" | "suppress" | "settings" | "import";

export function Outreach() {
  const [tab, setTab] = useState<Tab>("orgs");
  const summary = useResource<Summary>(() => cc<Summary>("/outreach/summary"), "outreach-summary");
  const config = useResource<ConfigResp>(() => cc<ConfigResp>("/outreach/config"), "outreach-config-top");
  const live = config.data?.config.mode === "live";

  const tabs: [Tab, string][] = [
    ["orgs", t("Providers")],
    ["sent", t("Sent out")],
    ["campaign", t("Campaign")],
    ["suppress", t("Exclusions")],
    ["settings", t("Settings")],
    ["import", t("Import / export")],
  ];

  return (
    <>
      <PageTitle
        title="Outreach"
        right={
          <Badge tone={live ? "red" : "blue"}>
            {live ? t("LIVE — real sending on") : t("TEST MODE — nothing goes to real recipients")}
          </Badge>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatTile label={t("Providers")} value={fmtNum(summary.data?.orgs ?? 0)} hint={t("{pending} still to check", { pending: fmtNum(summary.data?.discovery.pending ?? 0) })} />
        <StatTile label={t("Address found")} value={fmtNum(summary.data?.discovery.found ?? 0)} />
        <StatTile label={t("Usable")} value={fmtNum(summary.data?.usableContacts ?? 0)} hint={t("general + checked")} />
        <StatTile
          label={t("Draft / approved")}
          value={`${fmtNum(summary.data?.messages.draft ?? 0)} / ${fmtNum((summary.data?.messages.approved ?? 0) + (summary.data?.messages.queued ?? 0))}`}
        />
        <StatTile label={t("Really sent")} value={fmtNum(summary.data?.sentLive ?? 0)} hint={t("{sentLast24h} last 24 h", { sentLast24h: fmtNum(summary.data?.sentLast24h ?? 0) })} />
      </div>

      <div className="mb-3 flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-semibold ${
              tab === k ? "border-brand-500 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "orgs" && <OrgsTab onChanged={() => summary.reload()} />}
      {tab === "sent" && <OutreachSent />}
      {tab === "campaign" && <OutreachCampaign onChanged={() => summary.reload()} />}
      {tab === "suppress" && <OutreachSuppressions />}
      {tab === "settings" && <OutreachSettings onChanged={() => { config.reload(); summary.reload(); }} />}
      {tab === "import" && <OutreachImport onChanged={() => summary.reload()} />}
    </>
  );
}

function OrgsTab({ onChanged }: { onChanged: () => void }) {
  const [qInput, setQInput] = useState("");
  const q = useDebounced(qInput, 350);
  const [verification, setVerification] = useState("");
  const [emailStatus, setEmailStatus] = useState("");
  const [group, setGroup] = useState("");
  const [ready, setReady] = useState(false);
  const [discovery, setDiscovery] = useState("");
  const [excluded, setExcluded] = useState("hide");
  const [uncontacted, setUncontacted] = useState(false);
  const [usable, setUsable] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const query = `q=${encodeURIComponent(q)}&verification=${verification}&emailStatus=${emailStatus}&group=${group}&ready=${ready ? 1 : 0}&discovery=${discovery}&excluded=${excluded}&uncontacted=${uncontacted ? 1 : 0}&usable=${usable ? 1 : 0}&page=${page}&pageSize=25`;
  const { data, loading, error, reload } = useResource<ListResp>(() => cc<ListResp>(`/outreach/orgs?${query}`), query);

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setNotice(null);
    try {
      setNotice(await fn());
      reload();
      onChanged();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : t("Failed."));
    } finally {
      setBusy(null);
    }
  };
  const setF = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  /** Preview (rebuilds the drafts) → one confirmation → approve + queue + first batch. */
  const sendFlow = async (orgIds: string[], extra = "") => {
    const p = await cc<{
      mode: "test" | "live"; remainingToday: number; from: { name: string; email: string }; testInbox: string | null; ready: number; fingerprint: string;
      recipients: { toEmail: string; org: string; activities: string[] }[];
      blocked: { org: string; toEmail: string | null; reasons: string[] }[];
      sampleSubject: string | null; sampleText: string | null;
      pace: { perRun: number; everyMinutes: number; dailyCap: number };
    }>("/outreach/send-selected/preview", { method: "POST", body: { orgIds } });
    const more = (n: number) => `\n${t("… and {n} more", { n })}`;
    const blockedTxt = p.blocked.length
      ? `\n\n${t("Not sent ({n}):", { n: p.blocked.length })}\n` + p.blocked.slice(0, 8).map((b) => `• ${b.org}: ${tr(b.reasons[0] ?? "")}`).join("\n") + (p.blocked.length > 8 ? more(p.blocked.length - 8) : "")
      : "";
    if (p.ready === 0) return `${t("Nothing to send.")}${blockedTxt}`;
    const list = p.recipients.slice(0, 12).map((r) => `• ${r.org} → ${r.toEmail}${r.activities.length ? ` (${t("{n} act.", { n: r.activities.length })})` : ""}`).join("\n");
    const where = p.mode === "live" ? t("SEND FOR REAL") : t("TEST: goes to {inbox}", { inbox: p.testInbox ?? t("nobody (dry-run)") });
    const tomorrow =
      p.mode !== "live"
        ? ""
        : p.remainingToday >= p.ready
          ? `\n${t("Today {n} more can go out.", { n: p.remainingToday })}`
          : `\n${t("Daily limit: today {n} more can go out; the other {rest} are in the queue and go out automatically tomorrow.", { n: p.remainingToday, rest: p.ready - p.remainingToday })}`;
    const msg = `${where}\n${t("From: {name} <{email}>", { name: p.from.name, email: p.from.email })}\n\n${t("{n} mails:", { n: p.ready })}\n${list}${p.ready > 12 ? more(p.ready - 12) : ""}${blockedTxt}\n\n${t("Subject: {subject}", { subject: p.sampleSubject ?? "" })}\n\n${t("Pace: {perRun} per {minutes} min, max {cap} per day.", { perRun: p.pace.perRun, minutes: p.pace.everyMinutes, cap: p.pace.dailyCap })}${tomorrow}\n\n${t("Start sending?")}${extra}`;
    if (!window.confirm(msg)) return t("Not sent.");
    const r = await cc<{ queued: number; sent: number; failed: unknown[] }>("/outreach/send-selected", {
      method: "POST",
      body: { orgIds, fingerprint: p.fingerprint, expectedCount: p.ready },
    });
    setSelected(new Set());
    return t("{sent} sent now, {queued} follow at the set pace{refused}. See the Sent out tab.", { sent: r.sent, queued: r.queued - r.sent, refused: r.failed.length ? t(", {n} refused", { n: r.failed.length }) : "" });

  };

  return (
    <>
      <Panel
        bodyClassName="p-3"
        className="mb-3"
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Btn
              loading={busy === "sync"}
              onClick={() =>
                run("sync", async () => {
                  const r = await cc<{ orgs: number; added: number }>("/outreach/sync", { method: "POST", body: {} });
                  return t("{added} new providers added (total {orgs}).", { added: r.added, orgs: r.orgs });
                })
              }
            >
              {t("Update providers")}
            </Btn>
            <Btn
              variant="primary"
              loading={busy === "next"}
              onClick={() =>
                run("next", async () => {
                  const r = await cc<{ orgIds: string[]; total: number }>("/outreach/ready-orgs?limit=15");
                  if (!r.orgIds.length) return t("No providers that are ready to send. The addresses keep being searched automatically.");
                  return sendFlow(r.orgIds, t("(There are {total} providers ready; these are the best {orgIds}.)", { total: r.total, orgIds: r.orgIds.length }));
                })
              }
            >
              {t("Send to the next 15 ready ones")}
            </Btn>
            <Btn
              variant="primary"
              loading={busy === "bulk"}
              onClick={() =>
                run("bulk", async () => {
                  const p = await cc<{
                    mode: string; ready: number; fingerprint: string; more: boolean; blockedCount: number;
                    sample: { toEmail: string; org: string | null; subject: string; activities: number }[];
                    sampleText: string | null;
                  }>("/outreach/bulk-approve/preview");
                  if (p.ready === 0) return t("No drafts to approve ({n} blocked).", { n: p.blockedCount });
                  const lines = p.sample.map((x) => `• ${x.org ?? x.toEmail} → ${x.toEmail} (${x.activities === 1 ? t("1 activity") : t("{n} activities", { n: x.activities })})`).join("\n");
                  const msg = `${t("{mode}: approve {n} drafts?", { mode: p.mode === "live" ? t("REAL") : t("TEST"), n: p.ready })}\n\n${lines}${p.ready > p.sample.length ? `\n${t("… and {n} more", { n: p.ready - p.sample.length })}` : ""}\n\n${t("Sample text:")}\n${(p.sampleText ?? "").slice(0, 600)}…\n\n${t("{n} blocked drafts stay put.", { n: p.blockedCount })}${p.more ? `\n${t("There are more than 300: do this once more afterwards.")}` : ""}\n${t("Approving sends nothing; then you start the campaign.")}`;
                  if (!window.confirm(msg)) return t("Not approved.");
                  const r = await cc<{ approved: number; failedCount: number }>("/outreach/bulk-approve", {
                    method: "POST",
                    body: { fingerprint: p.fingerprint, expectedCount: p.ready },
                  });
                  return t("{approved} approved{why}. Start the campaign now to send.", { approved: r.approved, why: r.failedCount ? t(", {n} failed (open them to see why)", { n: r.failedCount }) : "" });
                })
              }
            >
              {t("Approve all ready drafts")}
            </Btn>
            <Btn
              loading={busy === "discover"}
              onClick={() =>
                run("discover", async () => {
                  const r = await cc<{ checked: number; found: number }>("/outreach/discover", { method: "POST", body: { limit: 8 } });
                  return t("{checked} websites checked, an address found for {found}.", { checked: r.checked, found: r.found });
                })
              }
            >
              {t("Find contact details (8)")}
            </Btn>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder={t("activity, provider, e-mail address…")}
            value={qInput}
            onChange={(e) => { setQInput(e.target.value); setPage(1); }}
            className="w-64"
          />
          <Select value={verification} onChange={(e) => setF(setVerification)(e.target.value)}>
            <option value="">{t("All verifications")}</option>
            <option value="checked">{t("Checked")}</option>
            <option value="uncertain">{t("Uncertain")}</option>
            <option value="unverified">{t("Unverified")}</option>
            <option value="none">{t("No address")}</option>
          </Select>
          <Select value={emailStatus} onChange={(e) => setF(setEmailStatus)(e.target.value)}>
            <option value="">{t("All e-mail statuses")}</option>
            <option value="not_prepared">{t("Not prepared yet")}</option>
            <option value="ready_for_review">{t("Ready for check")}</option>
            <option value="approved">{t("Approved")}</option>
            <option value="sent">{t("Sent out")}</option>
            <option value="error">{t("Error")}</option>
          </Select>
          <Select value={group} onChange={(e) => setF(setGroup)(e.target.value)} title={t("Grouping of activities")}>
            <option value="">{t("All groupings")}</option>
            <option value="needs_confirm">{t("To be confirmed (uncertain)")}</option>
            <option value="multi">{t("Multiple activities")}</option>
            <option value="low">{t("Uncertain")}</option>
            <option value="medium">{t("Probably certain")}</option>
            <option value="high">{t("Certain")}</option>
          </Select>
          <Select value={discovery} onChange={(e) => setF(setDiscovery)(e.target.value)}>
            <option value="">{t("All discovery statuses")}</option>
            {Object.entries(DISC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={excluded} onChange={(e) => setF(setExcluded)(e.target.value)}>
            <option value="hide">{t("Hide excluded")}</option>
            <option value="only">{t("Only excluded")}</option>
            <option value="all">{t("Show all")}</option>
          </Select>
          <label className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
            <input type="checkbox" checked={ready} onChange={(e) => setF(setReady)(e.target.checked)} />
            {t("Ready to send")}
          </label>
          <label className="flex items-center gap-1.5 text-[13px] text-slate-700">
            <input type="checkbox" checked={uncontacted} onChange={(e) => setF(setUncontacted)(e.target.checked)} />
            {t("Not contacted yet")}
          </label>
          <label className="flex items-center gap-1.5 text-[13px] text-slate-700">
            <input type="checkbox" checked={usable} onChange={(e) => setF(setUsable)(e.target.checked)} />
            {t("Only usable")}
          </label>
        </div>
        {notice && <p className="mt-2 text-[13px] text-slate-700">{notice}</p>}
        {selected.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-slate-50 px-3 py-2 text-[13px]">
            <span className="font-semibold">{selected.size} {t("selected.")}</span>
            <span className="text-slate-500">{t("Preparing only makes drafts; nothing is sent.")}</span>
            <Btn
              variant="primary"
              loading={busy === "prepare"}
              onClick={() =>
                run("prepare", async () => {
                  const r = await cc<{ created: number; updated: number; skipped: unknown[] }>("/outreach/prepare-bulk", {
                    method: "POST",
                    body: { orgIds: [...selected].slice(0, 100) },
                  });
                  setSelected(new Set());
                  return t("Drafts: {created} new, {updated} updated, {skipped} skipped.", { created: r.created, updated: r.updated, skipped: r.skipped.length });
                })
              }
            >
              {t("Prepare drafts")}
            </Btn>
            <Btn
              variant="primary"
              loading={busy === "sendsel"}
              onClick={() =>
                run("sendsel", async () => sendFlow([...selected].slice(0, 15)))
              }
            >
              {t("Send to selected")}
            </Btn>
            <Btn variant="ghost" onClick={() => setSelected(new Set())}>{t("Clear selection")}</Btn>
          </div>
        )}
      </Panel>

      <Panel bodyClassName="">
        {error && <ErrorNote message={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && (
          <>
            <Table>
              <thead>
                <tr>
                  <Th />
                  <Th>{t("Activity")}</Th>
                  <Th>{t("Provider")}</Th>
                  <Th>{t("Group")}</Th>
                  <Th>{t("Website")}</Th>
                  <Th>E-mailadres</Th>
                  <Th>{t("Source")}</Th>
                  <Th>{t("Verification")}</Th>
                  <Th>E-mailstatus</Th>
                  <Th>{t("Last action")}</Th>
                  <Th>{t("Actions")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <Td className="py-8 text-center text-slate-400">
                      {t("No providers. First click “Update providers”, then “Find contact details”.")}
                    </Td>
                  </tr>
                )}
                {data.rows.map((o) => (
                  <Tr key={o.id}>
                    <Td>
                      <input type="checkbox" aria-label={t("Select {name}", { name: o.name })} checked={selected.has(o.id)} onChange={() => toggle(o.id)} />
                    </Td>
                    <Td className="max-w-[220px] text-xs text-slate-600">
                      <div className="truncate" title={o.activities ?? ""}>{o.activities ?? "—"}</div>
                      {o.activityCount > 3 && <div className="text-[11px] text-slate-400">+{o.activityCount - 3} {t("more")}</div>}
                    </Td>
                    <Td>
                      <button type="button" className="text-left font-medium text-brand-600 hover:underline" onClick={() => setOpenId(o.id)}>
                        {o.name}
                      </button>
                      {o.excluded && <div className="text-[11px] text-rose-600">{t("excluded:")} {o.excludedReason}</div>}
                      {o.reviewFlag && <div className="text-[11px] text-amber-600">{t("check:")} {({ many_names_one_domain: t("many names, one domain"), public_body: t("government, heritage or library site"), multiple_addresses: t("multiple addresses") } as Record<string, string>)[o.reviewFlag] ?? o.reviewFlag}</div>}
                    </Td>
                    <Td className="text-xs">
                      {o.activityCount > 1 ? (
                        <>
                          <Badge tone={(({ high: "green", medium: "blue", low: "amber", unchecked: "slate" } as Record<string, string>)[o.groupConfidence] ?? "slate") as never}>
                            {({ high: "zeker", medium: "waarschijnlijk", low: "onzeker", unchecked: "?" } as Record<string, string>)[o.groupConfidence]}
                          </Badge>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {o.includedCount}/{o.activityCount} in mail{o.groupConfirmed ? t("· confirmed") : ""}
                          </div>
                        </>
                      ) : <span className="text-slate-400">{t("1 activity")}</span>}
                    </Td>
                    <Td className="text-xs">
                      <a href={/^https?:/i.test(o.websiteUrl) ? o.websiteUrl : `https://${o.websiteUrl}`} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">
                        {o.domain}
                      </a>
                    </Td>
                    <Td className="text-xs">
                      {o.email ? (
                        <>
                          <div className="font-mono">{o.email}</div>
                          <div className="text-[11px] text-slate-400">{KIND_LABEL[o.kind ?? "unknown"]}{o.contactCount > 1 ? ` · +${o.contactCount - 1}` : ""}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">{DISC_LABEL[o.discoveryStatus] ?? o.discoveryStatus}</span>
                      )}
                    </Td>
                    <Td className="text-xs">
                      {o.sourceUrl ? (
                        <a href={safeHref(o.sourceUrl)} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">
                          {o.sourceType === "manual" ? "handmatig" : o.sourceType === "csv" ? "csv" : "website"} ↗
                        </a>
                      ) : "—"}
                    </Td>
                    <Td>
                      {o.verification ? (
                        <Badge tone={(VERIFY_TONE[o.verification] ?? "slate") as never}>{VERIFY_LABEL[o.verification]}</Badge>
                      ) : "—"}
                    </Td>
                    <Td>
                      {o.messageStatus ? (
                        <Badge tone={(MSG_TONE[o.messageStatus] ?? "slate") as never}>
                          {MSG_LABEL[o.messageStatus]}{o.messageTest ? " (test)" : ""}
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">{t("Not prepared yet")}</span>
                      )}
                    </Td>
                    <Td className="text-xs text-slate-500">{fmtDate(o.lastAction)}</Td>
                    <Td>
                      <Btn variant="neutral" className="!px-2 !py-1" onClick={() => setOpenId(o.id)}>{t("View it")}</Btn>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pager page={data.page} pageCount={data.pageCount} total={data.total} onPage={setPage} />
          </>
        )}
      </Panel>

      {openId && (
        <OrgPanel
          orgId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => { reload(); onChanged(); }}
        />
      )}
    </>
  );
}

