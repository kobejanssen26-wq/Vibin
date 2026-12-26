/**
 * Contracts API — mounted at /api/admin/cc/contracts behind the staff gate; the permission gate asks for `contracts.read`,
 * writes check `contracts.write` here, and ONLY the owner approves a contract (pending approval -> sent), records a legal
 * review, or fills in VIBIN's own company data.
 *
 * A contract is made in one request: the terms are validated, the text is generated from the template, a PDF and a Word file are
 * made and stored in the company's dossier (folder "Contracten"), and the result is saved as an immutable VERSION. Versions are
 * never edited: changing something makes a new version. After approval the files are made again without the CONCEPT watermark.
 * Nothing here is legal advice — see lib/contract-templates.ts.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { AppError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { audit } from "../lib/audit";
import { newId } from "../lib/id";
import { renderDocx } from "../lib/contract-docx";
import { renderPdf } from "../lib/contract-pdf";
import { CONTRACT_KINDS, KIND_LABELS, TEMPLATE_VERSION, endDateOf, legalFlags, partySchema, renderContract, termsSchema, type ContactForContract, type Party, type Terms } from "../lib/contract-templates";
import { ensureCompanyDossier, readFileForDownload, storeFile } from "../lib/doc-db";
import { companyFolderId, contentDisposition, sha256Hex } from "../lib/doc-store";
import { getSetting, setSetting } from "../lib/system-settings";
import { searchVariants } from "../lib/db-admin";
import { rateLimitLocal } from "../lib/ratelimit";
import { offsetParam } from "../lib/query";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const PARTY_KEY = "contract_party";
const isOwner = (c: Context<Ctx>) => c.get("adminRole") === "owner";
const holds = (c: Context<Ctx>, perm: string) => isOwner(c) || c.get("adminPerms").includes(perm);
const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const nowSec = () => Math.floor(Date.now() / 1000);
const today = () => new Date().toISOString().slice(0, 10);
/** The app itself stores the generated files in the dossier — the person already proved they may make contracts. */
const SYSTEM = { role: "owner", perms: [] as string[] };

function needWrite(c: Context<Ctx>) {
  if (!holds(c, "contracts.write")) throw forbidden("Je mag contracten bekijken, maar niet maken of wijzigen.");
  if (!holds(c, "partners.read")) throw forbidden("Om een contract te maken heb je ook toegang tot de bedrijven nodig.");
}

export type Status = "draft" | "pending_approval" | "sent" | "signed" | "active" | "expired" | "terminated";
export const STATUS_LABEL: Record<Status, string> = {
  draft: "Concept",
  pending_approval: "Wacht op goedkeuring",
  sent: "Verstuurd",
  signed: "Getekend",
  active: "Actief",
  expired: "Verlopen",
  terminated: "Beëindigd",
};

/** from -> to, who may do it */
const TRANSITIONS: { from: Status; to: Status; who: "write" | "owner"; needsNote?: boolean }[] = [
  { from: "draft", to: "pending_approval", who: "write" },
  { from: "pending_approval", to: "draft", who: "write", needsNote: true },
  { from: "pending_approval", to: "sent", who: "owner" },
  { from: "draft", to: "sent", who: "owner" },
  { from: "sent", to: "draft", who: "write", needsNote: true },
  { from: "sent", to: "signed", who: "write" },
  { from: "signed", to: "active", who: "write" },
  { from: "draft", to: "terminated", who: "write", needsNote: true },
  { from: "pending_approval", to: "terminated", who: "write", needsNote: true },
  { from: "sent", to: "terminated", who: "write", needsNote: true },
  { from: "signed", to: "terminated", who: "write", needsNote: true },
  { from: "active", to: "terminated", who: "write", needsNote: true },
];

interface ContractRow {
  id: string;
  company_id: string;
  title: string;
  kind: (typeof CONTRACT_KINDS)[number];
  status: Status;
  terms: string;
  template_version: string;
  current_version: number;
  start_date: string | null;
  end_date: string | null;
  legal_reviewed_at: number | null;
  legal_reviewed_by: string | null;
  approved_at: number | null;
  approved_by: string | null;
  sent_at: number | null;
  signed_at: number | null;
  terminated_at: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}
