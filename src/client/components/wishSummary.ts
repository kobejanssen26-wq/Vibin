import { labelFor, useLang } from "../lib/i18n";
import { BUDGET_BANDS } from "@shared/constants";
import type { BudgetBand } from "@shared/constants";

/** "Gent · Within 10 km · €10–25": one member's wishes in a line. */
export function useWishSummary() {
  const { t } = useLang();
  return (w: { locationLabel: string | null; radiusKm: number; budgetBand: BudgetBand }) =>
    [
      w.locationLabel || t("wishes.anywhere"),
      w.locationLabel ? t("config.within", { km: w.radiusKm }) : null,
      labelFor(t, "budget", w.budgetBand, BUDGET_BANDS.find((b) => b.id === w.budgetBand)?.label ?? w.budgetBand),
    ]
      .filter(Boolean)
      .join(" · ");
}
