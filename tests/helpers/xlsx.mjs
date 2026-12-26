/**
 * Look inside an .xlsx and change single cells of it, with nothing but a zip library (fflate) — so tests can play "someone edited the
 * exported Excel file" without a spreadsheet program. `readSheet(buf)` gives the cells of the first sheet; `editWorkbook(buf, edits)`
 * returns a new workbook where, per edit, the cell of the row with that id (column A) and that column header is replaced.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

// ---- helpers to look inside an .xlsx and to edit one cell, without any spreadsheet library ----
const unesc = (x) => x.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, g) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[g.toLowerCase()] ?? String.fromCodePoint(g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)));
const esc = (x) => x.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
const colIdx = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colRef = (i) => { let n = i, out = ""; do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0); return out; };
export const readSheet = (buf) => {
  const xml = strFromU8(unzipSync(new Uint8Array(buf))["xl/worksheets/sheet1.xml"]);
  const rows = [];
  for (const rm of xml.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const t = /<t[^>]*>([\s\S]*?)<\/t>/.exec(cm[3] ?? "")?.[1] ?? /<v>([\s\S]*?)<\/v>/.exec(cm[3] ?? "")?.[1];
      row[colIdx(cm[1])] = t === undefined ? null : unesc(t);
    }
    rows[Number(rm[1]) - 1] = row;
  }
  return rows;
};
/** Change cells of an exported workbook: edits = [{ id, col, value }] (the row is found by the id in column A). */
export const editWorkbook = (buf, edits) => {
  const files = unzipSync(new Uint8Array(buf));
  let xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
  const rows = readSheet(buf);
  for (const e of edits) {
    const r = rows.findIndex((row, i) => i > 0 && row?.[0] === e.id);
    const ci = rows[0].indexOf(e.col);
    if (r < 0 || ci < 0) throw new Error(`cannot find ${e.id} / ${e.col}`);
    const ref = `${colRef(ci)}${r + 1}`;
    const cell = new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`);
    if (!cell.test(xml)) {
      // an empty cell is not written at all: add it to its row
      xml = xml.replace(new RegExp(`(<row r="${r + 1}">[\\s\\S]*?)(</row>)`), `$1<c r="${ref}"/>$2`);
    }
    const neu = e.value === null ? `<c r="${ref}"/>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(String(e.value))}</t></is></c>`;
    xml = xml.replace(cell, neu);
  }
  files["xl/worksheets/sheet1.xml"] = strToU8(xml);
  return Buffer.from(zipSync(files));
};
