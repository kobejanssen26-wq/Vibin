import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { cc } from "../api";
import { CompanyDialog } from "../partners/CompanyDialog";
import { STATUS_TONE, type CompanyListItem, type PartnerStatus } from "../partners/types";
import { useCan } from "../auth";
import { useDebounced, useMedia, useResource } from "../lib";
import { Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Pager, Panel, Table, Td, Th, Tr } from "../ui";

import { t } from "../i18n";
interface ListResp {
  companies: CompanyListItem[];
  total: number;
  byStatus: Record<string, number>;
  statuses: { id: PartnerStatus; label: string }[];
}
const PAGE = 25;

/** Bedrijven & Partners: every company VIBIN works (or wants to work) with. A company has a profile, contact persons, contracts, money and a document dossier. */
export function Partners() {
  const nav = useNavigate();
  const can = useCan();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [status, setStatus] = useState("");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [taking, setTaking] = useState(false);
  const wide = useMedia("(min-width: 768px)");
  const list = useResource<ListResp>(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    if (archived) p.set("archived", "1");
    p.set("limit", String(PAGE));
    p.set("offset", String((page - 1) * PAGE));
    return cc<ListResp>(`/partners/companies?${p.toString()}`);
  }, `partners:${q}:${status}:${archived}:${page}`);
  const canWrite = can("partners.write");
  const open = (id: string) => nav(`/admin/partners/${id}`);
  const rows = list.data?.companies ?? [];

  return (
    <div>
      <PageTitle
        title={t("Companies & Partners")}
        right={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => setTaking(true)}>{t("Take over from outreach")}</Btn>
              <Btn variant="primary" onClick={() => setAdding(true)}>
                {t("New company")}
              </Btn>
            </div>
          ) : null
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">{t("All companies VIBIN works with or wants to work with: profile, contact people, contracts, money matters and the file with documents. A company is never deleted, only archived.")}</p>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("Filter by status")}>
        <button type="button" onClick={() => { setStatus(""); setPage(1); }} aria-pressed={status === ""} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === "" ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
          {t("All")}
        </button>
        {(list.data?.statuses ?? []).map((s) => (
          <button key={s.id} type="button" onClick={() => { setStatus(s.id); setPage(1); }} aria-pressed={status === s.id} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === s.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {s.label.split(" (")[0]} <span className="opacity-70">{list.data?.byStatus[s.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <Panel bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
          <Input type="search" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} placeholder={t("Search by name, number, municipality, e-mail…")} aria-label={t("Search for a company")} className="min-w-[12rem] flex-1 sm:max-w-sm" />
          <label className="flex min-h-[34px] items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); setPage(1); }} className="h-4 w-4 rounded border-slate-300" /> {t("Archived companies")}
          </label>
        </div>
        {list.loading && !list.data ? (
          <div className="p-6">
            <Loading label={t("Loading companies…")} />
          </div>
        ) : list.error ? (
          <div className="p-4">
            <ErrorNote message={list.error} onRetry={list.reload} />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">{q || status || archived ? t("No companies found with this search or these filters.") : t("There are no companies yet. Add the first one, or take one over from the outreach data.")}</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>{t("Name")}</Th>
                <Th>Status</Th>
                <Th>{t("Municipality")}</Th>
                <Th>{t("Company no.")}</Th>
                <Th>{t("Contact people")}</Th>
                {rows[0]?.contractCount !== null && <Th>{t("Contracts")}</Th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Tr key={c.id} onClick={() => open(c.id)}>
                  <Td className="font-semibold">
                    <a href={`/admin/partners/${c.id}`} onClick={(e) => { e.preventDefault(); open(c.id); }} className="text-brand-700 hover:underline">
                      {c.name}
                    </a>
                    {c.legalName && c.legalName !== c.name && <span className="block text-xs font-normal text-slate-500">{c.legalName}</span>}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[c.status]}>{c.statusLabel.split(" (")[0]}</Badge>
                  </Td>
                  <Td>{c.city ?? "—"}</Td>
                  <Td mono>{c.enterpriseNumber ?? "—"}</Td>
                  <Td>{c.contactCount}</Td>
                  {c.contractCount !== null && <Td>{c.contractCount}</Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)} className="block min-h-[56px] w-full px-4 py-2.5 text-left hover:bg-slate-50">
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words text-[13px] font-semibold text-slate-900">{c.name}</span>
                    <Badge tone={STATUS_TONE[c.status]}>{c.statusLabel.split(" (")[0]}</Badge>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-slate-500">
                    {[c.city, c.enterpriseNumber, (c.contactCount === 1 ? t("1 contact person") : t("{n} contact people", { n: c.contactCount })), c.contractCount !== null ? (c.contractCount === 1 ? t("1 contract") : t("{n} contracts", { n: c.contractCount })) : null].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.data && list.data.total > 0 && <Pager page={page} pageCount={Math.max(1, Math.ceil(list.data.total / PAGE))} total={list.data.total} onPage={setPage} />}
      </Panel>
      {adding && (
        <CompanyDialog
          onClose={() => setAdding(false)}
          onSaved={(c) => {
            setAdding(false);
            open(c.id);
          }}
        />
      )}
      {taking && <TakeOver onClose={() => setTaking(false)} onDone={(id) => open(id)} />}
    </div>
  );
}

interface Org {
  id: string;
  name: string;
  domain: string;
  website: string;
  activities: number;
  emails: string | null;
  partnerId: string | null;
}

/** Take a company over from the data found while looking for providers (no retyping). */
function TakeOver({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const res = useResource<{ orgs: Org[] } | null>(() => (q.length >= 2 ? cc<{ orgs: Org[] }>(`/partners/outreach-orgs?q=${encodeURIComponent(q)}`) : Promise.resolve(null)), `orgs:${q}`);
  const take = async (o: Org) => {
    setBusy(o.id);
    setError(null);
    try {
      const r = await cc<{ company: { id: string } }>("/partners/companies/from-outreach", { method: "POST", body: { orgId: o.id } });
      onDone(r.company.id);
    } catch (e) {
      setError(errText(e));
      setBusy(null);
    }
  };
  return (
    <Dialog title={t("Take over from outreach")} onClose={onClose} wide footer={<Btn onClick={onClose}>{t("Close")}</Btn>}>
      <p className="mb-2 text-xs text-slate-500">{t("Look for a company VIBIN already found when searching for providers. Name, website and e-mail addresses are taken over; you fill in the rest afterwards.")}</p>
      <Input autoFocus type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Name or website…")} aria-label={t("Search in the outreach companies")} className="w-full" />
      {error && (
        <div className="mt-3" role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      <div className="mt-3">
        {res.loading && q.length >= 2 && !res.data ? (
          <Loading label={t("Search…")} />
        ) : res.data && res.data.orgs.length === 0 ? (
          <p className="text-sm text-slate-500">{t("Nothing found.")}</p>
        ) : null}
        <ul className="divide-y divide-slate-100">
          {(res.data?.orgs ?? []).map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="break-words text-[13px] font-semibold text-slate-900">{o.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {o.domain} · {o.activities} {o.activities === 1 ? t("activity") : t("activities")}
                  {o.emails ? ` · ${o.emails}` : ""}
                </p>
              </div>
              {o.partnerId ? (
                <Btn onClick={() => onDone(o.partnerId!)}>{t("Already taken over — open")}</Btn>
              ) : (
                <Btn variant="primary" loading={busy === o.id} onClick={() => void take(o)}>
                  {t("Take over")}
                </Btn>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
