import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderDocx } from "./contract-docx";
import { renderPdf, runsOf } from "./contract-pdf";
import { CONTRACT_KINDS, dateNl, endDateOf, fill, legalFlags, moneyNl, partySchema, renderContract, termsSchema, type Party } from "./contract-templates";

const party: Party = { legalName: "VIBIN Projects BV", tradeName: "VIBIN", address: "Voorbeeldstraat 1, 9000 Gent", enterpriseNumber: "0403.170.701", representative: "Kobe Janssen", representativeRole: "zaakvoerder", place: "Gent", court: "ondernemingsrechtbank Gent" };
const company = { name: "Karting Gent", legalName: "Karting Gent NV", enterpriseNumber: "0203.430.576", vatNumber: "BE0203.430.576", street: "Kartstraat 12", postalCode: "9000", city: "Gent", country: "BE" };
const contact = { name: "An Peeters", role: "zaakvoerder" };
const base = { startDate: "2027-01-01", commissionMode: "percentage", commissionPercentage: 12.5, platformName: "Awin", fixedFeeCents: 25000, fixedFeePeriod: "month", otherTerms: "Een gezamenlijke zomeractie." } as const;
const terms = (kind: (typeof CONTRACT_KINDS)[number], more: Record<string, unknown> = {}) => termsSchema.parse({ ...base, kind, ...more });

describe("the template engine", () => {
  const f = (src: string, vars: Record<string, string | number | boolean | undefined>) => {
    const missing = new Set<string>();
    return { out: fill(src, vars, missing), missing: [...missing] };
  };
  it("fills in variables and reports one that has no value instead of leaving it blank", () => {
    expect(f("Hallo {{naam}}", { naam: "An" })).toEqual({ out: "Hallo An", missing: [] });
    expect(f("Hallo {{naam}}", {})).toEqual({ out: "Hallo [naam]", missing: ["naam"] });
    expect(f("{{a}}{{b}}", { a: 0, b: "" })).toEqual({ out: "0[b]", missing: ["b"] }); // zero is a value, an empty text is not
  });
  it("{{#if}} with else, and nesting", () => {
    const src = "{{#if a}}A{{#if b}}B{{else}}b-uit{{/if}}{{else}}geen-a{{/if}}!";
    expect(f(src, { a: true, b: true }).out).toBe("AB!");
    expect(f(src, { a: true, b: false }).out).toBe("Ab-uit!");
    expect(f(src, { a: false, b: true }).out).toBe("geen-a!");
  });
  it("only the branch that is taken is looked at: a missing variable in the other branch is not reported", () => {
    const r = f("{{#if a}}{{x}}{{else}}{{y}}{{/if}}", { a: true, x: "ja" });
    expect(r).toEqual({ out: "ja", missing: [] });
  });
  it("shows a stray tag as it is, so a mistake in a template is visible", () => {
    expect(f("tekst {{/if}} {{else}}", {}).out).toBe("tekst {{/if}} {{else}}");
  });
  it("what is inside a value is never treated as template code", () => {
    expect(f("{{naam}}", { naam: "{{#if x}}boom{{/if}} {{geheim}}" })).toEqual({ out: "{{#if x}}boom{{/if}} {{geheim}}", missing: [] });
  });
});

describe("formatting", () => {
  it("dates and money in Dutch", () => {
    expect(dateNl("2027-01-01")).toBe("1 januari 2027");
    expect(dateNl("2026-12-31")).toBe("31 december 2026");
    expect(moneyNl(250000)).toBe("€ 2.500,00");
    expect(moneyNl(5)).toBe("€ 0,05");
    expect(moneyNl(123456789)).toBe("€ 1.234.567,89");
  });
  it("end date of a contract: the day before the same date in the last month", () => {
    expect(endDateOf("2027-01-01", 12)).toBe("2027-12-31");
    expect(endDateOf("2027-03-15", 6)).toBe("2027-09-14");
    expect(endDateOf("2027-01-31", 1)).toBe("2027-02-27"); // not 3 March
    expect(endDateOf("2027-01-01", null)).toBeNull();
  });
});