interface CompanyRow {
  id: string;
  name: string;
  legal_name: string | null;
  enterprise_number: string | null;
  vat_number: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  archived_at: number | null;
}
interface VersionRow {
  id: string;
  contract_id: string;
  version: number;
  terms: string;
  body_text: string;
  content_sha256: string;
  pdf_file_id: string | null;
  docx_file_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: number;
}

const companyForContract = (r: CompanyRow) => ({ name: r.name, legalName: r.legal_name, enterpriseNumber: r.enterprise_number, vatNumber: r.vat_number, street: r.street, postalCode: r.postal_code, city: r.city, country: r.country });

async function loadParty(env: Env): Promise<Party | null> {
  const raw = await getSetting(env, PARTY_KEY);
  if (!raw) return null;
  try {
    const parsed = partySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
async function requireParty(env: Env): Promise<Party> {
  const party = await loadParty(env);
  if (!party) throw conflict("De gegevens van VIBIN zelf (naam, adres, ondernemingsnummer, vertegenwoordiger, rechtbank) zijn nog niet ingevuld. De eigenaar vult ze eenmalig in bij 'Gegevens van VIBIN'.", { code: "party_missing" });
  return party;
}
async function getCompany(env: Env, id: string): Promise<CompanyRow> {
  const r = await env.DB.prepare("SELECT * FROM partner_companies WHERE id = ?").bind(id).first<CompanyRow>();
  if (!r) throw notFound("Dat bedrijf bestaat niet (meer).");
  return r;
}
async function getContract(env: Env, id: string): Promise<ContractRow> {
  const r = await env.DB.prepare("SELECT * FROM contracts WHERE id = ?").bind(id).first<ContractRow>();
  if (!r) throw notFound("Dat contract bestaat niet (meer).");
  return r;
}
async function contactFor(env: Env, companyId: string, contactId: string | undefined): Promise<ContactForContract | null> {
  const row = contactId
    ? await env.DB.prepare("SELECT name, role FROM partner_contacts WHERE id = ? AND company_id = ?").bind(contactId, companyId).first<ContactForContract>()
    : await env.DB.prepare("SELECT name, role FROM partner_contacts WHERE company_id = ? ORDER BY is_primary DESC, created_at LIMIT 1").bind(companyId).first<ContactForContract>();
  if (contactId && !row) throw badRequest("Die contactpersoon hoort niet bij dit bedrijf.");
  return row ?? null;
}

/** Lazily mark contracts whose end date has passed as expired. */
async function expireOld(env: Env) {
  await env.DB.prepare("UPDATE contracts SET status = 'expired', updated_at = ? WHERE status IN ('signed','active') AND end_date IS NOT NULL AND end_date < ?").bind(nowSec(), today()).run();
}

const dto = (r: ContractRow, companyName?: string) => ({
  id: r.id,
  companyId: r.company_id,
  companyName: companyName ?? null,
  title: r.title,
  kind: r.kind,
  kindLabel: KIND_LABELS[r.kind],
  status: r.status,
  statusLabel: STATUS_LABEL[r.status],
  currentVersion: r.current_version,
  startDate: r.start_date,
  endDate: r.end_date,
  legalReviewedAt: r.legal_reviewed_at,
  approvedAt: r.approved_at,
  sentAt: r.sent_at,
  signedAt: r.signed_at,
  terminatedAt: r.terminated_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

async function event(env: Env, contractId: string, e: { event: string; from?: string | null; to?: string | null; note?: string | null; actor: string }) {
  await env.DB.prepare("INSERT INTO contract_events (id, contract_id, event, from_status, to_status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(newId(), contractId, e.event, e.from ?? null, e.to ?? null, e.note ?? null, e.actor, nowSec()).run();
}

const fileBase = (company: CompanyRow, version: number, suffix = "") => `Contract ${(company.legal_name || company.name).replace(/[\\/:*?"<>|]/g, "-")} v${version}${suffix}`.slice(0, 100);

/** Render + generate the PDF and Word files and store them in the dossier. `final` = without the CONCEPT watermark. */
async function makeFiles(env: Env, args: { contract: { id: string }; company: CompanyRow; version: number; rendered: ReturnType<typeof renderContract>; final: boolean; actorId: string }) {
  await ensureCompanyDossier(env, { companyId: args.company.id, name: args.company.name, actorId: args.actorId });
  const folderId = companyFolderId(args.company.id, "contracten");
  const footer = `${args.company.legal_name || args.company.name} · overeenkomst versie ${args.version}`;
  const base = fileBase(args.company, args.version, args.final ? " (definitief)" : "");
  const pdf = await renderPdf({ title: args.rendered.title, blocks: args.rendered.blocks, draft: !args.final, footer });
  const docx = renderDocx({ title: args.rendered.title, blocks: args.rendered.blocks, footer, draftNote: args.final ? undefined : "CONCEPT — nog niet goedgekeurd" });
  const link = { linkType: "contract", linkId: args.contract.id } as const;
  const a = await storeFile(env, SYSTEM, { folderId, name: `${base}.pdf`, bytes: pdf, actorId: args.actorId, onConflict: "rename", ...link });
  const b = await storeFile(env, SYSTEM, { folderId, name: `${base}.docx`, bytes: docx, actorId: args.actorId, onConflict: "rename", ...link });
  return { pdfFileId: a.id, docxFileId: b.id };
}

/* ------------------------------ VIBIN's own data ------------------------------ */
app.get("/party", async (c) => {
  if (!holds(c, "contracts.write")) throw forbidden("Alleen wie contracten mag maken ziet dit.");
  return c.json({ party: await loadParty(c.env) });
});
app.put("/party", async (c) => {
  if (!isOwner(c)) throw forbidden("Alleen de eigenaar vult de gegevens van VIBIN in.");
  const party = await parseBody(c, partySchema);
  await setSetting(c.env, PARTY_KEY, JSON.stringify(party), actor(c));
  await audit(c, { action: "contract.party_update", targetType: "contract_party" });
  return c.json({ party });
});

/* -------------------------------- wizard helpers -------------------------------- */
app.get("/templates", async (c) => {
  return c.json({
    templateVersion: TEMPLATE_VERSION,
    kinds: CONTRACT_KINDS.map((k) => ({ id: k, label: KIND_LABELS[k] })),
    partyComplete: !!(await loadParty(c.env)),
    legalNotice: "De tekst komt uit de eigen sjablonen van de eigenaar (documents/contracts). Die zijn nog niet door een jurist nagekeken. Laat elk contract nakijken vóór je het gebruikt.",
  });
});

const previewBody = z.object({ companyId: z.string().min(1).max(64), terms: z.unknown() });
app.post("/preview", async (c) => {
  needWrite(c);
  const body = await parseBody(c, previewBody);
  const parsed = termsSchema.safeParse(body.terms);
  if (!parsed.success) return c.json({ ok: false, problems: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })) }, 200);
  const party = await requireParty(c.env);
  const company = await getCompany(c.env, body.companyId);
  const contact = await contactFor(c.env, company.id, parsed.data.contactId);
  const r = renderContract(companyForContract(company), contact, parsed.data, party);
  return c.json({ ok: true, title: r.title, text: r.text, missing: r.missing, legalFlags: legalFlags(parsed.data), endDate: endDateOf(parsed.data.startDate, parsed.data.durationMonths) });
});

/* ----------------------------------- list ----------------------------------- */
app.get("/", async (c) => {
  await expireOld(c.env);
  const sp = new URL(c.req.url).searchParams;
  const parts: string[] = [];
  const binds: unknown[] = [];
  if (sp.get("company")) {
    parts.push("x.company_id = ?");
    binds.push(sp.get("company"));
  }
  const status = sp.get("status");
  if (status) {
    if (!(Object.keys(STATUS_LABEL) as string[]).includes(status)) throw badRequest("Onbekende status.");
    parts.push("x.status = ?");
    binds.push(status);
  }
  const q = (sp.get("q") ?? "").trim();
  if (q) {
    const ors: string[] = [];
    for (const col of ["x.title", "p.name", "p.legal_name"]) {
      ors.push(`instr(lower(COALESCE(${col}, '')), ?) > 0`);
      binds.push(q.slice(0, 60).toLowerCase());
      for (const v of searchVariants(q)) {
        ors.push(`instr(COALESCE(${col}, ''), ?) > 0`);
        binds.push(v);
      }
    }
    parts.push(`(${ors.join(" OR ")})`);
  }
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 50) || 50, 1), 100);
  const offset = offsetParam(sp.get("offset"));
  const where = parts.length ? `WHERE ${parts.join(" AND ")}` : "";
  const [rows, total, by] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT x.*, p.name AS company_name FROM contracts x JOIN partner_companies p ON p.id = x.company_id ${where} ORDER BY x.updated_at DESC LIMIT ${limit} OFFSET ${offset}`).bind(...binds),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM contracts x JOIN partner_companies p ON p.id = x.company_id ${where}`).bind(...binds),
    c.env.DB.prepare("SELECT status, COUNT(*) AS n FROM contracts GROUP BY status"),
  ]);
  return c.json({
    contracts: (rows!.results as (ContractRow & { company_name: string })[]).map((r) => dto(r, r.company_name)),
    total: (total!.results[0] as { n: number }).n,
    byStatus: Object.fromEntries((by!.results as { status: string; n: number }[]).map((x) => [x.status, x.n])),
    statuses: Object.entries(STATUS_LABEL).map(([id, label]) => ({ id, label })),
  });
});

