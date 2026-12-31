import type { ActivityDTO } from "@shared/types";
import { formatDay, formatTime, hasTime } from "../lib/format";
import { useLang } from "../lib/i18n";

const moment = (s: number) => (hasTime(s) ? `${formatDay(s)} ${formatTime(s)}` : formatDay(s));

/** On a card: that this is a live event, and its first date. */
export function EventChip({ event }: { event: ActivityDTO["event"] }) {
  const { t } = useLang();
  const first = event?.sessions[0];
  if (!event || !first) return null;
  return (
    <span className="chip chip-lime">
      {t("event.live")} · {moment(first[0])}
      {event.sessions.length > 1 && ` · ${t("event.more", { n: event.sessions.length - 1 })}`}
    </span>
  );
}

/** In the details: every moment it can be done, and that there is no other. */
export function EventDates({ event }: { event: ActivityDTO["event"] }) {
  const { t } = useLang();
  if (!event || !event.sessions.length) return null;
  return (
    <div className="rounded-2xl border border-lime-400 bg-lime-100/40 px-4 py-3 text-sm">
      <p className="font-bold">
        {t("event.live")}. {t("event.only")}
      </p>
      <ul className="mt-1">
        {event.sessions.slice(0, 8).map(([s]) => (
          <li key={s}>{moment(s)}</li>
        ))}
      </ul>
      {event.sessions.length > 8 && <p className="text-navy-400">{t("event.more", { n: event.sessions.length - 8 })}</p>}
    </div>
  );
}
