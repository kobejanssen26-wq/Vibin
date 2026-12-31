import { describe, expect, it } from "vitest";
import { tr } from "./i18n";
import { SERVER_EN } from "./i18n-server-en";

/** The admin server writes its messages in Dutch; the English screen shows them through tr() + SERVER_EN. */
describe("the server's Dutch, shown in English", () => {
  it("translates a message word for word", () => {
    expect(tr("Die map bestaat niet (meer).")).toBe("That folder does not exist (any more).");
  });

  it("translates a message with a changing part and keeps that part", () => {
    expect(tr("Dit bestand is te groot (maximaal 25 MB).")).toBe("This file is too large (at most 25 MB).");
    expect(tr("Tabel klanten: 12 rijen klaargezet in plaats van 14. Er is niets veranderd.")).toBe("Table klanten: 12 rows prepared instead of 14. Nothing has changed.");
  });

  it("also translates the field name that starts a validation message", () => {
    expect(tr("Titel: mag niet leeg zijn.")).toBe("Title: must not be empty.");
    expect(tr("Prijs (in centen): minstens 0.")).toBe("Price (in cents): at least 0.");
  });

  it("leaves a text without a translation exactly as it is", () => {
    expect(tr("Iets wat nergens staat.")).toBe("Iets wat nergens staat.");
    expect(tr("")).toBe("");
  });

  it("never has a {placeholder} in the English that the Dutch does not have", () => {
    const bad = Object.entries(SERVER_EN).filter(([nl, en]) => {
      const have = new Set([...nl.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
      return [...en.matchAll(/\{(\w+)\}/g)].some((m) => !have.has(m[1]!));
    });
    expect(bad.map(([nl]) => nl)).toEqual([]);
  });

  it("keeps every {placeholder} of the Dutch in the English (a changing part must not get lost)", () => {
    const grammar = new Set(["en", "zijn", "is", "s"]); // the plural endings of the Dutch ("rij" / "rij" + "en"): English says "row(s)"
    const lost = Object.entries(SERVER_EN).filter(([nl, en]) => {
      const keep = new Set([...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
      return [...nl.matchAll(/\{(\w+)\}/g)].some((m) => !grammar.has(m[1]!) && !keep.has(m[1]!));
    });
    expect(lost.map(([nl]) => nl)).toEqual([]);
  });
});