/* ----------------------------------- create ----------------------------------- */
const createBody = z.object({ companyId: z.string().min(1).max(64), title: z.string().trim().max(160).optional(), terms: z.unknown() });

app.post("/", async (c) => {
  needWrite(c);
  rateLimitLocal("contract-create", actor(c) || "anon", 30, 10 * 60, c.env);
  const body = await parseBody(c, createBody);
  const parsed = termsSchema.safeParse(body.terms);
  if (!parsed.success) throw badRequest("Sommige afspraken kloppen niet.", { problems: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })) });
  const terms = parsed.data;
  const party = await requireParty(c.env);
  const company = await getCompany(c.env, body.companyId);
  if (company.archived_at) throw conflict("Dit bedrijf is gearchiveerd. Haal het eerst uit het archief.");
  const contact = await contactFor(c.env, company.id, terms.contactId);
  const rendered = renderContract(companyForContract(company), contact, terms, party);
  if (rendered.missing.length) throw badRequest(`Er ontbreken nog gegevens voor het contract: ${rendered.missing.join(", ")}. Vul ze in bij het bedrijf of bij de afspraken.`, { missing: rendered.missing });

  const id = newId();
  const sha = await sha256Hex(new TextEncoder().encode(rendered.text));
  const files = await makeFiles(c.env, { contract: { id }, company, version: 1, rendered, final: false, actorId: actor(c) });
  const title = body.title || `${KIND_LABELS[terms.kind]} — ${company.name}`;
  const end = endDateOf(terms.startDate, terms.durationMonths);
  const ts = nowSec();
  await c.env.DB.batch([
    c.env.DB
      .prepare("INSERT INTO contracts (id, company_id, title, kind, status, terms, template_version, current_version, start_date, end_date, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, 1, ?, ?, ?, ?, ?)")
      .bind(id, company.id, title, terms.kind, JSON.stringify(terms), TEMPLATE_VERSION, terms.startDate, end, actor(c), ts, ts),
    c.env.DB
      .prepare("INSERT INTO contract_versions (id, contract_id, version, terms, body_text, content_sha256, pdf_file_id, docx_file_id, note, created_by, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(newId(), id, JSON.stringify(terms), rendered.text, sha, files.pdfFileId, files.docxFileId, "Eerste versie", actor(c), ts),
  ]);
  await event(c.env, id, { event: "created", to: "draft", note: "Eerste versie gemaakt", actor: actor(c) });
  await audit(c, { action: "contract.create", targetType: "contract", targetId: id, meta: { company: company.id, kind: terms.kind } });
  return c.json({ contract: dto(await getContract(c.env, id), company.name), legalFlags: legalFlags(terms) }, 201);
});

