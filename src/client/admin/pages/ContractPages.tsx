import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cc } from "../api";
import { useCan } from "../auth";
import { ContractWizard } from "../partners/ContractWizard";
import { PartyForm } from "../partners/PartyForm";
import { CONTRACT_TONE, day, todayIso, type CompanyDetail, type ContractItem, type ContractKind, type ContractStatus } from "../partners/types";
import { Row } from "../partners/form";
import { useDebounced, useMedia, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Pager, Panel, Table, Td, Th, Tr } from "../ui";

/* ----------------------------------- wizard pages ----------------------------------- */
export function ContractNew() {
  const { id = "" } = useParams();
  const d = useResource<CompanyDetail>(() => cc<CompanyDetail>(`/partners/companies/${id}`), `cnew:${id}`);
  if (d.loading && !d.data) return <Loading label="Laden…" />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? "Dit bedrijf bestaat niet."} />;
  return (
    <div>
      <PageTitle title="Nieuw contract" crumbs={<Link to={`/admin/partners/${id}`} className="text-xs text-brand-700 hover:underline">← {d.data.company.name}</Link>} />
      <ContractWizard company={d.data.company} contacts={d.data.contacts} />
    </div>
  );
}

interface Detail {
  contract: ContractItem;
  terms: Record<string, unknown>;
  legalFlags: { id: string; text: string }[];
  legalReviewed: boolean;
  versions: { version: number; note: string | null; createdAt: number; sha256: string; hasPdf: boolean; hasDocx: boolean; text: string }[];
  events: { event: string; from: string | null; to: string | null; note: string | null; at: number; by: string | null }[];
  transitions: { to: ContractStatus; label: string; needsNote: boolean; needsLegalAck: boolean }[];
  can: { write: boolean; owner: boolean; editTerms: boolean };
}

export function ContractEdit() {
  const { id = "" } = useParams();
  const k = useResource<Detail>(() => cc<Detail>(`/contracts/${id}`), `cedit:${id}`);
  const company = useResource<CompanyDetail | null>(() => (k.data ? cc<CompanyDetail>(`/partners/companies/${k.data.contract.companyId}`) : Promise.resolve(null)), `cedit-co:${k.data?.contract.companyId}`);
  if ((k.loading && !k.data) || (k.data && company.loading && !company.data)) return <Loading label="Laden…" />;
  if (k.error || !k.data) return <ErrorNote message={k.error ?? "Dit contract bestaat niet."} />;
  if (!k.data.can.editTerms) return <ErrorNote message="Alleen een concept kan nog aangepast worden. Zet het contract eerst terug naar concept." />;
  if (company.error || !company.data) return <ErrorNote message={company.error ?? "Het bedrijf is niet te laden."} />;
  return (
    <div>
      <PageTitle title="Nieuwe versie maken" crumbs={<Link to={`/admin/contracts/${id}`} className="text-xs text-brand-700 hover:underline">← {k.data.contract.title}</Link>} />
      <ContractWizard company={company.data.company} contacts={company.data.contacts} edit={{ contractId: id, terms: k.data.terms, title: k.data.contract.title, kind: k.data.contract.kind as ContractKind }} />
    </div>
  );
}

