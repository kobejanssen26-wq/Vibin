import { describe, expect, it } from "vitest";
import { COPY, copyFor, DEFAULT_LANG, fill, INTEREST_KEYS, LANGS, MAIL, normLang, PAGES } from "./landing-i18n";

const flat = (o: Record<string, unknown>, prefix = ""): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[`${prefix}${k}`, v] as [string, string]] : flat(v as Record<string, unknown>, `${prefix}${k}.`)));

describe("the languages", () => {
  it("are English, Dutch, French and German, with English as the default", () => {
    expect([...LANGS]).toEqual(["en", "nl", "fr", "de"]);
    expect(DEFAULT_LANG).toBe("en");
  });
  it("read any spelling of a language and fall back to English for the rest", () => {
    expect(normLang("nl")).toBe("nl");
    expect(normLang(" NL-BE ")).toBe("nl");
    expect(normLang("fr_FR")).toBe("fr");
    for (const odd of [undefined, null, 5, "", "xx", "english?", {}]) expect(normLang(odd)).toBe("en");
  });
  for (const table of [{ name: "the page", t: COPY }, { name: "the mail", t: MAIL }, { name: "the small pages", t: PAGES }] as const) {
    it(`have every text of ${table.name} in every language (none empty, none missing)`, () => {
      const en = flat(table.t.en as unknown as Record<string, unknown>);
      for (const l of LANGS) {
        const got = new Map(flat(table.t[l] as unknown as Record<string, unknown>));
        expect([...got.keys()].sort(), l).toEqual(en.map(([k]) => k).sort());
        for (const [k, v] of got) expect(v.trim().length, `${l}.${k}`).toBeGreaterThan(0);
      }
    });
    it(`keep the {holes} of ${table.name} in every language`, () => {
      const en = flat(table.t.en as unknown as Record<string, unknown>);
      for (const l of LANGS) {
        const got = new Map(flat(table.t[l] as unknown as Record<string, unknown>));
        for (const [k, v] of en) {
          const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
          expect(holes(got.get(k)!), `${l}.${k}`).toBe(holes(v));
        }
      }
    });
  }
  it("tick the same nine interests in every language", () => {
    for (const l of LANGS) expect(Object.keys(COPY[l].interests).sort()).toEqual([...INTEREST_KEYS].sort());
  });
  it("have no dashes as punctuation and no emoji in what visitors read", () => {
    for (const l of LANGS) {
      for (const [k, v] of flat(COPY[l] as unknown as Record<string, unknown>)) {
        expect(v, `${l}.${k}`).not.toMatch(/[\u2013\u2014]/);
        expect(v, `${l}.${k}`).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
      }
    }
  });
  it("fills the holes", () => {
    expect(fill("{n} people", { n: 5 })).toBe("5 people");
    expect(fill("{x} stays", { n: 5 })).toBe("{x} stays");
    expect(copyFor("nl").h1).toContain("nog in de maak");
  });
});
