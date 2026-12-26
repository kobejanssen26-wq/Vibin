import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { XLSX_LIMITS, XlsxError, buildXlsx, columnIndex, columnName, decodeXml, readXlsx, xmlText } from "./xlsx";

const sample = () =>
  buildXlsx({
    data: {
      name: "Data",
      columns: [
        { header: "id", width: 12, readOnly: true },
        { header: "title", width: 30 },
        { header: "price_cents" },
        { header: "active" },
        { header: "status", choices: ["verified", "needs_review", "outdated"] },
      ],
      rows: [
        ["a1", "Karting & Racing <Gent>", 1250, true, "verified"],
        ["a2", 'Quote " and \' apostrophe', null, false, ""],
        ["a3", "=1+1", 0, true, "outdated"],
        ["a4", "Café “crème” – naïve 日本語 🎳", 7.5, null, null],
        ["a5", "  spaces  kept  ", 1, true, "verified"],
        ["a6", "line one\nline two\ttabbed", 2, true, "verified"],
      ],
    },
    notes: { name: "Uitleg", rows: [["Kolom", "Uitleg"], ["id", "Niet wijzigen"]] },
  });

describe("columns", () => {
  it("names and indexes columns the way Excel does", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
    expect(["A1", "Z9", "AA10", "AB2", "ZZ1"].map(columnIndex)).toEqual([0, 25, 26, 27, 701]);
    expect(columnIndex("1A")).toBe(-1);
  });
});

describe("xml text", () => {
  it("escapes markup and removes characters XML cannot carry", () => {
    expect(xmlText(`a<b>&"c'`)).toBe("a&lt;b&gt;&amp;&quot;c&apos;");
    expect(xmlText("a\u0000b\u0001c\u000Bd\uFFFEe")).toBe("abcde");
    expect(xmlText("x\uD800y")).toBe("xy"); // a lone surrogate
    expect(xmlText("ok 🎳")).toBe("ok 🎳");
  });
  it("decodes the five entities and numeric references in ONE pass", () => {
    expect(decodeXml("&amp;lt;")).toBe("&lt;");
    expect(decodeXml("&lt;b&gt; &quot;x&quot; &apos;y&apos; &#65;&#x42;")).toBe("<b> \"x\" 'y' AB");
    expect(decodeXml("&unknown; &#0; &#xD800; &#9999999;")).toBe("&unknown;   ");
  });
});

describe("round trip (write, then read)", () => {
  it("gives back what was written, as text", () => {
    const sheet = readXlsx(sample());
    expect(sheet.name).toBe("Data");
    expect(sheet.rows[0]).toEqual(["id", "title", "price_cents", "active", "status"]);
    expect(sheet.rows[1]).toEqual(["a1", "Karting & Racing <Gent>", "1250", "true", "verified"]);
    // an empty cell is null; empty cells at the END of a row are simply not there
    expect(sheet.rows[2]).toEqual(["a2", 'Quote " and \' apostrophe', null, "false"]);
    expect(sheet.rows[3]![1]).toBe("=1+1"); // stays text: never a formula
    expect(sheet.rows[4]).toEqual(["a4", "Café “crème” – naïve 日本語 🎳", "7.5"]);
    expect(sheet.rows[5]![1]).toBe("  spaces  kept  ");
    expect(sheet.rows[6]![1]).toBe("line one\nline two\ttabbed");
    expect(sheet.rows.length).toBe(7);
  });
  it("can read the explanation sheet by name", () => {
    const notes = readXlsx(sample(), "Uitleg");
    expect(notes.rows).toEqual([["Kolom", "Uitleg"], ["id", "Niet wijzigen"]]);
  });
  it("stores text cells as explicit strings, never as formulas", () => {
    const xml = Object.entries(readZip(sample())).find(([n]) => n === "xl/worksheets/sheet1.xml")![1];
    expect(xml).toContain('t="inlineStr"');
    expect(xml).not.toMatch(/<f[ >]/);
    expect(xml).toContain("=1+1");
  });
  it("carries a frozen header, a filter, drop-downs for lists and a style for read-only columns", () => {
    const xml = readZip(sample())["xl/worksheets/sheet1.xml"]!;
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<autoFilter ref="A1:E7"/>');
    expect(xml).toContain('<formula1>"verified,needs_review,outdated"</formula1>');
    expect(xml).toContain('s="3"'); // grey read-only cells
  });
  it("copes with a lot of rows", () => {
    const rows = Array.from({ length: 5000 }, (_, i) => [`id${i}`, `Titel ${i}`, i]);
    const bytes = buildXlsx({ data: { name: "Data", columns: [{ header: "id" }, { header: "title" }, { header: "n" }], rows } });
    const back = readXlsx(bytes);
    expect(back.rows.length).toBe(5001);
    expect(back.rows[5000]).toEqual(["id4999", "Titel 4999", "4999"]);
  });
});

