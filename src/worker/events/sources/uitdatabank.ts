/**
 * UiTdatabank (publiq) Search API: the public agenda of Flanders and Brussels, from a pop-up with a workshop to an arena show.
 * Needs the Worker secret UITDATABANK_CLIENT_ID (register a "Search API" integration on https://platform.publiq.be).
 * Docs: https://docs.publiq.be/docs/uitdatabank/search-api
 *
 * The list is long, so it is read in pieces: a few days at a time, a few pages per run, with a cursor kept on the source.
 */
import type { Env } from "../../env";
import { brusselsParts, wallClockToEpoch } from "../../lib/dates";
import { buildSessions, dailySessions, type OpeningRule, type Session } from "../sessions";
import { SourceNotConfigured, type EventPage, type EventSourceAdapter, type RawEvent } from "../types";

/** How far ahead, in days, and how many days one query window covers (the API stops paging at 10 000 results). */
const DAYS_AHEAD = 21;
const WINDOW_DAYS = 3;
const PAGE_SIZE = 100;

type Localized = string | Record<string, string | undefined> | undefined;
const text = (v: Localized): string | null => (typeof v === "string" ? v : (v?.nl ?? v?.fr ?? v?.en ?? v?.de ?? null));

export interface UitEvent {
  "@id"?: string;
  name?: Localized;
  description?: Localized;
  calendarType?: string;
  startDate?: string;
  endDate?: string;
  subEvent?: { startDate?: string; endDate?: string; status?: { type?: string } }[];
  openingHours?: OpeningRule[];
  status?: { type?: string };
  attendanceMode?: string;
  typicalAgeRange?: string;
  location?: {
    name?: Localized;
    address?: Record<string, unknown>;
    geo?: { latitude?: number; longitude?: number };
  };
  terms?: { label?: string; domain?: string }[];
  priceInfo?: { category?: string; price?: number }[];
  image?: string;
  mediaObject?: { contentUrl?: string; copyrightHolder?: string }[];
  bookingInfo?: { url?: string };
  contactPoint?: { url?: string[] };
}

/** Courses, camps and lessons are not a night out. */
const NOT_AN_OUTING = /cursus|lessenreeks|kamp of vakantie|opleiding/i;

function kindOf(type: string, theme: string): string {
  const s = `${type} ${theme}`.toLowerCase();
  if (/concert|muziek/.test(s)) return "music";
  if (/festival/.test(s)) return "festival";
  if (/sport/.test(s)) return "sports";
  if (/markt|braderie/.test(s)) return "market";
  if (/kermis|feestelijkheid/.test(s)) return "seasonal";
  if (/eten|drank|culinair/.test(s)) return "food";
  if (/party|fuif/.test(s)) return "nightlife";
  if (/tentoonstelling|theater|film|dans|comedy|voorstelling|monument/.test(s)) return "culture";
  return "other";
}

const epoch = (s: string | undefined): number | null => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : Math.floor(t / 1000);
};