/* ---------------------------------- detail ---------------------------------- */
app.get("/:id", async (c) => {
  await expireOld(c.env);
  const contract = await getContract(c.env, c.req.param("id"));
  const company = await getCompany(c.env, contract.company_id);
  const versions = await c.env.DB.prepare("SELECT * FROM contract_versions WHERE contract_id = ? ORDER BY version DESC").bind(contract.id).all<VersionRow>();
  const events = await c.env.DB.prepare("SELECT e.*, COALESCE(p.display_name, u.email) AS by_name FROM contract_events e LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN profiles p ON p.user_id = e.actor_id WHERE e.contract_id = ? ORDER BY e.created_at DESC, e.rowid DESC LIMIT 100").bind(contract.id).all<{ event: string; from_status: string | null; to_status: string | null; note: string | null; created_at: number; by_name: string | null }>();
  const terms = JSON.parse(contract.terms) as Terms;
  const can = (t: (typeof TRANSITIONS)[number]) => contract.status === t.from && (t.who === "owner" ? isOwner(c) : holds(c, "contracts.write"));
  return c.json({
    contract: dto(contract, company.name),
    terms,
    legalFlags: legalFlags(terms),
    legalReviewed: contract.legal_reviewed_at !== null,
    versions: versions.results.map((v) => ({ version: v.version, note: v.note, createdAt: v.created_at, sha256: v.content_sha256, hasPdf: !!v.pdf_file_id, hasDocx: !!v.docx_file_id, text: v.body_text })),
    events: events.results.map((e) => ({ event: e.event, from: e.from_status, to: e.to_status, note: e.note, at: e.created_at, by: e.by_name })),
    transitions: TRANSITIONS.filter(can).map((t) => ({ to: t.to, label: STATUS_LABEL[t.to], needsNote: !!t.needsNote, needsLegalAck: t.to === "sent" && contract.legal_reviewed_at === null })),
    can: { write: holds(c, "contracts.write"), owner: isOwner(c), editTerms: contract.status === "draft" && holds(c, "contracts.write") },
  });
});

