import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cc } from "../api";
import { CompanyDialog } from "../partners/CompanyDialog";
import { FinancePanel } from "../partners/FinancePanel";
import { AreaRow, TextRow, CheckRow, fieldErrors } from "../partners/form";
import { CONTRACT_TONE, STATUS_TONE, day, type CompanyDetail, type Contact, type ContractItem } from "../partners/types";
import { useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Loading, PageTitle, Panel } from "../ui";

const TABS = [
  { id: "overzicht", label: "Overzicht" },
  { id: "contacten", label: "Contactpersonen" },
  { id: "contracten", label: "Contracten" },
  { id: "financien", label: "Financiën" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function PartnerDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const detail = useResource<CompanyDetail>(() => cc<CompanyDetail>(`/partners/companies/${id}`), `partner:${id}`);
  const [tab, setTab] = useState<TabId>(() => (TABS.some((t) => t.id === window.location.hash.slice(1)) ? (window.location.hash.slice(1) as TabId) : "overzicht"));
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.slice(1) as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const d = detail.data;

  if (detail.loading && !d) return <Loading label="Bedrijf laden…" />;
  if (detail.error || !d)
    return (
      <div className="space-y-3">
        <ErrorNote message={detail.error ?? "Dit bedrijf bestaat niet."} />
        <Btn onClick={() => nav("/admin/partners")}>Naar alle bedrijven</Btn>
      </div>
    );
  const c = d.company;
  const tabs = TABS.filter((t) => (t.id === "contracten" ? d.can.contracts : t.id === "financien" ? d.can.finance : true));
  const go = (t: TabId) => {
    setTab(t);
    window.location.hash = t;
  };

  return (
    <div>
      <PageTitle
        title={c.name}
        crumbs={
          <Link to="/admin/partners" className="text-xs text-brand-700 hover:underline">
            ← Alle bedrijven
          </Link>
        }
        right={
          <div className="flex flex-wrap gap-2">
            {d.can.files && d.dossier && (
              <Btn onClick={() => nav(`/admin/storage?f=${d.dossier!.folderId}`)}>Dossier openen</Btn>
            )}
            {d.can.contractsWrite && !c.archivedAt && (
              <Btn variant="primary" onClick={() => nav(`/admin/partners/${c.id}/contracts/new`)}>
                Nieuw contract
              </Btn>
            )}
          </div>
        }
      />
      {c.archivedAt && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <span>Dit bedrijf is gearchiveerd en staat niet meer in de gewone lijst. Zijn contracten en bestanden blijven bewaard.</span>
          {d.can.write && (
            <Btn
              onClick={async () => {
                await cc(`/partners/companies/${c.id}/restore`, { method: "POST" });
                detail.reload();
              }}
            >
              Terugzetten
            </Btn>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {notice}
        </p>
      )}
      <div role="tablist" aria-label="Onderdelen" className="mb-3 flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)} className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${tab === t.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {t.label}
            {t.id === "contacten" && <span className="ml-1 opacity-70">{d.contacts.length}</span>}
            {t.id === "contracten" && d.contractsByStatus && <span className="ml-1 opacity-70">{Object.values(d.contractsByStatus).reduce((a, b) => a + b, 0)}</span>}
          </button>
        ))}
      </div>

      {tab === "overzicht" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel
            title="Bedrijfsgegevens"
            right={
              d.can.write && !c.archivedAt ? (
                <Btn onClick={() => setEditing(true)}>Aanpassen</Btn>
              ) : null
            }
          >
            <dl className="grid gap-x-4 gap-y-2.5 text-[13px] sm:grid-cols-2">
              <Fact label="Status">
                <Badge tone={STATUS_TONE[c.status]}>{c.statusLabel}</Badge>
              </Fact>
              <Fact label="Officiële naam">{c.legalName}</Fact>
              <Fact label="Ondernemingsnummer">{c.enterpriseNumber}</Fact>
              <Fact label="Btw-nummer">{c.vatNumber}</Fact>
              <Fact label="Adres">{[c.street, [c.postalCode, c.city].filter(Boolean).join(" "), c.country !== "BE" ? c.country : null].filter(Boolean).join(", ")}</Fact>
              <Fact label="Aantal locaties">{c.locationCount}</Fact>
              <Fact label="Website">{c.website ? <a href={c.website} target="_blank" rel="noopener noreferrer" className="break-all text-brand-700 hover:underline">{c.website}</a> : null}</Fact>
              <Fact label="E-mail">{c.email ? <a href={`mailto:${c.email}`} className="break-all text-brand-700 hover:underline">{c.email}</a> : null}</Fact>
              <Fact label="Telefoon">{c.phone}</Fact>
              <Fact label="Aangemaakt">{new Date(c.createdAt * 1000).toLocaleDateString("nl-BE")}</Fact>
            </dl>
          </Panel>
          <div className="space-y-3">
            <Panel title="Interne notities">
              <p className={`whitespace-pre-wrap break-words text-[13px] ${c.notes ? "text-slate-800" : "text-slate-400"}`}>{c.notes || "Geen notities."}</p>
            </Panel>
            <Panel title="Kort overzicht">
              <ul className="space-y-1 text-[13px] text-slate-700">
                <li>
                  <strong>{d.contacts.length}</strong> contactperso{d.contacts.length === 1 ? "on" : "nen"} · hoofdcontact: {d.contacts.find((x) => x.isPrimary)?.name ?? "—"}
                </li>
                {d.contractsByStatus && (
                  <li>
                    Contracten: {Object.entries(d.contractsByStatus).length === 0 ? "nog geen" : Object.entries(d.contractsByStatus).map(([s, n]) => `${n} ${s}`).join(", ")}
                  </li>
                )}
                {d.can.files && d.dossier && (
                  <li>
                    <Link to={`/admin/storage?f=${d.dossier.folderId}`} className="text-brand-700 hover:underline">
                      Dossier met documenten openen
                    </Link>
                  </li>
                )}
              </ul>
            </Panel>
            {d.can.write && !c.archivedAt && (
              <Btn variant="ghost" className="text-rose-700" onClick={() => setArchiving(true)}>
                Dit bedrijf archiveren
              </Btn>
            )}
          </div>
        </div>
      )}
      {tab === "contacten" && <Contacts companyId={c.id} contacts={d.contacts} canWrite={d.can.write && !c.archivedAt} onChanged={detail.reload} />}
      {tab === "contracten" && d.can.contracts && <CompanyContracts companyId={c.id} canWrite={d.can.contractsWrite && !c.archivedAt} />}
      {tab === "financien" && d.can.finance && <FinancePanel companyId={c.id} onChanged={detail.reload} />}

      {editing && (
        <CompanyDialog
          company={c}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setNotice("De gegevens zijn opgeslagen.");
            detail.reload();
          }}
        />
      )}
      {archiving && (
        <ConfirmDialog
          title="Dit bedrijf archiveren?"
          confirmLabel="Archiveren"
          danger
          onClose={() => setArchiving(false)}
          onConfirm={async () => {
            await cc(`/partners/companies/${c.id}/archive`, { method: "POST" });
            nav("/admin/partners");
          }}
        >
          <p>
            <strong>{c.name}</strong> verdwijnt uit de gewone lijst. Contracten, financiën en bestanden blijven bewaard en je kunt het bedrijf altijd terugzetten. Met een lopend contract kan dit niet.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  const empty = children === null || children === undefined || children === "";
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className={`break-words ${empty ? "text-slate-400" : "text-slate-900"}`}>{empty ? "—" : children}</dd>
    </div>
  );
}

