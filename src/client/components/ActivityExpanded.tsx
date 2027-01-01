import { PhotoCredit } from "./PhotoCredit";
import { DescriptionCredit } from "./DescriptionCredit";
import { EventDates } from "./EventWhen";
import { ActivityRating } from "./ActivityRating";
import { useEffect, useState } from "react";
import { Overlay } from "./Overlay";
import type { ActivityDTO, DistanceDTO } from "@shared/types";
import { FairDistance } from "./FairDistance";
import type { DealDTO } from "@shared/rewards";
import { CategoryIcon, categoryBg } from "./CategoryIcon";
import { track } from "../lib/track";
import { formatDuration, localizeNote, localizePrice } from "../lib/format";
import { useLang } from "../lib/i18n";
import { IconClose, IconMapPin, IconClock, IconTag, IconUsers, IconInfo, IconExternal, IconShare } from "./icons";

/**
 * Tap-to-expand detail sheet (§21/§22 of the activity-intelligence spec) —
 * "enough information to decide whether to look further", then a clear path
 * to the real, official destination. Every outbound action routes through the
 * server-side /api/go/ redirect so a click is measured reliably; the label on
 * each button reflects only a URL that activity actually has (never a fake
 * "Tickets" button pointing nowhere).
 */
export function ActivityExpanded({
  activity: a,
  groupId,
  onClose,
  deal,
  distances,
}: {
  activity: ActivityDTO;
  /** how far it is for each member, if the caller already has it */
  distances?: DistanceDTO[];
  /** The place has a group deal right now. */
  deal?: DealDTO | null;
  /** for click/share attribution — omit outside a group context */
  groupId?: string;
  onClose: () => void;
}) {
  const { t } = useLang();
  // A photo that fails to load must not leave a broken-image icon and alt text in the sheet: fall back to the
  // category tile, like the swipe card does.
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => {
    track({
      name: "activity_expanded",
      groupId,
      activityId: a.id,
      dedupeKey: `${groupId ?? "solo"}:${a.id}:expand`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const goHref = (kind: "website" | "booking" | "ticket") =>
    `/api/go/activity/${a.id}?kind=${kind}&src=expanded_card${
      groupId ? `&groupId=${encodeURIComponent(groupId)}` : ""
    }`;

  const primary = a.ticketUrl
    ? { kind: "ticket" as const, label: t("activityExpanded.tickets") }
    : a.bookingUrl
      ? { kind: "booking" as const, label: t("activityExpanded.bookNow") }
      : a.websiteUrl
        ? { kind: "website" as const, label: t("activityExpanded.visitWebsite") }
        : null;
  const secondaryWebsite =
    primary?.kind !== "website" && a.websiteUrl ? true : false;

  // No website/booking/ticket link on file at all — fall back to a Google
  // Maps search on this activity's own real coordinates (or name + location
  // as text) so there's still a real way to find and contact the place,
  // rather than a dead end. Never a fabricated business-specific URL.
  const mapsQuery = a.lat != null && a.lng != null
    ? `${a.lat},${a.lng}`
    : [a.provider ?? a.title, a.address ?? a.locationLabel].filter(Boolean).join(", ");
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`;

  const share = async () => {
    track({ name: "activity_shared", groupId, activityId: a.id });
    const shareData = { title: a.title, text: a.description.slice(0, 140) };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch {
        /* cancelled */
      }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(a.title).catch(() => {});
    }
  };

  const openingDays = Object.entries(a.openingHours).filter(([, v]) => v);

  return (
    <Overlay onClose={onClose} labelledBy="activity-expanded-title" placement="sheet">
      <div className="sheet-card card-raised relative flex w-full max-w-md animate-slide-up flex-col overflow-hidden rounded-b-none sm:rounded-b-3xl">
        {/* The close button is NOT part of the scrolling content: it stays in the corner whatever has been scrolled. */}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("activityExpanded.close")}
          className="absolute right-3 top-3 z-20 grid h-11 w-11 place-items-center rounded-full bg-navy/65 text-white shadow-md backdrop-blur-sm transition-colors hover:bg-navy/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400"
        >
          <IconClose size={20} />
        </button>

        {/* One scroll area for photo + text, so on a short screen (landscape phone) the photo scrolls away and the
            text gets the room. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="relative h-52 w-full shrink-0 overflow-hidden [@media(max-height:520px)]:h-32">
            {a.imageUrl && imgOk ? (
              <img src={a.imageUrl} alt={a.title} className="h-full w-full object-cover" onError={() => setImgOk(false)} />
            ) : (
              <div className={`grid h-full w-full place-items-center text-white/80 ${categoryBg(a.category)}`}>
                <CategoryIcon category={a.category} size={56} />
              </div>
            )}
            {a.imageUrl && imgOk && <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-navy/70 to-transparent" />}
            <span className="chip absolute left-3 top-3 border-white/20 bg-white/90 backdrop-blur">
              <CategoryIcon category={a.category} size={15} /> {a.categoryLabel}
            </span>
            <PhotoCredit text={a.imageAttribution} url={a.imageCreditUrl} className="absolute bottom-2 right-3 max-w-[70%]" />
          </div>

          <div className="p-4">
          <h2 id="activity-expanded-title" className="text-xl font-extrabold leading-tight text-navy">
            {a.title}
          </h2>
          {a.provider && (
            <p className="mt-0.5 text-sm text-navy-400">
              {t("activity.at")} {a.provider}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5 text-[13px] font-semibold">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-brand-700">
              {localizePrice(a.priceLabel)}
            </span>
            {a.durationMin ? (
              <span className="rounded-full bg-paper-soft px-2.5 py-1 text-navy-600">
                {formatDuration(a.durationMin)}
              </span>
            ) : null}
            {a.indoorOutdoor ? (
              <span className="rounded-full bg-paper-soft px-2.5 py-1 text-navy-600">
                {a.indoorOutdoor === "indoor"
                  ? t("activity.indoor")
                  : a.indoorOutdoor === "outdoor"
                    ? t("activity.outdoor")
                    : t("activity.indoorOutdoor")}
              </span>
            ) : null}
            {a.minAge ? (
              <span className="rounded-full bg-paper-soft px-2.5 py-1 text-navy-600">
                {a.minAge}+
              </span>
            ) : null}
          </div>

          {deal && (
            <div className="mt-3 rounded-2xl border border-paper-line bg-paper-soft px-4 py-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-brand-600">
                <IconTag size={14} /> {deal.sponsored ? t("deal.sponsored") : t("deal.title")}
              </p>
              <p className="mt-1 text-sm font-bold">{deal.title}</p>
              {deal.minPeople > 1 && <p className="text-xs text-navy-400">{t("deal.minPeople", { n: deal.minPeople })}</p>}
              {deal.conditions && <p className="mt-1 text-xs text-navy-500">{deal.conditions}</p>}
            </div>
          )}

          <EventDates event={a.event} />
          {a.fullDescription && (
            <p className="mt-3 text-sm leading-relaxed text-navy-600">
              {a.fullDescription}
            </p>
          )}
          <DescriptionCredit credit={a.descriptionCredit} />
          <div className="mt-3">
            <ActivityRating activityId={a.id} />
          </div>

          <div className="mt-4 space-y-2 border-t border-paper-line pt-3 text-sm">
            <Row icon={<IconMapPin size={16} />}>
              {a.locationLabel}
              {a.distanceKm != null ? ` · ${a.distanceKm} km` : ""}
            </Row>
            <FairDistance groupId={groupId} activityId={a.id} distances={distances} className="pl-6" />
            {(a.minParticipants || a.maxParticipants) && (
              <Row icon={<IconUsers size={16} />}>
                {a.minParticipants && a.maxParticipants
                  ? t("activityExpanded.peopleRange", {
                      min: a.minParticipants,
                      max: a.maxParticipants,
                    })
                  : a.maxParticipants
                    ? t("activityExpanded.peopleUpTo", { max: a.maxParticipants })
                    : t("activityExpanded.peopleFrom", { min: a.minParticipants! })}
              </Row>
            )}
            {a.accessibility && (
              <Row icon={<IconInfo size={16} />}>{a.accessibility}</Row>
            )}
            {openingDays.length > 0 && (
              <Row icon={<IconClock size={16} />}>
                {openingDays.map(([d, h]) => `${d} ${h}`).join(" · ")}
              </Row>
            )}
            {a.tags.length > 0 && (
              <Row icon={<IconTag size={16} />}>{a.tags.slice(0, 6).join(", ")}</Row>
            )}
          </div>

            <p className="mt-4 text-xs text-navy-400">{localizeNote(a.availabilityNote)}</p>
            {a.source === "osm" && (
              <p className="mt-1 text-xs text-navy-400">
                {t("footer.osm")}{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">
                  © OpenStreetMap
                </a>
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 gap-2 border-t border-paper-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {primary ? (
            <a
              href={goHref(primary.kind)}
              target="_blank"
              rel="noreferrer"
              className="btn-primary flex-1"
            >
              <IconExternal size={16} />
              {primary.label}
            </a>
          ) : (
            <a
              href={mapsHref}
              target="_blank"
              rel="noreferrer"
              className="btn-primary flex-1"
              onClick={() =>
                track({
                  name: "activity_maps_fallback_clicked",
                  groupId,
                  activityId: a.id,
                })
              }
            >
              <IconMapPin size={16} />
              {t("activityExpanded.findOnMaps")}
            </a>
          )}
          {secondaryWebsite && (
            <a
              href={goHref("website")}
              target="_blank"
              rel="noreferrer"
              className="btn-outline"
              aria-label={t("activityExpanded.visitWebsiteAria", { title: a.title })}
            >
              <IconExternal size={16} />
            </a>
          )}
          <button
            type="button"
            onClick={share}
            className="btn-outline"
            aria-label={t("activityExpanded.shareAria", { title: a.title })}
          >
            <IconShare size={16} />
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-navy-600">
      <span className="mt-0.5 shrink-0 text-navy-400">{icon}</span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}
