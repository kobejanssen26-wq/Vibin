/**
 * Contract templates and the engine that fills them in.
 *
 * The wording is taken from the owner's own templates in `documents/contracts/` (partner-agreement.md and
 * featured-listing-terms.md, both marked "sjabloon — laat nakijken door een jurist"). Nothing is invented here: the sections are
 * those documents with their `[placeholders]` turned into `{{variables}}`, plus a few clearly-marked choices (photo/text use,
 * listing yes/no) whose sentences are marked as needing a lawyer's eye. Every generated contract says "niet juridisch
 * gecontroleerd" until the owner records a legal review, and `legalFlags()` lists exactly the points a lawyer should look at.
 *
 * A template is DATA: sections made of blocks whose text may use
 *     {{variable}}            replaced by the value (a missing value is reported, never silently left blank)
 *     {{#if variable}}…{{/if}}  and  {{#if variable}}…{{else}}…{{/if}}
 * so the owner can see — and a developer can change — what a contract says without touching code that runs.
 */
import { z } from "zod";

export const TEMPLATE_VERSION = "1.1-concept (sjabloon van 2026-12-30)";
export const CONTRACT_KINDS = ["commission", "fixed", "affiliate", "other"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
export const KIND_LABELS: Record<ContractKind, string> = {
  commission: "Commissie per boeking",
  fixed: "Vaste vergoeding (uitgelichte vermelding)",
  affiliate: "Affiliate (partnerlink via een platform)",
  other: "Andere afspraak",
};

/* ------------------------------------------------------------------------------------------ *
 * What the wizard collects
 * ------------------------------------------------------------------------------------------ */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Gebruik een datum in de vorm JJJJ-MM-DD.")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Dit is geen bestaande datum.");

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const text = (max: number) => z.preprocess((v) => (typeof v === "string" ? v.replace(CONTROL, "").trim() : v), z.string().max(max));
const optText = (max: number) => z.preprocess((v) => (typeof v === "string" ? (v.replace(CONTROL, "").trim() === "" ? undefined : v.replace(CONTROL, "").trim()) : v), z.string().max(max).optional());

export const activityRow = z.object({ name: text(160).pipe(z.string().min(1)), address: optText(200), website: optText(300), remark: optText(200) });

export const termsSchema = z
  .object({
    kind: z.enum(CONTRACT_KINDS),
    // money
    commissionMode: z.enum(["percentage", "fixed_per_booking"]).optional(),
    commissionPercentage: z.number().min(0.01, "Het percentage moet groter zijn dan 0.").max(100, "Een percentage is hoogstens 100.").optional(),
    commissionFixedCents: z.number().int().min(1).max(100_000_00).optional(),
    paymentDays: z.number().int().min(0).max(365).default(30),
    trackingMethod: optText(200),
    platformName: optText(120),
    fixedFeeCents: z.number().int().min(1).max(10_000_000_00).optional(),
    fixedFeePeriod: z.enum(["month", "year", "period"]).optional(),
    reporting: z.enum(["monthly", "on_request"]).default("monthly"),
    // terms
    startDate: isoDate,
    durationMonths: z.number().int().min(1).max(120).nullable().default(null),
    autoRenew: z.boolean().default(false),
    noticeDays: z.number().int().min(0).max(365).default(30),
    responsibilities: optText(1500),
    photoTextUse: z.enum(["allowed", "with_approval", "not_allowed"]).default("allowed"),
    listingOnVibin: z.boolean().default(true),
    otherTerms: optText(3000),
    minLiabilityCents: z.number().int().min(0).max(100_000_000_00).optional(),
    activities: z.array(activityRow).max(30).default([]),
    contactId: optText(64),
  })
  .superRefine((t, ctx) => {
    const need = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (t.kind === "commission" || t.kind === "affiliate") {
      if (!t.commissionMode) need("commissionMode", "Kies hoe de commissie berekend wordt.");
      else if (t.commissionMode === "percentage" && t.commissionPercentage === undefined) need("commissionPercentage", "Vul het commissiepercentage in.");
      else if (t.commissionMode === "fixed_per_booking" && t.commissionFixedCents === undefined) need("commissionFixedCents", "Vul het bedrag per boeking in.");
    }
    if (t.kind === "affiliate" && !t.platformName) need("platformName", "Vul de naam van het affiliate-platform in.");
    if (t.kind === "fixed") {
      if (t.fixedFeeCents === undefined) need("fixedFeeCents", "Vul de vaste vergoeding in.");
      if (!t.fixedFeePeriod) need("fixedFeePeriod", "Kies waarvoor de vergoeding geldt (per maand, per jaar of voor de hele periode).");
    }
    if (t.kind === "other" && (t.otherTerms ?? "").length < 10) need("otherTerms", "Beschrijf de afspraak (minstens 10 tekens).");
    if (t.kind === "fixed" && !t.listingOnVibin) need("listingOnVibin", "Een uitgelichte vermelding gaat over een vermelding in VIBIN: die moet dus aan staan.");
  });
