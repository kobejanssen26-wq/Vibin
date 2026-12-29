/**
 * Bedrijven & Partners API — mounted at /api/admin/cc/partners behind the staff gate; the permission gate asks for
 * `partners.read` and every write checks `partners.write` here. A company's contracts and money are other areas with their own
 * permissions (`contracts.*`, `finance.*`): this file only counts them, and only for people who may see them.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { audit } from "../lib/audit";
import { captureChange } from "../lib/undo";
import { newId } from "../lib/id";
import { searchVariants } from "../lib/db-admin";
import { canUseArea } from "../lib/doc-store";
import { ensureCompanyDossier, renameCompanyDossier } from "../lib/doc-db";
import { companyCreate, companyPatch, contactCreate, contactPatch, domainOf, normalizeEnterpriseNumber, normalizeVat, PARTNER_STATUSES, STATUS_LABELS } from "../lib/partners";
import { offsetParam } from "../lib/query";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const isOwner = (c: Context<Ctx>) => c.get("adminRole") === "owner";
const holds = (c: Context<Ctx>, perm: string) => isOwner(c) || c.get("adminPerms").includes(perm);
const needWrite = (c: Context<Ctx>) => {
  if (!holds(c, "partners.write")) throw forbidden("Je mag bedrijven bekijken, maar niet aanpassen.");
};
const actor = (c: Context<Ctx>) => c.get("adminUserId") ?? "";
const nowSec = () => Math.floor(Date.now() / 1000);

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
  website: string | null;
  email: string | null;
  phone: string | null;
  location_count: number | null;
  status: (typeof PARTNER_STATUSES)[number];
  notes: string;
  outreach_org_id: string | null;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
}
interface ContactRow {
  id: string;
  company_id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  is_primary: number;
  note: string | null;
  created_at: number;
  updated_at: number;
}

const companyDto = (r: CompanyRow) => ({
  id: r.id,
  name: r.name,
  legalName: r.legal_name,
  enterpriseNumber: r.enterprise_number,
  vatNumber: r.vat_number,
  street: r.street,
  postalCode: r.postal_code,
  city: r.city,
  country: r.country,
  website: r.website,
  email: r.email,
  phone: r.phone,
  locationCount: r.location_count,
  status: r.status,
  statusLabel: STATUS_LABELS[r.status],
  notes: r.notes,
  outreachOrgId: r.outreach_org_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  archivedAt: r.archived_at,
});
const contactDto = (r: ContactRow) => ({ id: r.id, companyId: r.company_id, name: r.name, role: r.role, email: r.email, phone: r.phone, isPrimary: r.is_primary === 1, note: r.note });

async function getCompany(env: Env, id: string): Promise<CompanyRow> {
  const r = await env.DB.prepare("SELECT * FROM partner_companies WHERE id = ?").bind(id).first<CompanyRow>();
  if (!r) throw notFound("Dat bedrijf bestaat niet (meer).");
  return r;
}

/** Another company with the same enterprise number, or the same website domain? (the number is blocking, the domain is a warning) */
async function findDuplicates(env: Env, args: { number: string | null; website: string | null; exceptId?: string }) {
  const out: { byNumber: CompanyRow | null; byDomain: CompanyRow[] } = { byNumber: null, byDomain: [] };
  if (args.number) {
    out.byNumber = await env.DB.prepare("SELECT * FROM partner_companies WHERE enterprise_number = ? AND archived_at IS NULL AND id != ?").bind(args.number, args.exceptId ?? "").first<CompanyRow>();
  }
  const domain = domainOf(args.website);
  if (domain) {
    const rows = await env.DB.prepare("SELECT * FROM partner_companies WHERE website IS NOT NULL AND archived_at IS NULL AND id != ? AND (instr(lower(website), ?) > 0)").bind(args.exceptId ?? "", domain).all<CompanyRow>();
    out.byDomain = rows.results.filter((r) => domainOf(r.website) === domain);
  }
  return out;
}

/** Check + normalise the two numbers of a company (they depend on its country). */
function numbers(country: string, enterprise: string | null | undefined, vat: string | null | undefined) {
  const e = normalizeEnterpriseNumber(enterprise, country);
  if (!e.ok) throw badRequest(e.error, { field: "enterpriseNumber" });
  const v = normalizeVat(vat, country);
  if (!v.ok) throw badRequest(v.error, { field: "vatNumber" });
  return { enterprise: e.value, vat: v.value };
}

