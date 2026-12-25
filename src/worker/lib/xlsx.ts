/**
 * A small, strict Excel (.xlsx) writer and reader for Databasebeheer — just what a table export / import needs, nothing more.
 *
 * Why not a spreadsheet library: the well-known ones are large, run formulas or macros-adjacent features we do not need, and the
 * Cloudflare Worker has no DOM. An .xlsx is a zip of XML files; with `fflate` for the zip and a few hundred lines for the XML this
 * stays small, has no code that evaluates anything, and is easy to bound.
 *
 * Safety of the READER (the file comes from a person's computer, so it is untrusted input):
 *  - compressed size, number of entries and the decompressed size of every entry are capped while streaming (a "zip bomb" that lies
 *    about its size is stopped as soon as it has produced too much);
 *  - XML is never handed to a parser that expands entities: files that declare a DOCTYPE / ENTITY are refused, and only the five
 *    predefined entities and numeric character references are decoded, in one pass;
 *  - formulas are never evaluated — only the value Excel stored next to a formula is read, as text;
 *  - row, column and cell-length limits are enforced while reading.
 * The WRITER stores every text as an explicit string cell (never a formula), so a value such as `=1+1` or `@SUM(...)` in the
 * database shows up as text in Excel, not as something that runs.
 */
import { Unzip, UnzipInflate, strToU8, zipSync } from "fflate";

export type Cell = string | number | boolean | null;

export interface SheetColumn {
  header: string;
  /** Column width in characters. */
  width?: number;
  /** Grey header and grey cells: not meant to be changed. */
  readOnly?: boolean;
  /** A drop-down list for the cells of this column (only used when it fits Excel's 255-character limit). */
  choices?: string[];
}

export interface WorkbookSpec {
  data: { name: string; columns: SheetColumn[]; rows: Cell[][] };
  /** An optional second sheet of plain text rows (instructions, column explanations). */
  notes?: { name: string; rows: string[][]; widths?: number[] };
}

/* ------------------------------------------------------------------------------------------ *
 * Writing
 * ------------------------------------------------------------------------------------------ */

// Characters XML 1.0 cannot carry (control characters, the two non-characters) and lone surrogates: Excel refuses the whole file for them.
// eslint-disable-next-line no-control-regex
const XML_BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
export const xmlText = (s: string): string => s.replace(XML_BAD, "").replace(/[&<>"']/g, (c) => ESC[c]!);

/** 0 -> A, 25 -> Z, 26 -> AA … */
export function columnName(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// style ids in styles.xml below
const S_HEADER_EDIT = 1;
const S_HEADER_READONLY = 2;
const S_CELL_READONLY = 3;

const STYLES = `${HEAD}<styleSheet ${NS}>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEBFF"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE5E7EB"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function cellXml(ref: string, v: Cell, style: number): string {
  const s = style ? ` s="${style}"` : "";
  if (v === null || v === undefined || v === "") return style ? `<c r="${ref}"${s}/>` : "";
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : "";
  if (typeof v === "boolean") return `<c r="${ref}"${s} t="b"><v>${v ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
}

function sheetXml(columns: SheetColumn[], rows: Cell[][]): string {
  const last = columnName(Math.max(0, columns.length - 1));
  const lastRow = rows.length + 1;
  const parts: string[] = [HEAD, `<worksheet ${NS}>`];
  parts.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>');
  parts.push('<sheetFormatPr defaultRowHeight="15"/>');
  parts.push("<cols>" + columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`).join("") + "</cols>");
  parts.push("<sheetData>");
  parts.push(`<row r="1">${columns.map((c, i) => cellXml(`${columnName(i)}1`, c.header, c.readOnly ? S_HEADER_READONLY : S_HEADER_EDIT)).join("")}</row>`);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    let cells = "";
    for (let c = 0; c < columns.length; c++) cells += cellXml(`${columnName(c)}${r + 2}`, row[c] ?? null, columns[c]!.readOnly ? S_CELL_READONLY : 0);
    parts.push(`<row r="${r + 2}">${cells}</row>`);
  }
  parts.push("</sheetData>");
  parts.push(`<autoFilter ref="A1:${last}${lastRow}"/>`);
  const lists = columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.choices && c.choices.length > 0 && c.choices.join(",").length <= 250 && !c.choices.some((x) => /[",]/.test(x)));
  if (lists.length) {
    parts.push(`<dataValidations count="${lists.length}">`);
    for (const { c, i } of lists) {
      const col = columnName(i);
      parts.push(`<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Waarde niet toegestaan" error="Kies een waarde uit de lijst." sqref="${col}2:${col}${Math.max(lastRow, 5000)}"><formula1>"${xmlText(c.choices!.join(","))}"</formula1></dataValidation>`);
    }
    parts.push("</dataValidations>");
  }
  parts.push("</worksheet>");
  return parts.join("");
}

function notesXml(rows: string[][], widths: number[] = []): string {
  const maxCols = Math.max(1, ...rows.map((r) => r.length));
  const cols = Array.from({ length: maxCols }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i] ?? 40}" customWidth="1"/>`).join("");
  const body = rows
    .map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cellXml(`${columnName(c)}${r + 1}`, v, r === 0 ? S_HEADER_EDIT : 0)).join("")}</row>`)
    .join("");
  return `${HEAD}<worksheet ${NS}><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