describe("reading hostile files", () => {
  const book = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])));
  const minimal = (sheet: string, extra: Record<string, string> = {}) =>
    book({
      "xl/workbook.xml": '<workbook xmlns="x" xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": sheet,
      ...extra,
    });

  it("refuses things that are not an xlsx", () => {
    expect(() => readXlsx(strToU8("name;age\nA;1"))).toThrow(XlsxError);
    expect(() => readXlsx(new Uint8Array())).toThrow(XlsxError);
    expect(() => readXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 4, 5]))).toThrow(XlsxError);
    expect(() => readXlsx(book({ "readme.txt": "hi" }))).toThrow(/geen Excel-werkmap|inhoudsopgave/);
  });
  it("refuses a file over the size limit", () => {
    const big = new Uint8Array(XLSX_LIMITS.fileBytes + 1);
    big[0] = 0x50;
    big[1] = 0x4b;
    expect(() => readXlsx(big)).toThrow(/te groot/);
  });
  it("stops a zip bomb early: refused without unpacking everything first (memory stays bounded)", () => {
    // 150 MB of zeros in ~150 KB. Unpacking it in one go would hold 150 MB; in small slices the first slices over the limit stop it.
    const bomb = zipSync({ "xl/worksheets/sheet1.xml": new Uint8Array(150 * 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(400_000);
    const before = process.memoryUsage().arrayBuffers;
    const t0 = Date.now();
    expect(() => readXlsx(bomb)).toThrow(/te veel gegevens/);
    const grew = process.memoryUsage().arrayBuffers - before;
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(grew, `grew by ${Math.round(grew / 1048576)} MB`).toBeLessThan(80 * 1024 * 1024);
  });
  it("stops a zip bomb: a tiny file that unpacks to far too much", () => {
    const bomb = zipSync({ "xl/worksheets/sheet1.xml": new Uint8Array(XLSX_LIMITS.entryBytes + 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(200_000);
    expect(() => readXlsx(bomb)).toThrow(/te veel gegevens/);
  });
  it("refuses a DOCTYPE or ENTITY declaration (entity-expansion attacks)", () => {
    const evil = minimal('<worksheet><sheetData/></worksheet>', {
      "xl/sharedStrings.xml": '<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><sst><si><t>&b;</t></si></sst>',
    });
    expect(() => readXlsx(evil)).toThrow(/onveilige/);
  });
  it("does not evaluate formulas: only the stored value is read", () => {
    const sheet = readXlsx(minimal('<worksheet><sheetData><row r="1"><c r="A1" t="str"><f>HYPERLINK("http://evil","x")</f><v>cached</v></c><c r="B1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>'));
    expect(sheet.rows[0]).toEqual(["cached", "2"]);
  });
  it("reads numbers plainly (no 1E+15 or .0), booleans, shared and rich-text strings, and skips error cells", () => {
    const sheet = readXlsx(
      minimal(
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>12</v></c><c r="D1"><v>12.50</v></c><c r="E1"><v>0.1</v></c><c r="F1" t="b"><v>1</v></c><c r="G1" t="e"><v>#DIV/0!</v></c><c r="H1"><v>1.2345678901234567</v></c></row></sheetData></worksheet>',
        { "xl/sharedStrings.xml": '<sst><si><t>plain &amp; simple</t></si><si><r><t>rich </t></r><r><rPr><b/></rPr><t>text</t></r><rPh sb="0" eb="1"><t>PHONETIC</t></rPh></si></sst>' },
      ),
    );
    expect(sheet.rows[0]).toEqual(["plain & simple", "rich text", "12", "12.5", "0.1", "true", null, "1.23456789012346"]);
  });
  it("refuses too many columns and too many rows", () => {
    const wide = `<worksheet><sheetData><row r="1"><c r="${columnName(XLSX_LIMITS.columns)}1"><v>1</v></c></row></sheetData></worksheet>`;
    expect(() => readXlsx(minimal(wide))).toThrow(/kolommen/);
    const tall = `<worksheet><sheetData><row r="${XLSX_LIMITS.rows + 1}"><c r="A${XLSX_LIMITS.rows + 1}"><v>1</v></c></row></sheetData></worksheet>`;
    expect(() => readXlsx(minimal(tall))).toThrow(/rijen/);
  });
  it("refuses an enormous cell", () => {
    const cell = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${"x".repeat(XLSX_LIMITS.cellChars + 1)}</t></is></c></row></sheetData></worksheet>`;
    expect(() => readXlsx(minimal(cell))).toThrow(/tekens/);
  });
  it("prefers the sheet called Data, else the first", () => {
    const two = book({
      "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Eerste" sheetId="1" r:id="rId1"/><sheet name="data" sheetId="2" r:id="rId2"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>one</t></is></c></row></sheetData></worksheet>',
      "xl/worksheets/sheet2.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>two</t></is></c></row></sheetData></worksheet>',
    });
    expect(readXlsx(two).rows[0]).toEqual(["two"]);
    expect(readXlsx(two, "Bestaat niet").rows[0]).toEqual(["one"]);
  });
});

/* ---- an independent check: openpyxl (a widely used Excel library) must read what we write, and we must read what it writes ---- */
const hasOpenpyxl = (() => {
  try {
    execFileSync("python3", ["-c", "import openpyxl"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasOpenpyxl)("compatibility with openpyxl", () => {
  it("openpyxl reads our file, including header styles, freeze panes, filter and drop-downs", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-xlsx-"));
    try {
      writeFileSync(path.join(dir, "ours.xlsx"), sample());
      const out = execFileSync(
        "python3",
        [
          "-I",
          "-c",
          `
import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
ws = wb["Data"]
print(json.dumps({
  "sheets": wb.sheetnames,
  "rows": [[c.value for c in row] for row in ws.iter_rows()],
  "freeze": ws.freeze_panes,
  "filter": ws.auto_filter.ref,
  "validations": [(str(v.sqref), v.formula1) for v in ws.data_validations.dataValidation],
  "headerBold": ws["A1"].font.b,
  "readonlyFill": ws["A2"].fill.fgColor.rgb,
  "editableFill": ws["B1"].fill.fgColor.rgb,
}))`,
          path.join(dir, "ours.xlsx"),
        ],
        { encoding: "utf8" },
      );
      const r = JSON.parse(out);
      expect(r.sheets).toEqual(["Data", "Uitleg"]);
      expect(r.rows[0]).toEqual(["id", "title", "price_cents", "active", "status"]);
      expect(r.rows[1]).toEqual(["a1", "Karting & Racing <Gent>", 1250, true, "verified"]);
      expect(r.rows[3][1]).toBe("=1+1"); // a string, not a formula
      expect(r.rows[4][1]).toBe("Café “crème” – naïve 日本語 🎳");
      expect(r.freeze).toBe("A2");
      expect(r.filter).toBe("A1:E7");
      expect(r.validations[0][1]).toBe('"verified,needs_review,outdated"');
      expect(r.headerBold).toBe(true);
      expect(r.readonlyFill).toBe("00E5E7EB".replace(/^00/, "FF"));
      expect(r.editableFill).toBe("FFDCEBFF");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("we read a file made by openpyxl (shared strings, numbers, booleans, dates, empty cells, a formula)", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vibin-xlsx-"));
    try {
      const file = path.join(dir, "theirs.xlsx");
      execFileSync(
        "python3",
        [
          "-I",
          "-c",
          `
import sys, openpyxl, datetime
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Data"
ws.append(["id", "title", "n", "ok", "when", "empty", "f"])
ws.append(["x1", "Eén & twee <3>", 42, True, datetime.datetime(2026, 12, 25, 18, 30), None, "=SUM(C2:C2)"])
ws.append(["x2", "tab\\there", 3.25, False, None, None, None])
ws.append(["x3", "  lead and trail  ", 1e-7, None, None, None, None])
ws["B5"] = "after a gap"
wb.save(sys.argv[1])`,
          file,
        ],
        { stdio: "ignore" },
      );
      const sheet = readXlsx(new Uint8Array(readFileSync(file)));
      expect(sheet.rows[0]).toEqual(["id", "title", "n", "ok", "when", "empty", "f"]);
      expect(sheet.rows[1]![0]).toBe("x1");
      expect(sheet.rows[1]![1]).toBe("Eén & twee <3>");
      expect(sheet.rows[1]![2]).toBe("42");
      expect(sheet.rows[1]![3]).toBe("true");
      expect(sheet.rows[1]![5]).toBeNull();
      expect(sheet.rows[2]).toEqual(["x2", "tab\there", "3.25", "false"]);
      expect(sheet.rows[3]![1]).toBe("  lead and trail  ");
      expect(sheet.rows[4]).toEqual([null, "after a gap"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function readZip(bytes: Uint8Array): Record<string, string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { unzipSync, strFromU8 } = require("fflate") as typeof import("fflate");
  return Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
}
