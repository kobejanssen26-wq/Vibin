import { describe, expect, it } from "vitest";
import { companionCategories, pickSuggestions, suggestNearby } from "./dayout";

const c = (id: string, categoryId: string, km: number) => ({ id, categoryId, km });

describe("make a day of it", () => {
  it("offers something to eat first, never the plan's own kind", () => {
    expect(companionCategories("sport")[0]).toBe("food_drinks");
    expect(companionCategories("food_drinks")).not.toContain("food_drinks");
  });

  it("takes the nearest of each kind, at most three", () => {
    const picks = pickSuggestions(
      [c("far-food", "food_drinks", 3), c("near-food", "food_drinks", 1), c("film", "entertainment", 2), c("spa", "relaxation", 4), c("museum", "culture", 0.5), c("climb", "sport", 0.1)],
      "sport",
    );
    expect(picks.map((p) => p.id)).toEqual(["near-food", "film", "spa"]);
  });

  it("looks further only when there is too little nearby", () => {
    const near = [c("food", "food_drinks", 1), c("film", "entertainment", 2), c("far", "culture", 12)];
    expect(suggestNearby(near, "sport").map((p) => p.id)).toEqual(["food", "film"]);
    expect(suggestNearby([c("food", "food_drinks", 1), c("far", "culture", 12)], "sport").map((p) => p.id)).toEqual(["food", "far"]);
    expect(suggestNearby([c("away", "food_drinks", 30)], "sport")).toEqual([]);
  });
});
