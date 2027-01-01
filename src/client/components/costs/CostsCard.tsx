/**
 * On the group page: where you stand with the costs, and the way in.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { IconChevronRight } from "../icons";
import { api } from "../../lib/api";
import { formatMoney } from "../../lib/format";
import { useLang } from "../../lib/i18n";
import type { CostsDTO } from "@shared/types";

export function CostsCard({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const [costs, setCosts] = useState<CostsDTO | null>(null);
  useEffect(() => {
    let live = true;
    api<{ costs: CostsDTO }>(`/groups/${groupId}/expenses`)
      .then((r) => live && setCosts(r.costs))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [groupId]);

  const net = costs?.people.find((p) => p.isYou)?.netCents ?? 0;
  return (
    <Link to={`/groups/${groupId}/costs`} className="card flex items-center gap-3 p-4 transition-colors hover:bg-paper-soft" data-costs-card>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime-400/25 text-lg font-extrabold text-lime-800">€</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{t("costs.title")}</span>
        <span className="block text-sm text-navy-400">
          {net > 0 ? t("costs.youGet", { amount: formatMoney(net) }) : net < 0 ? t("costs.youOwe", { amount: formatMoney(-net) }) : costs?.expenses.length ? t("costs.even") : t("costs.cardHint")}
        </span>
      </span>
      <IconChevronRight size={16} className="shrink-0 text-navy-300" />
    </Link>
  );
}
