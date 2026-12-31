/**
 * Ticketmaster Discovery API: the big concerts and shows, in all of Belgium.
 * Needs the Worker secret TICKETMASTER_API_KEY (free key on https://developer.ticketmaster.com).
 * Their terms: keep data only as long as needed (ended events are removed, see events/mirror.ts) and use their images by address.
 */
import type { Env } from "../../env";
import { wallClockToEpoch } from "../../lib/dates";
import { buildSessions } from "../sessions";
import { SourceNotConfigured, type EventPage, type EventSourceAdapter, type RawEvent } from "../types";

const WEEKS_AHEAD = 9;
const PAGE_SIZE = 200;
const MAX_PAGES = 5; // their limit: size x page < 1000

export interface TmEvent {
  id?: string;
  name?: string;
  url?: string;
  info?: string;
  description?: string;
  images?: { url: string; width?: number; ratio?: string; fallback?: boolean; attribution?: string }[];
  dates?: {
    start?: { dateTime?: string; localDate?: string; dateTBD?: boolean; dateTBA?: boolean };
    end?: { dateTime?: string };
    status?: { code?: string };
  };
  priceRanges?: { min?: number; max?: number; currency?: string }[];
  classifications?: { segment?: { name?: string }; genre?: { name?: string } }[];
  _embedded?: {
    venues?: { name?: string; address?: { line1?: string }; city?: { name?: string }; location?: { latitude?: string; longitude?: string } }[];
  };
}

export function mapTmEvent(e: TmEvent, now: number): RawEvent | null {
  const s = e.dates?.start;
  if (!e.id || !e.name || !s || s.dateTBD || s.dateTBA) return null;
  let start = s.dateTime ? Math.floor(Date.parse(s.dateTime) / 1000) : NaN;
  let end = e.dates?.end?.dateTime ? Math.floor(Date.parse(e.dates.end.dateTime) / 1000) : null;
  const day = s.localDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (Number.isNaN(start) && day) {
    // only the day is known
    start = wallClockToEpoch(Number(day[1]), Number(day[2]), Number(day[3]), 0, 0);
    end = start + 86399;
  }
  if (Number.isNaN(start)) return null;
  const sessions = buildSessions([{ start, end }], now);
  if (!sessions.length) return null;
  const venue = e._embedded?.venues?.[0];
  const segment = e.classifications?.[0]?.segment?.name ?? "";
  const genre = e.classifications?.[0]?.genre?.name ?? "";
  const image = e.images?.filter((i) => !i.fallback && i.ratio === "16_9").sort((a, b) => Math.abs((a.width ?? 0) - 1024) - Math.abs((b.width ?? 0) - 1024))[0];
  const price = e.priceRanges?.[0];
  const code = e.dates?.status?.code;
  return {
    externalId: e.id,
    title: e.name,
    description: e.info ?? e.description ?? null,
    kind: /music/i.test(segment) ? "music" : /sport/i.test(segment) ? "sports" : /arts|film/i.test(segment) ? "culture" : "other",
    subcategory: genre && genre !== "Undefined" ? genre : null,
    venueName: venue?.name ?? null,
    address: [venue?.address?.line1, venue?.city?.name].filter(Boolean).join(", ") || null,
    city: venue?.city?.name ?? null,
    lat: venue?.location?.latitude ? Number(venue.location.latitude) : null,
    lng: venue?.location?.longitude ? Number(venue.location.longitude) : null,
    startsAt: sessions[0]![0],
    endsAt: sessions[sessions.length - 1]![1],
    sessions,
    status: code === "canceled" ? "cancelled" : code === "postponed" ? "postponed" : null,
    priceType: price?.min != null ? "paid" : null,
    priceMinCents: price?.min != null ? Math.round(price.min * 100) : null,
    priceMaxCents: price?.max != null ? Math.round(price.max * 100) : null,
    url: e.url ?? null,
    ticketUrl: e.url ?? null,
    imageUrl: image?.url ?? null,
    imageAttribution: image ? `${image.attribution ? `${image.attribution} · ` : ""}Ticketmaster` : null,
  };
}

interface Cursor {
  week: number;
  page: number;
}

export const ticketmasterAdapter: EventSourceAdapter = {
  kind: "ticketmaster",
  async fetchRaw() {
    return []; // read page by page
  },
  async fetchPage(env: Env, _source, cursor): Promise<EventPage> {
    const key = env.TICKETMASTER_API_KEY;
    if (!key) throw new SourceNotConfigured("secret TICKETMASTER_API_KEY is not set");
    const c = (cursor as Cursor | null) ?? { week: 0, page: 0 };
    const now = Math.floor(Date.now() / 1000);
    const at = (t: number) => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const q = new URLSearchParams({
      apikey: key,
      countryCode: "BE",
      locale: "*",
      sort: "date,asc",
      size: String(PAGE_SIZE),
      page: String(c.page),
      startDateTime: at(now + c.week * 7 * 86400),
      endDateTime: at(now + (c.week + 1) * 7 * 86400),
    });
    const res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${q}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Ticketmaster -> HTTP ${res.status}`);
    const body = (await res.json()) as { _embedded?: { events?: TmEvent[] }; page?: { totalPages?: number } };
    const raw = (body._embedded?.events ?? []).map((e) => mapTmEvent(e, now)).filter((e): e is RawEvent => !!e);
    const next: Cursor | null =
      c.page + 1 < Math.min(body.page?.totalPages ?? 0, MAX_PAGES)
        ? { week: c.week, page: c.page + 1 }
        : c.week + 1 < WEEKS_AHEAD
          ? { week: c.week + 1, page: 0 }
          : null;
    return { raw, cursor: next };
  },
};