/* --------------------------------- contacts --------------------------------- */
function Contacts({ companyId, contacts, canWrite, onChanged }: { companyId: string; contacts: Contact[]; canWrite: boolean; onChanged: () => void }) {
  const [form, setForm] = useState<Contact | "new" | null>(null);
  const [removing, setRemoving] = useState<Contact | null>(null);
  return (
    <Panel title="Contactpersonen" right={canWrite ? <Btn variant="primary" onClick={() => setForm("new")}>Contactpersoon toevoegen</Btn> : null} bodyClassName="p-0">
      {contacts.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">Er zijn nog geen contactpersonen. {canWrite && "Voeg de persoon toe die je op het contract wilt zetten."}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {contacts.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="break-words text-[13px] font-semibold text-slate-900">
                  {k.name} {k.isPrimary && <Badge tone="blue">hoofdcontact</Badge>}
                </p>
                <p className="break-words text-xs text-slate-500">{[k.role, k.email, k.phone].filter(Boolean).join(" · ") || "Geen gegevens"}</p>
                {k.note && <p className="break-words text-xs text-slate-400">{k.note}</p>}
              </div>
              {canWrite && (
                <div className="flex shrink-0 gap-2">
                  <Btn onClick={() => setForm(k)}>Aanpassen</Btn>
                  <Btn variant="ghost" className="text-rose-700" onClick={() => setRemoving(k)}>
                    Verwijderen
                  </Btn>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {form && <ContactDialog companyId={companyId} contact={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); onChanged(); }} />}
      {removing && (
        <ConfirmDialog title="Contactpersoon verwijderen?" confirmLabel="Verwijderen" danger onClose={() => setRemoving(null)} onConfirm={async () => { await cc(`/partners/contacts/${removing.id}`, { method: "DELETE" }); setRemoving(null); onChanged(); }}>
          <p>
            <strong>{removing.name}</strong> wordt van dit bedrijf verwijderd. Bestaande contracten blijven zoals ze zijn.
          </p>
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function ContactDialog({ companyId, contact, onClose, onSaved }: { companyId: string; contact?: Contact; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: contact?.name ?? "", role: contact?.role ?? "", email: contact?.email ?? "", phone: contact?.phone ?? "", note: contact?.note ?? "", isPrimary: contact?.isPrimary ?? false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const save = async () => {
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      if (contact) await cc(`/partners/contacts/${contact.id}`, { method: "PATCH", body: f });
      else await cc(`/partners/companies/${companyId}/contacts`, { method: "POST", body: f });
      onSaved();
    } catch (e) {
      setErrs(fieldErrors((e as { details?: unknown }).details));
      setError(errText(e));
      setBusy(false);
    }
  };
  const set = (k: "name" | "role" | "email" | "phone" | "note") => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Dialog
      title={contact ? "Contactpersoon aanpassen" : "Contactpersoon toevoegen"}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>
            Annuleren
          </Btn>
          <Btn variant="primary" loading={busy} onClick={() => void save()} disabled={f.name.trim().length < 2}>
            Opslaan
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div role="alert">
            <ErrorNote message={error} />
          </div>
        )}
        <TextRow id="k-name" label="Naam" value={f.name} onChange={set("name")} required error={errs.name} maxLength={120} />
        <TextRow id="k-role" label="Functie" value={f.role} onChange={set("role")} error={errs.role} maxLength={120} placeholder="bv. zaakvoerder" />
        <TextRow id="k-mail" label="E-mail" value={f.email} onChange={set("email")} error={errs.email} type="email" inputMode="email" />
        <TextRow id="k-phone" label="Telefoon" value={f.phone} onChange={set("phone")} error={errs.phone} type="tel" inputMode="tel" />
        <AreaRow id="k-note" label="Notitie" value={f.note} onChange={set("note")} rows={2} maxLength={300} error={errs.note} />
        <CheckRow id="k-primary" label="Dit is het hoofdcontact" checked={f.isPrimary} onChange={(v) => setF((x) => ({ ...x, isPrimary: v }))} hint="Het hoofdcontact komt standaard op nieuwe contracten." />
      </div>
    </Dialog>
  );
}

/* --------------------------------- contracts --------------------------------- */
function CompanyContracts({ companyId, canWrite }: { companyId: string; canWrite: boolean }) {
  const nav = useNavigate();
  const list = useResource<{ contracts: ContractItem[] }>(() => cc<{ contracts: ContractItem[] }>(`/contracts?company=${companyId}`), `ccontracts:${companyId}`);
  return (
    <Panel title="Contracten" right={canWrite ? <Btn variant="primary" onClick={() => nav(`/admin/partners/${companyId}/contracts/new`)}>Nieuw contract</Btn> : null} bodyClassName="p-0">
      {list.loading && !list.data ? (
        <div className="p-6">
          <Loading label="Contracten laden…" />
        </div>
      ) : list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} onRetry={list.reload} />
        </div>
      ) : (list.data?.contracts ?? []).length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">Er zijn nog geen contracten met dit bedrijf. {canWrite && "Maak er een met de knop hierboven."}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.data!.contracts.map((k) => (
            <li key={k.id}>
              <Link to={`/admin/contracts/${k.id}`} className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-slate-50">
                <span className="min-w-0">
                  <span className="block break-words text-[13px] font-semibold text-slate-900">{k.title}</span>
                  <span className="block text-xs text-slate-500">
                    {k.kindLabel} · versie {k.currentVersion} · start {day(k.startDate)}
                    {k.endDate ? ` · einde ${day(k.endDate)}` : " · onbepaalde duur"}
                  </span>
                </span>
                <Badge tone={CONTRACT_TONE[k.status]}>{k.statusLabel}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