export type Terms = z.infer<typeof termsSchema>;

/** The data of VIBIN itself that goes on every contract. Typed in once by the owner (never guessed). */
export const partySchema = z.object({
  legalName: text(160).pipe(z.string().min(2, "Vul de juridische naam van het bedrijf achter VIBIN in.")),
  tradeName: text(80).default("VIBIN"),
  address: text(240).pipe(z.string().min(5, "Vul het adres van de zetel in.")),
  enterpriseNumber: text(30).pipe(z.string().min(4, "Vul het ondernemingsnummer in.")),
  representative: text(120).pipe(z.string().min(2, "Vul in wie VIBIN vertegenwoordigt (naam).")),
  representativeRole: optText(120),
  place: text(80).pipe(z.string().min(2, "Vul de plaats in waar contracten opgemaakt worden.")),
  court: text(200).pipe(z.string().min(2, "Vul de bevoegde rechtbank in (laat dit nakijken door een jurist).")),
});
export type Party = z.infer<typeof partySchema>;

export interface CompanyForContract {
  name: string;
  legalName: string | null;
  enterpriseNumber: string | null;
  vatNumber: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string;
}
export interface ContactForContract {
  name: string;
  role: string | null;
}

/* ------------------------------------------------------------------------------------------ *
 * Small formatting helpers
 * ------------------------------------------------------------------------------------------ */

const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
export function dateNl(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}
export function moneyNl(cents: number): string {
  const euros = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, "0");
  return `€ ${String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${rest}`;
}
const percentNl = (n: number) => `${String(n).replace(".", ",")} %`;