/* ------------------------------ a new version ------------------------------ */
app.post("/:id/versions", async (c) => {
  needWrite(c);
  const contract = await getContract(c.env, c.req.param("id"));
  if (contract.status !== "draft") throw conflict("Alleen een concept kan nog aangepast worden. Zet het contract eerst terug naar concept.");
  const body = await parseBody(c, z.object({ terms: z.unknown(), note: z.string().trim().max(300).optional() }));
  const parsed = termsSchema.safeParse(body.terms);
  if (!parsed.success) throw badRequest("Sommige afspraken kloppen niet.", { problems: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })) });
  const terms = parsed.data;
  if (terms.kind !== contract.kind) throw badRequest("De soort samenwerking van een bestaand contract kan niet veranderen. Maak een nieuw contract.");
  const party = await requireParty(c.env);
  const company = await getCompany(c.env, contract.company_id);
  const contact = await contactFor(c.env, company.id, terms.contactId);
  const rendered = renderContract(companyForContract(company), contact, terms, party);
  if (rendered.missing.length) throw badRequest(`Er ontbreken nog gegevens voor het contract: ${rendered.missing.join(", ")}.`, { missing: rendered.missing });
  const sha = await sha256Hex(new TextEncoder().encode(rendered.text));
  const prev = await c.env.DB.prepare("SELECT content_sha256 FROM contract_versions WHERE contract_id = ? AND version = ?").bind(contract.id, contract.current_version).first<{ content_sha256: string }>();
  if (prev?.content_sha256 === sha) throw badRequest("Er is niets veranderd ten opzichte van de laatste versie.");
  const version = contract.current_version + 1;
  const files = await makeFiles(c.env, { contract, company, version, rendered, final: false, actorId: actor(c) });
  const ts = nowSec();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO contract_versions (id, contract_id, version, terms, body_text, content_sha256, pdf_file_id, docx_file_id, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(newId(), contract.id, version, JSON.stringify(terms), rendered.text, sha, files.pdfFileId, files.docxFileId, body.note ?? null, actor(c), ts),
    c.env.DB.prepare("UPDATE contracts SET terms = ?, current_version = ?, start_date = ?, end_date = ?, template_version = ?, legal_reviewed_at = NULL, legal_reviewed_by = NULL, updated_at = ? WHERE id = ?").bind(JSON.stringify(terms), version, terms.startDate, endDateOf(terms.startDate, terms.durationMonths), TEMPLATE_VERSION, ts, contract.id),
  ]);
  await event(c.env, contract.id, { event: "version", note: `Versie ${version}${body.note ? `: ${body.note}` : ""}`, actor: actor(c) });
  await audit(c, { action: "contract.version", targetType: "contract", targetId: contract.id, meta: { version } });
  return c.json({ contract: dto(await getContract(c.env, contract.id), company.name), version, legalFlags: legalFlags(terms) }, 201);
});