/** Sheet names: 31 characters at most, none of  \ / ? * [ ] : */
const sheetName = (n: string) => n.replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Data";

export function buildXlsx(spec: WorkbookSpec): Uint8Array {
  const sheets = [{ name: sheetName(spec.data.name), xml: sheetXml(spec.data.columns, spec.data.rows) }];
  if (spec.notes) sheets.push({ name: sheetName(spec.notes.name), xml: notesXml(spec.notes.rows, spec.notes.widths) });
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    ),
    "_rels/.rels": strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(
      `${HEAD}<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
        .map((s, i) => `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(STYLES),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(s.xml)));
  return zipSync(files, { level: 6 });
}

/* ------------------------------------------------------------------------------------------ *
 * Reading
 * ------------------------------------------------------------------------------------------ */

export class XlsxError extends Error {}

export const XLSX_LIMITS = {
  /** the compressed file */
  fileBytes: 5 * 1024 * 1024,
  entries: 300,
  // what may come OUT of the zip (a whole 10,000-row table is about 10 MB of XML). Kept modest because the worker has 128 MB of memory in total.
  entryBytes: 20 * 1024 * 1024,
  totalBytes: 32 * 1024 * 1024,
  rows: 10001, // header + 10,000 data rows (a whole table of ~6,000 activities must fit)
  columns: 80,
  cellChars: 5000,
};

const UNZIP_SLICE = 2 * 1024;
const NEEDED = (name: string) => name === "xl/workbook.xml" || name === "xl/_rels/workbook.xml.rels" || name === "xl/sharedStrings.xml" || /^xl\/worksheets\/[^/]+\.xml$/.test(name);

/** Unzip only the parts we read, counting what comes out so a file that lies about its size is stopped. */
function unzipNeeded(data: Uint8Array): Record<string, string> {
  if (data.length > XLSX_LIMITS.fileBytes) throw new XlsxError("Het bestand is te groot (maximaal 5 MB).");
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) throw new XlsxError("Dit is geen Excel-bestand (.xlsx). Sla het in Excel op als 'Excel-werkmap (.xlsx)'.");
  const out: Record<string, string> = {};
  const decoder = new TextDecoder("utf-8");
  let entries = 0;
  let total = 0;
  let failure: XlsxError | null = null;
  const unzip = new Unzip((file) => {
    entries++;
    if (entries > XLSX_LIMITS.entries) {
      failure = new XlsxError("Dit Excel-bestand bevat te veel onderdelen.");
      return;
    }
    if (/(^|\/)\.\.(\/|$)|^\//.test(file.name)) {
      failure = new XlsxError("Dit Excel-bestand is niet in orde (ongeldige onderdeelnaam).");
      return;
    }
    if (!NEEDED(file.name)) return;
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (err) {
        failure = new XlsxError("Dit Excel-bestand is beschadigd.");
        return;
      }
      size += chunk.length;
      total += chunk.length;
      if (size > XLSX_LIMITS.entryBytes || total > XLSX_LIMITS.totalBytes) {
        failure = new XlsxError("Dit Excel-bestand pakt uit tot veel te veel gegevens en wordt daarom geweigerd.");
        file.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) {
        const all = new Uint8Array(size);
        let at = 0;
        for (const c of chunks) {
          all.set(c, at);
          at += c.length;
        }
        out[file.name] = decoder.decode(all);
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    // In small slices: one `push` of the whole file would unpack everything in one go (a 300 KB file can hold 300 MB of zeros) before our
    // counter ever sees a byte. A 2 KB slice can unpack to at most ~2 MB (deflate best ratio is about 1000:1), and we stop at the first slice that is too much.
    for (let at = 0; at < data.length && !failure; at += UNZIP_SLICE) {
      const end = Math.min(data.length, at + UNZIP_SLICE);
      unzip.push(data.subarray(at, end), end === data.length);
    }
  } catch {
    throw failure ?? new XlsxError("Dit Excel-bestand is beschadigd of geen echt .xlsx-bestand.");
  }
  if (failure) throw failure;
  return out;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** The five predefined entities and numeric references, decoded in ONE pass (so "&amp;lt;" becomes "&lt;", never "<"). */
export const decodeXml = (s: string): string =>
  s.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]+));/g, (m, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (name) return ENT[name] ?? m;
    const cp = hex ? parseInt(hex, 16) : parseInt(dec!, 10);
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
  });

