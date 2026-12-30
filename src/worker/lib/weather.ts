/**
 * The forecast for a plan, from MET Norway's free Locationforecast (about nine days ahead).
 * Their terms: identify the app with a contact address, at most four decimals, cache what you get, and name them as the source.
 * Only the activity's coordinates are sent, nothing about people.
 */
import type { WeatherDTO, WeatherIcon } from "@shared/rewards";
import type { Env } from "../env";

const BASE = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const USER_AGENT = "VIBIN/1.0 (https://vibin.be; contact@vibin.be)";
const FRESH_SEC = 2 * 3600;

/** One moment of the forecast, kept small: temperature plus rain and symbol for the next hour and/or six hours. */
export interface Slot {
  t: number;
  temp: number;
  p1: number | null;
  s1: string | null;
  p6: number | null;
  s6: string | null;
}
interface Stored {
  at: number;
  slots: Slot[];
}

interface MetResponse {
  properties?: {
    timeseries?: {
      time: string;
      data: {
        instant: { details: { air_temperature?: number } };
        next_1_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
        next_6_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
      };
    }[];
  };
}

export function parseForecast(body: MetResponse): Slot[] {
  return (body.properties?.timeseries ?? [])
    .map((e) => ({
      t: Math.floor(Date.parse(e.time) / 1000),
      temp: e.data.instant.details.air_temperature ?? NaN,
      p1: e.data.next_1_hours?.details?.precipitation_amount ?? null,
      s1: e.data.next_1_hours?.summary?.symbol_code ?? null,
      p6: e.data.next_6_hours?.details?.precipitation_amount ?? null,
      s6: e.data.next_6_hours?.summary?.symbol_code ?? null,
    }))
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.temp));
}

/** Coordinates are stored as whole millionths of a degree; three decimals (about 100 m) is plenty for weather. */
export async function forecastAt(env: Env, latE6: number, lngE6: number): Promise<Slot[] | null> {
  const lat = (latE6 / 1e6).toFixed(3);
  const lng = (lngE6 / 1e6).toFixed(3);
  const key = `wx:${lat}:${lng}`;
  const now = Math.floor(Date.now() / 1000);
  let stored: Stored | null = null;
  try {
    stored = await env.KV.get<Stored>(key, "json");
  } catch {
    /* no cache: ask again */
  }
  if (stored && now - stored.at < FRESH_SEC) return stored.slots;
  try {
    const res = await fetch(`${env.WEATHER_API_BASE ?? BASE}?lat=${lat}&lon=${lng}`, {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return stored?.slots ?? null;
    const slots = parseForecast((await res.json()) as MetResponse);
    if (!slots.length) return stored?.slots ?? null;
    await env.KV.put(key, JSON.stringify({ at: now, slots } satisfies Stored), { expirationTtl: 12 * 3600 }).catch(() => undefined);
    return slots;
  } catch {
    return stored?.slots ?? null; // the weather is a nicety: never fail the page over it
  }
}

export function iconFor(symbol: string): WeatherIcon {
  if (symbol.includes("thunder")) return "thunder";
  if (symbol.includes("snow") || symbol.includes("sleet")) return "snow";
  if (symbol.includes("rain")) return "rain";
  if (symbol.startsWith("fog")) return "fog";
  if (symbol.startsWith("partlycloudy") || symbol.startsWith("fair")) return "partly";
  if (symbol.startsWith("cloudy")) return "cloud";
  return "sun";
}

const NONE: WeatherDTO = { state: "none", icon: null, tempC: null, wet: false };
const LATER: WeatherDTO = { state: "later", icon: null, tempC: null, wet: false };

/** The weather around a start time, looking at the hours somebody would actually be there (2 to 6 hours). */
export function summarise(slots: Slot[] | null, startSec: number | null, durationMin?: number | null, now = Math.floor(Date.now() / 1000)): WeatherDTO {
  if (!slots?.length || !startSec) return NONE;
  const length = Math.min(6, Math.max(2, Math.ceil((durationMin ?? 120) / 60))) * 3600;
  if (startSec + length < now) return NONE; // already over
  const last = slots[slots.length - 1]!;
  if (startSec > last.t) return LATER;
  let i = 0;
  while (i + 1 < slots.length && slots[i + 1]!.t <= startSec) i++;
  const first = slots[i]!;
  const symbol = first.s1 ?? first.s6 ?? "";
  if (!symbol) return NONE;

  // Near days come per hour: add up the hours of the visit. Further ahead only six-hour blocks exist.
  let mm = 0;
  let wet: boolean;
  if (first.p1 !== null) {
    for (const s of slots) if (s.t >= first.t && s.t < startSec + length) mm += s.p1 ?? 0;
    wet = mm >= 1;
  } else {
    mm = first.p6 ?? 0;
    wet = mm >= 2;
  }
  if (/^(rain|heavyrain|sleet|heavysleet|snow|heavysnow)|thunder|heavy/.test(symbol)) wet = true;
  return { state: "ok", icon: iconFor(symbol), tempC: Math.round(first.temp), wet };
}
