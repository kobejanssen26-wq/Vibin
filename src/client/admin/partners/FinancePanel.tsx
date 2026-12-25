import { useMemo, useState } from "react";
import { cc } from "../api";
import { useMedia, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Panel, Table, Td, Th, Tr } from "../ui";
import { AreaRow, Row, SelectRow, TextRow, fieldErrors } from "./form";
import { day, eur, parseEuro, todayIso } from "./types";

interface Entry {
  id: string;
  kind: "invoice" | "payment" | "credit_note";
  kindLabel: string;
  reference: string | null;
  description: string;
  amountCents: number;
  entryDate: string;
  dueDate: string | null;
  relatedEntryId: string | null;
  method: string | null;
  methodLabel: string | null;
  fileId: string | null;
  cancelled: boolean;
  cancelReason: string | null;
  note: string | null;
  state: "open" | "partial" | "paid" | "overdue" | "cancelled" | null;
  stateLabel: string | null;
  openCents: number | null;
  settledCents: number | null;
}
interface Resp {
  company: { id: string; name: string };
  summary: { invoicedCents: number; creditedCents: number; paidCents: number; openCents: number; overdueCents: number; balanceCents: number };
  entries: Entry[];
  agreed: { title: string; kind: string; status: string; commissionMode: string | null; commissionPercentage: number | null; commissionFixedCents: number | null; fixedFeeCents: number | null; fixedFeePeriod: string | null; paymentDays: number } | null;
  dossierFolderId: string | null;
  can: { write: boolean };
}
const TONE = { open: "blue", partial: "amber", paid: "green", overdue: "red", cancelled: "slate" } as const;

