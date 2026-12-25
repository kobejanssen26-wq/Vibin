/**
 * Databasebeheer: the rules for looking at, editing and exchanging data with Excel.
 *
 * Nothing here is generic "run any SQL". The owner may open only the tables listed in TABLES below, and may change only the
 * columns marked editable there. Every column that may change has a type and limits; every value — typed in the panel or
 * read from an Excel file — goes through the same `parseValue`. Table and column names that reach a query always come from this
 * list (checked against the real table structure), never from the request; every value is a bound parameter.
 *
 * What is deliberately NOT here: users' passwords / tokens / sessions / the credential vault / document contents (never shown),
 * chat messages (private), and the ability to add or delete rows (the existing screens and the CSV import do that, with their own
 * checks). An Excel import therefore only UPDATES existing rows, found by their id.
 */
import { ACTIVITY_CATEGORIES } from "@shared/constants";
import type { Env } from "../env";

/* ------------------------------------------------------------------------------------------ *
 * The table list
 * ------------------------------------------------------------------------------------------ */

export type ColType = "text" | "int" | "real" | "bool" | "enum" | "url" | "time";

export interface ColRule {
  label?: string;
  type?: ColType;
  editable?: boolean;
  /** An empty value is stored as NULL (otherwise an empty value is refused). */
  nullable?: boolean;
  values?: readonly string[];
  min?: number;
  max?: number;
  /** Stored as `value * scale` (activities.lat/lng are whole numbers of millionths of a degree). */
  scale?: number;
  multiline?: boolean;
  /** Offered as a filter in the overview. */
  filter?: boolean;
  note?: string;
}

export interface TableRule {
  label: string;
  description: string;
  /** Columns shown in the overview, in order. */
  list: string[];
  search: string[];
  sort: string;
  dir?: "asc" | "desc";
  /** Never shown, exported or changed (secrets, tokens, raw config). */
  hidden?: string[];
  columns?: Record<string, ColRule>;
  /** Extra read-only columns in an Excel export (next to the id and every editable column). */
  exportAlso?: string[];
  /** false = no Excel export, with the reason shown to the owner. */
  exportable?: boolean | string;
  /** A rule over the whole row after a change (e.g. minimum <= maximum); returns a message when it is broken. */
  check?: (next: Record<string, unknown>) => string | null;
}

const CATEGORY_IDS = ACTIVITY_CATEGORIES.map((c) => c.id) as readonly string[];
const PRICE_BANDS = ["free", "0_10", "10_25", "25_50", "50_100", "100_plus"] as const;
const PRICE_TYPES = ["per_person", "per_group", "from_per_person", "free", "varies"] as const;

const e = (label: string, values: readonly string[], more: ColRule = {}): ColRule => ({ label, type: "enum", values, editable: true, ...more });
const t = (label: string, max: number, more: ColRule = {}): ColRule => ({ label, type: "text", max, editable: true, ...more });
const n = (label: string, min: number, max: number, more: ColRule = {}): ColRule => ({ label, type: "int", min, max, editable: true, ...more });
const u = (label: string): ColRule => ({ label, type: "url", editable: true, nullable: true, max: 500 });
const ro = (label: string, more: ColRule = {}): ColRule => ({ label, editable: false, ...more });

