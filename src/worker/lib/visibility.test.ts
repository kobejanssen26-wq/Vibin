import { describe, expect, it } from "vitest";
import { ADULT_ONLY_WORDS, ALCOHOL_WORDS, alcoholWordsFor, isAdultOnly } from "./visibility";

describe("gambling and adult-only businesses are never shown to members", () => {
  it("recognises them by name", () => {
    for (const t of ["Circus Casino Holsbeek", "Golden Palace", "Ladbrokes", "Sexy World", "Sexshop Antwerpen", "Wedkantoor Gent", "Madison"]) expect(isAdultOnly(t)).toBe(true);
  });
  it("leaves ordinary outings alone", () => {
    for (const t of ["Bowling Leuven", "Escape Room Gent", "Sauna Ambiente", "Brouwerij De Koninck", "Sussex Trampoline"]) expect(isAdultOnly(t)).toBe(false);
  });
});

describe("the word lists are safe to write into SQL", () => {
  it("hold only letters and spaces", () => {
    for (const w of [...ADULT_ONLY_WORDS, ...ALCOHOL_WORDS[16], ...ALCOHOL_WORDS[18]]) expect(w).toMatch(/^[a-z ]+$/);
  });
});

describe("alcohol for a young group", () => {
  it("leaves out beer and wine under 16, and spirits under 18", () => {
    expect(alcoholWordsFor(12)).toEqual([...ALCOHOL_WORDS[16], ...ALCOHOL_WORDS[18]]);
    expect(alcoholWordsFor(16)).toEqual(ALCOHOL_WORDS[18]);
    expect(alcoholWordsFor(18)).toEqual([]);
  });
});