/* ------------------------------- status changes ------------------------------- */
const transitionBody = z.object({ to: z.enum(["draft", "pending_approval", "sent", "signed", "active", "terminated"]), note: z.string().trim().max(500).optional(), signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), acknowledgeLegal: z.boolean().optional() });

app.post("/:id/transition", async (c) => {
  const body = await parseBody(c, transitionBody);
  const contract = await getContract(c.env, c.req.param("id"));
  await expireOld(c.env);
  const fresh = await getContract(c.env, contract.id);
  const rule = TRANSITIONS.find((t) => t.from === fresh.status && t.to === body.to);
  if (!rule) throw conflict(`Een contract met de status "${STATUS_LABEL[fresh.status]}" kan niet naar "${STATUS_LABEL[body.to]}".`);
  if (rule.who === "owner" && !isOwner(c)) {
    await audit(c, { action: "contract.denied", targetType: "contract", targetId: fresh.id, meta: { attempted: `${rule.from}->${rule.to}` } });
    throw forbidden("Alleen de eigenaar keurt een contract goed.");
  }
  if (rule.who === "write") needWrite(c);
  if (rule.needsNote && !(body.note && body.note.length >= 3)) throw badRequest("Geef een korte reden op.");
  const ts = nowSec();
  const sets: string[] = ["status = ?", "updated_at = ?"];
  const binds: unknown[] = [body.to, ts];

  if (body.to === "sent") {
    if (fresh.legal_reviewed_at === null && !body.acknowledgeLegal) throw badRequest("Dit contract is nog niet juridisch nagekeken. Bevestig dat je het toch wilt goedkeuren.", { code: "legal_ack_required" });
    // approval: the files are made again without the CONCEPT watermark and become the ones of this version
    const party = await requireParty(c.env);
    const company = await getCompany(c.env, fresh.company_id);
    const terms = JSON.parse(fresh.terms) as Terms;
    const contact = await contactFor(c.env, company.id, terms.contactId);
    const rendered = renderContract(companyForContract(company), contact, terms, party);
    const stored = await c.env.DB.prepare("SELECT content_sha256 FROM contract_versions WHERE contract_id = ? AND version = ?").bind(fresh.id, fresh.current_version).first<{ content_sha256: string }>();
    if (stored && stored.content_sha256 !== (await sha256Hex(new TextEncoder().encode(rendered.text)))) {
      throw conflict("De gegevens van het bedrijf of van VIBIN zijn veranderd sinds deze versie. Maak eerst een nieuwe versie zodat het contract klopt met de huidige gegevens.", { code: "stale" });
    }
    const files = await makeFiles(c.env, { contract: fresh, company, version: fresh.current_version, rendered, final: true, actorId: actor(c) });
    await c.env.DB.prepare("UPDATE contract_versions SET pdf_file_id = ?, docx_file_id = ? WHERE contract_id = ? AND version = ?").bind(files.pdfFileId, files.docxFileId, fresh.id, fresh.current_version).run();
    sets.push("approved_at = ?", "approved_by = ?", "sent_at = ?");
    binds.push(ts, actor(c), ts);
    await event(c.env, fresh.id, { event: "final_files", note: `Definitieve bestanden (zonder watermerk) voor versie ${fresh.current_version}`, actor: actor(c) });
  }
  if (body.to === "signed") {
    const on = body.signedOn ?? today();
    if (on > today()) throw badRequest("De datum van ondertekening kan niet in de toekomst liggen.");
    sets.push("signed_at = ?");
    binds.push(Math.floor(new Date(`${on}T12:00:00Z`).getTime() / 1000));
  }
  if (body.to === "active" && fresh.start_date && fresh.start_date > today()) throw badRequest(`Dit contract gaat pas in op ${fresh.start_date}. Je kunt het dan activeren.`);
  if (body.to === "terminated") {
    sets.push("terminated_at = ?");
    binds.push(ts);
  }
  if (body.to === "draft") {
    // back to the drawing board: approval and legal review no longer apply
    sets.push("approved_at = NULL", "approved_by = NULL", "sent_at = NULL");
  }
  const res = await c.env.DB.prepare(`UPDATE contracts SET ${sets.join(", ")} WHERE id = ? AND status = ?`).bind(...binds, fresh.id, fresh.status).run();
  if ((res.meta?.changes ?? 0) !== 1) throw conflict("Het contract is net door iemand anders gewijzigd. Laad het opnieuw.");
  await event(c.env, fresh.id, { event: "status", from: fresh.status, to: body.to, note: body.note ?? null, actor: actor(c) });
  await audit(c, { action: "contract.status", targetType: "contract", targetId: fresh.id, meta: { from: fresh.status, to: body.to, legalAcknowledged: body.acknowledgeLegal === true && fresh.legal_reviewed_at === null } });
  return c.json({ contract: dto(await getContract(c.env, fresh.id)) });
});

