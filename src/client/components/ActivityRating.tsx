/** "8 of 9 groups liked this", only from 5 groups, with who can judge. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useLang } from "../lib/i18n";

export function ActivityRating({ activityId }: { activityId: string }) {
  const { t } = useLang();
  const [rating, setRating] = useState<{ groups: number; liked: number } | null>(null);
  useEffect(() => {
    setRating(null);
    api<{ rating: { groups: number; liked: number } | null }>(`/activities/${activityId}/rating`)
      .then((r) => setRating(r.rating))
      .catch(() => {});
  }, [activityId]);
  if (!rating) return null;
  return (
    <div className="rounded-2xl bg-paper-soft px-4 py-3">
      <p className="text-sm font-bold text-navy">{t("review.rating", { liked: rating.liked, groups: rating.groups })}</p>
      <p className="mt-0.5 text-xs text-navy-400">{t("review.ratingRule")}</p>
    </div>
  );
}