describe("terms", () => {
  it("applies defaults", () => {
    const t = terms("commission");
    expect(t).toMatchObject({ paymentDays: 30, noticeDays: 30, durationMonths: null, photoTextUse: "allowed", listingOnVibin: true, reporting: "monthly", autoRenew: false });
  });
  it("each kind needs its own money terms", () => {
    expect(termsSchema.safeParse({ kind: "commission", startDate: "2027-01-01" }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "commission", startDate: "2027-01-01", commissionMode: "percentage" }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "commission", startDate: "2027-01-01", commissionMode: "fixed_per_booking" }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "commission", startDate: "2027-01-01", commissionMode: "fixed_per_booking", commissionFixedCents: 150 }).success).toBe(true);
    expect(termsSchema.safeParse({ kind: "affiliate", startDate: "2027-01-01", commissionMode: "percentage", commissionPercentage: 5 }).success).toBe(false); // platform missing
    expect(termsSchema.safeParse({ kind: "fixed", startDate: "2027-01-01" }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "fixed", startDate: "2027-01-01", fixedFeeCents: 100, fixedFeePeriod: "year" }).success).toBe(true);
    expect(termsSchema.safeParse({ kind: "other", startDate: "2027-01-01" }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "other", startDate: "2027-01-01", otherTerms: "kort" }).success).toBe(false);
  });
  it("refuses nonsense: percentage above 100 or 0, impossible dates, negative money, absurd durations", () => {
    const ok = { kind: "commission", startDate: "2027-01-01", commissionMode: "percentage", commissionPercentage: 10 };
    expect(termsSchema.safeParse({ ...ok, commissionPercentage: 101 }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, commissionPercentage: 0 }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, startDate: "2027-02-30" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, startDate: "01/01/2027" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, paymentDays: -1 }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, durationMonths: 0 }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, durationMonths: 500 }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, kind: "nonsense" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, photoTextUse: "whatever" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...ok, activities: Array.from({ length: 31 }, () => ({ name: "x" })) }).success).toBe(false);
  });
  it("a sponsored listing has to be a listing", () => {
    expect(termsSchema.safeParse({ kind: "fixed", startDate: "2027-01-01", fixedFeeCents: 100, fixedFeePeriod: "year", listingOnVibin: false }).success).toBe(false);
  });
  it("VIBIN's own data must be complete before a contract can be made", () => {
    expect(partySchema.safeParse(party).success).toBe(true);
    for (const k of ["legalName", "address", "enterpriseNumber", "representative", "place", "court"] as const) expect(partySchema.safeParse({ ...party, [k]: "" }).success, k).toBe(false);
  });
});

