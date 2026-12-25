/**
 * Contract -> PDF (pdf-lib, no browser needed, runs in the Worker). A4, Helvetica, headings, paragraphs with **bold** runs, bullets,
 * a signature block and an annex table. Every page gets a footer with the page number; a draft gets a diagonal "CONCEPT"
 * watermark. Standard PDF fonts only cover Western European text (WinAnsi): anything outside it is replaced by "?" instead of
 * making the whole PDF fail.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Block } from "./contract-templates";

const A4 = { w: 595.28, h: 841.89 };
const M = { left: 62, right: 62, top: 66, bottom: 64 };
const BODY = 10.5;
const LEAD = 1.38;
const INK = rgb(0.1, 0.12, 0.16);
const GREY = rgb(0.42, 0.45, 0.5);

export interface PdfOptions {
  title: string;
  blocks: Block[];
  /** Diagonal "CONCEPT" on every page. */
  draft: boolean;
  /** Small text in every footer, e.g. "Niet juridisch gecontroleerd · versie 2". */
  footer: string;
  author?: string;
  created?: Date;
}

interface Run {
  text: string;
  bold: boolean;
}
/** "**bold** and plain" -> runs */
export function runsOf(text: string): Run[] {
  const out: Run[] = [];
  text.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) out.push({ text: part.slice(2, -2), bold: true });
    else out.push({ text: part, bold: false });
  });
  return out;
}