const COLUMN: Record<string, string> = {
  name: "name", legalName: "legal_name", enterpriseNumber: "enterprise_number", vatNumber: "vat_number", street: "street", postalCode: "postal_code", city: "city", country: "country",
  website: "website", email: "email", phone: "phone", locationCount: "location_count", status: "status", notes: "notes",
};

/* ------------------------------ list / create ------------------------------ */
app.get("/companies", async (c) => {
  const sp = new URL(c.req.url).searchParams;
  const parts: string[] = [];
  const binds: unknown[] = [];
  parts.push(sp.get("archived") === "1" ? "p.archived_at IS NOT NULL" : "p.archived_at IS NULL");
  const status = sp.get("status");
  if (status) {
    if (!(PARTNER_STATUSES as readonly string[]).includes(status)) throw badRequest("Onbekende status.");
    parts.push("p.status = ?");
    binds.push(status);
  }
  const q = (sp.get("q") ?? "").trim();
  if (q) {
    const ors: string[] = [];
    for (const col of ["p.name", "p.legal_name", "p.enterprise_number", "p.city", "p.email", "p.website"]) {
      ors.push(`instr(lower(COALESCE(${col}, '')), ?) > 0`);
      binds.push(q.slice(0, 60).toLowerCase());
      for (const v of searchVariants(q)) {
        ors.push(`instr(COALESCE(${col}, ''), ?) > 0`);
        binds.push(v);
      }
    }
    parts.push(`(${ors.join(" OR ")})`);
  }
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 25) || 25, 1), 100);
  const offset = offsetParam(sp.get("offset"));
  const where = `WHERE ${parts.join(" AND ")}`;
  const canContracts = holds(c, "contracts.read");
  const [rows, total, byStatus] = await c.env.DB.batch([
    c.env.DB
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM partner_contacts k WHERE k.company_id = p.id) AS contact_count${canContracts ? ", (SELECT COUNT(*) FROM contracts x WHERE x.company_id = p.id) AS contract_count" : ""}
         FROM partner_companies p ${where} ORDER BY lower(p.name) LIMIT ${limit} OFFSET ${offset}`,
      )
      .bind(...binds),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM partner_companies p ${where}`).bind(...binds),
    c.env.DB.prepare("SELECT status, COUNT(*) AS n FROM partner_companies WHERE archived_at IS NULL GROUP BY status"),
  ]);
  return c.json({
    companies: (rows!.results as (CompanyRow & { contact_count: number; contract_count?: number })[]).map((r) => ({ ...companyDto(r), contactCount: r.contact_count, contractCount: canContracts ? (r.contract_count ?? 0) : null })),
    total: (total!.results[0] as { n: number }).n,
    byStatus: Object.fromEntries((byStatus!.results as { status: string; n: number }[]).map((x) => [x.status, x.n])),
    offset,
    limit,
    statuses: PARTNER_STATUSES.map((s) => ({ id: s, label: STATUS_LABELS[s] })),
  });
});

