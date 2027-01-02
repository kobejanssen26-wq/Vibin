import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TERMS_VERSION } from "./constants";

/**
 * The version label stored when somebody agrees to the terms (TERMS_VERSION) must be the date the legal pages say they were last updated, in every language.
 * Change the four dates and the label together.
 */
const MONTHS: Record<string, string[]> = {
  en: ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"],
  nl: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  de: ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"],
};

const isoOf = (lang: string, text: string): string => {
  const m = /(\d{1,2})(?:er|\.)?\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})/.exec(text);
  if (!m) throw new Error(`no date in "${text}"`);
  const month = MONTHS[lang]!.indexOf(m[2]!.toLowerCase()) + 1;
  if (month === 0) throw new Error(`unknown month "${m[2]}" in ${lang}`);
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
};

describe("terms version", () => {
  it("looks like a date", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it.each(["en", "nl", "fr", "de"])("matches the date on the %s legal page", (lang) => {
    const file = path.resolve(__dirname, `../client/pages/legal/${lang}.tsx`);
    const source = fs.readFileSync(file, "utf8");
    const line = /const UPDATED = "([^"]+)"/.exec(source)?.[1];
    expect(line, `${lang}.tsx has no UPDATED date`).toBeTruthy();
    expect(isoOf(lang, line!)).toBe(TERMS_VERSION);
  });
});
