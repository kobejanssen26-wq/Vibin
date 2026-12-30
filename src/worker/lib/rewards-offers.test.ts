import { describe, expect, it } from "vitest";
import { restrictedOfferWord } from "../../shared/rewards";

describe("what a deal or reward may not promote", () => {
  it("refuses alcohol, tobacco and gambling, in Dutch, French and English", () => {
    for (const text of ["Gratis pintje bij bowlen", "Een glas wijn", "Une bière offerte", "Free shot for the group", "Gratis vape", "20 euro speeltegoed in het casino", "Gin tonic"]) {
      expect(restrictedOfferWord(text), text).not.toBeNull();
    }
  });

  it("leaves ordinary offers alone", () => {
    for (const text of ["Gratis nacho's vanaf 4 personen", "Gratis frisdrank", "Gratis drankje", "Knuffelbeer knutselen", "Ginger lemonade", "Begin met een gratis ronde", "Teambuilding op de shooting range"]) {
      expect(restrictedOfferWord(text), text).toBeNull();
    }
  });
});