/** All text of the `<t>` elements inside `xml` (rich text is several runs; phonetic hints `<rPh>` are not part of the text). */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of clean.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += decodeXml(m[1] ?? "");
  return out;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(textOf(m[1] ?? ""));
  return out;
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decodeXml(m[1] ?? m[2] ?? "") : null;
};

/** "AB12" -> column index 27 */
export function columnIndex(ref: string): number {
  const m = /^([A-Za-z]{1,3})\d+$/.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]!.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export interface ReadSheet {
  name: string;
  /** Rows as text (null = empty cell), row 0 = header row. Trailing empty rows are dropped. */
  rows: (string | null)[][];
}

/** A number as Excel would show it plainly: whole numbers without ".0", no exponent for the usual sizes. */
const numText = (v: string): string => {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return String(Number(n.toPrecision(15)));
};

function parseSheet(xml: string, strings: string[]): (string | null)[][] {
  const rows: (string | null)[][] = [];
  let maxRow = 0;
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1] ?? "";
    const ref = attr(attrs, "r");
    if (!ref) continue;
    const col = columnIndex(ref);
    const rowNo = parseInt(ref.replace(/^[A-Za-z]+/, ""), 10);
    if (col < 0 || !Number.isFinite(rowNo) || rowNo < 1) continue;
    if (col >= XLSX_LIMITS.columns) throw new XlsxError(`Er staan meer dan ${XLSX_LIMITS.columns} kolommen in dit bestand.`);
    if (rowNo > XLSX_LIMITS.rows) {
      if ((m[2] ?? "").trim()) throw new XlsxError(`Er staan meer dan ${XLSX_LIMITS.rows - 1} rijen in dit bestand. Splits het in kleinere bestanden.`);
      continue;
    }
    const inner = m[2] ?? "";
    const type = attr(attrs, "t") ?? "n";
    let value: string | null = null;
    if (type === "inlineStr") value = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
    else {
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      if (raw !== undefined) {
        const v = decodeXml(raw);
        if (type === "s") value = strings[parseInt(v, 10)] ?? null;
        else if (type === "b") value = v.trim() === "1" ? "true" : "false";
        else if (type === "e") value = null; // an error cell (#DIV/0! …): nothing usable
        else if (type === "str" || type === "d") value = v;
        else value = numText(v.trim());
      }
    }
    if (value !== null && value.length > XLSX_LIMITS.cellChars) throw new XlsxError(`Een cel (${ref}) bevat meer dan ${XLSX_LIMITS.cellChars} tekens.`);
    if (value === null || value === "") continue;
    const r = (rows[rowNo - 1] ??= []);
    r[col] = value;
    maxRow = Math.max(maxRow, rowNo);
  }
  const out: (string | null)[][] = [];
  for (let i = 0; i < maxRow; i++) {
    const row = rows[i] ?? [];
    out.push(Array.from({ length: row.length }, (_, c) => row[c] ?? null)); // fill the holes: an empty cell is null
  }
  return out;
}

/** Read one sheet of an .xlsx: the one called `prefer` if there is one, otherwise the first. */
export function readXlsx(data: Uint8Array, prefer = "Data"): ReadSheet {
  const parts = unzipNeeded(data);
  const workbook = parts["xl/workbook.xml"];
  if (!workbook) throw new XlsxError("Dit is geen Excel-werkmap (.xlsx): de inhoudsopgave ontbreekt.");
  for (const xml of Object.values(parts)) if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new XlsxError("Dit Excel-bestand bevat onveilige onderdelen en wordt geweigerd.");

  const rels = new Map<string, string>();
  for (const m of (parts["xl/_rels/workbook.xml.rels"] ?? "").matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(m[1] ?? "", "Id");
    const target = attr(m[1] ?? "", "Target");
    if (id && target) rels.set(id, target);
  }
  const sheets: { name: string; path: string }[] = [];
  for (const m of workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1] ?? "", "name");
    const rid = attr(m[1] ?? "", "r:id") ?? attr(m[1] ?? "", "id");
    const target = rid ? rels.get(rid) : undefined;
    if (!name || !target) continue;
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    sheets.push({ name, path });
  }
  if (sheets.length === 0) throw new XlsxError("Er zit geen werkblad in dit Excel-bestand.");
  const chosen = sheets.find((s) => s.name.toLowerCase() === prefer.toLowerCase()) ?? sheets[0]!;
  const xml = parts[chosen.path];
  if (xml === undefined) throw new XlsxError("Het werkblad kon niet gelezen worden.");
  return { name: chosen.name, rows: parseSheet(xml, sharedStrings(parts["xl/sharedStrings.xml"])) };
}
