/**
 * Everything on the plan page beyond the plan itself: the deal of the place, the weather and the rainy-day choice, "who does
 * what" (closed until you open it) and "did you go?". Each block shows nothing when there is nothing to say.
 */
import { useCallback, useEffect, useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { formatDay, formatTime } from "../lib/format";
import { track } from "../lib/track";
import { useAuth } from "../lib/auth";
import { Button } from "./ui";
import { InviteBox } from "./InviteBox";
import { SafeImage } from "./SafeImage";
import { WeatherIconSvg, weatherLine } from "./Weather";
import { IconCheck, IconChevronDown, IconTag } from "./icons";
import { formatCode, MAX_DRIVER_SEATS, type PlanDealDTO, type PlanExtrasDTO, type PlanRolesDTO, type PlanWeatherDTO } from "@shared/rewards";
import type { PlanDTO } from "@shared/types";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiRequestError ? e.message : fallback);

export function PlanExtras({ plan, onPlanChanged }: { plan: PlanDTO; onPlanChanged: () => void }) {
  const [extras, setExtras] = useState<PlanExtrasDTO | null>(null);
  const [weather, setWeather] = useState<PlanWeatherDTO | null>(null);

  const loadExtras = useCallback(() => api<PlanExtrasDTO>(`/plans/${plan.id}/extras`).then(setExtras).catch(() => {}), [plan.id]);
  const loadWeather = useCallback(() => api<PlanWeatherDTO>(`/plans/${plan.id}/weather`).then(setWeather).catch(() => {}), [plan.id]);

  useEffect(() => {
    setExtras(null);
    setWeather(null);
    void loadExtras();
    void loadWeather();
    // a changed activity (rainy-day swap) brings another deal and another forecast
  }, [loadExtras, loadWeather, plan.activity.id]);

  return (
    <>
      {weather && <Weather planId={plan.id} data={weather} reload={loadWeather} onPlanChanged={onPlanChanged} />}
      {extras?.deals.map((d) => <Deal key={d.id} planId={plan.id} deal={d} inviteCode={extras.inviteCode} reload={loadExtras} />)}
      {extras && (
        <Roles
          planId={plan.id}
          me={extras.me}
          roles={extras.roles}
          onChange={(roles) => {
            setExtras({ ...extras, roles });
            void loadWeather(); // "already booked" stops the rainy-day suggestions
          }}
        />
      )}
      {extras?.visit.open && <Visit planId={plan.id} visit={extras.visit} onChange={(visit) => setExtras({ ...extras, visit })} />}
    </>
  );
}

/* ------------------------------ weather ------------------------------ */

