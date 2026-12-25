/**
 * Financiële administratie API — mounted at /api/admin/cc/finance behind the staff gate; the permission gate asks for
 * `finance.read` and every write checks `finance.write` here. ADMINISTRATION ONLY: nothing here pays, sends or collects money.
 * What is open on an invoice is computed from the payments / credit notes that point at it (see lib/finance.ts); entries are
 * never deleted and their amount/date never edited — a mistake is cancelled (with a reason) and entered again.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { audit } from "../lib/audit";
import { newId } from "../lib/id";
import { addDays, entryCreate, entryPatch, invoiceState, KIND_LABEL, METHOD_LABEL, STATE_LABEL, today, type EntryKind } from "../lib/finance";
import { canUseArea, companyFolderId } from "../lib/doc-store";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const isOwner = (c: Context<Ctx>) => c.get("adminRole") === "owner";
const holds = (c: Context<Ctx>, perm: string) => isOwner(c) || c.get("adminPerms").includes(perm);
const needWrite = (c: Context<Ctx>) => {
  if (!holds(c, "finance.write")) throw forbidden("Je mag de financiële gegevens bekijken, maar niet aanpassen.");
};
const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const nowSec = () => Math.floor(Date.now() / 1000);

interface EntryRow {
  id: string;
  company_id: string;
  contract_id: string | null;
  kind: EntryKind;
  reference: string | null;
  description: string;
  amount_cents: number;
  currency: string;
  entry_date: string;
  due_date: string | null;
  related_entry_id: string | null;
  method: keyof typeof METHOD_LABEL | null;
  file_id: string | null;
  cancelled_at: number | null;
  cancel_reason: string | null;
  note: string | null;
  created_at: number;
  updated_at: number;
  /** invoices only: payments + credit notes pointing at it */
  settled: number;
}

/** Every entry of a company, invoices with what was settled on them. */
const ENTRY_SQL = `SELECT e.*, CASE WHEN e.kind = 'invoice' THEN COALESCE((SELECT SUM(x.amount_cents) FROM finance_entries x WHERE x.related_entry_id = e.id AND x.cancelled_at IS NULL AND x.kind IN ('payment','credit_note')), 0) ELSE 0 END AS settled FROM finance_entries e`;

const entryDto = (e: EntryRow, asOf: string) => {
  const inv = e.kind === "invoice" ? invoiceState({ amountCents: e.amount_cents, settledCents: e.settled, dueDate: e.due_date, cancelled: e.cancelled_at !== null }, asOf) : null;
  return {
    id: e.id,
    companyId: e.company_id,
    contractId: e.contract_id,
    kind: e.kind,
    kindLabel: KIND_LABEL[e.kind],
    reference: e.reference,
    description: e.description,
    amountCents: e.amount_cents,
    currency: e.currency,
    entryDate: e.entry_date,
    dueDate: e.due_date,
    relatedEntryId: e.related_entry_id,
    method: e.method,
    methodLabel: e.method ? METHOD_LABEL[e.method] : null,
    fileId: e.file_id,
    cancelled: e.cancelled_at !== null,
    cancelReason: e.cancel_reason,
    note: e.note,
    createdAt: e.created_at,
    state: inv?.state ?? (e.cancelled_at !== null ? "cancelled" : null),
    stateLabel: inv ? STATE_LABEL[inv.state] : e.cancelled_at !== null ? STATE_LABEL.cancelled : null,
    openCents: inv?.openCents ?? null,
    settledCents: e.kind === "invoice" ? e.settled : null,
  };
};

async function companyName(env: Env, id: string): Promise<string> {
  const r = await env.DB.prepare("SELECT name FROM partner_companies WHERE id = ?").bind(id).first<{ name: string }>();
  if (!r) throw notFound("Dat bedrijf bestaat niet (meer).");
  return r.name;
}
async function getEntry(env: Env, id: string): Promise<EntryRow> {
  const r = await env.DB.prepare(`${ENTRY_SQL} WHERE e.id = ?`).bind(id).first<EntryRow>();
  if (!r) throw notFound("Die boeking bestaat niet (meer).");
  return r;
}