app.post("/:id/legal-review", async (c) => {
  if (!isOwner(c)) throw forbidden("Alleen de eigenaar legt vast dat een jurist het contract heeft nagekeken.");
  const body = await parseBody(c, z.object({ reviewed: z.boolean(), note: z.string().trim().max(300).optional() }));
  const contract = await getContract(c.env, c.req.param("id"));
  await c.env.DB.prepare("UPDATE contracts SET legal_reviewed_at = ?, legal_reviewed_by = ?, updated_at = ? WHERE id = ?").bind(body.reviewed ? nowSec() : null, body.reviewed ? actor(c) : null, nowSec(), contract.id).run();
  await event(c.env, contract.id, { event: body.reviewed ? "legal_reviewed" : "legal_review_cleared", note: body.note ?? null, actor: actor(c) });
  await audit(c, { action: "contract.legal_review", targetType: "contract", targetId: contract.id, meta: { reviewed: body.reviewed } });
  return c.json({ ok: true });
});

/* -------------------------------- downloads -------------------------------- */
async function download(c: Context<Ctx>, kind: "pdf" | "docx") {
  rateLimitLocal("contract-download", actor(c) || "anon", 200, 10 * 60, c.env);
  const contract = await getContract(c.env, c.req.param("id") ?? "");
  const n = Number(c.req.param("n"));
  const v = await c.env.DB.prepare("SELECT * FROM contract_versions WHERE contract_id = ? AND version = ?").bind(contract.id, n).first<VersionRow>();
  if (!v) throw notFound("Die versie bestaat niet.");
  const fileId = kind === "pdf" ? v.pdf_file_id : v.docx_file_id;
  if (!fileId) throw notFound("Dit bestand is er niet.");
  const { file, bytes } = await readFileForDownload(c.env, SYSTEM, fileId).catch((e) => {
    if (e instanceof AppError && e.status === 404) throw notFound("Het bestand is verwijderd uit het dossier (zit het in de prullenbak?).");
    throw e;
  });
  await audit(c, { action: "contract.download", targetType: "contract", targetId: contract.id, meta: { version: n, kind } });
  return new Response(bytes, {
    headers: {
      "content-type": kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-length": String(bytes.length),
      "content-disposition": contentDisposition(c.req.query("disposition") === "inline" && kind === "pdf" ? "inline" : "attachment", file.name),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "cross-origin-resource-policy": "same-origin",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}
app.get("/:id/versions/:n/pdf", (c) => download(c, "pdf"));
app.get("/:id/versions/:n/docx", (c) => download(c, "docx"));

export default app;
