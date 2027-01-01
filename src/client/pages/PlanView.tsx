import { DescriptionCredit } from "../components/DescriptionCredit";
import { EventDates } from "../components/EventWhen";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiRequestError } from "../lib/api";
import {
  AvatarStack,
  Button,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "../components/ui";
import { PageHeader } from "../components/PageHeader";
import { PlanExtras } from "../components/PlanExtras";
import { ReportButton } from "../components/ReportButton";
import { useAuth } from "../lib/auth";
import { ActivityRating } from "../components/ActivityRating";
import { HowWasIt } from "../components/HowWasIt";
import { SafeImage } from "../components/SafeImage";
import { FairDistance } from "../components/FairDistance";
import { DayOut } from "../components/DayOut";
import {
  IconCalendar,
  IconChat,
  IconCheck,
  IconClock,
  IconExternal,
  IconInfo,
  IconMapPin,
  IconShare,
  IconTag,
} from "../components/icons";
import { CategoryIcon, categoryBg } from "../components/CategoryIcon";
import { formatDay, formatDuration, formatWhen, localizeNote, localizePrice } from "../lib/format";
import { track } from "../lib/track";
import { AvailabilityNote } from "../components/AvailabilityNote";
import { useLang } from "../lib/i18n";
import type { PlanDTO } from "@shared/types";
import { inApp, saveFileInApp } from "../lib/native";
import { PhotoCredit } from "../components/PhotoCredit";

export function PlanView() {
  const { t } = useLang();
  const { id, planId } = useParams();
  const guest = !!useAuth().user?.isGuest;
  const [plan, setPlan] = useState<PlanDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      if (planId) {
        const { plan } = await api<{ plan: PlanDTO }>(`/plans/${planId}`);
        setPlan(plan);
      } else if (id) {
        const { plans } = await api<{ plans: PlanDTO[] }>(
          `/groups/${id}/plans`,
        );
        setPlan(plans[0] ?? null);
      }
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("plan.loadError"));
    } finally {
      setLoading(false);
    }
  }, [id, planId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingScreen />;
  if (err) return <ErrorState message={err} />;
  // no plan yet is a normal state of a group, not an error
  if (!plan)
    return (
      <EmptyState
        icon={<IconCalendar size={28} />}
        title={t("plan.noneTitle")}
        message={t("plan.noneBody")}
      />
    );

  const a = plan.activity;
  const booking = a.bookingUrl ?? a.ticketUrl;

  const share = async () => {
    track({ name: "activity_shared", groupId: plan.groupId, activityId: a.id });
    const url = `${location.origin}/plans/${plan.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: t("plan.shareTitle", { title: a.title }), url });
      } catch {
        /* cancelled */
      }
    } else {
      await navigator.clipboard.writeText(url).catch(() => {});
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <PageHeader
        back={{ to: `/groups/${plan.groupId}`, label: plan.groupName }}
        title={t("plan.title")}
        action={
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-lime-400 text-navy">
            <IconCheck size={22} />
          </span>
        }
      />

      <div className="lg:grid lg:grid-cols-[1.6fr_1fr] lg:items-start lg:gap-6">
      <article className="card overflow-hidden">
        <div className="relative h-48 w-full overflow-hidden">
          <SafeImage
            src={a.imageUrl}
            alt={a.title}
            className="h-full w-full object-cover"
            fallback={
              <div className={`grid h-full w-full place-items-center pb-8 text-white/80 ${categoryBg(a.category)}`}>
                <CategoryIcon category={a.category} size={56} />
              </div>
            }
          />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-navy/75 to-transparent" />
          <PhotoCredit text={a.imageAttribution} url={a.imageCreditUrl} className="absolute right-3 top-3 max-w-[50%]" />
          <span className="chip absolute left-3 top-3 border-white/20 bg-white/90 backdrop-blur">
            <CategoryIcon category={a.category} size={15} /> {a.categoryLabel}
          </span>
          <div className="absolute inset-x-4 bottom-3 text-white">
            <h2 className="text-xl font-extrabold leading-tight drop-shadow-sm">
              {a.title}
            </h2>
            {a.provider && (
              <p className="text-sm text-white/85">{t("activity.at")} {a.provider}</p>
            )}
          </div>
        </div>

        {/* ticket-style perforation */}
        <div className="relative">
          <span className="absolute -left-2 top-0 h-4 w-4 -translate-y-1/2 rounded-full bg-paper" />
          <span className="absolute -right-2 top-0 h-4 w-4 -translate-y-1/2 rounded-full bg-paper" />
          <div className="mx-4 border-t-2 border-dashed border-paper-line" />
        </div>

        <div className="space-y-3 p-4">
          <EventDates event={a.event} />
          {a.fullDescription && (
            <p className="text-sm leading-relaxed text-navy-500">{a.fullDescription}</p>
          )}
          <DescriptionCredit credit={a.descriptionCredit} />
          <div className="grid gap-2 border-t border-paper-line pt-3 text-sm">
            <Row icon={<IconMapPin size={16} />} text={plan.locationLabel} />
            <FairDistance groupId={plan.groupId} activityId={a.id} className="pl-[26px]" />
            <Row icon={<IconCalendar size={16} />} text={formatWhen(plan.startsAt)} />
            <AvailabilityNote status={plan.availabilityStatus} className="-mt-1.5 pl-[26px]" />
            <Row icon={<IconTag size={16} />} text={localizePrice(a.priceLabel)} />
            {a.durationMin ? (
              <Row icon={<IconClock size={16} />} text={formatDuration(a.durationMin)} />
            ) : null}
            {a.minAge ? (
              <Row icon={<IconInfo size={16} />} text={t("plan.minAge", { n: a.minAge })} />
            ) : null}
          </div>
        </div>
      </article>

      <div className="mt-5 space-y-5 lg:mt-0">
      <div className="card p-4">
        <p className="mb-2 text-sm font-bold">{t("plan.everyoneGoing")}</p>
        <AvatarStack people={plan.members} size={40} max={10} />
      </div>

      <PlanExtras plan={plan} onPlanChanged={() => void load()} />

      <div className="grid grid-cols-2 gap-2">
        {booking ? (
          <a
            href={`/api/go/activity/${a.id}?kind=${a.ticketUrl ? "ticket" : "booking"}&src=plan_screen&groupId=${encodeURIComponent(plan.groupId)}`}
            target="_blank"
            rel="noreferrer"
            className="btn-primary col-span-2"
          >
            <IconExternal size={18} />
            {a.ticketUrl ? t("plan.getTickets") : t("plan.book")}
          </a>
        ) : (
          <div className="col-span-2 rounded-2xl bg-paper-soft px-4 py-3 text-center text-sm text-navy-400">
            {a.websiteUrl ? t("plan.noBookingSite") : t("plan.noBookingContact")}
          </div>
        )}
        {a.websiteUrl && (
          <a
            href={`/api/go/activity/${a.id}?kind=website&src=plan_screen&groupId=${encodeURIComponent(plan.groupId)}`}
            target="_blank"
            rel="noreferrer"
            className="btn-outline"
          >
            <IconExternal size={16} /> {t("plan.website")}
          </a>
        )}
        {plan.startsAt && (
          <a
            href={plan.calendar.googleUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-outline"
            onClick={() =>
              track({
                name: "calendar_action",
                groupId: plan.groupId,
                activityId: a.id,
                props: { kind: "google" },
              })
            }
          >
            <IconCalendar size={16} /> {t("plan.calendar")}
          </a>
        )}
        {plan.startsAt && (
          <a
            href={plan.calendar.icsUrl}
            className="btn-outline"
            download
            onClick={(e) => {
              // inside the phone app a download does nothing by itself: hand the file to the app
              if (!inApp()) return;
              e.preventDefault();
              void fetch(`/api/plans/${plan.id}/calendar.ics`, { credentials: "same-origin" })
                .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
                .then((ics) => saveFileInApp("vibin.ics", "text/calendar", ics))
                .catch(() => {});
            }}
          >
            {t("plan.ics")}
          </a>
        )}
        <button className="btn-outline" onClick={share}>
          <IconShare size={16} /> {t("plan.share")}
        </button>
        {/* whoever paid the tickets can add them in one tap: name and price for everybody who comes are filled in */}
        <Link
          to={`/groups/${plan.groupId}/costs?add=1&title=${encodeURIComponent(a.title)}${a.priceCents ? `&cents=${a.priceCents * plan.members.length}` : ""}`}
          className="btn-outline col-span-2"
          data-plan-costs
        >
          {t("costs.planButton")}
        </Link>
        <Link to={`/groups/${plan.groupId}?tab=chat`} className="btn-dark col-span-2">
          <IconChat size={16} /> {t("plan.openChat")}
        </Link>
      </div>

      {/* at the end, as an idea only: something near the plan to add */}
      <DayOut planId={plan.id} groupId={plan.groupId} />

      <ActivityRating activityId={a.id} />

      <p className="rounded-2xl bg-paper-soft px-4 py-3 text-xs text-navy-400">
        {localizeNote(a.availabilityNote)}
        {a.lastVerifiedAt && (
          <> {t("plan.lastChecked", { date: formatDay(a.lastVerifiedAt) })}</>
        )}
      </p>

      <HowWasIt groupId={plan.groupId} />

      {!guest && <div className="text-center">
        <ReportButton
          targetType="activity"
          targetId={a.id}
          label={t("plan.reportLabel")}
          modalTitle={t("plan.reportTitle")}
        />
      </div>}
      </div>
      </div>
    </div>
  );
}

function Row({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <p className="flex items-center gap-2.5 text-navy">
      <span className="shrink-0 text-navy-400">{icon}</span>
      <span>{text}</span>
    </p>
  );
}