describe("rendering the four kinds", () => {
  for (const kind of CONTRACT_KINDS) {
    it(`${kind}: no missing variables, both parties and the key terms are in the text`, () => {
      const r = renderContract(company, contact, terms(kind), party);
      expect(r.missing).toEqual([]);
      expect(r.text).not.toMatch(/\[[a-z_]+\]/);
      expect(r.text).not.toMatch(/\{\{|\}\}/);
      expect(r.text).toContain("VIBIN Projects BV");
      expect(r.text).toContain("Karting Gent NV");
      expect(r.text).toContain("0203.430.576");
      expect(r.text).toContain("Kartstraat 12, 9000 Gent");
      expect(r.text).toContain("An Peeters, zaakvoerder");
      expect(r.text).toContain("1 januari 2027");
      expect(r.text).toContain("ondernemingsrechtbank Gent");
      expect(r.text).not.toContain("**");
    });
  }
  it("commission: percentage or a fixed amount per booking, and the payment term", () => {
    const pct = renderContract(company, contact, terms("commission", { paymentDays: 45 }), party).text;
    expect(pct).toContain("12,5 % op de netto-ticketprijs (excl. btw)");
    expect(pct).toContain("betaling binnen 45 dagen");
    const fixed = renderContract(company, contact, terms("commission", { commissionMode: "fixed_per_booking", commissionFixedCents: 150 }), party).text;
    expect(fixed).toContain("€ 1,50 per boeking");
  });
  it("affiliate names the platform; fixed gives the fee and the sponsored-listing rules; other carries the free text", () => {
    expect(renderContract(company, contact, terms("affiliate"), party).text).toContain("affiliate-platform Awin");
    const fixed = renderContract(company, contact, terms("fixed"), party).text;
    expect(fixed).toContain("€ 250,00 per maand");
    expect(fixed).toContain("Gesponsord");
    expect(fixed).toContain("Geen invloed op stemmen");
    expect(renderContract(company, contact, terms("other"), party).text).toContain("Een gezamenlijke zomeractie.");
  });
  it("duration: open-ended, or N months with or without silent renewal", () => {
    expect(renderContract(company, contact, terms("commission"), party).text).toContain("onbepaalde duur");
    const fixedTerm = renderContract(company, contact, terms("commission", { durationMonths: 12, autoRenew: true }), party).text;
    expect(fixedTerm).toContain("een duur van 12 maanden, daarna stilzwijgend verlengd per maand");
    expect(renderContract(company, contact, terms("commission", { durationMonths: 12 }), party).text).not.toContain("stilzwijgend");
    expect(renderContract(company, contact, terms("commission", { noticeDays: 60 }), party).text).toContain("60 dagen");
  });
  it("photo and text use changes the wording of article 4", () => {
    const text = (v: string) => renderContract(company, contact, terms("commission", { photoTextUse: v }), party).text;
    expect(text("allowed")).toContain("niet-exclusieve, kosteloze licentie");
    expect(text("with_approval")).toContain("alleen na voorafgaande toestemming");
    expect(text("not_allowed")).toContain("geen** licentie".replace("**", ""));
  });
  it("listing on VIBIN yes or no", () => {
    expect(renderContract(company, contact, terms("commission", { listingOnVibin: false }), party).text).toContain("niet** in de app getoond".replace("**", ""));
    expect(renderContract(company, contact, terms("commission", { listingOnVibin: false }), party).text).not.toContain("Toont de Activiteiten zorgvuldig");
  });
  it("optional parts appear only when given: liability minimum, responsibilities, extra terms, annex", () => {
    const plain = renderContract(company, contact, terms("commission", { otherTerms: undefined }), party).text;
    expect(plain).not.toContain("met een minimum van");
    expect(plain).not.toContain("Bijlage 1");
    expect(plain).not.toContain("Overige afspraken");
    const rich = renderContract(company, contact, terms("commission", { minLiabilityCents: 50000, responsibilities: "De Partner houdt de uren bij.", activities: [{ name: "Kart 1", address: "Straat 1" }] }), party).text;
    expect(rich).toContain("met een minimum van € 500,00");
    expect(rich).toContain("De Partner houdt de uren bij.");
    expect(rich).toContain("Bijlage 1 — Activiteiten");
    expect(rich).toContain("Kart 1 | Straat 1");
  });
  it("a company without a legal name uses its trade name; a missing contact is not invented", () => {
    const r = renderContract({ ...company, legalName: null, enterpriseNumber: null }, null, terms("commission"), party);
    expect(r.text).toContain("Karting Gent, met zetel");
    expect(r.missing).toContain("ondernemingsnummer");
    expect(r.text).not.toContain("vertegenwoordigd door An Peeters");
  });
  it("values that look like template code or markup stay plain text", () => {
    const r = renderContract({ ...company, legalName: "{{#if x}}EVIL{{/if}} <b>NV</b> **vet**" }, contact, terms("commission"), party);
    expect(r.text).toContain("{{#if x}}EVIL{{/if}} <b>NV</b>");
  });
  it("the legal check-list grows with what was chosen", () => {
    const ids = (t: ReturnType<typeof terms>) => legalFlags(t).map((x) => x.id);
    expect(ids(terms("commission", { otherTerms: undefined }))).toEqual(expect.arrayContaining(["template", "liability", "court", "gdpr", "termination", "commission"]));
    expect(ids(terms("fixed"))).toContain("sponsored");
    expect(ids(terms("affiliate"))).toContain("affiliate");
    expect(ids(terms("commission", { photoTextUse: "not_allowed" }))).toContain("media");
    expect(ids(terms("commission", { otherTerms: undefined, photoTextUse: "allowed" }))).not.toContain("media");
    expect(ids(terms("other"))).toContain("free");
  });
});

describe("bold markers", () => {
  it("are turned into runs", () => {
    expect(runsOf("a **b** c")).toEqual([{ text: "a ", bold: false }, { text: "b", bold: true }, { text: " c", bold: false }]);
    expect(runsOf("**x**")).toEqual([{ text: "x", bold: true }]);
    expect(runsOf("a ** b")).toEqual([{ text: "a ** b", bold: false }]);
  });
});

/* ---- real documents, checked by independent tools ---- */
const have = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const hasPdfText = have("pdftotext", ["-v"]);
const hasPypdf = have("python3", ["-c", "import pypdf"]);
const hasDocx = have("python3", ["-c", "import docx"]);