app.post("/companies", async (c) => {
  needWrite(c);
  const body = await parseBody(c, companyCreate.extend({ force: z.boolean().optional() }));
  const { force, ...input } = body;
  const nums = numbers(input.country, input.enterpriseNumber, input.vatNumber);
  const dup = await findDuplicates(c.env, { number: nums.enterprise, website: input.website ?? null });
  if (dup.byNumber) throw conflict(`Er bestaat al een bedrijf met dit ondernemingsnummer: "${dup.byNumber.name}".`, { duplicateOf: { id: dup.byNumber.id, name: dup.byNumber.name } });
  if (dup.byDomain.length && !force) {
    throw conflict(`Er bestaat al een bedrijf met dezelfde website: "${dup.byDomain[0]!.name}". Is dit een ander bedrijf, bevestig dan dat je het toch wilt toevoegen.`, { duplicateOf: { id: dup.byDomain[0]!.id, name: dup.byDomain[0]!.name }, canForce: true });
  }
  const id = newId();
  const ts = nowSec();
  await c.env.DB
    .prepare(
      "INSERT INTO partner_companies (id, name, legal_name, enterprise_number, vat_number, street, postal_code, city, country, website, email, phone, location_count, status, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id, input.name, input.legalName ?? null, nums.enterprise, nums.vat, input.street ?? null, input.postalCode ?? null, input.city ?? null, input.country, input.website ?? null, input.email ?? null, input.phone ?? null, input.locationCount ?? null, input.status, input.notes, actor(c), ts, ts)
    .run();
  await ensureCompanyDossier(c.env, { companyId: id, name: input.name, actorId: actor(c) });
  await audit(c, { action: "partner.create", targetType: "partner_company", targetId: id, meta: { name: input.name } });
  return c.json({ company: companyDto(await getCompany(c.env, id)) }, 201);
});

/* ------------------------- take over an outreach company ------------------------- */
app.get("/outreach-orgs", async (c) => {
  needWrite(c);
  const q = (new URL(c.req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2) throw badRequest("Typ minstens 2 tekens.");
  const rows = await c.env.DB
    .prepare(
      `SELECT o.id, o.name, o.domain, o.website_url, o.activity_count,
              (SELECT id FROM partner_companies p WHERE p.outreach_org_id = o.id LIMIT 1) AS partner_id,
              (SELECT group_concat(email, ', ') FROM (SELECT email FROM outreach_contacts k WHERE k.org_id = o.id ORDER BY is_primary DESC, found_at LIMIT 3)) AS emails
       FROM outreach_orgs o WHERE o.excluded = 0 AND (instr(lower(o.name), ?) > 0 OR instr(lower(o.domain), ?) > 0) ORDER BY o.activity_count DESC, lower(o.name) LIMIT 20`,
    )
    .bind(q.toLowerCase(), q.toLowerCase())
    .all<{ id: string; name: string; domain: string; website_url: string; activity_count: number; partner_id: string | null; emails: string | null }>();
  return c.json({ orgs: rows.results.map((r) => ({ id: r.id, name: r.name, domain: r.domain, website: r.website_url, activities: r.activity_count, emails: r.emails, partnerId: r.partner_id })) });
});

app.post("/companies/from-outreach", async (c) => {
  needWrite(c);
  const body = await parseBody(c, z.object({ orgId: z.string().min(1).max(64) }));
  const org = await c.env.DB.prepare("SELECT id, name, website_url FROM outreach_orgs WHERE id = ?").bind(body.orgId).first<{ id: string; name: string; website_url: string }>();
  if (!org) throw notFound("Dat bedrijf uit de outreach-gegevens bestaat niet.");
  const existing = await c.env.DB.prepare("SELECT id, name FROM partner_companies WHERE outreach_org_id = ?").bind(org.id).first<{ id: string; name: string }>();
  if (existing) throw conflict(`"${existing.name}" is al overgenomen.`, { duplicateOf: existing });
  const id = newId();
  const ts = nowSec();
  await c.env.DB
    .prepare("INSERT INTO partner_companies (id, name, website, status, notes, outreach_org_id, created_by, created_at, updated_at) VALUES (?, ?, ?, 'prospect', '', ?, ?, ?, ?)")
    .bind(id, org.name.slice(0, 160), /^https?:\/\//i.test(org.website_url) ? org.website_url.slice(0, 300) : null, org.id, actor(c), ts, ts)
    .run();
  const mails = await c.env.DB.prepare("SELECT email, is_primary FROM outreach_contacts WHERE org_id = ? ORDER BY is_primary DESC, found_at LIMIT 3").bind(org.id).all<{ email: string; is_primary: number }>();
  for (const [i, m] of mails.results.entries()) {
    await c.env.DB
      .prepare("INSERT INTO partner_contacts (id, company_id, name, email, is_primary, note, created_at, updated_at) VALUES (?, ?, 'Algemeen contact', ?, ?, 'Overgenomen uit de outreach-gegevens', ?, ?)")
      .bind(newId(), id, m.email, i === 0 ? 1 : 0, ts, ts)
      .run();
  }
  await ensureCompanyDossier(c.env, { companyId: id, name: org.name, actorId: actor(c) });
  await audit(c, { action: "partner.create", targetType: "partner_company", targetId: id, meta: { name: org.name, fromOutreach: org.id } });
  return c.json({ company: companyDto(await getCompany(c.env, id)) }, 201);
});

/* --------------------------------- one company --------------------------------- */
app.get("/companies/:id", async (c) => {
  const r = await getCompany(c.env, c.req.param("id"));
  const contacts = await c.env.DB.prepare("SELECT * FROM partner_contacts WHERE company_id = ? ORDER BY is_primary DESC, lower(name)").bind(r.id).all<ContactRow>();
  const who = { role: c.get("adminRole"), perms: c.get("adminPerms") };
  const dossierOk = canUseArea(who, "company", "read");
  const canContracts = holds(c, "contracts.read");
  const canFinance = holds(c, "finance.read");
  const [contracts, finance] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT status, COUNT(*) AS n FROM contracts WHERE company_id = ? GROUP BY status").bind(r.id),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM finance_entries WHERE company_id = ? AND cancelled_at IS NULL").bind(r.id),
  ]);
  return c.json({
    company: companyDto(r),
    contacts: contacts.results.map(contactDto),
    dossier: dossierOk ? { folderId: `co_${r.id}` } : null,
    contractsByStatus: canContracts ? Object.fromEntries((contracts!.results as { status: string; n: number }[]).map((x) => [x.status, x.n])) : null,
    financeEntries: canFinance ? (finance!.results[0] as { n: number }).n : null,
    can: { write: holds(c, "partners.write"), contracts: canContracts, contractsWrite: holds(c, "contracts.write"), finance: canFinance, financeWrite: holds(c, "finance.write"), files: dossierOk && holds(c, "storage.read") },
  });
});

