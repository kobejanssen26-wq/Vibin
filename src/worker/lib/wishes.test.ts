import { describe, expect, it } from "vitest";
import { insideAll, limitsOf } from "../engine/deck";
import { distancesTo, wishOf, type Wish } from "./wishes";

const GENT = { lat: 51_054300, lng: 3_717400 };
const ANTWERPEN = { lat: 51_219400, lng: 4_402500 };
const SINT_NIKLAAS = { lat: 51_165500, lng: 4_143700 };
const defaults = { ...GENT, locationLabel: "Gent", radiusKm: 50, budgetBand: "any" as const };
const nothing = { wishLat: null, wishLng: null, wishPlace: null, wishRadiusKm: null, wishBudget: null };
const wish = (userId: string, name: string, over: Partial<Wish> = {}): Wish => ({ userId, name, ...wishOf(defaults, nothing), ...over });

describe("what a member wants", () => {
  it("is the organiser's choice for everything not chosen", () => {
    expect(wishOf(defaults, nothing)).toMatchObject({ place: "Gent", radiusKm: 50, budgetBand: "any", own: false });
    expect(wishOf(defaults, { ...nothing, wishRadiusKm: 10 })).toMatchObject({ place: "Gent", lat: GENT.lat, radiusKm: 10, own: true });
    expect(wishOf(defaults, { ...nothing, wishLat: ANTWERPEN.lat, wishLng: ANTWERPEN.lng, wishPlace: "Antwerpen" })).toMatchObject({ place: "Antwerpen", radiusKm: 50, own: true });
    // a place without coordinates is no place
    expect(wishOf(defaults, { ...nothing, wishPlace: "ergens" })).toMatchObject({ place: "Gent", own: false });
  });
});

describe("the group's limits", () => {
  const settings = { ...defaults, ownWishes: 0 };

  it("are the organiser's when the organiser chooses for everyone", () => {
    const l = limitsOf(settings, [wish("b", "B", { ...ANTWERPEN, radiusKm: 1, budgetBand: "free" })]);
    expect(l.circles).toEqual([{ ...GENT, radiusKm: 50 }]);
    expect(l.bands).toContain("100_plus");
  });

  it("are everybody's together: every circle, and the lowest budget", () => {
    const l = limitsOf({ ...settings, ownWishes: 1 }, [
      wish("a", "A", { budgetBand: "25_50" }),
      wish("b", "B", { ...ANTWERPEN, radiusKm: 25, budgetBand: "10_25" }),
      wish("c", "C", { budgetBand: "any" }),
    ]);
    // A and C share one circle
    expect(l.circles).toEqual([{ ...GENT, radiusKm: 50 }, { ...ANTWERPEN, radiusKm: 25 }]);
    expect(l.bands).toEqual(["free", "0_10", "10_25"]);
    expect(insideAll(l.circles, SINT_NIKLAAS.lat, SINT_NIKLAAS.lng)).toBe(true);
    expect(insideAll(l.circles, GENT.lat, GENT.lng)).toBe(false);
    expect(insideAll(l.circles, ANTWERPEN.lat, ANTWERPEN.lng)).toBe(false);
    expect(insideAll(l.circles, null, null)).toBe(false);
  });

  it("have no circle when nobody names a place", () => {
    const l = limitsOf({ lat: null, lng: null, radiusKm: 25, budgetBand: "any", ownWishes: 1 }, [wish("a", "A", { lat: null, lng: null })]);
    expect(l.circles).toEqual([]);
    expect(insideAll(l.circles, null, null)).toBe(true);
  });
});

describe("how far it is per person", () => {
  it("lists the viewer first, then the others by name, and skips who has no place", () => {
    const wishes = [wish("z", "Zoë", ANTWERPEN), wish("me", "Mo", SINT_NIKLAAS), wish("a", "An"), wish("n", "Nils", { lat: null, lng: null })];
    const d = distancesTo(wishes, GENT, "me");
    expect(d.map((x) => [x.name, x.you])).toEqual([["Mo", true], ["An", false], ["Zoë", false]]);
    expect(d[1]!.km).toBe(0);
    expect(d[2]!.km).toBeGreaterThan(45);
    expect(distancesTo(wishes, { lat: null, lng: null }, "me")).toEqual([]);
  });
});