/* --------------------------------- one contract --------------------------------- */
const TABS = [
  { id: "tekst", label: "Tekst" },
  { id: "versies", label: "Versies" },
  { id: "geschiedenis", label: "Geschiedenis" },
  { id: "juridisch", label: "Juridisch nakijken" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const EVENT_LABEL: Record<string, string> = { created: "Contract gemaakt", version: "Nieuwe versie", status: "Status veranderd", final_files: "Definitieve bestanden gemaakt", legal_reviewed: "Juridisch nagekeken (vastgelegd)", legal_review_cleared: "Juridische controle ingetrokken" };
const STATUS_TEXT: Record<string, string> = { draft: "Concept", pending_approval: "Wacht op goedkeuring", sent: "Verstuurd", signed: "Getekend", active: "Actief", expired: "Verlopen", terminated: "Beëindigd" };

export function ContractDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const d = useResource<Detail>(() => cc<Detail>(`/contracts/${id}`), `contract:${id}`);
  const [tab, setTab] = useState<TabId>("tekst");
  const [action, setAction] = useState<Detail["transitions"][number] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (d.loading && !d.data) return <Loading label="Contract laden…" />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? "Dit contract bestaat niet."} />;
  const k = d.data.contract;
  const last = d.data.versions[0]!;
  const dl = (v: number, kind: "pdf" | "docx", inline = false) => {
    const url = `/api/admin/cc/contracts/${id}/versions/${v}/${kind}${inline ? "?disposition=inline" : ""}`;
    if (inline) window.open(url, "_blank", "noopener");
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };
  return (
    <div>
      <PageTitle
        title={k.title}
        crumbs={
          <Link to={`/admin/partners/${k.companyId}#contracten`} className="text-xs text-brand-700 hover:underline">
            ← {k.companyName}
          </Link>
        }
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={CONTRACT_TONE[k.status]}>{k.statusLabel}</Badge>
            {d.data.can.editTerms && <Btn onClick={() => nav(`/admin/contracts/${id}/edit`)}>Nieuwe versie maken</Btn>}
          </div>
        }
      />
      {msg && (
        <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {msg}
        </p>
      )}
      {error && (
        <div className="mb-3" role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      <div className="mb-3 grid gap-2 rounded-lg border border-slate-200 bg-white p-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Soort">{k.kindLabel}</Fact>
        <Fact label="Versie">{k.currentVersion}</Fact>
        <Fact label="Start">{day(k.startDate)}</Fact>
        <Fact label="Einde">{k.endDate ? day(k.endDate) : "onbepaalde duur"}</Fact>
        <Fact label="Juridisch nagekeken">{d.data.legalReviewed ? <Badge tone="green">ja</Badge> : <Badge tone="amber">nog niet</Badge>}</Fact>
        <Fact label="Goedgekeurd">{k.approvedAt ? new Date(k.approvedAt * 1000).toLocaleDateString("nl-BE") : "nog niet"}</Fact>
        <Fact label="Getekend">{k.signedAt ? new Date(k.signedAt * 1000).toLocaleDateString("nl-BE") : "nog niet"}</Fact>
        <Fact label="Documenten">
          <span className="flex flex-wrap gap-2">
            <Btn onClick={() => dl(last.version, "pdf")}>PDF</Btn>
            <Btn onClick={() => dl(last.version, "docx")}>Word</Btn>
            <Btn variant="ghost" onClick={() => dl(last.version, "pdf", true)}>Bekijken</Btn>
          </span>
        </Fact>
      </div>
      {d.data.transitions.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2" aria-label="Volgende stap">
          <span className="text-xs font-semibold text-slate-600">Volgende stap:</span>
          {d.data.transitions.map((t) => (
            <Btn key={t.to} variant={t.to === "terminated" || (t.to === "draft") ? "neutral" : "primary"} onClick={() => setAction(t)}>
              {ACTION_LABEL[t.to] ?? t.label}
            </Btn>
          ))}
          {k.status === "draft" && !d.data.can.owner && <span className="text-xs text-slate-500">De eigenaar keurt het contract goed voordat het wordt verstuurd.</span>}
        </div>
      )}
      <div role="tablist" aria-label="Onderdelen" className="mb-3 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${tab === t.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "tekst" && (
        <Panel title={`Tekst van versie ${last.version}`} subtitle="Zo staat het in de PDF en het Word-bestand.">
          <div className="max-h-[65dvh] overflow-y-auto rounded-md border border-slate-200 bg-white p-4">
            <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-slate-800">{last.text}</pre>
          </div>
        </Panel>
      )}
      {tab === "versies" && (
        <Panel title="Versies" subtitle="Een versie wordt nooit aangepast; een wijziging maakt een nieuwe versie." bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {d.data.versions.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-[13px] font-semibold text-slate-900">
                    Versie {v.version} {v.version === last.version && <Badge tone="blue">huidig</Badge>}
                  </p>
                  <p className="break-words text-xs text-slate-500">
                    {new Date(v.createdAt * 1000).toLocaleString("nl-BE")} {v.note ? `· ${v.note}` : ""} · vingerafdruk <code>{v.sha256.slice(0, 12)}</code>
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {v.hasPdf && <Btn onClick={() => dl(v.version, "pdf")}>PDF</Btn>}
                  {v.hasDocx && <Btn onClick={() => dl(v.version, "docx")}>Word</Btn>}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {tab === "geschiedenis" && (
        <Panel title="Geschiedenis" bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {d.data.events.map((e, i) => (
              <li key={i} className="px-4 py-2.5 text-[13px]">
                <p className="font-semibold text-slate-900">
                  {EVENT_LABEL[e.event] ?? e.event}
                  {e.to ? `: ${STATUS_TEXT[e.from ?? ""] ?? e.from ?? "—"} → ${STATUS_TEXT[e.to] ?? e.to}` : ""}
                </p>
                <p className="break-words text-xs text-slate-500">
                  {new Date(e.at * 1000).toLocaleString("nl-BE")} · {e.by ?? "onbekend"}
                  {e.note ? ` · ${e.note}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {tab === "juridisch" && <Legal detail={d.data} id={id} onChanged={d.reload} />}

      {action && <TransitionDialog contract={k} action={action} onClose={() => setAction(null)} onDone={(text) => { setAction(null); setMsg(text); setError(null); d.reload(); }} />}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = { pending_approval: "Ter goedkeuring voorleggen", sent: "Goedkeuren (versturen mag nu)", draft: "Terug naar concept", signed: "Als getekend vastleggen", active: "Activeren", terminated: "Beëindigen / annuleren" };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="break-words text-slate-900">{children}</div>
    </div>
  );
}

function TransitionDialog({ contract, action, onClose, onDone }: { contract: ContractItem; action: Detail["transitions"][number]; onClose: () => void; onDone: (msg: string) => void }) {
  const [note, setNote] = useState("");
  const [signedOn, setSignedOn] = useState(todayIso());
  const [ack, setAck] = useState(false);
  return (
    <ConfirmDialog
      title={ACTION_LABEL[action.to] ?? action.label}
      confirmLabel="Bevestigen"
      danger={action.to === "terminated"}
      onClose={onClose}
      onConfirm={async () => {
        // an error thrown here is shown inside the popup by ConfirmDialog
        if (action.needsNote && note.trim().length < 3) throw new Error("Geef een korte reden op.");
        if (action.needsLegalAck && !ack) throw new Error("Bevestig eerst dat je dit contract toch wilt goedkeuren.");
        await cc(`/contracts/${contract.id}/transition`, { method: "POST", body: { to: action.to, ...(note.trim() ? { note: note.trim() } : {}), ...(action.to === "signed" ? { signedOn } : {}), ...(action.needsLegalAck ? { acknowledgeLegal: true } : {}) } });
        onDone(`Status: ${action.label}.`);
      }}
    >
      <p>
        {action.to === "pending_approval" && "Het concept gaat naar de eigenaar ter goedkeuring. Je kunt het daarna niet meer aanpassen, tenzij het wordt teruggestuurd."}
        {action.to === "sent" && "Na goedkeuring worden de definitieve PDF en het Word-bestand (zonder CONCEPT-watermerk) gemaakt en in het dossier gezet. Er wordt niets automatisch verstuurd: jij stuurt het contract zelf door."}
        {action.to === "draft" && "Het contract gaat terug naar concept; een eerdere goedkeuring vervalt. Daarna kun je een nieuwe versie maken."}
        {action.to === "signed" && "Leg vast dat beide partijen getekend hebben."}
        {action.to === "active" && "Het contract is ingegaan."}
        {action.to === "terminated" && "Het contract wordt beëindigd (of geannuleerd). Dit kun je niet terugdraaien."}
      </p>
      {action.to === "signed" && (
        <Row id="t-date" label="Datum van ondertekening">
          <Input id="t-date" type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} className="w-full" />
        </Row>
      )}
      {action.needsNote && (
        <Row id="t-note" label="Reden" required>
          <Input id="t-note" value={note} onChange={(e) => setNote(e.target.value)} className="w-full" maxLength={500} autoFocus />
        </Row>
      )}
      {!action.needsNote && action.to !== "sent" && action.to !== "signed" && (
        <Row id="t-note" label="Opmerking (optioneel)">
          <Input id="t-note" value={note} onChange={(e) => setNote(e.target.value)} className="w-full" maxLength={500} />
        </Row>
      )}
      {action.needsLegalAck && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Ik weet dat dit contract <strong>nog niet door een jurist is nagekeken</strong> en keur het toch goed.
          </span>
        </label>
      )}
    </ConfirmDialog>
  );
}

function Legal({ detail, id, onChanged }: { detail: Detail; id: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async (reviewed: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await cc(`/contracts/${id}/legal-review`, { method: "POST", body: { reviewed } });
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <Panel title="Wat een jurist moet nakijken">
        <p className="mb-2 text-xs text-slate-600">De tekst komt uit de eigen sjablonen van de eigenaar (de bestanden in <code>documents/contracts</code>), die nog niet door een jurist zijn nagekeken. VIBIN geeft hier geen juridisch advies.</p>
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-800">
          {detail.legalFlags.map((f) => (
            <li key={f.id}>{f.text}</li>
          ))}
        </ul>
      </Panel>
      <Panel title="Juridische controle">
        {error && <ErrorNote message={error} />}
        <p className="text-[13px] text-slate-700">{detail.legalReviewed ? "De eigenaar heeft vastgelegd dat een jurist dit contract heeft nagekeken." : "Nog niet vastgelegd dat een jurist dit contract heeft nagekeken."}</p>
        {detail.can.owner ? (
          <Btn className="mt-2" variant={detail.legalReviewed ? "neutral" : "primary"} loading={busy} onClick={() => void toggle(!detail.legalReviewed)}>
            {detail.legalReviewed ? "Controle intrekken" : "Vastleggen: door een jurist nagekeken"}
          </Btn>
        ) : (
          <p className="mt-2 text-xs text-slate-500">Alleen de eigenaar kan dit vastleggen. Een nieuwe versie van de tekst maakt de controle ongeldig.</p>
        )}
      </Panel>
    </div>
  );
}

/* ----------------------------------- list page ----------------------------------- */
interface ListResp {
  contracts: ContractItem[];
  total: number;
  byStatus: Record<string, number>;
  statuses: { id: string; label: string }[];
}
const PAGE = 25;

export function Contracts() {
  const nav = useNavigate();
  const can = useCan();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 300);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const wide = useMedia("(min-width: 768px)");
  const list = useResource<ListResp>(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    p.set("limit", String(PAGE));
    p.set("offset", String((page - 1) * PAGE));
    return cc<ListResp>(`/contracts?${p.toString()}`);
  }, `contracts:${q}:${status}:${page}`);
  const rows = list.data?.contracts ?? [];
  const [partyOpen, setPartyOpen] = useState(false);
  return (
    <div>
      <PageTitle title="Contracten" right={can("contracts.write") ? <Btn onClick={() => setPartyOpen(true)}>Gegevens van VIBIN</Btn> : null} />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">Alle contracten met bedrijven. Een nieuw contract maak je op de pagina van het bedrijf (Bedrijven & Partners → bedrijf → Nieuw contract). De tekst komt uit je eigen sjablonen en is niet juridisch gecontroleerd.</p>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter op status">
        <button type="button" onClick={() => { setStatus(""); setPage(1); }} aria-pressed={status === ""} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === "" ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
          Alle
        </button>
        {(list.data?.statuses ?? []).map((s) => (
          <button key={s.id} type="button" onClick={() => { setStatus(s.id); setPage(1); }} aria-pressed={status === s.id} className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === s.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {s.label} <span className="opacity-70">{list.data?.byStatus[s.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <Panel bodyClassName="p-0">
        <div className="border-b border-slate-200 px-3 py-2.5">
          <Input type="search" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} placeholder="Zoek op titel of bedrijf…" aria-label="Zoek een contract" className="w-full sm:max-w-sm" />
        </div>
        {list.loading && !list.data ? (
          <div className="p-6">
            <Loading label="Contracten laden…" />
          </div>
        ) : list.error ? (
          <div className="p-4">
            <ErrorNote message={list.error} onRetry={list.reload} />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Er zijn geen contracten{q || status ? " met deze zoekopdracht of filter" : ""}.</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>Contract</Th>
                <Th>Bedrijf</Th>
                <Th>Status</Th>
                <Th>Versie</Th>
                <Th>Start</Th>
                <Th>Einde</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => (
                <Tr key={k.id} onClick={() => nav(`/admin/contracts/${k.id}`)}>
                  <Td className="font-semibold">
                    <Link to={`/admin/contracts/${k.id}`} className="text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>
                      {k.title}
                    </Link>
                  </Td>
                  <Td>{k.companyName}</Td>
                  <Td>
                    <Badge tone={CONTRACT_TONE[k.status]}>{k.statusLabel}</Badge>
                  </Td>
                  <Td>{k.currentVersion}</Td>
                  <Td>{day(k.startDate)}</Td>
                  <Td>{k.endDate ? day(k.endDate) : "onbepaald"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((k) => (
              <li key={k.id}>
                <Link to={`/admin/contracts/${k.id}`} className="block min-h-[56px] px-4 py-2.5 hover:bg-slate-50">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-[13px] font-semibold text-slate-900">{k.title}</span>
                    <Badge tone={CONTRACT_TONE[k.status]}>{k.statusLabel}</Badge>
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {k.companyName} · versie {k.currentVersion} · start {day(k.startDate)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.data && list.data.total > 0 && <Pager page={page} pageCount={Math.max(1, Math.ceil(list.data.total / PAGE))} total={list.data.total} onPage={setPage} />}
      </Panel>
      {partyOpen && (
        <Dialog title="Gegevens van VIBIN voor contracten" onClose={() => setPartyOpen(false)} wide footer={<Btn onClick={() => setPartyOpen(false)}>Sluiten</Btn>}>
          <p className="mb-3 text-xs text-slate-600">Deze gegevens staan op elk contract onder “VIBIN”. Alleen de eigenaar kan ze aanpassen. Er wordt niets geraden of automatisch ingevuld.</p>
          <PartyForm canEdit={can("owner")} />
        </Dialog>
      )}
    </div>
  );
}