app.patch("/companies/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const current = await getCompany(c.env, id);
  const body = await parseBody(c, companyPatch.extend({ force: z.boolean().optional() }));
  const { force, ...patch } = body;
  const country = patch.country ?? current.country;
  const sets: string[] = [];
  const binds: unknown[] = [];
  const changed: string[] = [];
  const nums = numbers(country, "enterpriseNumber" in patch ? patch.enterpriseNumber : current.enterprise_number, "vatNumber" in patch ? patch.vatNumber : current.vat_number);
  const effective: Record<string, unknown> = { ...patch, ...("enterpriseNumber" in patch || "country" in patch ? { enterpriseNumber: nums.enterprise } : {}), ...("vatNumber" in patch || "country" in patch ? { vatNumber: nums.vat } : {}) };
  for (const [key, value] of Object.entries(effective)) {
    const col = COLUMN[key];
    if (!col) continue;
    const before = (current as unknown as Record<string, unknown>)[col];
    if ((before ?? null) === (value ?? null)) continue;
    sets.push(`${col} = ?`);
    binds.push(value ?? null);
    changed.push(key);
  }
  if (sets.length === 0) throw badRequest("Er is niets veranderd.");
  if ("enterpriseNumber" in effective && effective.enterpriseNumber) {
    const dup = await findDuplicates(c.env, { number: effective.enterpriseNumber as string, website: null, exceptId: id });
    if (dup.byNumber) throw conflict(`Er bestaat al een bedrijf met dit ondernemingsnummer: "${dup.byNumber.name}".`, { duplicateOf: { id: dup.byNumber.id, name: dup.byNumber.name } });
  }
  if ("website" in patch && patch.website) {
    const dup = await findDuplicates(c.env, { number: null, website: patch.website, exceptId: id });
    if (dup.byDomain.length && !force) throw conflict(`Er bestaat al een bedrijf met dezelfde website: "${dup.byDomain[0]!.name}".`, { duplicateOf: { id: dup.byDomain[0]!.id, name: dup.byDomain[0]!.name }, canForce: true });
  }
  await c.env.DB.prepare(`UPDATE partner_companies SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).bind(...binds, nowSec(), id).run();
  if (changed.includes("name") && patch.name) await renameCompanyDossier(c.env, id, patch.name);
  await audit(c, { action: "partner.update", targetType: "partner_company", targetId: id, meta: { columns: changed } });
  return c.json({ company: companyDto(await getCompany(c.env, id)) });
});

app.post("/companies/:id/archive", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const r = await getCompany(c.env, id);
  const open = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM contracts WHERE company_id = ? AND status IN ('sent','signed','active','pending_approval')").bind(id).first<{ n: number }>();
  if ((open?.n ?? 0) > 0) throw conflict("Dit bedrijf heeft nog lopende contracten. Beëindig of rond die eerst af voordat je het bedrijf archiveert.");
  const { undo } = await captureChange(c.env, "partner_companies", id, () =>
    c.env.DB.prepare("UPDATE partner_companies SET archived_at = ?, updated_at = ? WHERE id = ?").bind(nowSec(), nowSec(), id).run(),
  );
  await audit(c, { action: "partner.archive", targetType: "partner_company", targetId: id, label: r.name, undo, meta: { name: r.name } });
  return c.json({ ok: true });
});

app.post("/companies/:id/restore", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const company = await getCompany(c.env, id);
  const { undo } = await captureChange(c.env, "partner_companies", id, () =>
    c.env.DB.prepare("UPDATE partner_companies SET archived_at = NULL, updated_at = ? WHERE id = ?").bind(nowSec(), id).run(),
  );
  await audit(c, { action: "partner.restore", targetType: "partner_company", targetId: id, label: company.name, undo });
  return c.json({ ok: true });
});

/* ---------------------------------- contacts ---------------------------------- */
async function clearOtherPrimaries(env: Env, companyId: string, keep: string) {
  await env.DB.prepare("UPDATE partner_contacts SET is_primary = 0 WHERE company_id = ? AND id != ?").bind(companyId, keep).run();
}

app.post("/companies/:id/contacts", async (c) => {
  needWrite(c);
  const companyId = c.req.param("id");
  await getCompany(c.env, companyId);
  const input = await parseBody(c, contactCreate);
  const count = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM partner_contacts WHERE company_id = ?").bind(companyId).first<{ n: number }>())?.n ?? 0;
  if (count >= 50) throw badRequest("Een bedrijf kan hoogstens 50 contactpersonen hebben.");
  const id = newId();
  const ts = nowSec();
  const primary = input.isPrimary || count === 0; // the first contact is the main one
  await c.env.DB
    .prepare("INSERT INTO partner_contacts (id, company_id, name, role, email, phone, is_primary, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, companyId, input.name, input.role ?? null, input.email ?? null, input.phone ?? null, primary ? 1 : 0, input.note ?? null, ts, ts)
    .run();
  if (primary) await clearOtherPrimaries(c.env, companyId, id);
  await audit(c, { action: "partner.contact_add", targetType: "partner_company", targetId: companyId, meta: { contact: id } });
  const row = await c.env.DB.prepare("SELECT * FROM partner_contacts WHERE id = ?").bind(id).first<ContactRow>();
  return c.json({ contact: contactDto(row!) }, 201);
});

app.patch("/contacts/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT * FROM partner_contacts WHERE id = ?").bind(id).first<ContactRow>();
  if (!row) throw notFound("Die contactpersoon bestaat niet (meer).");
  const patch = await parseBody(c, contactPatch);
  const map: Record<string, string> = { name: "name", role: "role", email: "email", phone: "phone", note: "note", isPrimary: "is_primary" };
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = map[k];
    if (!col) continue;
    sets.push(`${col} = ?`);
    binds.push(k === "isPrimary" ? (v ? 1 : 0) : (v ?? null));
  }
  if (!sets.length) throw badRequest("Er is niets veranderd.");
  await c.env.DB.prepare(`UPDATE partner_contacts SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).bind(...binds, nowSec(), id).run();
  if (patch.isPrimary) await clearOtherPrimaries(c.env, row.company_id, id);
  await audit(c, { action: "partner.contact_update", targetType: "partner_company", targetId: row.company_id, meta: { contact: id, columns: Object.keys(patch) } });
  const fresh = await c.env.DB.prepare("SELECT * FROM partner_contacts WHERE id = ?").bind(id).first<ContactRow>();
  return c.json({ contact: contactDto(fresh!) });
});

app.delete("/contacts/:id", async (c) => {
  needWrite(c);
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT company_id, is_primary FROM partner_contacts WHERE id = ?").bind(id).first<{ company_id: string; is_primary: number }>();
  if (!row) throw notFound("Die contactpersoon bestaat niet (meer).");
  await c.env.DB.prepare("DELETE FROM partner_contacts WHERE id = ?").bind(id).run();
  if (row.is_primary === 1) {
    const next = await c.env.DB.prepare("SELECT id FROM partner_contacts WHERE company_id = ? ORDER BY created_at LIMIT 1").bind(row.company_id).first<{ id: string }>();
    if (next) await c.env.DB.prepare("UPDATE partner_contacts SET is_primary = 1 WHERE id = ?").bind(next.id).run();
  }
  await audit(c, { action: "partner.contact_remove", targetType: "partner_company", targetId: row.company_id, meta: { contact: id } });
  return c.json({ ok: true });
});

export default app;
