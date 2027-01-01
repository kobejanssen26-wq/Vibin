/**
 * "How far is it for each of us": shown when the group lets everyone choose their own start place. Give the distances when you
 * have them, else they are looked up for this group and activity (nothing is shown in other groups).
 */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useLang } from "../lib/i18n";
import type { DistanceDTO } from "@shared/types";

export function FairDistance({
  groupId,
  activityId,
  distances,
  className = "",
}: {
  groupId?: string;
  activityId: string;
  distances?: DistanceDTO[];
  className?: string;
}) {
  const { t } = useLang();
  const [found, setFound] = useState<DistanceDTO[]>([]);
  useEffect(() => {
    if (distances || !groupId) return;
    let live = true;
    api<{ distances: DistanceDTO[] }>(`/groups/${groupId}/distances/${activityId}`)
      .then((r) => live && setFound(r.distances))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [groupId, activityId, distances]);
  const list = distances ?? found;
  // one person's distance is already on the card
  if (list.length < 2) return null;
  return (
    <div className={className} data-fair-distance>
      <p className="text-xs font-bold text-navy-500">{t("distance.title")}</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {list.map((d, i) => (
          <li key={i} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${d.you ? "bg-brand-500 text-white" : "bg-paper-soft text-navy-600"}`}>
            {d.you ? t("distance.you", { km: d.km }) : `${d.name} ${d.km} km`}
          </li>
        ))}
      </ul>
    </div>
  );
}