/** The payment terms agreed in the company's most relevant contract (shown next to its money, and used as the default due date). */
async function agreedTerms(env: Env, companyId: string) {
  const row = await env.DB
    .prepare("SELECT id, title, kind, status, terms FROM contracts WHERE company_id = ? AND status IN ('active','signed','sent') ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'signed' THEN 1 ELSE 2 END, updated_at DESC LIMIT 1")
    .bind(companyId)
    .first<{ id: string; title: string; kind: string; status: string; terms: string }>();
  if (!row) return null;
  const t = JSON.parse(row.terms) as { commissionMode?: string; commissionPercentage?: number; commissionFixedCents?: number; fixedFeeCents?: number; fixedFeePeriod?: string; paymentDays?: number };
  return { contractId: row.id, title: row.title, kind: row.kind, status: row.status, commissionMode: t.commissionMode ?? null, commissionPercentage: t.commissionPercentage ?? null, commissionFixedCents: t.commissionFixedCents ?? null, fixedFeeCents: t.fixedFeeCents ?? null, fixedFeePeriod: t.fixedFeePeriod ?? null, paymentDays: t.paymentDays ?? 30 };
}

/* ---------------------------------- overview ---------------------------------- */
app.get("/overview", async (c) => {
  const asOf = today();
  const inv = await c.env.DB.prepare(`${ENTRY_SQL} WHERE e.kind = 'invoice' AND e.cancelled_at IS NULL`).all<EntryRow>();
  const names = new Map((await c.env.DB.prepare("SELECT id, name FROM partner_companies").all<{ id: string; name: string }>()).results.map((r) => [r.id, r.name]));
  const paid = (await c.env.DB.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM finance_entries WHERE kind = 'payment' AND cancelled_at IS NULL").first<{ n: number }>())?.n ?? 0;
  let invoiced = 0;
  let open = 0;
  let overdue = 0;
  const byCompany = new Map<string, { open: number; overdue: number; invoiced: number }>();
  const overdueList: ReturnType<typeof entryDto>[] = [];
  for (const e of inv.results) {
    const st = invoiceState({ amountCents: e.amount_cents, settledCents: e.settled, dueDate: e.due_date, cancelled: false }, asOf);
    invoiced += e.amount_cents;
    open += st.openCents;
    const cur = byCompany.get(e.company_id) ?? { open: 0, overdue: 0, invoiced: 0 };
    cur.open += st.openCents;
    cur.invoiced += e.amount_cents;
    if (st.state === "overdue") {
      overdue += st.openCents;
      cur.overdue += st.openCents;
      overdueList.push(entryDto(e, asOf));
    }
    byCompany.set(e.company_id, cur);
  }
  overdueList.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  return c.json({
    asOf,
    currency: "EUR",
    totals: { invoicedCents: invoiced, paidCents: paid, openCents: open, overdueCents: overdue, invoiceCount: inv.results.length },
    companies: [...byCompany.entries()]
      .map(([id, v]) => ({ companyId: id, companyName: names.get(id) ?? id, invoicedCents: v.invoiced, openCents: v.open, overdueCents: v.overdue }))
      .filter((x) => x.openCents > 0)
      .sort((a, b) => b.overdueCents - a.overdueCents || b.openCents - a.openCents)
      .slice(0, 50),
    overdue: overdueList.slice(0, 50).map((e) => ({ ...e, companyName: names.get(e.companyId) ?? e.companyId })),
  });
});

/* ------------------------------- one company's money ------------------------------- */
app.get("/companies/:id", async (c) => {
  const companyId = c.req.param("id");
  const name = await companyName(c.env, companyId);
  const asOf = today();
  const rows = await c.env.DB.prepare(`${ENTRY_SQL} WHERE e.company_id = ? ORDER BY e.entry_date DESC, e.created_at DESC`).bind(companyId).all<EntryRow>();
  const entries = rows.results.map((e) => entryDto(e, asOf));
  let invoiced = 0;
  let credited = 0;
  let paid = 0;
  let open = 0;
  let overdue = 0;
  for (const e of entries) {
    if (e.cancelled) continue;
    if (e.kind === "invoice") {
      invoiced += e.amountCents;
      open += e.openCents ?? 0;
      if (e.state === "overdue") overdue += e.openCents ?? 0;
    } else if (e.kind === "payment") paid += e.amountCents;
    else credited += e.amountCents;
  }
  const who = { role: c.get("adminRole"), perms: c.get("adminPerms") };
  return c.json({
    company: { id: companyId, name },
    currency: "EUR",
    asOf,
    summary: { invoicedCents: invoiced, creditedCents: credited, paidCents: paid, openCents: open, overdueCents: overdue, /** negative = the company has paid more than it was invoiced */ balanceCents: invoiced - credited - paid },
    entries,
    agreed: holds(c, "contracts.read") ? await agreedTerms(c.env, companyId) : null,
    dossierFolderId: canUseArea(who, "finance", "read") ? companyFolderId(companyId, "facturen") : null,
    can: { write: holds(c, "finance.write") },
  });
});

/** Files in the company's invoice folder, to link one to an invoice. */
app.get("/companies/:id/files", async (c) => {
  const companyId = c.req.param("id");
  await companyName(c.env, companyId);
  const who = { role: c.get("adminRole"), perms: c.get("adminPerms") };
  if (!canUseArea(who, "finance", "read")) throw forbidden("Je hebt geen toegang tot de bestanden van de financiële administratie.");
  const rows = await c.env.DB
    .prepare("SELECT id, name, size, created_at, link_id FROM doc_files WHERE company_id = ? AND folder_id IN (?, ?) AND complete = 1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100")
    .bind(companyId, companyFolderId(companyId, "facturen"), companyFolderId(companyId, "betalingen"))
    .all<{ id: string; name: string; size: number; created_at: number; link_id: string | null }>();
  return c.json({ files: rows.results.map((f) => ({ id: f.id, name: f.name, size: f.size, createdAt: f.created_at, linked: !!f.link_id })) });
});

/* ------------------------------------ writing ------------------------------------ */
app.post("/entries", async (c) => {
  needWrite(c);
  const input = await parseBody(c, entryCreate);
  await companyName(c.env, input.companyId);
  const asOf = today();
  if (input.entryDate > addDays(asOf, 366)) throw badRequest("Deze datum ligt meer dan een jaar in de toekomst.");

  let related: EntryRow | null = null;
  if (input.relatedEntryId) {
    related = await c.env.DB.prepare(`${ENTRY_SQL} WHERE e.id = ?`).bind(input.relatedEntryId).first<EntryRow>();
    if (!related || related.company_id !== input.companyId || related.kind !== "invoice") throw badRequest("Kies een factuur van dit bedrijf om aan te koppelen.");
    if (related.cancelled_at !== null) throw badRequest("Aan een geannuleerde factuur kun je niets koppelen.");
    const open = Math.max(0, related.amount_cents - related.settled);
    if (input.amountCents > open) {
      throw badRequest(`Dit bedrag (€ ${(input.amountCents / 100).toFixed(2).replace(".", ",")}) is groter dan wat nog openstaat op deze factuur (€ ${(open / 100).toFixed(2).replace(".", ",")}).`, { code: "over_settled", openCents: open });
    }
  }
  if (input.kind === "invoice") {
    const dup = await c.env.DB.prepare("SELECT id FROM finance_entries WHERE kind = 'invoice' AND reference = ? AND cancelled_at IS NULL").bind(input.reference ?? "").first<{ id: string }>();
    if (dup) throw conflict(`Er bestaat al een factuur met nummer "${input.reference}".`, { duplicateOf: dup.id });
  }
  if (input.contractId) {
    const k = await c.env.DB.prepare("SELECT id FROM contracts WHERE id = ? AND company_id = ?").bind(input.contractId, input.companyId).first();
    if (!k) throw badRequest("Dat contract hoort niet bij dit bedrijf.");
  }
  // the default due date follows the payment term of the company's contract (30 days when there is none)
  let due = input.dueDate ?? null;
  if (input.kind === "invoice" && !due) due = addDays(input.entryDate, (await agreedTerms(c.env, input.companyId))?.paymentDays ?? 30);

  const id = newId();
  const ts = nowSec();
  await c.env.DB
    .prepare("INSERT INTO finance_entries (id, company_id, contract_id, kind, reference, description, amount_cents, currency, entry_date, due_date, related_entry_id, method, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, input.companyId, input.contractId ?? null, input.kind, input.reference ?? null, input.description ?? "", input.amountCents, input.entryDate, due, input.relatedEntryId ?? null, input.method ?? null, input.note ?? null, actor(c), ts, ts)
    .run();
  await audit(c, { action: "finance.create", targetType: "finance_entry", targetId: id, meta: { company: input.companyId, kind: input.kind, amountCents: input.amountCents } });
  return c.json({ entry: entryDto(await getEntry(c.env, id), asOf) }, 201);
});

app.patch("/entries/:id", async (c) => {
  needWrite(c);
  const e = await getEntry(c.env, c.req.param("id"));
  if (e.cancelled_at !== null) throw conflict("Een geannuleerde boeking kan niet meer aangepast worden.");
  const patch = await parseBody(c, entryPatch);
  const sets: string[] = [];
  const binds: unknown[] = [];
  const map: Record<string, string> = { reference: "reference", description: "description", dueDate: "due_date", method: "method", note: "note" };
  for (const [k, v] of Object.entries(patch)) {
    const col = map[k];
    if (!col) continue;
    if (k === "dueDate" && e.kind !== "invoice") throw badRequest("Een vervaldatum hoort alleen bij een factuur.");
    if (k === "dueDate" && typeof v === "string" && v < e.entry_date) throw badRequest("De vervaldatum ligt vóór de factuurdatum.");
    if (k === "method" && e.kind !== "payment") throw badRequest("Een betaalwijze hoort alleen bij een betaling.");
    if (k === "reference" && e.kind !== "payment" && !v) throw badRequest("Een factuur of creditnota heeft een nummer nodig.");
    if (k === "reference" && e.kind === "invoice" && v && v !== e.reference) {
      const dup = await c.env.DB.prepare("SELECT id FROM finance_entries WHERE kind = 'invoice' AND reference = ? AND cancelled_at IS NULL AND id != ?").bind(v, e.id).first();
      if (dup) throw conflict(`Er bestaat al een factuur met nummer "${v}".`);
    }
    sets.push(`${col} = ?`);
    binds.push(k === "description" ? (v ?? "") : (v ?? null));
  }
  if (!sets.length) throw badRequest("Er is niets veranderd.");
  await c.env.DB.prepare(`UPDATE finance_entries SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).bind(...binds, nowSec(), e.id).run();
  await audit(c, { action: "finance.update", targetType: "finance_entry", targetId: e.id, meta: { columns: Object.keys(patch) } });
  return c.json({ entry: entryDto(await getEntry(c.env, e.id), today()) });
});

app.post("/entries/:id/cancel", async (c) => {
  needWrite(c);
  const e = await getEntry(c.env, c.req.param("id"));
  const body = await parseBody(c, z.object({ reason: z.string().trim().min(3, "Geef een korte reden op.").max(300) }));
  if (e.cancelled_at !== null) throw conflict("Deze boeking is al geannuleerd.");
  if (e.kind === "invoice" && e.settled > 0) throw conflict("Op deze factuur staan nog betalingen of creditnota's. Annuleer die eerst.");
  await c.env.DB.prepare("UPDATE finance_entries SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND cancelled_at IS NULL").bind(nowSec(), actor(c), body.reason, nowSec(), e.id).run();
  await audit(c, { action: "finance.cancel", targetType: "finance_entry", targetId: e.id, meta: { kind: e.kind } });
  return c.json({ entry: entryDto(await getEntry(c.env, e.id), today()) });
});

/** Link a file from the company's invoice folder to an invoice (so the document and the entry belong together). */
app.post("/entries/:id/file", async (c) => {
  needWrite(c);
  const e = await getEntry(c.env, c.req.param("id"));
  if (e.kind === "payment") throw badRequest("Koppel een document aan een factuur of creditnota.");
  if (e.cancelled_at !== null) throw conflict("Een geannuleerde boeking kan niet meer aangepast worden.");
  const who = { role: c.get("adminRole"), perms: c.get("adminPerms") };
  if (!canUseArea(who, "finance", "read")) throw forbidden("Je hebt geen toegang tot de bestanden van de financiële administratie.");
  const body = await parseBody(c, z.object({ fileId: z.string().min(1).max(64).nullable() }));
  if (body.fileId) {
    const f = await c.env.DB.prepare("SELECT id, company_id, folder_id FROM doc_files WHERE id = ? AND complete = 1 AND deleted_at IS NULL").bind(body.fileId).first<{ id: string; company_id: string | null; folder_id: string }>();
    if (!f || f.company_id !== e.company_id || ![companyFolderId(e.company_id, "facturen"), companyFolderId(e.company_id, "betalingen")].includes(f.folder_id)) {
      throw badRequest("Dat bestand staat niet in de map Facturen of Betalingen van dit bedrijf.");
    }
    await c.env.DB.prepare("UPDATE doc_files SET link_type = ?, link_id = ? WHERE id = ?").bind(e.kind === "invoice" ? "invoice" : "credit_note", e.id, f.id).run();
  }
  await c.env.DB.prepare("UPDATE finance_entries SET file_id = ?, updated_at = ? WHERE id = ?").bind(body.fileId, nowSec(), e.id).run();
  await audit(c, { action: "finance.file", targetType: "finance_entry", targetId: e.id, meta: { linked: !!body.fileId } });
  return c.json({ entry: entryDto(await getEntry(c.env, e.id), today()) });
});

export default app;