/** The end date a start date + duration gives (YYYY-MM-DD), or null for an open-ended contract. */
export function endDateOf(startDate: string, durationMonths: number | null): string | null {
  if (!durationMonths) return null;
  const d = new Date(`${startDate}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + durationMonths);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 31 Jan + 1 month -> end of Feb, not 3 March
  d.setUTCDate(d.getUTCDate() - 1); // a contract that starts on the 1st and runs 12 months ends on the last day of the 12th month
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------------------------------ *
 * The engine: {{variable}}, {{#if v}}…{{else}}…{{/if}}
 * ------------------------------------------------------------------------------------------ */

export type Vars = Record<string, string | number | boolean | null | undefined>;

const truthy = (v: Vars[string]) => v !== undefined && v !== null && v !== false && v !== "" && v !== 0;

type Node = { k: "text"; v: string } | { k: "var"; name: string } | { k: "if"; name: string; yes: Node[]; no: Node[] };

/** Parse a template string into a tree (so {{#if}} blocks can be nested, and only the branch that is taken is evaluated). */
function parseTemplate(src: string): Node[] {
  const tokens = src.split(/(\{\{[^{}]*\}\})/g).filter((t) => t !== "");
  let i = 0;
  const tag = (t: string | undefined) => (t ? /^\{\{\s*(#if\s+([a-z_]+)|else|\/if|([a-z_]+))\s*\}\}$/.exec(t) : null);
  function nodes(stop: ("else" | "/if")[]): Node[] {
    const out: Node[] = [];
    while (i < tokens.length) {
      const t = tokens[i]!;
      const m = tag(t);
      if (!m) {
        out.push({ k: "text", v: t });
        i++;
      } else if (m[1] === "else" || m[1] === "/if") {
        if (stop.includes(m[1])) return out;
        out.push({ k: "text", v: t }); // a stray tag is shown as it is, so the mistake is visible
        i++;
      } else if (m[2]) {
        i++;
        const yes = nodes(["else", "/if"]);
        let no: Node[] = [];
        if (tag(tokens[i])?.[1] === "else") {
          i++;
          no = nodes(["/if"]);
        }
        if (tag(tokens[i])?.[1] === "/if") i++;
        out.push({ k: "if", name: m[2], yes, no });
      } else {
        out.push({ k: "var", name: m[3]! });
        i++;
      }
    }
    return out;
  }
  return nodes([]);
}

function evaluate(list: Node[], vars: Vars, missing: Set<string>): string {
  let out = "";
  for (const n of list) {
    if (n.k === "text") out += n.v;
    else if (n.k === "if") out += evaluate(truthy(vars[n.name]) ? n.yes : n.no, vars, missing);
    else {
      const v = vars[n.name];
      if (v === undefined || v === null || v === "") {
        missing.add(n.name);
        out += `[${n.name}]`;
      } else out += String(v);
    }
  }
  return out;
}

/** Fill in `src`. Variables without a value are listed in `missing` and shown as "[naam]" so they cannot be overlooked. */
export function fill(src: string, vars: Vars, missing: Set<string>): string {
  return evaluate(parseTemplate(src), vars, missing);
}

/* ------------------------------------------------------------------------------------------ *
 * The templates (data)
 * ------------------------------------------------------------------------------------------ */

export type Block =
  | { type: "title"; text: string }
  | { type: "note"; text: string }
  | { type: "h2"; text: string }
  | { type: "p"; text: string }
  | { type: "li"; text: string }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "signature"; left: { title: string; lines: string[] }; right: { title: string; lines: string[] } };

type Src = { t: "p" | "li" | "h2" | "note"; text: string; if?: string; unless?: string };
interface Section {
  id: string;
  heading?: string;
  /** shown only when this variable is set */
  if?: string;
  body: Src[];
}
const p = (text: string, o: Partial<Src> = {}): Src => ({ t: "p", text, ...o });
const li = (text: string, o: Partial<Src> = {}): Src => ({ t: "li", text, ...o });

const COMMON_TOP: Section[] = [
  {
    id: "voorwerp",
    heading: "Voorwerp",
    body: [
      p(
        "VIBIN is een app waarmee vriendengroepen samen een activiteit kiezen. {{#if vermelding}}De Partner wil dat de eigen activiteit(en) (de \"**Activiteiten**\"{{#if heeft_bijlage}}, opgesomd in **Bijlage 1**{{/if}}) in de app worden getoond en/of aanvult en verbetert met correcte, actuele gegevens.{{else}}De Activiteiten van de Partner worden **niet** in de app getoond; deze overeenkomst regelt uitsluitend de afspraken die hieronder staan.{{/if}} De samenwerking is **niet exclusief**.",
      ),
    ],
  },
  {
    id: "partner",
    heading: "Wat de Partner doet",
    body: [
      li("Geeft **correcte en actuele** gegevens door (naam, adres, website, openingsuren, prijsindicatie, contact) en meldt wijzigingen zo snel mogelijk."),
      li("Garandeert dat de Partner de rechten heeft op alle teksten, foto's en logo's die geleverd worden{{#if fotolicentie}} (zie ook de fotolicentie){{/if}}."),
      li("Behandelt boekingen en klantenservice zelf, onder de eigen voorwaarden van de Partner. **VIBIN verwerkt geen betalingen of reservaties.**"),
      li("{{verantwoordelijkheden}}", { if: "verantwoordelijkheden" }),
    ],
  },
  {
    id: "vibin",
    heading: "Wat VIBIN doet",
    body: [
      li("Toont de Activiteiten zorgvuldig en volgens de aangeleverde gegevens, met vermelding van de bron waar dat past.", { if: "vermelding" }),
      li("Verwerkt aanvragen om te **corrigeren of te verwijderen** binnen **5 werkdagen**."),
      li("Maakt duidelijk wanneer een vermelding een commerciële of gesponsorde vermelding is."),
    ],
  },
  {
    id: "merk",
    heading: "Gebruik van merk en materiaal",
    body: [
      p(
        "De Partner geeft VIBIN een **niet-exclusieve, kosteloze licentie** om naam, logo's en door de Partner geleverde foto's te tonen in de app en in redelijke communicatie over VIBIN, voor de duur van deze overeenkomst. Elke partij behoudt haar eigen intellectuele eigendom. Wil de Partner dat materiaal verwijderd wordt, dan gebeurt dat binnen 5 werkdagen.",
        { if: "foto_toegestaan" },
      ),
      p(
        "VIBIN gebruikt naam, logo's, foto's en teksten van de Partner **alleen na voorafgaande toestemming** van de Partner (e-mail volstaat), telkens voor het bestand en het gebruik dat in die toestemming staat. Elke partij behoudt haar eigen intellectuele eigendom. Wil de Partner een toestemming intrekken, dan verwijdert VIBIN het materiaal binnen 5 werkdagen.",
        { if: "foto_toestemming" },
      ),
      p(
        "De Partner verleent VIBIN **geen** licentie op foto's, logo's of teksten. VIBIN toont enkel feitelijke gegevens (zoals naam, adres, website en openingsuren). Elke partij behoudt haar eigen intellectuele eigendom.",
        { if: "foto_niet" },
      ),
    ],
  },
];

const ARTICLE_COMMISSION: Section = {
  id: "commissie",
  heading: "Commissie",
  body: [
    li("Voor boekingen die via een **partnerlink** van VIBIN tot stand komen, betaalt de Partner aan VIBIN een commissie van **{{commissiebedrag_tekst}}**."),
    li("De Partner geeft VIBIN toegang tot een **overzicht van gecommissioneerde boekingen** ({{#if platform}}via het affiliate-platform **{{platform}}**{{else}}maandelijks{{/if}}). VIBIN factureert maandelijks; **betaling binnen {{betaaltermijn}} dagen** na factuurdatum."),
    li("Het tracken gebeurt met {{trackingmethode}}. Betwistingen worden binnen 30 dagen na het overzicht gemeld.", { if: "trackingmethode" }),
    li("Betwistingen worden binnen 30 dagen na het overzicht gemeld.", { unless: "trackingmethode" }),
  ],
};

const ARTICLE_FIXED: Section[] = [
  {
    id: "uitgelicht",
    heading: "Uitgelichte (gesponsorde) vermelding",
    body: [
      p("Een uitgelichte vermelding is een vermelding van een activiteit die, tegen betaling, **extra zichtbaar** is in VIBIN (bv. vaker voorgesteld of met een label). Ze is altijd gemarkeerd als **\"Gesponsord\"** (of een gelijkaardige duidelijke aanduiding)."),
      li("**Herkenbaar**: elke uitgelichte vermelding draagt een duidelijk label."),
      li("**Relevantie blijft**: uitgelicht wordt alleen getoond aan groepen voor wie de activiteit past bij hun filters (plaats, categorie, budget). Betalen kan nooit een activiteit tonen aan wie ze nooit zou kunnen kiezen."),
      li("**Geen invloed op stemmen**: de uitkomst van een groep blijft uitsluitend bepaald door wat de leden stemmen."),
      li("**Kwaliteit**: de gegevens van de activiteit moeten correct zijn; VIBIN mag een vermelding weigeren of stoppen als ze misleidend is."),
      li("**Transparantie over rangschikking**: in de app of op de website staat uitgelegd dat sommige vermeldingen gesponsord zijn en welke hoofdcriteria de volgorde bepalen."),
    ],
  },
  {
    id: "prijs",
    heading: "Prijs en betaling",
    body: [
      p("De vergoeding bedraagt **{{vergoeding_tekst}}** (excl. btw). VIBIN factureert vooraf of maandelijks; **betaling binnen {{betaaltermijn}} dagen** na factuurdatum. De prijs mag met 30 dagen vooropzeg worden aangepast."),
    ],
  },
  {
    id: "rapportering",
    heading: "Rapportering",
    body: [p("VIBIN levert {{rapportering}} een overzicht met bv. weergaven en klikken. VIBIN geeft **geen garantie** op een aantal weergaven, klikken of boekingen.")],
  },
];

const ARTICLE_OTHER: Section = {
  id: "overig",
  heading: "Afspraken",
  body: [p("{{overige_afspraken}}")],
};

const COMMON_BOTTOM: Section[] = [
  {
    id: "gegevens",
    heading: "Gegevensbescherming",
    body: [p("Elke partij is **zelfstandig verantwoordelijke** voor persoonsgegevens die zij voor eigen doeleinden verwerkt. VIBIN deelt met de Partner niet meer dan nodig om een deal of beloning te gebruiken: bij een deal de naam van de groep en het aantal personen, bij een beloning die iemand zelf kiest diens voornaam. De Partner gebruikt die alleen daarvoor, bewaart ze niet langer dan nodig en verwerkt ze niet verder. Bijkomende gegevensdeling vereist een aparte afspraak (eventueel een verwerkersovereenkomst).")],
  },
  {
    id: "aanbiedingen",
    heading: "Deals en beloningen",
    body: [
      p("Biedt de Partner via VIBIN een deal of beloning aan, dan komt de Partner die na. Ze bevatten **geen** alcohol, tabak, vapes of kansspelen: leden van VIBIN kunnen 13 jaar zijn. Vraagt de wet een leeftijdscontrole, dan voert de Partner die zelf uit."),
    ],
  },
  {
    id: "aansprakelijkheid",
    heading: "Aansprakelijkheid",
    body: [
      p(
        "Geen van de partijen is aansprakelijk voor onrechtstreekse of gevolgschade (zoals gemiste inkomsten). De totale aansprakelijkheid van VIBIN is beperkt tot het bedrag dat de Partner in de **12 maanden** voor het schadegeval aan VIBIN betaalde{{#if min_aansprakelijkheid}}, met een minimum van {{min_aansprakelijkheid}}{{/if}}. Dit geldt niet bij opzet, zware fout of lichamelijke schade, en tast dwingende wettelijke rechten niet aan.",
      ),
    ],
  },
  {
    id: "duur",
    heading: "Duur en beëindiging",
    body: [
      p(
        "De overeenkomst gaat in op **{{startdatum}}** voor **{{looptijd}}**{{#if verlenging}}, daarna stilzwijgend verlengd per maand{{/if}}. Elke partij kan ze **schriftelijk** (e-mail volstaat) beëindigen met **{{opzegtermijn}} dagen** opzeg. Bij ernstige tekortkoming kan onmiddellijk worden beëindigd. Na beëindiging verwijdert VIBIN de vermelding en het materiaal van de Partner binnen 30 dagen (behalve wat wettelijk bewaard moet blijven).",
      ),
    ],
  },
  {
    id: "overige",
    heading: "Overige afspraken",
    if: "overige_afspraken_extra",
    body: [p("{{overige_afspraken_extra}}")],
  },
  {
    id: "slot",
    heading: "Slotbepalingen",
    body: [
      li("Deze overeenkomst is de volledige afspraak; wijzigingen schriftelijk."),
      li("**Belgisch recht** is van toepassing. Geschillen horen bij de **{{rechtbank}}**, na een poging tot minnelijke schikking."),
      li("Opgemaakt te {{plaats}} op ____________________, in twee exemplaren (of elektronisch ondertekend)."),
    ],
  },
];

const TITLES: Record<ContractKind, string> = {
  commission: "Partnerovereenkomst met commissie — vermelding van een activiteit op VIBIN",
  affiliate: "Partnerovereenkomst (affiliate) — vermelding van een activiteit op VIBIN",
  fixed: "Overeenkomst voor een uitgelichte (gesponsorde) vermelding op VIBIN",
  other: "Partnerovereenkomst — vermelding van een activiteit op VIBIN",
};

function sectionsFor(kind: ContractKind): Section[] {
  const money = kind === "commission" || kind === "affiliate" ? [ARTICLE_COMMISSION] : kind === "fixed" ? ARTICLE_FIXED : [ARTICLE_OTHER];
  return [...COMMON_TOP, ...money, ...COMMON_BOTTOM];
}

/* ------------------------------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------------------------------ */

export interface Rendered {
  title: string;
  blocks: Block[];
  /** plain text of the whole contract: what is stored (and fingerprinted) with a version, and what the preview shows */
  text: string;
  /** variables that had no value (the contract must not be saved while this is not empty) */
  missing: string[];
}

export function contractVars(company: CompanyForContract, contact: ContactForContract | null, terms: Terms, party: Party): Vars {
  const address = [company.street, [company.postalCode, company.city].filter(Boolean).join(" "), company.country !== "BE" ? company.country : null].filter(Boolean).join(", ");
  const commissionText =
    terms.commissionMode === "percentage" && terms.commissionPercentage !== undefined
      ? `${percentNl(terms.commissionPercentage)} op de netto-ticketprijs (excl. btw)`
      : terms.commissionMode === "fixed_per_booking" && terms.commissionFixedCents !== undefined
        ? `${moneyNl(terms.commissionFixedCents)} per boeking`
        : "";
  const feeUnit = terms.fixedFeePeriod === "month" ? "per maand" : terms.fixedFeePeriod === "year" ? "per jaar" : "voor de volledige looptijd";
  return {
    bedrijfsnaam: company.legalName || company.name,
    ondernemingsnummer: company.enterpriseNumber || "",
    btwnummer: company.vatNumber || "",
    adres: address,
    contactpersoon: contact ? `${contact.name}${contact.role ? `, ${contact.role}` : ""}` : "",
    commissietype: terms.commissionMode === "percentage" ? "percentage van de netto-ticketprijs" : terms.commissionMode === "fixed_per_booking" ? "vast bedrag per boeking" : "",
    commissiepercentage: terms.commissionPercentage !== undefined ? percentNl(terms.commissionPercentage) : "",
    commissiebedrag_tekst: commissionText,
    betaaltermijn: terms.paymentDays,
    trackingmethode: terms.trackingMethod ?? "",
    platform: terms.kind === "affiliate" ? (terms.platformName ?? "") : "",
    vergoeding_tekst: terms.fixedFeeCents !== undefined ? `${moneyNl(terms.fixedFeeCents)} ${feeUnit}` : "",
    rapportering: terms.reporting === "monthly" ? "maandelijks" : "op aanvraag",
    startdatum: dateNl(terms.startDate),
    looptijd: terms.durationMonths ? `een duur van ${terms.durationMonths} maand${terms.durationMonths === 1 ? "" : "en"}` : "onbepaalde duur",
    verlenging: terms.durationMonths ? terms.autoRenew : false,
    opzegtermijn: terms.noticeDays,
    verantwoordelijkheden: terms.responsibilities ?? "",
    foto_toegestaan: terms.photoTextUse === "allowed",
    foto_toestemming: terms.photoTextUse === "with_approval",
    foto_niet: terms.photoTextUse === "not_allowed",
    fotolicentie: terms.photoTextUse === "allowed",
    vermelding: terms.listingOnVibin,
    heeft_bijlage: terms.activities.length > 0,
    overige_afspraken: terms.otherTerms ?? "",
    overige_afspraken_extra: terms.kind === "other" ? "" : (terms.otherTerms ?? ""),
    min_aansprakelijkheid: terms.minLiabilityCents ? moneyNl(terms.minLiabilityCents) : "",
    vibin_naam: party.legalName,
    vibin_handelsnaam: party.tradeName,
    vibin_adres: party.address,
    vibin_nummer: party.enterpriseNumber,
    vibin_vertegenwoordiger: party.representative + (party.representativeRole ? `, ${party.representativeRole}` : ""),
    plaats: party.place,
    rechtbank: party.court,
  };
}

/** `**bold**` markers are kept in blocks (the PDF/Word renderers draw them bold); the plain text drops them. */
const plain = (s: string) => s.replace(/\*\*/g, "");

export function renderContract(company: CompanyForContract, contact: ContactForContract | null, terms: Terms, party: Party): Rendered {
  const vars = contractVars(company, contact, terms, party);
  const missing = new Set<string>();
  const blocks: Block[] = [];
  const f = (s: string) => fill(s, vars, missing);
  const title = TITLES[terms.kind];
  blocks.push({ type: "title", text: title });
  blocks.push({ type: "h2", text: "Tussen" });
  blocks.push({
    type: "p",
    text: f("1. **{{vibin_naam}}**, handelend onder de naam **{{vibin_handelsnaam}}**, met zetel te {{vibin_adres}}, ondernemingsnummer {{vibin_nummer}}, vertegenwoordigd door {{vibin_vertegenwoordiger}} (\"**VIBIN**\"); en"),
  });
  blocks.push({
    type: "p",
    text: f("2. **{{bedrijfsnaam}}**, met zetel te {{adres}}, ondernemingsnummer {{ondernemingsnummer}}{{#if contactpersoon}}, vertegenwoordigd door {{contactpersoon}}{{/if}} (de \"**Partner**\")."),
  });
  let n = 0;
  for (const sec of sectionsFor(terms.kind)) {
    if (sec.if && !truthy(vars[sec.if])) continue;
    if (sec.heading) blocks.push({ type: "h2", text: `${++n}. ${sec.heading}` });
    for (const b of sec.body) {
      if (b.if && !truthy(vars[b.if])) continue;
      if (b.unless && truthy(vars[b.unless])) continue;
      blocks.push({ type: b.t, text: f(b.text) } as Block);
    }
  }
  blocks.push({
    type: "signature",
    left: { title: "Voor VIBIN", lines: [`Naam: ${party.representative}`, `Functie: ${party.representativeRole ?? ""}`, "Handtekening:"] },
    right: { title: "Voor de Partner", lines: [`Naam: ${contact?.name ?? ""}`, `Functie: ${contact?.role ?? ""}`, "Handtekening:"] },
  });
  if (terms.activities.length > 0) {
    blocks.push({ type: "h2", text: "Bijlage 1 — Activiteiten" });
    blocks.push({ type: "table", header: ["Naam activiteit", "Adres", "Website", "Opmerkingen"], rows: terms.activities.map((a) => [a.name, a.address ?? "", a.website ?? "", a.remark ?? ""]) });
  }

  const textParts: string[] = [];
  for (const b of blocks) {
    if (b.type === "title") textParts.push(plain(b.text), "");
    else if (b.type === "h2") textParts.push("", plain(b.text));
    else if (b.type === "p" || b.type === "note") textParts.push(plain(b.text));
    else if (b.type === "li") textParts.push(`- ${plain(b.text)}`);
    else if (b.type === "table") textParts.push(b.header.join(" | "), ...b.rows.map((r) => r.join(" | ")));
    else textParts.push("", `${b.left.title}: ${b.left.lines.join(" / ")}`, `${b.right.title}: ${b.right.lines.join(" / ")}`);
  }
  return { title, blocks, text: textParts.join("\n").trim(), missing: [...missing] };
}

/* ------------------------------------------------------------------------------------------ *
 * What a lawyer should look at
 * ------------------------------------------------------------------------------------------ */

export interface LegalFlag {
  id: string;
  text: string;
}

export function legalFlags(terms: Terms): LegalFlag[] {
  const flags: LegalFlag[] = [
    { id: "template", text: "Het hele sjabloon is door de eigenaar zelf opgesteld en nog niet juridisch nagekeken (zie de status bovenaan het sjabloon)." },
    { id: "liability", text: "Aansprakelijkheid: beperking tot het bedrag van de laatste 12 maanden en uitsluiting van gevolgschade." },
    { id: "court", text: "Bevoegde rechtbank en toepasselijk recht." },
    { id: "gdpr", text: "Gegevensbescherming: elke partij zelfstandig verantwoordelijke, geen deling van gebruikersgegevens." },
    { id: "termination", text: "Duur, opzegtermijn en onmiddellijke beëindiging bij ernstige tekortkoming." },
  ];
  if (terms.kind === "commission" || terms.kind === "affiliate") flags.push({ id: "commission", text: "Commissie, factureren, betaaltermijn en betwisting van het overzicht van boekingen." });
  if (terms.kind === "affiliate") flags.push({ id: "affiliate", text: "Samenwerking via een affiliate-platform: de voorwaarden van het platform gelden ook." });
  if (terms.kind === "fixed") flags.push({ id: "sponsored", text: "Gesponsorde vermelding: regels over herkenbaarheid en eerlijke reclame, en de prijsaanpassing met 30 dagen opzeg. Pas eerst de gebruiksvoorwaarden aan als betaalde vermeldingen vaker getoond worden: die zeggen nu dat je niet kan betalen voor een hogere plaats." });
  if (terms.photoTextUse !== "allowed") flags.push({ id: "media", text: "Gebruik van foto's en teksten: deze zinnen staan niet in het oorspronkelijke sjabloon." });
  if (terms.responsibilities) flags.push({ id: "responsibilities", text: "Extra verantwoordelijkheden die je zelf hebt toegevoegd." });
  if (terms.kind === "other" || terms.otherTerms) flags.push({ id: "free", text: "Vrije tekst bij 'overige afspraken': die komt niet uit het sjabloon." });
  return flags;
}