export async function renderPdf(opts: PdfOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.title);
  pdf.setAuthor(opts.author ?? "VIBIN");
  pdf.setCreator("VIBIN contractgenerator");
  pdf.setProducer("VIBIN");
  pdf.setCreationDate(opts.created ?? new Date());
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());

  /** Replace what the font cannot draw (emoji, CJK, …) and control characters; keep real line breaks out of runs. */
  const safe = (s: string) =>
    [...s.normalize("NFC").replace(/[\u00A0\u202F]/g, " ").replace(/[\u2010\u2011\u2012]/g, "-").replace(/\s+/g, " ")]
      .map((ch) => (supported.has(ch.codePointAt(0)!) ? ch : "?"))
      .join("");

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage([A4.w, A4.h]);
    pages.push(page);
    y = A4.h - M.top;
  };
  const room = (needed: number) => {
    if (y - needed < M.bottom) newPage();
  };
  newPage();
  const width = A4.w - M.left - M.right;

  /** Lay out runs into wrapped lines; each line is a list of positioned words. */
  const wrap = (runs: Run[], size: number, maxWidth: number, startX = 0) => {
    type Word = { text: string; font: PDFFont; w: number };
    const words: Word[] = [];
    for (const r of runs) {
      const font = r.bold ? bold : regular;
      for (const piece of safe(r.text).split(/(\s+)/)) {
        if (piece === "") continue;
        // a "word" wider than the line (a long web address, a string without spaces) is cut into pieces that fit
        let rest = piece;
        while (rest.length > 1 && font.widthOfTextAtSize(rest, size) > maxWidth) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
          words.push({ text: rest.slice(0, cut), font, w: font.widthOfTextAtSize(rest.slice(0, cut), size) });
          rest = rest.slice(cut);
        }
        words.push({ text: rest, font, w: font.widthOfTextAtSize(rest, size) });
      }
    }
    const lines: Word[][] = [[]];
    let x = startX;
    for (const w of words) {
      const isSpace = /^\s+$/.test(w.text);
      const line = lines[lines.length - 1]!;
      if (!isSpace && x + w.w > maxWidth && line.length > 0) {
        while (line.length && /^\s+$/.test(line[line.length - 1]!.text)) line.pop(); // no trailing space
        lines.push([w]);
        x = w.w;
      } else if (isSpace && line.length === 0) {
        continue; // no leading space on a new line
      } else {
        line.push(w);
        x += w.w;
      }
    }
    return lines;
  };

  const drawLines = (lines: ReturnType<typeof wrap>, size: number, x0: number, color = INK) => {
    for (const line of lines) {
      room(size * LEAD);
      let x = x0;
      for (const w of line) {
        page.drawText(w.text, { x, y: y - size, size, font: w.font, color });
        x += w.w;
      }
      y -= size * LEAD;
    }
  };

  const paragraph = (text: string, opts2: { size?: number; indent?: number; bullet?: boolean; after?: number; color?: typeof INK } = {}) => {
    const size = opts2.size ?? BODY;
    const indent = opts2.indent ?? 0;
    const lines = wrap(runsOf(text), size, width - indent - (opts2.bullet ? 14 : 0));
    room(size * LEAD * Math.min(lines.length, 2));
    if (opts2.bullet) page.drawText("•", { x: M.left + indent + 2, y: y - size, size, font: regular, color: INK });
    drawLines(lines, size, M.left + indent + (opts2.bullet ? 14 : 0), opts2.color);
    y -= opts2.after ?? 5;
  };

  for (const b of opts.blocks) {
    switch (b.type) {
      case "title": {
        const lines = wrap([{ text: b.text, bold: true }], 16, width);
        drawLines(lines, 16, M.left);
        y -= 10;
        break;
      }
      case "note":
        paragraph(b.text, { size: 9, color: GREY });
        break;
      case "h2":
        room(BODY * LEAD * 4); // keep a heading together with the lines after it
        y -= 6;
        drawLines(wrap([{ text: b.text, bold: true }], 12, width), 12, M.left);
        y -= 2;
        break;
      case "p":
        paragraph(b.text);
        break;
      case "li":
        paragraph(b.text, { bullet: true, indent: 6, after: 3 });
        break;
      case "table": {
        const cols = [0.28, 0.3, 0.24, 0.18].map((f) => f * width);
        const size = 9;
        const cell = (rowText: string[], head: boolean) => {
          const wrapped = rowText.map((t, i) => wrap([{ text: t, bold: head }], size, cols[i]! - 8));
          const rows = Math.max(...wrapped.map((l) => l.length), 1);
          room(rows * size * LEAD + 8);
          let x = M.left;
          wrapped.forEach((lines, i) => {
            let yy = y;
            for (const line of lines) {
              let xx = x + 4;
              for (const w of line) {
                page.drawText(w.text, { x: xx, y: yy - size, size, font: w.font, color: INK });
                xx += w.w;
              }
              yy -= size * LEAD;
            }
            x += cols[i]!;
          });
          y -= rows * size * LEAD + 4;
          page.drawLine({ start: { x: M.left, y }, end: { x: M.left + width, y }, thickness: head ? 0.8 : 0.3, color: GREY });
          y -= 4;
        };
        cell(b.header, true);
        for (const r of b.rows) cell(r, false);
        y -= 6;
        break;
      }
      case "signature": {
        room(120);
        y -= 18;
        const colW = width / 2 - 12;
        const draw = (side: { title: string; lines: string[] }, x: number) => {
          let yy = y;
          page.drawText(safe(side.title), { x, y: yy - BODY, size: BODY, font: bold, color: INK });
          yy -= BODY * LEAD + 8;
          for (const line of side.lines) {
            page.drawText(safe(line), { x, y: yy - 9.5, size: 9.5, font: regular, color: INK });
            const labelW = regular.widthOfTextAtSize(safe(line), 9.5);
            const isSignature = /^Handtekening/.test(line);
            page.drawLine({ start: { x: x + Math.min(labelW + 4, colW - 40), y: yy - (isSignature ? 30 : 11) }, end: { x: x + colW, y: yy - (isSignature ? 30 : 11) }, thickness: 0.4, color: GREY });
            yy -= isSignature ? 38 : 20;
          }
        };
        draw(b.left, M.left);
        draw(b.right, M.left + width / 2 + 12);
        y -= 130;
        break;
      }
    }
  }

  const total = pages.length;
  pages.forEach((pg, i) => {
    if (opts.draft) {
      const text = "CONCEPT";
      const size = 96;
      const w = bold.widthOfTextAtSize(text, size);
      pg.drawText(text, { x: A4.w / 2 - (w / 2) * Math.cos(Math.PI / 4) + 30, y: A4.h / 2 - (w / 2) * Math.sin(Math.PI / 4) - 20, size, font: bold, color: rgb(0.85, 0.87, 0.9), rotate: degrees(45), opacity: 0.5 });
    }
    const footer = safe(`${opts.footer}`);
    const right = `Pagina ${i + 1} van ${total}`;
    pg.drawLine({ start: { x: M.left, y: M.bottom - 14 }, end: { x: A4.w - M.right, y: M.bottom - 14 }, thickness: 0.4, color: GREY });
    pg.drawText(footer, { x: M.left, y: M.bottom - 28, size: 8, font: regular, color: GREY });
    pg.drawText(right, { x: A4.w - M.right - regular.widthOfTextAtSize(right, 8), y: M.bottom - 28, size: 8, font: regular, color: GREY });
  });
  return pdf.save();
}
