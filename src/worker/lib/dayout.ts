/**
 * "Make a day of it": once there is a plan, a few places near it that go well with it. Only a suggestion; members add or
 * remove them.
 */
import type { CategoryId } from "@shared/constants";

/** Something to eat first, then something different; never the same kind as the plan itself. */
const ORDER: CategoryId[] = ["food_drinks", "entertainment", "relaxation", "culture", "nature", "gaming", "creative", "sport"];
export const companionCategories = (main: string): CategoryId[] => ORDER.filter((c) => c !== main);

export const DAYOUT_MAX = 3;
/** near first; wider only when there is too little */
export const DAYOUT_RADII_KM = [5, 15] as const;

/** At most `max`: one per kind, in the order of the kinds, each the nearest of its kind. */
export function pickSuggestions<T extends { categoryId: string; km: number }>(candidates: T[], main: string, max = DAYOUT_MAX): T[] {
  const out: T[] = [];
  for (const kind of companionCategories(main)) {
    const nearest = candidates.filter((c) => c.categoryId === kind).sort((a, b) => a.km - b.km)[0];
    if (nearest) out.push(nearest);
    if (out.length === max) break;
  }
  return out;
}

/** The nearest radius that gives enough to choose from. */
export function suggestNearby<T extends { categoryId: string; km: number }>(candidates: T[], main: string): T[] {
  for (const radius of DAYOUT_RADII_KM) {
    const picks = pickSuggestions(candidates.filter((c) => c.km <= radius), main);
    if (picks.length >= 2 || radius === DAYOUT_RADII_KM[DAYOUT_RADII_KM.length - 1]) return picks;
  }
  return [];
}