describe("PDF", () => {
  const rendered = renderContract(company, contact, terms("commission", { activities: [{ name: "Karting Gent — Café “De Kroon” — naïve 日本語 🎳", address: "Straat 1", website: "https://kartinggent.be/" + "x".repeat(200) }] }), party);
  it("is a valid PDF with a title, several pages for a long contract and page numbers", async () => {
    const bytes = await renderPdf({ title: rendered.title, blocks: rendered.blocks, draft: true, footer: "Karting Gent NV · test" });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(3000);
  });
  it("survives characters the font cannot draw and very long words without failing", async () => {
    await expect(renderPdf({ title: "t", blocks: [{ type: "p", text: "🎳 日本語 " + "a".repeat(500) }, { type: "li", text: "x".repeat(300) }], draft: false, footer: "f" })).resolves.toBeInstanceOf(Uint8Array);
  });
  it.skipIf(!hasPdfText)("pdftotext reads the text back: every key fact, the footer and the page numbers", async () => {
    const bytes = await renderPdf({ title: rendered.title, blocks: rendered.blocks, draft: true, footer: "Karting Gent NV · niet juridisch gecontroleerd · versie 1" });
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-pdf-"));
    try {
      writeFileSync(path.join(dir, "c.pdf"), bytes);
      const out = execFileSync("pdftotext", ["-layout", path.join(dir, "c.pdf"), "-"], { encoding: "utf8" });
      for (const needle of ["Partnerovereenkomst met commissie", "VIBIN Projects BV", "Karting Gent NV", "0203.430.576", "12,5 % op de netto-ticketprijs", "ondernemingsrechtbank Gent", "Bijlage 1", "Café", "naïve", "Straat 1", "Voor VIBIN", "Voor de Partner", "niet juridisch gecontroleerd"]) expect(out, needle).toContain(needle);
      expect(out).toMatch(/Pagina 1 van \d/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it.skipIf(!hasPypdf)("pypdf opens it: page count, title, author, and a text layer on every page", async () => {
    const bytes = await renderPdf({ title: rendered.title, blocks: rendered.blocks, draft: false, footer: "f" });
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-pdf-"));
    try {
      writeFileSync(path.join(dir, "c.pdf"), bytes);
      const out = execFileSync("python3", ["-I", "-c", "import sys, json, pypdf\nr = pypdf.PdfReader(sys.argv[1])\nprint(json.dumps({'pages': len(r.pages), 'title': r.metadata.title, 'author': r.metadata.author, 'text': [len(p.extract_text()) for p in r.pages]}))", path.join(dir, "c.pdf")], { encoding: "utf8" });
      const j = JSON.parse(out);
      expect(j.pages).toBeGreaterThanOrEqual(2);
      expect(j.title).toBe(rendered.title);
      expect(j.author).toBe("VIBIN");
      for (const n of j.text) expect(n).toBeGreaterThan(50);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!hasDocx)("Word", () => {
  it("python-docx opens it: title, headings, bullets, tables, bold runs, special characters, no markup leaking", () => {
    const r = renderContract({ ...company, legalName: 'Karting <Gent> & "Co" NV' }, contact, terms("commission", { activities: [{ name: "Café “De Kroon” – naïve 日本語", address: "Straat 1" }] }), party);
    const bytes = renderDocx({ title: r.title, blocks: r.blocks, footer: "Karting Gent NV · versie 1", draftNote: "CONCEPT — nog niet juridisch gecontroleerd" });
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-docx-"));
    try {
      writeFileSync(path.join(dir, "c.docx"), bytes);
      const out = execFileSync(
        "python3",
        [
          "-I",
          "-c",
          `import sys, json, docx
d = docx.Document(sys.argv[1])
print(json.dumps({
  "styles": sorted({p.style.name for p in d.paragraphs}),
  "paras": [p.text for p in d.paragraphs],
  "bold": [r.text for p in d.paragraphs for r in p.runs if r.bold][:40],
  "tables": [[[c.text for c in row.cells] for row in t.rows] for t in d.tables],
  "footer": [p.text for p in d.sections[0].footer.paragraphs],
  "page": [d.sections[0].page_width.cm, d.sections[0].page_height.cm],
  "title": d.core_properties.title,
}))`,
          path.join(dir, "c.docx"),
        ],
        { encoding: "utf8" },
      );
      const j = JSON.parse(out);
      expect(j.styles).toEqual(expect.arrayContaining(["Title", "Heading 2", "List Paragraph", "Normal"]));
      expect(j.paras[0]).toContain("CONCEPT");
      expect(j.paras.join("\n")).toContain('Karting <Gent> & "Co" NV');
      expect(j.paras.join("\n")).not.toContain("**");
      expect(j.bold).toEqual(expect.arrayContaining(["VIBIN Projects BV", "Partner"]));
      expect(j.tables.flat(2).join(" ")).toContain("Café “De Kroon” – naïve");
      expect(j.tables.flat(2).join(" ")).toContain("Voor de Partner");
      expect(j.footer.join("")).toContain("Karting Gent NV");
      expect(Math.round(j.page[0] * 10) / 10).toBe(21);
      expect(Math.round(j.page[1] * 10) / 10).toBe(29.7);
      expect(j.title).toBe(r.title);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("text with characters XML cannot carry still gives a readable document", () => {
    const bytes = renderDocx({ title: "t", blocks: [{ type: "p", text: "a\u0000b\u0007c \uD800 ok" }], footer: "f" });
    expect(bytes.length).toBeGreaterThan(500);
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-docx-"));
    try {
      writeFileSync(path.join(dir, "c.docx"), bytes);
      const out = execFileSync("python3", ["-I", "-c", "import sys, docx\nprint(docx.Document(sys.argv[1]).paragraphs[0].text)", path.join(dir, "c.docx")], { encoding: "utf8" });
      expect(out.trim()).toBe("abc  ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