export function mapUitEvent(e: UitEvent, now: number): RawEvent | null {
  const id = e["@id"]?.split("/").pop();
  const title = text(e.name);
  if (!id || !title) return null;
  if (e.calendarType === "permanent" || e.attendanceMode === "online") return null;
  const type = e.terms?.find((t) => t.domain === "eventtype")?.label ?? "";
  const theme = e.terms?.find((t) => t.domain === "theme")?.label ?? "";
  if (NOT_AN_OUTING.test(type)) return null;

  let sessions: Session[] = [];
  const start = epoch(e.startDate);
  const end = epoch(e.endDate);
  if (e.calendarType === "periodic") {
    if (start != null && end != null) sessions = dailySessions(start, end, now, e.openingHours ?? []);
  } else {
    const blocks = (e.subEvent?.length ? e.subEvent.filter((s) => s.status?.type !== "Unavailable") : [{ startDate: e.startDate, endDate: e.endDate }])
      .map((s) => ({ start: epoch(s.startDate), end: epoch(s.endDate) }))
      .filter((s): s is { start: number; end: number | null } => s.start != null);
    sessions = buildSessions(blocks, now);
  }
  if (!sessions.length) return null;

  const address = (e.location?.address?.nl ?? e.location?.address?.fr ?? e.location?.address) as
    | { streetAddress?: string; postalCode?: string; addressLocality?: string }
    | undefined;
  const base = e.priceInfo?.find((p) => p.category === "base")?.price;
  const photo = e.mediaObject?.find((m) => m.contentUrl === e.image) ?? e.mediaObject?.find((m) => m.contentUrl);
  const image = photo?.contentUrl ?? e.image;
  const age = Number(e.typicalAgeRange?.split("-")[0]);
  const url = e.bookingInfo?.url ?? e.contactPoint?.url?.[0] ?? `https://www.uitinvlaanderen.be/agenda/e/event/${id}`;

  return {
    externalId: id,
    title,
    description: text(e.description)?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ?? null,
    kind: kindOf(type, theme),
    subcategory: type || null,
    venueName: text(e.location?.name),
    address: address ? [address.streetAddress, [address.postalCode, address.addressLocality].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null,
    city: address?.addressLocality ?? null,
    lat: e.location?.geo?.latitude ?? null,
    lng: e.location?.geo?.longitude ?? null,
    startsAt: sessions[0]![0],
    endsAt: sessions[sessions.length - 1]![1],
    sessions,
    status: e.status?.type === "Unavailable" ? "cancelled" : e.status?.type === "TemporarilyUnavailable" ? "postponed" : null,
    priceType: base === 0 ? "free" : base != null ? "paid" : null,
    priceMinCents: base != null ? Math.round(base * 100) : null,
    minAge: Number.isInteger(age) && age >= 12 && age <= 21 ? age : null,
    url,
    imageUrl: image ? `${image.replace(/^http:/, "https:")}?maxwidth=1000` : null,
    imageAttribution: image ? `${photo?.copyrightHolder ? `© ${photo.copyrightHolder} · ` : ""}UiTdatabank` : null,
  };
}

interface Cursor {
  day: number;
  start: number;
}

export const uitdatabankAdapter: EventSourceAdapter = {
  kind: "uitdatabank",
  async fetchRaw() {
    return []; // read page by page
  },
  async fetchPage(env: Env, _source, cursor): Promise<EventPage> {
    const key = env.UITDATABANK_CLIENT_ID;
    if (!key) throw new SourceNotConfigured("secret UITDATABANK_CLIENT_ID is not set");
    const c = (cursor as Cursor | null) ?? { day: 0, start: 0 };
    const now = Math.floor(Date.now() / 1000);
    const p = brusselsParts(now);
    const at = (offset: number) => new Date(wallClockToEpoch(p.year, p.month, p.day + offset, 0, 0) * 1000).toISOString().replace(".000Z", "+00:00");
    const q = new URLSearchParams({
      embed: "true",
      q: "calendarType:(single OR multiple OR periodic)",
      dateFrom: at(c.day),
      dateTo: at(c.day + WINDOW_DAYS),
      limit: String(PAGE_SIZE),
      start: String(c.start),
    });
    const res = await fetch(`https://search.uitdatabank.be/events?${q}`, {
      headers: { "x-client-id": key, "user-agent": "VIBIN/1.0 (+https://vibin.be)" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`UiTdatabank -> HTTP ${res.status}`);
    const body = (await res.json()) as { totalItems?: number; member?: UitEvent[] };
    const raw = (body.member ?? []).map((e) => mapUitEvent(e, now)).filter((e): e is RawEvent => !!e);
    const start = c.start + PAGE_SIZE;
    const nextDay = c.day + WINDOW_DAYS;
    const next: Cursor | null =
      start < Math.min(body.totalItems ?? 0, 10_000) ? { day: c.day, start } : nextDay < DAYS_AHEAD ? { day: nextDay, start: 0 } : null;
    return { raw, cursor: next };
  },
};
