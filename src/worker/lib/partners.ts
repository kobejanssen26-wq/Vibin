/**
 * Bedrijven & Partners: the rules for a company profile and its contact persons.
 *
 * A Belgian enterprise number (ondernemingsnummer) is 10 digits, the last two being a check number (97 minus the first
 * eight digits modulo 97). We check it when a Belgian company is saved, so a typo cannot end up on a contract. Numbers of
 * companies in other countries are kept as typed (length-limited). All text is length-limited and stripped of control characters.
 */
import { z } from "zod";
import { HTTP_URL_MESSAGE, isHttpUrl } from "./validate";

export const PARTNER_STATUSES = ["prospect", "in_talks", "active", "paused", "ended"] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];
export const STATUS_LABELS: Record<PartnerStatus, string> = {
  prospect: "Prospect (nog geen gesprek)",
  in_talks: "In gesprek",
  active: "Actieve samenwerking",
  paused: "Gepauzeerd",
  ended: "Beëindigd",
};

/** "BE 0123.456.789", "123456789", "0123 456 789" -> "0123.456.789"; null when it is not a valid Belgian number. */
export function normalizeBelgianNumber(input: string): string | null {
  let digits = input.replace(/^\s*BE/i, "").replace(/[\s.\-/]/g, "");
  if (!/^\d{9,10}$/.test(digits)) return null;
  if (digits.length === 9) digits = `0${digits}`; // numbers from before 2005 have nine digits: a leading zero is implied
  const base = Number(digits.slice(0, 8));
  const check = Number(digits.slice(8));
  if (97 - (base % 97) !== check) return null;
  return `${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7)}`;
}

export type Normalized = { ok: true; value: string | null } | { ok: false; error: string };

export function normalizeEnterpriseNumber(input: string | null | undefined, country: string): Normalized {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: true, value: null };
  if (country === "BE") {
    const n = normalizeBelgianNumber(raw);
    return n ? { ok: true, value: n } : { ok: false, error: "Dit is geen geldig Belgisch ondernemingsnummer (10 cijfers, bv. 0123.456.789). Controleer het nummer op een typfout." };
  }
  return raw.length <= 30 ? { ok: true, value: raw } : { ok: false, error: "Het ondernemingsnummer is te lang (maximaal 30 tekens)." };
}

export function normalizeVat(input: string | null | undefined, country: string): Normalized {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: true, value: null };
  if (country === "BE" || /^\s*BE/i.test(raw)) {
    const n = normalizeBelgianNumber(raw);
    return n ? { ok: true, value: `BE${n}` } : { ok: false, error: "Dit is geen geldig Belgisch btw-nummer (BE + 10 cijfers, bv. BE0123.456.789)." };
  }
  return /^[A-Za-z0-9 .\-]{4,20}$/.test(raw) ? { ok: true, value: raw.toUpperCase() } : { ok: false, error: "Dit btw-nummer ziet er niet goed uit (letters en cijfers, 4 tot 20 tekens)." };
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const clean = (v: unknown) => (typeof v === "string" ? v.replace(CONTROL, "").trim() : v);
const emptyToNull = (v: unknown) => {
  const c = clean(v);
  return c === "" ? null : c;
};
const optText = (max: number) => z.preprocess(emptyToNull, z.string().max(max).nullable().optional());

const website = z.preprocess(
  emptyToNull,
  z
    .string()
    .url()
    .max(300)
    .refine(isHttpUrl, HTTP_URL_MESSAGE)
    .nullable()
    .optional(),
);
const email = z.preprocess(emptyToNull, z.string().email("Dit is geen geldig e-mailadres.").max(200).nullable().optional());
const phone = z.preprocess(emptyToNull, z.string().regex(/^[+0-9 ()./-]{5,30}$/, "Een telefoonnummer bestaat uit cijfers, spaties en + ( ) . / -").nullable().optional());

export const companyShape = {
  name: z.preprocess(clean, z.string().min(2, "De naam is te kort.").max(160)),
  legalName: optText(200),
  enterpriseNumber: optText(30),
  vatNumber: optText(30),
  street: optText(160),
  postalCode: optText(12),
  city: optText(80),
  country: z.preprocess(clean, z.string().length(2, "Gebruik een landcode van 2 letters, bv. BE.").transform((s) => s.toUpperCase())),
  website,
  email,
  phone,
  locationCount: z.preprocess(emptyToNull, z.number().int().min(0).max(9999).nullable().optional()),
  status: z.enum(PARTNER_STATUSES),
  notes: z.preprocess((v) => (typeof v === "string" ? v.replace(CONTROL, "") : v), z.string().max(4000)),
};
export const companyCreate = z.object({ ...companyShape, country: companyShape.country.default("BE"), status: companyShape.status.default("prospect"), notes: companyShape.notes.default("") });
export const companyPatch = z.object(companyShape).partial();
export type CompanyInput = z.infer<typeof companyCreate>;

export const contactShape = {
  name: z.preprocess(clean, z.string().min(2, "De naam is te kort.").max(120)),
  role: optText(120),
  email,
  phone,
  isPrimary: z.boolean(),
  note: optText(300),
};
export const contactCreate = z.object({ ...contactShape, isPrimary: contactShape.isPrimary.default(false) });
export const contactPatch = z.object(contactShape).partial();

/** The domain of a web address ("https://www.example.be/x" -> "example.be"), for spotting a company that is already known. */
export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase() || null;
  } catch {
    return null;
  }
}
