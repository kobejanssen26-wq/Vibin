/**
 * "Make a day of it": a few places near the plan that go well with it. Only a suggestion: add one to the plan or leave it.
 */
import { useEffect, useState } from "react";
import { ActivityExpanded } from "./ActivityExpanded";
import { CategoryIcon, categoryBg } from "./CategoryIcon";
import { SafeImage } from "./SafeImage";
import { Button } from "./ui";
import { api, ApiRequestError } from "../lib/api";
import { localizePrice } from "../lib/format";
import { intlLocale, useLang } from "../lib/i18n";
import type { ActivityDTO, DayOutDTO, DayOutItemDTO } from "@shared/types";

export function DayOut({ planId, groupId }: { planId: string; groupId: string }) {
  const { t } = useLang();
  const [data, setData] = useState<DayOutDTO | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<ActivityDTO | null>(null);

  useEffect(() => {
    let live = true;
    api<{ dayOut: DayOutDTO }>(`/plans/${planId}/dayout`)
      .then((r) => live && setData(r.dayOut))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [planId]);

  if (!data || (data.added.length === 0 && data.suggestions.length === 0)) return null;

  const change = async (activityId: string, method: "PUT" | "DELETE") => {
    setBusy(activityId);
    setErr(null);
    try {
      const r = await api<{ dayOut: DayOutDTO }>(`/plans/${planId}/dayout/${activityId}`, { method, body: {} });
      setData(r.dayOut);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(null);
    }
  };

  const km = (n: number) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(n);

  const row = (item: DayOutItemDTO, added: boolean) => {
    const a = item.activity;
    return (
      <li key={a.id} className="flex items-center gap-3" data-day-out-item={added ? "added" : "suggested"}>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(a)}>
          <span className={`grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl text-white ${categoryBg(a.category)}`}>
            <SafeImage src={a.imageUrl} alt="" className="h-full w-full object-cover" fallback={<CategoryIcon category={a.category} size={22} />} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{a.title}</span>
            <span className="block text-xs text-navy-400">
              {t("dayout.from", { km: km(item.km) })} · {localizePrice(a.priceLabel)}
            </span>
            {added && item.addedBy && <span className="block text-xs text-navy-400">{t("dayout.addedBy", { name: item.addedBy })}</span>}
          </span>
        </button>
        {added ? (
          item.canRemove && (
            <button type="button" className="shrink-0 text-sm font-semibold text-navy-400" disabled={busy === a.id} onClick={() => void change(a.id, "DELETE")}>
              {t("dayout.remove")}
            </button>
          )
        ) : (
          <Button variant="outline" className="shrink-0 !px-3 !py-1.5 text-sm" loading={busy === a.id} disabled={busy !== null} onClick={() => void change(a.id, "PUT")}>
            {t("dayout.add")}
          </Button>
        )}
      </li>
    );
  };

  return (
    <section className="card p-4" data-day-out>
      {data.added.length > 0 && (
        <>
          <p className="mb-2 text-sm font-bold">{t("dayout.added")}</p>
          <ul className="mb-4 space-y-3">{data.added.map((i) => row(i, true))}</ul>
        </>
      )}
      {data.suggestions.length > 0 && (
        <>
          <p className="text-sm font-bold">{t("dayout.title")}</p>
          <p className="mb-2 text-xs text-navy-400">{t("dayout.hint")}</p>
          <ul className="space-y-3">{data.suggestions.map((i) => row(i, false))}</ul>
        </>
      )}
      {err && <p className="mt-2 text-sm font-medium text-danger-600">{err}</p>}
      {open && <ActivityExpanded activity={open} groupId={groupId} onClose={() => setOpen(null)} />}
    </section>
  );
}
