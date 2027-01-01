/**
 * My own wishes in a group where everyone chooses for themselves: where I start from, how far and how much. A field left on
 * "like the organiser" follows the organiser's choice.
 */
import { useEffect, useState } from "react";
import { Overlay } from "./Overlay";
import { Button, Field } from "./ui";
import { IconClose } from "./icons";
import { api, ApiRequestError } from "../lib/api";
import { labelFor, useLang } from "../lib/i18n";
import { BUDGET_BANDS, RADIUS_OPTIONS_KM, type BudgetBand } from "@shared/constants";
import type { GroupSettingsDTO, WishDTO } from "@shared/types";

export function WishesSheet({
  groupId,
  defaults,
  current,
  onClose,
  onSaved,
}: {
  groupId: string;
  /** the organiser's choice */
  defaults: Pick<GroupSettingsDTO, "locationLabel" | "radiusKm" | "budgetBand">;
  current: WishDTO;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLang();
  const [place, setPlace] = useState(current.chosen.locationLabel ?? "");
  const [radius, setRadius] = useState<number | null>(current.chosen.radiusKm);
  const [budget, setBudget] = useState<BudgetBand | null>(current.chosen.budgetBand);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** saved, but nothing fits everybody now */
  const [nothing, setNothing] = useState<{ blocker: { name: string; you: boolean } | null } | null>(null);

  const [placeKnown, setPlaceKnown] = useState<boolean | null>(null);
  useEffect(() => {
    const label = place.trim();
    if (!label) {
      setPlaceKnown(null);
      return;
    }
    const timer = setTimeout(() => {
      api<{ lat: number; lng: number } | null>(`/geo/resolve?q=${encodeURIComponent(label)}`)
        .then((hit) => setPlaceKnown(hit != null))
        .catch(() => setPlaceKnown(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [place]);

  const budgetLabel = (b: BudgetBand) => labelFor(t, "budget", b, BUDGET_BANDS.find((x) => x.id === b)?.label ?? b);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    setNothing(null);
    try {
      const res = await api<{ fits: boolean; blocker: { name: string; you: boolean } | null }>(`/groups/${groupId}/wishes`, { method: "PUT", body });
      onSaved();
      if (res.fits) onClose();
      else setNothing({ blocker: res.blocker });
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) => (on ? "chip-on" : "chip");

  return (
    <Overlay onClose={onClose} labelledBy="wishes-title" placement="sheet">
      <div className="sheet-card card-raised relative flex w-full max-w-md animate-slide-up flex-col overflow-hidden rounded-b-none sm:rounded-b-3xl">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("wishes.close")}
          className="absolute right-3 top-3 z-20 grid h-11 w-11 place-items-center rounded-full bg-paper-soft text-navy hover:bg-navy/10"
        >
          <IconClose size={20} />
        </button>
        <form
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ locationLabel: place.trim() || null, radiusKm: radius, budgetBand: budget });
          }}
        >
          <div className="pr-12">
            <h2 id="wishes-title" className="text-xl font-extrabold text-navy">
              {t("wishes.title")}
            </h2>
            <p className="mt-1 text-sm text-navy-400">{t("wishes.intro")}</p>
          </div>

          <div>
            <Field
              label={t("wishes.place")}
              placeholder={defaults.locationLabel ? t("wishes.sameAs", { value: defaults.locationLabel }) : t("wishes.sameAsOrganiser")}
              value={place}
              maxLength={120}
              onChange={(e) => setPlace(e.target.value)}
            />
            {placeKnown === false && <p className="mt-1 text-xs font-medium text-danger-600">{t("wishes.placeUnknown")}</p>}
          </div>

          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-navy-700">{t("wishes.distance")}</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={radius == null} className={chip(radius == null)} onClick={() => setRadius(null)}>
                {t("wishes.sameAs", { value: `${defaults.radiusKm} km` })}
              </button>
              {RADIUS_OPTIONS_KM.map((r) => (
                <button key={r} type="button" aria-pressed={radius === r} className={chip(radius === r)} onClick={() => setRadius(r)}>
                  {t("config.within", { km: r })}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-navy-700">{t("wishes.budget")}</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={budget == null} className={chip(budget == null)} onClick={() => setBudget(null)}>
                {t("wishes.sameAs", { value: budgetLabel(defaults.budgetBand) })}
              </button>
              {BUDGET_BANDS.map((b) => (
                <button key={b.id} type="button" aria-pressed={budget === b.id} className={chip(budget === b.id)} onClick={() => setBudget(b.id)}>
                  {budgetLabel(b.id)}
                </button>
              ))}
            </div>
          </fieldset>

          {err && <p className="rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">{err}</p>}
          {nothing && (
            <p role="alert" className="rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">
              {t("wishes.nothingFits")}{" "}
              {nothing.blocker ? (nothing.blocker.you ? t("wishes.blockerYou") : t("wishes.blocker", { name: nothing.blocker.name })) : ""}
            </p>
          )}

          <Button className="w-full" type="submit" loading={busy} disabled={busy || placeKnown === false}>
            {t("wishes.save")}
          </Button>
          {current.own && (
            <button type="button" className="w-full py-1 text-center text-sm font-semibold text-navy-500 hover:text-navy" disabled={busy} onClick={() => void send({ reset: true })}>
              {t("wishes.reset")}
            </button>
          )}
        </form>
      </div>
    </Overlay>
  );
}
