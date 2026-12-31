import { useMemo, useState } from "react";
import { cc } from "../api";
import { useMedia, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Panel, Table, Td, Th, Tr } from "../ui";
import { AreaRow, Row, SelectRow, TextRow, fieldErrors } from "./form";
import { day, eur, parseEuro, todayIso } from "./types";

import { t } from "../i18n";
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
        d.agreed.commissionMode === "percentage" && d.agreed.commissionPercentage !== null ? t("commission {replace} %", { replace: String(d.agreed.commissionPercentage).replace(".", ",") }) : null,
        d.agreed.commissionMode === "fixed_per_booking" && d.agreed.commissionFixedCents !== null ? t("commission {commissionFixedCents} per booking", { commissionFixedCents: eur(d.agreed.commissionFixedCents) }) : null,
        d.agreed.fixedFeeCents !== null ? t("fixed fee {fee} {period}", { fee: eur(d.agreed.fixedFeeCents), period: d.agreed.fixedFeePeriod === "month" ? t("per month") : d.agreed.fixedFeePeriod === "year" ? t("per year") : t("for the whole period") }) : null,
        t("payment within {paymentDays} days", { paymentDays: d.agreed.paymentDays }),
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  if (data.loading && !d) return <Loading label={t("Loading finances…")} />;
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
      <p className="text-xs text-slate-500">{t("This is only bookkeeping: nothing is paid, sent or collected here. What is still outstanding is always calculated from the payments and credit notes, not typed in.")}</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={t("Summary")}>
        {tile(t("Invoiced"), d.summary.invoicedCents)}
        {tile(t("Paid"), d.summary.paidCents)}
        {tile(t("Outstanding"), d.summary.openCents, d.summary.openCents > 0 ? "text-amber-700" : "")}
        {tile(t("Overdue"), d.summary.overdueCents, d.summary.overdueCents > 0 ? "text-rose-700" : "")}
      </div>
      {agreedText && (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <strong>{t("Agreements from the contract")}</strong> “{d.agreed!.title}” ({d.agreed!.status === "active" ? t("active") : d.agreed!.status === "signed" ? "getekend" : t("sent")}): {agreedText}.
        </p>
      )}
      {d.can.write && (
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => setAdding("invoice")}>
            {t("Add invoice")}
          </Btn>
          <Btn onClick={() => setAdding("payment")}>{t("Add payment")}</Btn>
          <Btn onClick={() => setAdding("credit_note")}>{t("Add credit note")}</Btn>
        </div>
      )}
      <Panel bodyClassName="p-0" title={t("Bookings ({entries})", { entries: d.entries.length })}>
        {d.entries.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">{t("There are no invoices or payments for this company yet.")}</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>{t("Date")}</Th>
                <Th>{t("Type")}</Th>
                <Th>{t("Number / description")}</Th>
                <Th className="text-right">{t("Amount")}</Th>
                <Th>{t("Balance")}</Th>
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
                  <Td>{e.state ? <span className="flex flex-wrap items-center gap-1.5"><Badge tone={TONE[e.state]}>{e.stateLabel}</Badge>{e.kind === "invoice" && !e.cancelled && (e.openCents ?? 0) > 0 && <span className="text-xs text-slate-500">{t("still")} {eur(e.openCents)} {t("· due")} {day(e.dueDate)}</span>}</span> : "—"}</Td>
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
                    {e.kind === "invoice" && !e.cancelled && (e.openCents ?? 0) > 0 && <span>{t("still")} {eur(e.openCents)}</span>}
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

const TITLES = { invoice: t("Add invoice"), payment: t("Add payment"), credit_note: t("Add credit note") };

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
      setErrs({ amountCents: t("Enter an amount, e.g. 1.250,00.") });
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
            {t("Cancel")}
          </Btn>
          <Btn variant="primary" loading={busy} onClick={() => void save()}>
            {t("Save")}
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
          {kind !== "payment" && <TextRow id="e-ref" label={kind === "invoice" ? t("Invoice number") : t("Number of the credit note")} value={f.reference} onChange={set("reference")} required error={errs.reference} maxLength={60} />}
          {kind === "payment" && <TextRow id="e-ref" label={t("Reference (optional)")} value={f.reference} onChange={set("reference")} error={errs.reference} maxLength={60} />}
          <TextRow id="e-amount" label={t("Amount (in euro)")} value={f.amount} onChange={set("amount")} required inputMode="decimal" placeholder="1.250,00" error={errs.amountCents} hint={cents ? eur(cents) : t("Use a comma for the cents.")} />
          <Row id="e-date" label={kind === "payment" ? t("Date of the payment") : t("Date")} error={errs.entryDate} required>
            <Input id="e-date" type="date" value={f.entryDate} onChange={(e) => set("entryDate")(e.target.value)} className="w-full" />
          </Row>
          {kind === "invoice" && (
            <Row id="e-due" label={t("Due date")} error={errs.dueDate} hint={t("Leave empty = the payment term from the contract (otherwise 30 days).")}>
              <Input id="e-due" type="date" value={f.dueDate} onChange={(e) => set("dueDate")(e.target.value)} className="w-full" />
            </Row>
          )}
          {kind === "payment" && <SelectRow id="e-method" label={t("How was it paid?")} value={f.method} onChange={set("method")} options={[{ value: "bank_transfer", label: t("Bank transfer") }, { value: "cash", label: t("Cash") }, { value: "card", label: t("Card") }, { value: "other", label: t("Other") }]} error={errs.method} />}
          {kind !== "invoice" && (
            <SelectRow
              id="e-rel"
              label={kind === "payment" ? t("For which invoice?") : t("Which invoice does it belong to?")}
              value={f.relatedEntryId}
              onChange={set("relatedEntryId")}
              error={errs.relatedEntryId}
              hint={pickedInvoice ? t("{openCents} is still open.", { openCents: eur(pickedInvoice.openCents) }) : kind === "payment" ? t("Leave empty for an advance that does not belong to an invoice yet.") : undefined}
              options={[{ value: "", label: kind === "payment" ? t("— no invoice (advance) —") : t("— no invoice —") }, ...invoices.map((i) => ({ value: i.id, label: t("{reference} — {openCents} still open", { reference: i.reference ?? "", openCents: eur(i.openCents) }) }))]}
            />
          )}
        </div>
        <TextRow id="e-desc" label={t("Description")} value={f.description} onChange={set("description")} error={errs.description} maxLength={300} placeholder={kind === "invoice" ? t("e.g. Commission November") : ""} />
        <AreaRow id="e-note" label={t("Internal note")} value={f.note} onChange={set("note")} rows={2} maxLength={500} error={errs.note} />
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
              <Btn onClick={onClose}>{t("Close")}</Btn>
              {editable && (
                <>
                  <Btn onClick={() => setMode("edit")}>{t("Change details")}</Btn>
                  {entry.kind !== "payment" && dossier && <Btn onClick={() => setMode("file")}>{t("Link document")}</Btn>}
                  <Btn variant="danger" onClick={() => setMode("cancel")}>
                    {t("Cancel")}
                  </Btn>
                </>
              )}
            </>
          ) : mode === "edit" ? (
            <>
              <Btn onClick={() => setMode("view")} disabled={busy}>{t("Back")}</Btn>
              <Btn variant="primary" loading={busy} onClick={() => void run(() => cc(`/finance/entries/${entry.id}`, { method: "PATCH", body: { ...(f.reference !== (entry.reference ?? "") ? { reference: f.reference } : {}), ...(f.description !== entry.description ? { description: f.description } : {}), ...(entry.kind === "invoice" && f.dueDate && f.dueDate !== entry.dueDate ? { dueDate: f.dueDate } : {}), ...(f.note !== (entry.note ?? "") ? { note: f.note } : {}) } }))}>
                {t("Save")}
              </Btn>
            </>
          ) : (
            <Btn onClick={() => setMode("view")} disabled={busy}>
              {t("Back")}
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
              <Item label={t("Amount")}>{eur(entry.amountCents)}</Item>
              <Item label={t("Date")}>{day(entry.entryDate)}</Item>
              {entry.kind === "invoice" && <Item label={t("Due date")}>{day(entry.dueDate)}</Item>}
              {entry.kind === "invoice" && <Item label={t("Balance")}>{entry.stateLabel}{entry.state !== "paid" && entry.state !== "cancelled" ? t("— {openCents} still open (already {settledCents} paid or credited)", { openCents: eur(entry.openCents), settledCents: eur(entry.settledCents) }) : ""}</Item>}
              {entry.methodLabel && <Item label={t("Paid via")}>{entry.methodLabel}</Item>}
              {entry.description && <Item label={t("Description")}>{entry.description}</Item>}
              {entry.note && <Item label={t("Note")}>{entry.note}</Item>}
              {entry.fileId && <Item label="Document">{t("Linked (see the file, folder Invoices)")}</Item>}
              {entry.cancelled && <Item label={t("Cancelled")}>{entry.cancelReason}</Item>}
            </dl>
          )}
          {mode === "edit" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">{t("You cannot change the amount and the date: if there is a mistake, cancel the booking and enter it again. That way the history stays complete.")}</p>
              {entry.kind !== "payment" && <TextRow id="x-ref" label={t("Number")} value={f.reference} onChange={(v) => setF((x) => ({ ...x, reference: v }))} maxLength={60} />}
              <TextRow id="x-desc" label={t("Description")} value={f.description} onChange={(v) => setF((x) => ({ ...x, description: v }))} maxLength={300} />
              {entry.kind === "invoice" && (
                <Row id="x-due" label={t("Due date")}>
                  <Input id="x-due" type="date" value={f.dueDate} onChange={(e) => setF((x) => ({ ...x, dueDate: e.target.value }))} className="w-full" />
                </Row>
              )}
              <AreaRow id="x-note" label={t("Internal note")} value={f.note} onChange={(v) => setF((x) => ({ ...x, note: v }))} rows={2} maxLength={500} />
            </div>
          )}
          {mode === "file" && (
            <div>
              <p className="mb-2 text-xs text-slate-500">{t("Choose the document in the Invoices or Payments folder of this company. Upload it first through Files if it is not there yet.")}</p>
              {files.loading && !files.data ? <Loading label={t("Loading files…")} /> : files.error ? <ErrorNote message={files.error} /> : (files.data?.files ?? []).length === 0 ? <p className="text-sm text-slate-500">{t("There are no files yet in the Invoices or Payments folders of this company.")}</p> : (
                <ul className="divide-y divide-slate-100">
                  {files.data!.files.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0 break-words text-[13px]">{x.name}</span>
                      <Btn loading={busy} onClick={() => void run(() => cc(`/finance/entries/${entry.id}/file`, { method: "POST", body: { fileId: x.id } }))}>{t("Link")}</Btn>
                    </li>
                  ))}
                </ul>
              )}
              {entry.fileId && <Btn className="mt-2" variant="ghost" onClick={() => void run(() => cc(`/finance/entries/${entry.id}/file`, { method: "POST", body: { fileId: null } }))}>{t("Remove link")}</Btn>}
            </div>
          )}
        </div>
      </Dialog>
      {mode === "cancel" && (
        <ConfirmDialog title={t("Cancel this booking?")} confirmLabel={t("Yes, cancel")} danger onClose={() => setMode("view")} onConfirm={async () => { if (reason.trim().length < 3) throw new Error(t("Give a short reason.")); await cc(`/finance/entries/${entry.id}/cancel`, { method: "POST", body: { reason } }); onChanged(); }}>
          <p>{t("The booking stays in the history (struck through) but no longer counts. You cannot undo this.")}</p>
          <Row id="x-reason" label={t("Reason")}>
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
