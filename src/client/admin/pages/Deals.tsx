/** Admin → Bedrijven → Deals & punten: what companies agreed to give, the codes, the links they check them with and the figures. */
import { useSearchParams } from "react-router-dom";
import type { AdminDealsOverview } from "@shared/rewards";
import { cc } from "../api";
import { useResource } from "../lib";
import { ErrorNote, Loading, PageTitle } from "../ui";
import { CodesTab, DealsTab, PointsTab, RewardsTab, StatsTab, VenuesTab } from "../deals/tabs";

import { t } from "../i18n";
const TABS = [
  { id: "deals", label: "Deals" },
  { id: "beloningen", label: t("Rewards") },
  { id: "codes", label: "Codes" },
  { id: "links", label: t("Links for businesses") },
  { id: "punten", label: t("Points") },
  { id: "cijfers", label: t("Figures") },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function Deals() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("tab");
  const tab: TabId = TABS.find((t) => t.id === wanted)?.id ?? "deals";
  const overview = useResource<AdminDealsOverview>(() => cc("/deals/overview"), "deals-overview");
  const data = overview.data;

  return (
    <div>
      <PageTitle title={t("Deals & points")} />
      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label={t("Sections")}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${tab === t.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!data ? (
        overview.error ? (
          <ErrorNote message={overview.error} onRetry={overview.reload} />
        ) : (
          <Loading label={t("Loading…")} />
        )
      ) : tab === "deals" ? (
        <DealsTab data={data} reload={overview.reload} />
      ) : tab === "beloningen" ? (
        <RewardsTab data={data} reload={overview.reload} />
      ) : tab === "codes" ? (
        <CodesTab data={data} />
      ) : tab === "links" ? (
        <VenuesTab data={data} reload={overview.reload} />
      ) : tab === "punten" ? (
        <PointsTab data={data} reload={overview.reload} />
      ) : (
        <StatsTab />
      )}
    </div>
  );
}
