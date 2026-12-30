/**
 * Who runs VIBIN. Belgian law (Code of Economic Law, book III and XII) requires a business website to show its name, address, enterprise
 * number and contact details, and the GDPR requires the data controller to be named. This is the ONE place to fill them in: the legal pages,
 * the footers, the coming-soon page and the mails all read from here and simply leave out what is still empty.
 *
 * Fill in only real, registered details. See docs/compliance.md.
 */
export const COMPANY = {
  /** Full legal name, e.g. "Jan Peeters" (sole trader) or "Voorbeeld BV". */
  legalName: "",
  /** e.g. "eenmanszaak" or "BV". */
  legalForm: "",
  /** KBO/BCE enterprise number, e.g. "0123.456.789". */
  enterpriseNumber: "",
  /** VAT number, only when VAT-registered, e.g. "BE 0123.456.789". */
  vatNumber: "",
  /** Registered address, e.g. "Straat 1, 9000 Gent, België". */
  address: "",
  /** Optional telephone number. */
  phone: "",
} as const;

export const CONTACT = {
  general: "hello@vibin.be",
  privacy: "privacy@vibin.be",
  security: "security@vibin.be",
  business: "contact@vibin.be",
} as const;

export const companyKnown = (): boolean => !!(COMPANY.legalName && COMPANY.enterpriseNumber && COMPANY.address);

/** One line for footers and mails: only what has been filled in ("" when nothing is). */
export function companyLine(): string {
  const { legalName, legalForm, enterpriseNumber, vatNumber, address } = COMPANY;
  return [
    [legalName, legalForm].filter(Boolean).join(", "),
    address,
    enterpriseNumber && `KBO ${enterpriseNumber}`,
    vatNumber && `BTW ${vatNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
