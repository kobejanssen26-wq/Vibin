/**
 * Financiële administratie per bedrijf — administration ONLY: nothing here pays, sends or collects anything.
 *
 * Three kinds of entry: an invoice (VIBIN asks the partner for money), a payment (money received, optionally pointing at the
 * invoice it settles) and a credit note (reduces an invoice). What is still open on an invoice is always COMPUTED from the
 * payments and credit notes that point at it, never typed in, so the figures cannot drift apart. An entry is never deleted and its
 * amount and date are never edited: a mistake is corrected by cancelling the entry (with a reason) and entering it again, so the
 * history stays complete.
 */
import { z } from "zod";

export const ENTRY_KINDS = ["invoice", "payment", "credit_note"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export const KIND_LABEL: Record<EntryKind, string> = { invoice: "Factuur", payment: "Betaling", credit_note: "Creditnota" };
export const METHODS = ["bank_transfer", "cash", "card", "other"] as const;
export const METHOD_LABEL: Record<(typeof METHODS)[number], string> = { bank_transfer: "Overschrijving", cash: "Contant", card: "Kaart", other: "Andere" };

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Gebruik een datum in de vorm JJJJ-MM-DD.")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Dit is geen bestaande datum.");
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const optText = (max: number) => z.preprocess((v) => (typeof v === "string" ? (v.replace(CONTROL, "").trim() === "" ? undefined : v.replace(CONTROL, "").trim()) : v), z.string().max(max).optional());

export const entryCreate = z
  .object({
    companyId: z.string().min(1).max(64),
    kind: z.enum(ENTRY_KINDS),
    reference: optText(60),
    description: optText(300),
    amountCents: z.number().int("Het bedrag moet in hele centen zijn.").min(1, "Het bedrag moet groter zijn dan 0.").max(1_000_000_000, "Dit bedrag is te groot."),
    entryDate: isoDate,
    dueDate: isoDate.optional(),
    relatedEntryId: optText(64),
    method: z.enum(METHODS).optional(),
    contractId: optText(64),
    note: optText(500),
  })
  .superRefine((e, ctx) => {
    const need = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if ((e.kind === "invoice" || e.kind === "credit_note") && !e.reference) need("reference", e.kind === "invoice" ? "Vul het factuurnummer in." : "Vul het nummer van de creditnota in.");
    if (e.kind !== "invoice" && e.dueDate) need("dueDate", "Een vervaldatum hoort alleen bij een factuur.");
    if (e.kind === "invoice" && e.dueDate && e.dueDate < e.entryDate) need("dueDate", "De vervaldatum ligt vóór de factuurdatum.");
    if (e.kind === "invoice" && e.relatedEntryId) need("relatedEntryId", "Een factuur hoort niet bij een andere factuur.");
    if (e.kind !== "payment" && e.method) need("method", "Een betaalwijze hoort alleen bij een betaling.");
  });
export type EntryInput = z.infer<typeof entryCreate>;

export const entryPatch = z.object({ reference: optText(60), description: optText(300), dueDate: isoDate.optional(), method: z.enum(METHODS).optional(), note: optText(500) }).strict();

export const today = () => new Date().toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface InvoiceFigures {
  amountCents: number;
  /** payments + credit notes that point at the invoice (cancelled ones excluded) */
  settledCents: number;
  dueDate: string | null;
  cancelled: boolean;
}

export type InvoiceState = "cancelled" | "paid" | "overdue" | "open" | "partial";

export function invoiceState(i: InvoiceFigures, asOf = today()): { state: InvoiceState; openCents: number } {
  if (i.cancelled) return { state: "cancelled", openCents: 0 };
  const open = Math.max(0, i.amountCents - i.settledCents);
  if (open === 0) return { state: "paid", openCents: 0 };
  if (i.dueDate && i.dueDate < asOf) return { state: "overdue", openCents: open };
  return { state: i.settledCents > 0 ? "partial" : "open", openCents: open };
}

export const STATE_LABEL: Record<InvoiceState, string> = { cancelled: "Geannuleerd", paid: "Betaald", overdue: "Achterstallig", open: "Open", partial: "Deels betaald" };