function Weather({ planId, data, reload, onPlanChanged }: { planId: string; data: PlanWeatherDTO; reload: () => void; onPlanChanged: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { weather, alternatives, myChoice, needed, booked } = data;
  if (weather.state === "none") return null;

  const choose = async (activityId: string | null) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ switched: boolean }>(`/plans/${planId}/swap-choice`, { method: "PUT", body: { activityId } });
      if (r.switched) onPlanChanged();
      else reload();
    } catch (e) {
      setErr(errorText(e, t("extras.error")));
    } finally {
      setBusy(false);
    }
  };

  const rainy = weather.state === "ok" && weather.wet && data.outdoor;
  return (
    <section className="card p-4" aria-label={t("weather.title")}>
      <div className="flex items-center gap-3">
        {weather.state === "ok" && weather.icon && <WeatherIconSvg icon={weather.icon} size={36} className="shrink-0 text-navy-500" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{weatherLine(weather)}</p>
          {weather.state === "ok" && <p className="text-xs text-navy-400">{t("weather.source")}</p>}
        </div>
      </div>

      {rainy && booked && <p className="mt-3 text-sm text-navy-500">{t("weather.booked")}</p>}

      {rainy && alternatives.length > 0 && (
        <div className="mt-3 border-t border-paper-line pt-3">
          <p className="text-sm font-bold">{t("weather.indoorTitle")}</p>
          <p className="text-xs text-navy-400">{t("weather.indoorHint", { n: needed })}</p>
          <ul className="mt-2 space-y-2">
            {alternatives.map((a) => (
              <li key={a.id} className="flex items-center gap-3">
                <SafeImage src={a.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" fallback={<div className="h-12 w-12 shrink-0 rounded-xl bg-paper-soft" />} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{a.title}</p>
                  <p className="truncate text-xs text-navy-400">
                    {a.likes > 0 ? t("weather.liked", { n: a.likes }) : a.city}
                    {a.votes > 0 && ` · ${t("weather.votes", { n: a.votes, total: needed })}`}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={myChoice === a.id}
                  onClick={() => choose(myChoice === a.id ? null : a.id)}
                  className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold ${myChoice === a.id ? "border-navy bg-navy text-white" : "border-paper-line bg-white text-navy"}`}
                >
                  {myChoice === a.id ? <IconCheck size={14} /> : t("weather.pick")}
                </button>
              </li>
            ))}
          </ul>
          {err && <p role="alert" className="mt-2 text-sm text-danger-600">{err}</p>}
        </div>
      )}
    </section>
  );
}

/* -------------------------------- deal -------------------------------- */

function Deal({ planId, deal, inviteCode, reload }: { planId: string; deal: PlanDealDTO; inviteCode: string | null; reload: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const getCode = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/plans/${planId}/deals/${deal.id}/code`, { method: "POST" });
      reload();
    } catch (e) {
      setErr(errorText(e, t("extras.error")));
    } finally {
      setBusy(false);
    }
  };

  const openInvite = () => {
    if (!inviting) track({ name: "deal_invite_clicked", props: { dealId: deal.id } });
    setInviting((v) => !v);
  };

  return (
    <section className="card overflow-hidden" aria-label={t("deal.title")}>
      <div className="p-4">
        <p className="flex items-center gap-1.5 text-xs font-bold text-brand-600">
          <IconTag size={14} /> {deal.sponsored ? t("deal.sponsored") : t("deal.title")}
        </p>
        <p className="mt-1 text-base font-extrabold leading-snug">{deal.title}</p>
        <p className="text-xs text-navy-400">
          {deal.companyName}
          {deal.minPeople > 1 && ` · ${t("deal.minPeople", { n: deal.minPeople })}`}
          {deal.endsAt && ` · ${t("deal.until", { date: formatDay(deal.endsAt) })}`}
        </p>
        {deal.conditions && <p className="mt-2 text-sm text-navy-500">{deal.conditions}</p>}
      </div>

      <div className="border-t border-paper-line p-4">
        {deal.usedAt ? (
          <p className="flex items-center gap-2 text-sm font-semibold">
            <IconCheck size={18} /> {t("deal.used", { date: formatDay(deal.usedAt) })}
          </p>
        ) : deal.code ? (
          <div className="text-center">
            <p className="text-xs text-navy-400">{t("deal.showCode")}</p>
            <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.2em]">{formatCode(deal.code.code)}</p>
            <p className="mt-1 text-xs text-navy-400">{t("deal.codeUntil", { day: formatDay(deal.code.expiresAt), time: formatTime(deal.code.expiresAt) })}</p>
            <button type="button" onClick={reload} className="mt-2 text-xs font-bold text-brand-600">
              {t("deal.refresh")}
            </button>
          </div>
        ) : deal.soldOut ? (
          <p className="text-sm text-navy-400">{t("deal.soldOut")}</p>
        ) : deal.missing > 0 ? (
          <>
            <p className="text-sm font-semibold">{t("deal.missing", { n: deal.missing, have: deal.groupSize, need: deal.minPeople })}</p>
            {inviteCode && (
              <Button variant="outline" className="mt-2 w-full" onClick={openInvite}>
                {t("deal.invite")}
              </Button>
            )}
            {inviting && inviteCode && (
              <div className="mt-3">
                <InviteBox code={inviteCode} url={`${location.origin}/join/${inviteCode}`} />
              </div>
            )}
          </>
        ) : (
          <Button className="w-full" onClick={getCode} disabled={busy}>
            {t("deal.getCode")}
          </Button>
        )}
        {err && <p role="alert" className="mt-2 text-sm text-danger-600">{err}</p>}
      </div>
    </section>
  );
}

/* ----------------------------- who does what ----------------------------- */

function Roles({ planId, me, roles, onChange }: { planId: string; me: string; roles: PlanRolesDTO; onChange: (r: PlanRolesDTO) => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [seats, setSeats] = useState(3);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { booker, drivers } = roles;
  const iDrive = drivers.find((d) => d.userId === me);
  const myRide = drivers.find((d) => d.riders.some((r) => r.userId === me));

  const send = async (path: string, method: "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ roles: PlanRolesDTO }>(`/plans/${planId}/${path}`, { method, body });
      onChange(r.roles);
    } catch (e) {
      setErr(errorText(e, t("extras.error")));
    } finally {
      setBusy(false);
    }
  };

  // one line that says how things stand, so the block can stay closed
  const summary = [
    booker ? (booker.booked ? t("roles.sumBooked", { name: booker.name }) : t("roles.sumBooking", { name: booker.name })) : t("roles.sumNobody"),
    drivers.length > 0 ? t("roles.sumDrivers", { n: drivers.length }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="card" aria-label={t("roles.title")}>
      <button type="button" className="flex w-full items-center gap-3 p-4 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">{t("roles.title")}</span>
          <span className="block truncate text-xs text-navy-400">{summary}</span>
        </span>
        <IconChevronDown size={18} className={`shrink-0 text-navy-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="space-y-3 border-t border-paper-line p-4 text-sm">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">{t("roles.booking")}</span>
              <span className="block text-xs text-navy-400">{booker ? (booker.booked ? t("roles.sumBooked", { name: booker.name }) : booker.name) : t("roles.nobody")}</span>
            </p>
            {!booker && (
              <Button variant="outline" disabled={busy} onClick={() => send("roles/book", "PUT")}>
                {t("roles.iBook")}
              </Button>
            )}
            {booker?.userId === me && (
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Button variant={booker.booked ? "ghost" : "dark"} disabled={busy} onClick={() => send("booked", "PUT", { booked: !booker.booked })}>
                  {booker.booked ? t("roles.notBooked") : t("roles.isBooked")}
                </Button>
                <button type="button" disabled={busy} onClick={() => send("roles/book", "DELETE")} className="text-xs font-semibold text-navy-400">
                  {t("roles.stop")}
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-paper-line pt-3">
            <p className="font-semibold">{t("roles.driving")}</p>
            {drivers.length === 0 && <p className="text-xs text-navy-400">{t("roles.nobody")}</p>}
            <ul className="mt-1 space-y-2">
              {drivers.map((d) => (
                <li key={d.userId} className="flex items-center gap-3">
                  <p className="min-w-0 flex-1">
                    {d.name}
                    <span className="block text-xs text-navy-400">
                      {t("roles.seats", { taken: d.riders.length, seats: d.seats })}
                      {d.riders.length > 0 && `: ${d.riders.map((r) => r.name).join(", ")}`}
                    </span>
                  </p>
                  {d.userId === me ? (
                    <Button variant="ghost" disabled={busy} onClick={() => send("roles/drive", "DELETE")}>
                      {t("roles.stop")}
                    </Button>
                  ) : d.riders.some((r) => r.userId === me) ? (
                    <Button variant="ghost" disabled={busy} onClick={() => send("roles/ride", "DELETE")}>
                      {t("roles.getOff")}
                    </Button>
                  ) : (
                    !iDrive &&
                    d.riders.length < d.seats && (
                      <Button variant="outline" disabled={busy} onClick={() => send("roles/ride", "PUT", { driverId: d.userId })}>
                        {t("roles.rideAlong")}
                      </Button>
                    )
                  )}
                </li>
              ))}
            </ul>
            {!iDrive && !myRide && (
              <div className="mt-3 flex items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-navy-400">
                  {t("roles.freeSeats")}
                  <select value={seats} onChange={(e) => setSeats(Number(e.target.value))} className="field w-auto px-2 py-2 text-sm">
                    {Array.from({ length: MAX_DRIVER_SEATS }, (_, i) => i + 1).map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <Button variant="outline" className="ml-auto" disabled={busy} onClick={() => send("roles/drive", "PUT", { seats })}>
                  {t("roles.iDrive")}
                </Button>
              </div>
            )}
          </div>
          {err && <p role="alert" className="text-danger-600">{err}</p>}
        </div>
      )}
    </section>
  );
}

/* ------------------------------ did you go? ------------------------------ */

function Visit({ planId, visit, onChange }: { planId: string; visit: PlanExtrasDTO["visit"]; onChange: (v: PlanExtrasDTO["visit"]) => void }) {
  const { t } = useLang();
  const guest = !!useAuth().user?.isGuest;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [earned, setEarned] = useState(0);
  const confirmed = visit.count >= visit.needed;

  const yes = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ visit: PlanExtrasDTO["visit"]; earned: number }>(`/plans/${planId}/visit`, { method: "POST" });
      setEarned(r.earned);
      onChange(r.visit);
    } catch (e) {
      setErr(errorText(e, t("extras.error")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-4" aria-label={t("visit.title")}>
      <p className="text-sm font-bold">{t("visit.title")}</p>
      {visit.confirmedByMe ? (
        <p className="mt-1 text-sm text-navy-500">
          {earned > 0 ? t("visit.earned", { n: earned }) : confirmed ? t("visit.confirmed") : t("visit.waiting")}
          {guest && <span className="block text-xs text-navy-400">{t("visit.guestHint")}</span>}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-navy-400">{t("visit.hint")}</p>
          <Button variant="dark" className="mt-3 w-full" onClick={yes} disabled={busy}>
            {t("visit.yes")}
          </Button>
        </>
      )}
      {err && <p role="alert" className="mt-2 text-sm text-danger-600">{err}</p>}
    </section>
  );
}