export const TABLES: Record<string, TableRule> = {
  activities: {
    label: "Activiteiten",
    description: "De catalogus: alle activiteiten die in de app te swipen zijn. Aanpassen kan voor de gewone gegevens (titel, prijs, links …); de koppeling met de aanbieder en de verdienmodel-velden niet.",
    list: ["title", "city", "category_id", "price_band", "status", "active", "updated_at"],
    search: ["title", "city", "provider", "location_label", "id"],
    sort: "updated_at",
    dir: "desc",
    hidden: ["tags", "needs_review_fields"],
    exportAlso: ["updated_at"],
    columns: {
      title: t("Titel", 160, { min: 2 }),
      description: t("Beschrijving", 2000, { nullable: false, multiline: true }),
      short_description: t("Korte beschrijving (app)", 600, { nullable: true, multiline: true }),
      full_description: t("Volledige beschrijving", 4000, { nullable: true, multiline: true }),
      category_id: e("Categorie", CATEGORY_IDS, { filter: true }),
      subcategory: t("Subcategorie", 60, { nullable: true }),
      provider: t("Aanbieder (naam)", 120, { nullable: true }),
      provider_website: u("Website aanbieder"),
      location_label: t("Locatie (naam)", 160, { min: 2 }),
      address: t("Adres", 200, { nullable: true }),
      city: t("Gemeente", 80, { nullable: true }),
      country: t("Land (2 letters)", 2, { min: 2 }),
      lat: { label: "Breedtegraad", type: "real", editable: true, nullable: true, min: -90, max: 90, scale: 1e6 },
      lng: { label: "Lengtegraad", type: "real", editable: true, nullable: true, min: -180, max: 180, scale: 1e6 },
      price_cents: n("Prijs (in centen)", 0, 10_000_000, { nullable: true }),
      price_type: e("Soort prijs", PRICE_TYPES),
      price_band: e("Prijsklasse", PRICE_BANDS, { filter: true }),
      duration_min: n("Duur (minuten)", 0, 10080, { nullable: true }),
      min_participants: n("Min. deelnemers", 1, 999, { nullable: true }),
      max_participants: n("Max. deelnemers", 1, 9999, { nullable: true }),
      min_age: n("Minimumleeftijd", 0, 99, { nullable: true }),
      indoor_outdoor: e("Binnen / buiten", ["indoor", "outdoor", "both"], { nullable: true }),
      accessibility: t("Toegankelijkheid", 300, { nullable: true }),
      website_url: u("Website"),
      booking_url: u("Boekingslink"),
      ticket_url: u("Ticketlink"),
      image_url: u("Foto (link)"),
      image_source: t("Fotobron", 80, { nullable: true }),
      image_attribution: t("Foto-vermelding", 200, { nullable: true }),
      status: e("Status", ["verified", "needs_review", "outdated", "inactive"], { filter: true }),
      active: { label: "Actief", type: "bool", editable: true, filter: true },
      updated_at: ro("Laatst gewijzigd", { type: "time" }),
      provider_id: ro("Bron (provider)"),
      source: ro("Herkomst"),
      monetization_type: ro("Verdienmodel", { note: "Alleen te wijzigen op de detailpagina van de activiteit." }),
      commission_type: ro("Commissie (soort)"),
      commission_rate: ro("Commissie (percentage)"),
      commission_status: ro("Commissie (status)"),
    },
    check: (x) => {
      const min = x.min_participants as number | null | undefined;
      const max = x.max_participants as number | null | undefined;
      return min != null && max != null && min > max ? "Het minimum aantal deelnemers is groter dan het maximum." : null;
    },
  },
  activity_categories: {
    label: "Categorieën",
    description: "De groepen waarin activiteiten staan (Sport, Eten & drinken …).",
    list: ["id", "label", "icon", "sort", "active"],
    search: ["id", "label"],
    sort: "sort",
    columns: {
      label: t("Naam", 40, { min: 1 }),
      icon: t("Icoon (emoji)", 16, { min: 1 }),
      sort: n("Volgorde", 0, 999),
      active: { label: "Actief", type: "bool", editable: true, filter: true },
    },
  },
  providers: {
    label: "Bronnen (providers)",
    description: "Waar de activiteiten vandaan komen (dataset-bronnen). Alleen lezen: de instellingen van een bron horen bij het importeren.",
    list: ["name", "kind", "enabled", "crm_status", "created_at"],
    search: ["name", "id"],
    sort: "name",
    hidden: ["config"],
    exportable: "Bronnen worden door de importers beheerd.",
  },
  outreach_orgs: {
    label: "Bedrijven (benaderen)",
    description: "De bedrijven (één per website) die VIBIN wil benaderen. Hier pas je de naam, de website en of ze uitgesloten zijn aan.",
    list: ["name", "domain", "activity_count", "discovery_status", "excluded", "updated_at"],
    search: ["name", "domain", "website_url", "id"],
    sort: "name",
    exportAlso: ["domain", "activity_count", "discovery_status"],
    columns: {
      name: t("Naam", 160, { min: 1 }),
      website_url: { label: "Website", type: "url", editable: true, max: 500 },
      excluded: { label: "Uitgesloten", type: "bool", editable: true, filter: true },
      excluded_reason: t("Reden van uitsluiting", 300, { nullable: true }),
      domain: ro("Domein"),
      activity_count: ro("Aantal activiteiten", { type: "int" }),
      discovery_status: ro("Zoekstatus", { filter: true }),
      updated_at: ro("Laatst gewijzigd", { type: "time" }),
    },
  },
  outreach_contacts: {
    label: "Contactadressen (benaderen)",
    description: "De gevonden e-mailadressen van bedrijven, met bron. Alleen de notitie en 'hoofdadres' zijn aan te passen; adressen zelf niet (de controle ervan zou dan niet meer kloppen).",
    list: ["email", "org_id", "kind", "role", "verification", "is_primary"],
    search: ["email", "org_id", "note", "id"],
    sort: "found_at",
    dir: "desc",
    exportAlso: ["email", "org_id", "kind", "role", "verification"],
    columns: {
      note: t("Notitie", 300, { nullable: true }),
      is_primary: { label: "Hoofdadres", type: "bool", editable: true, filter: true },
      email: ro("E-mailadres"),
      org_id: ro("Bedrijf (id)"),
      kind: ro("Soort", { filter: true }),
      role: ro("Rol"),
      verification: ro("Controle", { filter: true }),
    },
  },
  users: {
    label: "Gebruikers",
    description: "De accounts. Alleen lezen — rollen en blokkeren doe je op de pagina Users, waar daar controles bij horen. Wachtwoorden staan hier niet (alleen als onleesbare hash in de database, en die tonen we nooit).",
    list: ["email", "role", "status", "email_verified_at", "created_at"],
    search: ["email", "id"],
    sort: "created_at",
    dir: "desc",
    hidden: ["password_hash", "email_normalized"],
    exportable: "Bevat persoonsgegevens: exporteren naar losse Excel-bestanden staat uit (privacy). Bekijken kan hier.",
    columns: { role: ro("Rol", { filter: true }), status: ro("Status", { filter: true }) },
  },
  profiles: {
    label: "Profielen",
    description: "Naam, leeftijd en woonplaats die gebruikers zelf invulden. Alleen lezen.",
    list: ["display_name", "age", "location_label", "updated_at"],
    search: ["display_name", "location_label", "user_id"],
    sort: "updated_at",
    dir: "desc",
    hidden: ["avatar_key", "bio"],
    exportable: "Bevat persoonsgegevens: exporteren staat uit (privacy).",
  },
  groups: {
    label: "Groepen",
    description: "De vriendengroepen. Alleen lezen.",
    list: ["name", "creator_id", "status", "created_at"],
    search: ["name", "id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Bevat persoonsgegevens (via de groepsleden): exporteren staat uit.",
  },
  matches: {
    label: "Matches",
    description: "Activiteiten waar een hele groep ja op zei. Alleen lezen.",
    list: ["group_id", "activity_id", "status", "created_at"],
    search: ["group_id", "activity_id", "id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Hoort bij groepen van gebruikers: exporteren staat uit.",
  },
  plans: {
    label: "Plannen",
    description: "Afgeronde plannen (activiteit + datum). Alleen lezen.",
    list: ["group_id", "activity_id", "starts_at", "location_label", "created_at"],
    search: ["group_id", "activity_id", "id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Hoort bij groepen van gebruikers: exporteren staat uit.",
  },
  support_tickets: {
    label: "Helpdesk-vragen",
    description: "Vragen van gebruikers aan de helpdesk. Alleen lezen — beantwoorden doe je bij Support.",
    list: ["subject", "category", "status", "created_at"],
    search: ["subject", "id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Bevat persoonsgegevens: exporteren staat uit.",
  },
  reports: {
    label: "Meldingen",
    description: "Meldingen van gebruikers over een activiteit of persoon. Alleen lezen — afhandelen doe je bij Reports.",
    list: ["target_type", "reason", "status", "created_at"],
    search: ["target_id", "reason", "id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Bevat persoonsgegevens: exporteren staat uit.",
  },
  audit_log: {
    label: "Logboek",
    description: "Wie wat in het beheerpaneel deed. Alleen lezen (en dat blijft zo: een logboek mag niet aan te passen zijn).",
    list: ["action", "actor_type", "target_type", "target_id", "created_at"],
    search: ["action", "target_id", "actor_id", "id"],
    sort: "created_at",
    dir: "desc",
    hidden: ["user_agent"],
    exportable: "Het logboek wordt niet naar losse bestanden gekopieerd.",
  },
  system_settings: {
    label: "Instellingen",
    description: "Instellingen van VIBIN (bv. binnenkort-modus, bestandsrechten). Alleen lezen — wijzigen doe je op de Settings-pagina.",
    list: ["key", "value", "updated_at"],
    search: ["key"],
    sort: "key",
    exportable: false,
  },
  doc_files: {
    label: "Bestanden (gegevens)",
    description: "Naam, soort, grootte en vingerafdruk van de bestanden in Admin → Bestanden. De inhoud zelf staat hier niet (en wordt nooit getoond).",
    list: ["name", "ext", "size", "company_id", "created_at", "deleted_at"],
    search: ["name", "id", "company_id"],
    sort: "created_at",
    dir: "desc",
    exportable: "Bestanden beheer je in Admin → Bestanden.",
  },
};

export const TABLE_NAMES = Object.keys(TABLES);
export const isTable = (name: string): boolean => Object.prototype.hasOwnProperty.call(TABLES, name);

/* ------------------------------------------------------------------------------------------ *
 * Resolved tables (rules + the real structure)
 * ------------------------------------------------------------------------------------------ */

export interface Col {
  key: string;
  label: string;
  type: ColType;
  editable: boolean;
  nullable: boolean;
  values?: readonly string[];
  min?: number;
  max?: number;
  scale?: number;
  multiline: boolean;
  filter: boolean;
  list: boolean;
  pk: boolean;
  note?: string;
}

export interface Resolved {
  name: string;
  rule: TableRule;
  pk: string;
  /** Visible columns, id first, then database order. */
  cols: Col[];
  byKey: Map<string, Col>;
  exportCols: string[];
  searchCols: string[];
  sortCol: string;
  hasUpdatedAt: boolean;
}

interface PragmaRow {
  name: string;
  type: string;
  nn: number;
  pk: number;
}

const cache = new Map<string, Resolved>();

/** Plain Dutch names for the columns that come back everywhere; anything else is the column name made readable. */
const NAMES: Record<string, string> = {
  id: "Id", name: "Naam", title: "Titel", label: "Naam", email: "E-mailadres", role: "Rol", status: "Status", kind: "Soort", type: "Type",
  description: "Beschrijving", city: "Gemeente", country: "Land", address: "Adres", note: "Notitie", notes: "Notities", reason: "Reden", subject: "Onderwerp",
  action: "Actie", ip: "IP-adres", key: "Sleutel", value: "Waarde", ext: "Extensie", size: "Grootte", sort: "Volgorde", icon: "Icoon", active: "Actief", enabled: "Aan",
  created_at: "Aangemaakt", updated_at: "Gewijzigd", deleted_at: "Verwijderd op", starts_at: "Begint", matched_at: "Gematcht op", completed_at: "Afgerond op", resolved_at: "Afgehandeld op",
  email_verified_at: "E-mail bevestigd", found_at: "Gevonden op", checked_at: "Gecontroleerd op", display_name: "Weergavenaam", age: "Leeftijd", location_label: "Locatie",
  group_id: "Groep", activity_id: "Activiteit", org_id: "Bedrijf", user_id: "Gebruiker", actor_id: "Gedaan door", actor_type: "Soort uitvoerder", creator_id: "Gemaakt door",
  target_type: "Soort doel", target_id: "Doel", category: "Categorie", priority: "Prioriteit", domain: "Domein", website_url: "Website", crm_status: "CRM-status",
  verification: "Controle", is_primary: "Hoofdadres", excluded: "Uitgesloten", discovery_status: "Zoekstatus", activity_count: "Aantal activiteiten", company_id: "Bedrijf",
};
const prettify = (key: string) => NAMES[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const typeFromSql = (sqlType: string, name: string): ColType => (/_at$/.test(name) ? "time" : /INT/i.test(sqlType) ? "int" : /REAL|FLOA|DOUB/i.test(sqlType) ? "real" : "text");

export async function resolveTable(env: Env, name: string): Promise<Resolved | null> {
  if (!isTable(name)) return null;
  const hit = cache.get(name);
  if (hit) return hit;
  const rule = TABLES[name]!;
  const info = await env.DB.prepare(`SELECT name, type, "notnull" AS nn, pk FROM pragma_table_info('${name}')`).all<PragmaRow>(); // `name` is one of our own keys
  const pkCols = info.results.filter((r) => r.pk > 0);
  if (pkCols.length !== 1) return null; // only tables with a single-column key can be addressed row by row
  const pk = pkCols[0]!.name;
  const hidden = new Set(rule.hidden ?? []);
  const cols: Col[] = info.results
    .filter((r) => !hidden.has(r.name))
    .map((r) => {
      const o = rule.columns?.[r.name] ?? {};
      const type = o.type ?? typeFromSql(r.type, r.name);
      const editable = !!o.editable && r.name !== pk;
      return {
        key: r.name,
        label: o.label ?? prettify(r.name),
        type,
        editable,
        nullable: editable ? (o.nullable ?? r.nn === 0) : r.nn === 0,
        values: o.values,
        min: o.min,
        max: o.max,
        scale: o.scale,
        multiline: !!o.multiline,
        filter: !!o.filter,
        list: rule.list.includes(r.name),
        pk: r.name === pk,
        note: o.note,
      } satisfies Col;
    })
    .sort((a, b) => (a.pk ? -1 : b.pk ? 1 : 0));
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const wanted = new Set([pk, ...cols.filter((c) => c.editable).map((c) => c.key), ...(rule.exportAlso ?? [])]);
  const resolved: Resolved = {
    name,
    rule,
    pk,
    cols,
    byKey,
    exportCols: cols.filter((c) => wanted.has(c.key)).map((c) => c.key),
    // a rule that names a column the table does not have must not turn into an SQL error
    searchCols: rule.search.filter((k) => byKey.has(k)),
    sortCol: byKey.has(rule.sort) ? rule.sort : pk,
    hasUpdatedAt: info.results.some((r) => r.name === "updated_at"),
  };
  cache.set(name, resolved);
  return resolved;
}

/* ------------------------------------------------------------------------------------------ *
 * Values: what a person typed (or an Excel cell held) -> what is stored
 * ------------------------------------------------------------------------------------------ */

export type Parsed = { ok: true; value: string | number | null } | { ok: false; error: string };

const TRUE = new Set(["1", "true", "ja", "yes", "waar", "y", "j", "x"]);
const FALSE = new Set(["0", "false", "nee", "no", "onwaar", "n"]);
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Stored value -> what is shown in the panel and written to Excel (degrees for scaled columns). */
export function toShown(col: Col, stored: unknown): string | number | null {
  if (stored === null || stored === undefined) return null;
  if (col.scale && typeof stored === "number") return Math.round((stored / col.scale) * 1e6) / 1e6;
  if (typeof stored === "number" || typeof stored === "string") return stored;
  return String(stored);
}

/** A stored value as it appears in an Excel export: dates as "2026-12-25 18:30:00", yes/no as ja/nee, scaled numbers in degrees. */
export function exportCell(col: Col, stored: unknown): string | number | null {
  const v = toShown(col, stored);
  if (col.type === "time" && typeof v === "number") return new Date(v * 1000).toISOString().replace("T", " ").slice(0, 19);
  if (col.type === "bool") return v === null ? null : v ? "ja" : "nee";
  return v;
}

/** Check one value for one column. `input` is whatever came in: a JSON value from the panel, or the text of an Excel cell. */
export function parseValue(col: Col, input: unknown): Parsed {
  const label = col.label;
  let raw: unknown = input;
  if (typeof raw === "string") raw = col.multiline ? raw.replace(/\r\n?/g, "\n").replace(CONTROL, "") : raw.replace(CONTROL, "").replace(/[\r\n]+/g, " ");
  if (typeof raw === "string" && col.type !== "text") raw = raw.trim();
  if (raw === null || raw === undefined || raw === "") {
    if (col.nullable) return { ok: true, value: null };
    return { ok: false, error: `${label}: mag niet leeg zijn.` };
  }
  switch (col.type) {
    case "text": {
      const s = String(raw).trim();
      if (s === "") return col.nullable ? { ok: true, value: null } : { ok: false, error: `${label}: mag niet leeg zijn.` };
      if (col.min !== undefined && [...s].length < col.min) return { ok: false, error: `${label}: minstens ${col.min} tekens.` };
      if ([...s].length > (col.max ?? 500)) return { ok: false, error: `${label}: maximaal ${col.max ?? 500} tekens (nu ${[...s].length}).` };
      return { ok: true, value: s };
    }
    case "url": {
      const s = String(raw).trim();
      if (s.length > (col.max ?? 500)) return { ok: false, error: `${label}: maximaal ${col.max ?? 500} tekens.` };
      try {
        const url = new URL(s);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
        if (!url.hostname.includes(".")) throw new Error("host");
      } catch {
        return { ok: false, error: `${label}: moet een webadres zijn dat met http:// of https:// begint.` };
      }
      return { ok: true, value: s };
    }
    case "enum": {
      const s = String(raw).trim();
      const hit = col.values?.find((v) => v === s) ?? col.values?.find((v) => v.toLowerCase() === s.toLowerCase());
      return hit ? { ok: true, value: hit } : { ok: false, error: `${label}: "${s.slice(0, 40)}" is geen toegestane waarde. Kies uit: ${col.values?.join(", ")}.` };
    }
    case "bool": {
      if (typeof raw === "boolean") return { ok: true, value: raw ? 1 : 0 };
      if (typeof raw === "number" && (raw === 0 || raw === 1)) return { ok: true, value: raw };
      const s = String(raw).trim().toLowerCase();
      if (TRUE.has(s)) return { ok: true, value: 1 };
      if (FALSE.has(s)) return { ok: true, value: 0 };
      return { ok: false, error: `${label}: gebruik ja/nee (of 1/0).` };
    }
    case "int":
    case "real": {
      let num: number;
      if (typeof raw === "number") num = raw;
      else {
        let s = String(raw).trim().replace(/\s/g, "");
        if (/^-?\d+,\d+$/.test(s)) s = s.replace(",", "."); // 12,5 -> 12.5 (a Dutch-style decimal comma)
        if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: `${label}: "${String(raw).slice(0, 30)}" is geen getal.` };
        num = Number(s);
      }
      if (!Number.isFinite(num)) return { ok: false, error: `${label}: ongeldig getal.` };
      if (col.type === "int" && !Number.isInteger(num)) return { ok: false, error: `${label}: moet een heel getal zijn (geen decimalen).` };
      if (col.min !== undefined && num < col.min) return { ok: false, error: `${label}: minstens ${col.min}.` };
      if (col.max !== undefined && num > col.max) return { ok: false, error: `${label}: hoogstens ${col.max}.` };
      return { ok: true, value: col.scale ? Math.round(num * col.scale) : num };
    }
    case "time":
      return { ok: false, error: `${label}: deze kolom is alleen-lezen.` };
  }
}

/** Same stored value? (numbers compare as numbers; a stored 1 equals a parsed 1.0; null equals null) */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a) === String(b);
};

/** A short fingerprint of the columns that may be changed: if it differs, the row was changed in VIBIN after the Excel was made. */
export async function rowRev(cols: Col[], row: Record<string, unknown>): Promise<string> {
  const values = cols.filter((c) => c.editable).map((c) => row[c.key] ?? null);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(values)));
  return [...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ------------------------------------------------------------------------------------------ *
 * Comparing an Excel sheet with the database
 * ------------------------------------------------------------------------------------------ */

export interface PlannedChange {
  rowId: string;
  old: Record<string, string | number | null>;
  next: Record<string, string | number | null>;
  conflict: boolean;
}
export interface RowProblem {
  row: number;
  id: string | null;
  message: string;
}
export interface ImportPlan {
  changes: PlannedChange[];
  problems: RowProblem[];
  warnings: string[];
  fileProblem: string | null;
  counts: { rows: number; unchanged: number; updates: number; conflicts: number; errors: number; unknown: number; duplicates: number };
  ignoredColumns: string[];
  readOnlyColumns: string[];
}

export const MAX_PROBLEMS_KEPT = 200;

const asText = (v: string | null | undefined) => (v === null || v === undefined ? "" : v);
const normHeader = (h: string | null | undefined) => asText(h).trim().toLowerCase();

/**
 * Work out what an Excel sheet would change. Pure: it gets the sheet, the current rows and their fingerprints, and answers with
 * the list of changes, the rows that cannot be used (with the reason in plain words) and warnings. Nothing is written.
 */
export function planImport(tbl: Resolved, sheet: (string | null)[][], current: Map<string, Record<string, unknown>>, revs: Map<string, string>): ImportPlan {
  const plan: ImportPlan = {
    changes: [],
    problems: [],
    warnings: [],
    fileProblem: null,
    counts: { rows: 0, unchanged: 0, updates: 0, conflicts: 0, errors: 0, unknown: 0, duplicates: 0 },
    ignoredColumns: [],
    readOnlyColumns: [],
  };
  const problem = (row: number, id: string | null, message: string) => {
    plan.counts.errors++;
    if (plan.problems.length < MAX_PROBLEMS_KEPT) plan.problems.push({ row, id, message });
  };

  const header = sheet[0] ?? [];
  const keys = header.map(normHeader);
  if (keys.every((k) => k === "")) {
    plan.fileProblem = "De eerste rij (de kolomnamen) is leeg. Gebruik het bestand dat je via 'Exporteren naar Excel' hebt gemaakt.";
    return plan;
  }
  const seen = new Set<string>();
  for (const k of keys) {
    if (k && seen.has(k)) {
      plan.fileProblem = `De kolom "${k}" staat twee keer in het bestand. Haal de dubbele kolom weg.`;
      return plan;
    }
    seen.add(k);
  }
  const idIndex = keys.indexOf(tbl.pk);
  if (idIndex < 0) {
    plan.fileProblem = `De kolom "${tbl.pk}" ontbreekt. Die is nodig om elke rij aan de juiste gegevens te koppelen. Gebruik het bestand dat je via 'Exporteren naar Excel' hebt gemaakt.`;
    return plan;
  }
  const revIndex = keys.indexOf("_rev");
  const colAt: { index: number; col: Col }[] = [];
  keys.forEach((k, index) => {
    if (!k || k === tbl.pk || k === "_rev") return;
    const col = tbl.byKey.get(k);
    if (!col) plan.ignoredColumns.push(asText(header[index]));
    else if (!col.editable) plan.readOnlyColumns.push(col.key);
    else colAt.push({ index, col });
  });
  if (colAt.length === 0) {
    plan.fileProblem = "In dit bestand staat geen enkele kolom die je hier mag aanpassen.";
    return plan;
  }
  if (revIndex < 0) plan.warnings.push("De kolom _rev ontbreekt, dus VIBIN kan niet controleren of iemand een rij in de tussentijd heeft aangepast. Gebruik liefst het bestand zoals het geëxporteerd is.");
  if (plan.ignoredColumns.length) plan.warnings.push(`Onbekende kolommen worden genegeerd: ${plan.ignoredColumns.slice(0, 8).join(", ")}${plan.ignoredColumns.length > 8 ? " …" : ""}.`);

  // pass 1: which ids occur twice?
  const occurrences = new Map<string, number>();
  for (let r = 1; r < sheet.length; r++) {
    const id = asText(sheet[r]?.[idIndex]).trim();
    if (id) occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
  }

  const cleared = new Map<string, number>();
  let readOnlyEdited = 0;
  for (let r = 1; r < sheet.length; r++) {
    const row = sheet[r] ?? [];
    if (row.every((v) => v === null || v === undefined || String(v).trim() === "")) continue; // a blank line
    plan.counts.rows++;
    const excelRow = r + 1;
    const id = asText(row[idIndex]).trim();
    if (!id) {
      problem(excelRow, null, "Deze rij heeft geen id. Nieuwe rijen worden hier niet toegevoegd.");
      continue;
    }
    if ((occurrences.get(id) ?? 0) > 1) {
      plan.counts.duplicates++;
      problem(excelRow, id, `De id "${id}" komt meerdere keren voor in het bestand. Geen van die rijen wordt gebruikt.`);
      continue;
    }
    const now = current.get(id);
    if (!now) {
      plan.counts.unknown++;
      problem(excelRow, id, `De id "${id}" bestaat niet in VIBIN. Nieuwe rijen worden hier niet toegevoegd.`);
      continue;
    }

    const old: PlannedChange["old"] = {};
    const next: PlannedChange["next"] = {};
    const errors: string[] = [];
    for (const { index, col } of colAt) {
      const cell = row[index] ?? null;
      const parsed = parseValue(col, cell);
      if (!parsed.ok) {
        errors.push(parsed.error);
        continue;
      }
      if (!sameValue(parsed.value, now[col.key])) {
        old[col.key] = (now[col.key] ?? null) as string | number | null;
        next[col.key] = parsed.value;
        if (parsed.value === null) cleared.set(col.key, (cleared.get(col.key) ?? 0) + 1);
      }
    }
    for (const k of plan.readOnlyColumns) {
      const i = keys.indexOf(k);
      const c = tbl.byKey.get(k)!;
      const cellText = asText(row[i]).trim();
      const shown = exportCell(c, now[k]);
      const same = cellText === String(shown ?? "") || (cellText !== "" && shown !== null && Number.isFinite(Number(cellText)) && Number(cellText) === Number(shown));
      if (cellText !== "" && !same) readOnlyEdited++;
    }
    if (errors.length) {
      problem(excelRow, id, errors.join(" "));
      continue;
    }
    if (Object.keys(next).length === 0) {
      plan.counts.unchanged++;
      continue;
    }
    const merged = { ...now, ...next } as Record<string, unknown>;
    const crossProblem = tbl.rule.check?.(merged);
    if (crossProblem) {
      problem(excelRow, id, crossProblem);
      continue;
    }
    const fileRev = revIndex >= 0 ? asText(row[revIndex]).trim() : "";
    const conflict = revIndex >= 0 && fileRev !== "" && fileRev !== revs.get(id);
    if (conflict) {
      plan.counts.conflicts++;
      plan.changes.push({ rowId: id, old, next, conflict: true });
    } else {
      plan.counts.updates++;
      plan.changes.push({ rowId: id, old, next, conflict: false });
    }
  }
  if (readOnlyEdited > 0) plan.warnings.push(`In ${readOnlyEdited} rij(en) is een alleen-lezen kolom aangepast. Die wijzigingen worden genegeerd.`);
  for (const [k, count] of cleared) if (count >= 5) plan.warnings.push(`In de kolom "${k}" worden ${count} waarden leeggemaakt. Klopt dat?`);
  if (plan.counts.rows === 0) plan.fileProblem = "Er staan geen gegevensrijen in dit bestand.";
  return plan;
}

/* ------------------------------------------------------------------------------------------ *
 * Search words
 * ------------------------------------------------------------------------------------------ */

/**
 * SQLite's lower() only folds ASCII letters, so "école" would not find "École". Search for the word as typed, in lower case and with
 * a capital first letter as well; together with lower() on the column that covers names the way people actually write them.
 */
export function searchVariants(q: string): string[] {
  const t = q.trim().slice(0, 60);
  const lower = t.toLowerCase();
  const cap = lower.charAt(0).toUpperCase() + lower.slice(1);
  return [...new Set([t, lower, cap])];
}