/** The money side of one company: what was invoiced, paid and is still open. Administration only — nothing here pays or sends anything. */
export function FinancePanel({ companyId, onChanged }: { companyId: string; onChanged?: () => void }) {
  const data = useResource<Resp>(() => cc<Resp>(`/finance/companies/${companyId}`), `fin:${companyId}`);
  const [adding, setAdding] = useState<"invoice" | "payment" | "credit_note" | null>(null);
  const [selected, setSelected] = useState<Entry | null>(null);
  const wide = useMedia("(min-width: 768px)");
  const d = data.data;
  const invoices = useMemo(() => (d?.entries ?? []).filter((e) => e.kind === "invoice" && !e.cancelled && (e.openCents ?? 0) > 0), [d]);
  const changed = () => {
    data.reload();
    onChanged?.();
  };
  const agreedText = d?.agreed
    ? [
        d.agreed.commissionMode === "percentage" && d.agreed.commissionPercentage !== null ? `commissie ${String(d.agreed.commissionPercentage).replace(".", ",")} %` : null,
        d.agreed.commissionMode === "fixed_per_booking" && d.agreed.commissionFixedCents !== null ? `commissie ${eur(d.agreed.commissionFixedCents)} per boeking` : null,
        d.agreed.fixedFeeCents !== null ? `vaste vergoeding ${eur(d.agreed.fixedFeeCents)} ${d.agreed.fixedFeePeriod === "month" ? "per maand" : d.agreed.fixedFeePeriod === "year" ? "per jaar" : "voor de hele periode"}` : null,
        `betaling binnen ${d.agreed.paymentDays} dagen`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  if (data.loading && !d) return <Loading label="Financiën laden…" />;
  if (data.error) return <ErrorNote message={data.error} onRetry={data.reload} />;
  if (!d) return null;

  const tile = (label: string, value: number, tone = "") => (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold tabular-nums ${tone || "text-slate-900"}`}>{eur(value)}</p>
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Dit is alleen een administratie: er wordt hier niets betaald, verstuurd of geïnd. Wat nog openstaat wordt altijd berekend uit de betalingen en creditnota’s, niet ingetypt.</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Samenvatting">
        {tile("Gefactureerd", d.summary.invoicedCents)}
        {tile("Betaald", d.summary.paidCents)}
        {tile("Openstaand", d.summary.openCents, d.summary.openCents > 0 ? "text-amber-700" : "")}
        {tile("Achterstallig", d.summary.overdueCents, d.summary.overdueCents > 0 ? "text-rose-700" : "")}
      </div>
      {agreedText && (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <strong>Afspraken uit het contract</strong> “{d.agreed!.title}” ({d.agreed!.status === "active" ? "actief" : d.agreed!.status === "signed" ? "getekend" : "verstuurd"}): {agreedText}.
        </p>
      )}
      {d.can.write && (
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => setAdding("invoice")}>
            Factuur toevoegen
          </Btn>
          <Btn onClick={() => setAdding("payment")}>Betaling toevoegen</Btn>
          <Btn onClick={() => setAdding("credit_note")}>Creditnota toevoegen</Btn>
        </div>
      )}
      <Panel bodyClassName="p-0" title={`Boekingen (${d.entries.length})`}>
        {d.entries.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Er zijn nog geen facturen of betalingen voor dit bedrijf.</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>Datum</Th>
                <Th>Soort</Th>
                <Th>Nummer / omschrijving</Th>
                <Th className="text-right">Bedrag</Th>
                <Th>Stand</Th>
              </tr>
            </thead>
            <tbody>
              {d.entries.map((e) => (
                <Tr key={e.id} onClick={() => setSelected(e)}>
                  <Td>{day(e.entryDate)}</Td>
                  <Td>{e.kindLabel}</Td>
                  <Td>
                    <button type="button" onClick={() => setSelected(e)} className={`text-left font-medium text-brand-700 hover:underline ${e.cancelled ? "line-through opacity-60" : ""}`}>
                      {e.reference || e.description || "—"}
                    </button>
                    {e.reference && e.description && <span className="block text-xs text-slate-500">{e.description}</span>}
                  </Td>
                  <Td className={`text-right tabular-nums ${e.kind === "payment" ? "text-emerald-700" : ""} ${e.cancelled ? "line-through opacity-60" : ""}`}>{e.kind === "payment" || e.kind === "credit_note" ? "− " : ""}{eur(e.amountCents)}</Td>
                  <Td>{e.state ? <span className="flex flex-wrap items-center gap-1.5"><Badge tone={TONE[e.state]}>{e.stateLabel}</Badge>{e.kind === "invoice" && !e.cancelled && (e.openCents ?? 0) > 0 && <span className="text-xs text-slate-500">nog {eur(e.openCents)} · vervalt {day(e.dueDate)}</span>}</span> : "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100">
            {d.entries.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setSelected(e)} className="block min-h-[56px] w-full px-4 py-2.5 text-left hover:bg-slate-50">
                  <span className="flex items-start justify-between gap-2">
                    <span className={`min-w-0 break-words text-[13px] font-semibold text-slate-900 ${e.cancelled ? "line-through opacity-60" : ""}`}>
                      {e.kindLabel} {e.reference ?? ""}
                    </span>
                    <span className={`shrink-0 text-[13px] font-semibold tabular-nums ${e.kind === "payment" ? "text-emerald-700" : ""}`}>{e.kind !== "invoice" ? "− " : ""}{eur(e.amountCents)}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    {day(e.entryDate)}
                    {e.state && <Badge tone={TONE[e.state]}>{e.stateLabel}</Badge>}
                    {e.kind === "invoice" && !e.cancelled && (e.openCents ?? 0) > 0 && <span>nog {eur(e.openCents)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {adding && <EntryDialog kind={adding} companyId={companyId} invoices={invoices} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); changed(); }} />}
      {selected && <EntryDetail entry={selected} companyId={companyId} canWrite={d.can.write} dossier={d.dossierFolderId !== null} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); changed(); }} />}
    </div>
  );
}

const TITLES = { invoice: "Factuur toevoegen", payment: "Betaling toevoegen", credit_note: "Creditnota toevoegen" };

function EntryDialog({ kind, companyId, invoices, onClose, onSaved }: { kind: "invoice" | "payment" | "credit_note"; companyId: string; invoices: Entry[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ reference: "", description: "", amount: "", entryDate: todayIso(), dueDate: "", relatedEntryId: "", method: "bank_transfer", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const cents = parseEuro(f.amount);
  const pickedInvoice = invoices.find((i) => i.id === f.relatedEntryId);
  const save = async () => {
    setError(null);
    setErrs({});
    if (cents === null || cents < 1) {
      setErrs({ amountCents: "Vul een bedrag in, bv. 1.250,00." });
      return;
    }
    setBusy(true);
    try {
      await cc("/finance/entries", {
        method: "POST",
        body: { companyId, kind, amountCents: cents, entryDate: f.entryDate, reference: f.reference, description: f.description, note: f.note, ...(kind === "invoice" && f.dueDate ? { dueDate: f.dueDate } : {}), ...(kind !== "invoice" && f.relatedEntryId ? { relatedEntryId: f.relatedEntryId } : {}), ...(kind === "payment" ? { method: f.method } : {}) },
      });
      onSaved();
    } catch (e) {
      setErrs(fieldErrors((e as { details?: unknown }).details));
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={TITLES[kind]}
      onClose={onClose}
      wide
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>
            Annuleren
          </Btn>
          <Btn variant="primary" loading={busy} onClick={() => void save()}>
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
        <div className="grid gap-3 sm:grid-cols-2">
          {kind !== "payment" && <TextRow id="e-ref" label={kind === "invoice" ? "Factuurnummer" : "Nummer van de creditnota"} value={f.reference} onChange={set("reference")} required error={errs.reference} maxLength={60} />}
          {kind === "payment" && <TextRow id="e-ref" label="Referentie (optioneel)" value={f.reference} onChange={set("reference")} error={errs.reference} maxLength={60} />}
          <TextRow id="e-amount" label="Bedrag (in euro)" value={f.amount} onChange={set("amount")} required inputMode="decimal" placeholder="1.250,00" error={errs.amountCents} hint={cents ? eur(cents) : "Gebruik een komma voor de centen."} />
          <Row id="e-date" label={kind === "payment" ? "Datum van de betaling" : "Datum"} error={errs.entryDate} required>
            <Input id="e-date" type="date" value={f.entryDate} onChange={(e) => set("entryDate")(e.target.value)} className="w-full" />
          </Row>
          {kind === "invoice" && (
            <Row id="e-due" label="Vervaldatum" error={errs.dueDate} hint="Leeg laten = de betalingstermijn uit het contract (anders 30 dagen).">
              <Input id="e-due" type="date" value={f.dueDate} onChange={(e) => set("dueDate")(e.target.value)} className="w-full" />
            </Row>
          )}
          {kind === "payment" && <SelectRow id="e-method" label="Hoe is er betaald?" value={f.method} onChange={set("method")} options={[{ value: "bank_transfer", label: "Overschrijving" }, { value: "cash", label: "Contant" }, { value: "card", label: "Kaart" }, { value: "other", label: "Andere" }]} error={errs.method} />}
          {kind !== "invoice" && (
            <SelectRow
              id="e-rel"
              label={kind === "payment" ? "Voor welke factuur?" : "Bij welke factuur?"}
              value={f.relatedEntryId}
              onChange={set("relatedEntryId")}
              error={errs.relatedEntryId}
              hint={pickedInvoice ? `Er staat nog ${eur(pickedInvoice.openCents)} open.` : kind === "payment" ? "Laat leeg voor een voorschot dat nog bij geen factuur hoort." : undefined}
              options={[{ value: "", label: kind === "payment" ? "— geen factuur (voorschot) —" : "— geen factuur —" }, ...invoices.map((i) => ({ value: i.id, label: `${i.reference} — nog ${eur(i.openCents)} open` }))]}
            />
          )}
        </div>
        <TextRow id="e-desc" label="Omschrijving" value={f.description} onChange={set("description")} error={errs.description} maxLength={300} placeholder={kind === "invoice" ? "bv. Commissie november" : ""} />
        <AreaRow id="e-note" label="Interne notitie" value={f.note} onChange={set("note")} rows={2} maxLength={500} error={errs.note} />
      </div>
    </Dialog>
  );
}

function EntryDetail({ entry, companyId, canWrite, dossier, onClose, onChanged }: { entry: Entry; companyId: string; canWrite: boolean; dossier: boolean; onClose: () => void; onChanged: () => void }) {
  const [mode, setMode] = useState<"view" | "edit" | "cancel" | "file">("view");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ reference: entry.reference ?? "", description: entry.description, dueDate: entry.dueDate ?? "", note: entry.note ?? "" });
  const [reason, setReason] = useState("");
  const files = useResource<{ files: { id: string; name: string; linked: boolean }[] } | null>(() => (mode === "file" ? cc<{ files: { id: string; name: string; linked: boolean }[] }>(`/finance/companies/${companyId}/files`) : Promise.resolve(null)), `finfiles:${mode}`);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const editable = canWrite && !entry.cancelled;
  return (
    <>
      <Dialog
        title={`${entry.kindLabel} ${entry.reference ?? ""}`.trim()}
        onClose={onClose}
        wide
        footer={
          mode === "view" ? (
            <>
              <Btn onClick={onClose}>Sluiten</Btn>
              {editable && (
                <>
                  <Btn onClick={() => setMode("edit")}>Gegevens aanpassen</Btn>
                  {entry.kind !== "payment" && dossier && <Btn onClick={() => setMode("file")}>Document koppelen</Btn>}
                  <Btn variant="danger" onClick={() => setMode("cancel")}>
                    Annuleren
                  </Btn>
                </>
              )}
            </>
          ) : mode === "edit" ? (
            <>
              <Btn onClick={() => setMode("view")} disabled={busy}>Terug</Btn>
              <Btn variant="primary" loading={busy} onClick={() => void run(() => cc(`/finance/entries/${entry.id}`, { method: "PATCH", body: { ...(f.reference !== (entry.reference ?? "") ? { reference: f.reference } : {}), ...(f.description !== entry.description ? { description: f.description } : {}), ...(entry.kind === "invoice" && f.dueDate && f.dueDate !== entry.dueDate ? { dueDate: f.dueDate } : {}), ...(f.note !== (entry.note ?? "") ? { note: f.note } : {}) } }))}>
                Opslaan
              </Btn>
            </>
          ) : (
            <Btn onClick={() => setMode("view")} disabled={busy}>
              Terug
            </Btn>
          )
        }
      >
        <div className="space-y-3">
          {error && (
            <div role="alert">
              <ErrorNote message={error} />
            </div>
          )}
          {mode === "view" && (
            <dl className="grid gap-x-4 gap-y-2 text-[13px] sm:grid-cols-2">
              <Item label="Bedrag">{eur(entry.amountCents)}</Item>
              <Item label="Datum">{day(entry.entryDate)}</Item>
              {entry.kind === "invoice" && <Item label="Vervaldatum">{day(entry.dueDate)}</Item>}
              {entry.kind === "invoice" && <Item label="Stand">{entry.stateLabel}{entry.state !== "paid" && entry.state !== "cancelled" ? ` — nog ${eur(entry.openCents)} open (al ${eur(entry.settledCents)} betaald of gecrediteerd)` : ""}</Item>}
              {entry.methodLabel && <Item label="Betaald via">{entry.methodLabel}</Item>}
              {entry.description && <Item label="Omschrijving">{entry.description}</Item>}
              {entry.note && <Item label="Notitie">{entry.note}</Item>}
              {entry.fileId && <Item label="Document">Gekoppeld (zie het dossier, map Facturen)</Item>}
              {entry.cancelled && <Item label="Geannuleerd">{entry.cancelReason}</Item>}
            </dl>
          )}
          {mode === "edit" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">Het bedrag en de datum kun je niet aanpassen: bij een fout annuleer je de boeking en voer je ze opnieuw in. Zo blijft de geschiedenis compleet.</p>
              {entry.kind !== "payment" && <TextRow id="x-ref" label="Nummer" value={f.reference} onChange={(v) => setF((x) => ({ ...x, reference: v }))} maxLength={60} />}
              <TextRow id="x-desc" label="Omschrijving" value={f.description} onChange={(v) => setF((x) => ({ ...x, description: v }))} maxLength={300} />
              {entry.kind === "invoice" && (
                <Row id="x-due" label="Vervaldatum">
                  <Input id="x-due" type="date" value={f.dueDate} onChange={(e) => setF((x) => ({ ...x, dueDate: e.target.value }))} className="w-full" />
                </Row>
              )}
              <AreaRow id="x-note" label="Interne notitie" value={f.note} onChange={(v) => setF((x) => ({ ...x, note: v }))} rows={2} maxLength={500} />
            </div>
          )}
          {mode === "file" && (
            <div>
              <p className="mb-2 text-xs text-slate-500">Kies het document in de map Facturen of Betalingen van dit bedrijf. Upload het eerst via Bestanden als het er nog niet staat.</p>
              {files.loading && !files.data ? <Loading label="Bestanden laden…" /> : files.error ? <ErrorNote message={files.error} /> : (files.data?.files ?? []).length === 0 ? <p className="text-sm text-slate-500">Er staan nog geen bestanden in de mappen Facturen of Betalingen van dit bedrijf.</p> : (
                <ul className="divide-y divide-slate-100">
                  {files.data!.files.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0 break-words text-[13px]">{x.name}</span>
                      <Btn loading={busy} onClick={() => void run(() => cc(`/finance/entries/${entry.id}/file`, { method: "POST", body: { fileId: x.id } }))}>Koppelen</Btn>
                    </li>
                  ))}
                </ul>
              )}
              {entry.fileId && <Btn className="mt-2" variant="ghost" onClick={() => void run(() => cc(`/finance/entries/${entry.id}/file`, { method: "POST", body: { fileId: null } }))}>Koppeling verwijderen</Btn>}
            </div>
          )}
        </div>
      </Dialog>
      {mode === "cancel" && (
        <ConfirmDialog title="Deze boeking annuleren?" confirmLabel="Ja, annuleren" danger onClose={() => setMode("view")} onConfirm={async () => { if (reason.trim().length < 3) throw new Error("Geef een korte reden op."); await cc(`/finance/entries/${entry.id}/cancel`, { method: "POST", body: { reason } }); onChanged(); }}>
          <p>De boeking blijft in de geschiedenis staan (doorgestreept) maar telt niet meer mee. Dit kun je niet ongedaan maken.</p>
          <Row id="x-reason" label="Reden">
            <Input id="x-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full" maxLength={300} autoFocus />
          </Row>
        </ConfirmDialog>
      )}
    </>
  );
}

const Item = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs font-semibold text-slate-500">{label}</dt>
    <dd className="break-words text-slate-900">{children}</dd>
  </div>
);
