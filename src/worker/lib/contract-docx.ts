/**
 * Contract -> Word (.docx), built by hand on fflate: a .docx is a zip of a few XML files. A4, headings, paragraphs with **bold**
 * runs, real bullets, tables, a signature table and a footer with the page number. Text is always XML-escaped and stripped of
 * characters XML cannot carry, so a value from the database can never break or alter the document.
 */
import { strToU8, zipSync } from "fflate";
import type { Block } from "./contract-templates";
import { xmlText } from "./xlsx";

export interface DocxOptions {
  title: string;
  blocks: Block[];
  footer: string;
  /** Printed in red at the top of a draft. */
  draftNote?: string;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function runs(text: string, base = ""): string {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) => {
      const isBold = part.startsWith("**") && part.endsWith("**") && part.length > 4;
      const t = isBold ? part.slice(2, -2) : part;
      return `<w:r><w:rPr>${isBold ? "<w:b/>" : ""}${base}</w:rPr><w:t xml:space="preserve">${xmlText(t)}</w:t></w:r>`;
    })
    .join("");
}
const para = (inner: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`;

function cellXml(inner: string, widthTw: number, borders: boolean) {
  const b = borders ? "" : '<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>';
  return `<w:tc><w:tcPr><w:tcW w:w="${widthTw}" w:type="dxa"/>${b}</w:tcPr>${inner}</w:tc>`;
}

function body(blocks: Block[], draftNote?: string): string {
  const out: string[] = [];
  if (draftNote) out.push(para(runs(draftNote, '<w:color w:val="B91C1C"/><w:sz w:val="18"/>'), '<w:spacing w:after="120"/>'));
  for (const b of blocks) {
    switch (b.type) {
      case "title":
        out.push(para(runs(b.text), '<w:pStyle w:val="Title"/>'));
        break;
      case "note":
        out.push(para(runs(b.text, '<w:color w:val="6B7280"/><w:sz w:val="18"/>')));
        break;
      case "h2":
        out.push(para(runs(b.text), '<w:pStyle w:val="Heading2"/>'));
        break;
      case "p":
        out.push(para(runs(b.text), '<w:spacing w:after="100"/>'));
        break;
      case "li":
        out.push(para(runs(b.text), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'));
        break;
      case "table": {
        const widths = [2600, 2800, 2200, 1700];
        const row = (cells: string[], head: boolean) => `<w:tr>${cells.map((c, i) => cellXml(para(runs(c, head ? "<w:b/>" : "")), widths[i] ?? 2000, true)).join("")}</w:tr>`;
        out.push(`<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="9300" w:type="dxa"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${row(b.header, true)}${b.rows.map((r) => row(r, false)).join("")}</w:tbl>`);
        out.push(para("", ""));
        break;
      }
      case "signature": {
        const side = (s: { title: string; lines: string[] }) =>
          para(runs(`**${s.title}**`)) + s.lines.map((l) => para(runs(l), /^Handtekening/.test(l) ? '<w:spacing w:before="480" w:after="60"/>' : '<w:spacing w:before="120"/>')).join("");
        out.push(para("", '<w:spacing w:before="360"/>'));
        out.push(`<w:tbl><w:tblPr><w:tblW w:w="9300" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4650"/><w:gridCol w:w="4650"/></w:tblGrid><w:tr>${cellXml(side(b.left), 4650, false)}${cellXml(side(b.right), 4650, false)}</w:tr></w:tbl>`);
        break;
      }
    }
  }
  return out.join("");
}

const STYLES = `${HEAD}<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="nl-BE"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="540"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

const NUMBERING = `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="540" w:hanging="270"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

export function renderDocx(opts: DocxOptions): Uint8Array {
  const footer = `${HEAD}<w:ftr ${W}><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="9CA3AF"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="9300"/></w:tabs></w:pPr><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${xmlText(opts.footer)}</w:t></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:tab/><w:t xml:space="preserve">Pagina </w:t></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  const document = `${HEAD}<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body(opts.blocks, opts.draftNote)}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1200" w:left="1300" w:header="700" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const core = `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(opts.title)}</dc:title><dc:creator>VIBIN</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`;
  return zipSync(
    {
      "[Content_Types].xml": strToU8(
        `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
      ),
      "_rels/.rels": strToU8(
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
      ),
      "word/_rels/document.xml.rels": strToU8(
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`,
      ),
      "word/document.xml": strToU8(document),
      "word/styles.xml": strToU8(STYLES),
      "word/numbering.xml": strToU8(NUMBERING),
      "word/footer1.xml": strToU8(footer),
      "docProps/core.xml": strToU8(core),
    },
    { level: 6 },
  );
}
