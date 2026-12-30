import { useEffect, useReducer } from "react";
import { Confetti } from "./Confetti";
import { Overlay } from "./Overlay";
import { SafeImage } from "./SafeImage";
import { AvatarStack, Button } from "./ui";
import { IconCalendar, IconCheck, IconMapPin } from "./icons";
import { CategoryIcon, categoryBg } from "./CategoryIcon";
import { formatWhen, localizePrice } from "../lib/format";
import { useLang } from "../lib/i18n";
import type { MatchDTO } from "@shared/types";
import { PhotoCredit } from "./PhotoCredit";

/**
 * The defining VIBIN moment (§9): everyone in the group liked the same thing.
 * Deliberately NOT a dating-app "match" — the whole message is
 * "everyone wants to do this".
 *
 * Sequence (each step ~180–260ms apart, skipped under reduced-motion):
 *   1. dark → blue background settles
 *   2. the activity image scales into focus
 *   3. the "Everyone's in" headline drops in, with confetti
 *   4. member avatars pop in one by one
 *   5. details + CTA slide up
 */
type Stage = 0 | 1 | 2 | 3 | 4 | 5;

export function MatchCelebration({
  match,
  onContinue,
}: {
  match: MatchDTO;
  onContinue: () => void;
}) {
  const { t } = useLang();
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [stage, next] = useReducer((s: Stage) => (Math.min(s + 1, 5) as Stage), reduce ? 5 : 0);
  const complete = match.status === "complete";

  useEffect(() => {
    if (reduce) return;
    const timers = [180, 420, 700, 980, 1220].map((t, i) =>
      window.setTimeout(next, t + i * 40),
    );
    return () => timers.forEach(clearTimeout);
  }, [reduce]);

  return (
    <Overlay
      onClose={onContinue}
      placement="full"
      // A step in the flow, not a notice: only its own button moves on (Escape / a tap on the edge don't).
      dismissOnBackdrop={false}
      dismissOnEscape={false}
      backdropClassName="transition-colors duration-500"
      style={{
        // one flat change of colour, from navy to deep blue, when the moment starts
        background: stage >= 1 ? "#1a2c78" : "#101426",
      }}
      label={complete ? t("matchCelebration.planLabel") : t("matchCelebration.matchLabel")}
    >
      <Confetti fire={stage >= 3} />

      {/* m-auto: centred when there is room, and scrollable from its top edge when the screen is shorter than the
          content (landscape phone) — the "continue" button can never end up out of reach. */}
      <div className="relative m-auto w-full max-w-sm p-5 text-center text-white">
        <p
          className={`text-base font-extrabold text-lime-400 ${stage >= 3 ? "animate-float-up" : "opacity-0"}`}
        >
          {complete ? t("matchCelebration.planLabel") : t("matchCelebration.matchLabel")}
        </p>
        <h2
          className={`mt-2 text-4xl font-extrabold leading-tight ${stage >= 3 ? "animate-slide-up" : "opacity-0"}`}
        >
          {t("matchCelebration.headline")}
        </h2>
        <p
          className={`mt-1 text-white/70 ${stage >= 3 ? "animate-float-up" : "opacity-0"}`}
        >
          {t("matchCelebration.subtext")}
        </p>

        <div
          className={`mx-auto my-6 overflow-hidden rounded-3xl ring-1 ring-white/15 ${stage >= 2 ? "animate-pop-in" : "opacity-0 scale-90"}`}
        >
          <div className="relative">
          <SafeImage
            src={match.activity.imageUrl}
            alt={match.activity.title}
            className="h-40 w-full object-cover"
            fallback={
              <div className={`grid h-40 w-full place-items-center text-white/80 ${categoryBg(match.activity.category)}`}>
                <CategoryIcon category={match.activity.category} size={60} />
              </div>
            }
          />
            <PhotoCredit text={match.activity.imageAttribution} url={match.activity.imageCreditUrl} className="absolute bottom-2 right-3 max-w-[70%]" />
          </div>
          <div className="bg-white/10 px-4 py-3">
            <p className="text-lg font-extrabold">{match.activity.title}</p>
            <p className="flex items-center justify-center gap-1 text-sm text-white/70">
              <IconMapPin size={15} className="shrink-0" /> {match.activity.locationLabel}
            </p>
          </div>
        </div>

        <div
          className={`flex flex-col items-center gap-2 ${stage >= 4 ? "opacity-100" : "opacity-0"} transition-opacity`}
        >
          <div className="flex -space-x-2">
            {match.members.map((m, i) => (
              <div
                key={m.id}
                className={stage >= 4 && !reduce ? "animate-avatar-in" : ""}
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <MemberBubble name={m.displayName} url={m.avatarUrl} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-2 text-sm text-white/80">
            <span className="rounded-full bg-white/10 px-3 py-1">
              {localizePrice(match.activity.priceLabel)}
            </span>
            {complete && match.startsAt && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lime-400/20 px-3 py-1 font-semibold text-lime-300">
                <IconCalendar size={15} /> {formatWhen(match.startsAt)}
              </span>
            )}
          </div>
        </div>

        <div className={stage >= 5 ? "animate-slide-up" : "opacity-0"}>
          <Button
            variant="lime"
            className="mt-7 w-full"
            onClick={onContinue}
            autoFocus
          >
            {complete
              ? t("matchCelebration.seePlan")
              : match.needsDateMatch
                ? t("matchCelebration.findTime")
                : t("matchCelebration.keepSwiping")}
          </Button>
        </div>
      </div>
    </Overlay>
  );
}

function MemberBubble({ name, url }: { name: string; url: string | null }) {
  const { t } = useLang();
  const ini = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div className="relative">
      <span
        className="grid h-11 w-11 place-items-center rounded-full bg-brand-500 text-sm font-bold text-white ring-2 ring-white"
        aria-label={t("matchCelebration.memberInAria", { name })}
      >
        <SafeImage src={url} alt={name} className="h-full w-full rounded-full object-cover" fallback={ini} />
      </span>
      <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-lime-400 text-navy ring-2 ring-navy">
        <IconCheck size={12} />
      </span>
    </div>
  );
}
