/**
 * The big API sources (UiTdatabank, Ticketmaster): read a few pages per run and write each page with ONE statement (the rows go in as
 * JSON), so thousands of events a day stay far below the database's per-run query limit. Where it stopped is kept in the source's config;
 * the next run (30 minutes later) goes on from there, and once the whole list has been read the source waits until tomorrow.
 */
import { eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { eventSources, type EventSourceRow } from "../db/schema";
import type { Env } from "../env";
import { newId } from "../lib/id";
import { dedupeHash } from "./dedupe";
import { normalizeEvent } from "./normalize";
import { SourceNotConfigured, type EventSourceAdapter, type SourceRunResult } from "./types";

export const PAGES_PER_RUN = 12;

/** column -> the field name an admin edit puts in locked_fields */
const SYNCED: Record<string, string> = {
  title: "title", description: "description", kind: "kind", category_id: "categoryId", subcategory: "subcategory",
  venue_name: "venueName", address: "address", city: "city", lat: "lat", lng: "lng", starts_at: "startsAt", ends_at: "endsAt",
  sessions: "sessions", min_age: "minAge", status: "status", price_type: "priceType", price_min_cents: "priceMinCents",
  price_max_cents: "priceMaxCents", url: "url", ticket_url: "ticketUrl", image_url: "imageUrl", image_attribution: "imageAttribution",
};
const FIXED = ["id", "source_id", "external_id", "dedupe_hash", "source", "source_url", "verification_status", "image_source", "last_synced_at"];
const COLUMNS = [...FIXED, ...Object.keys(SYNCED)];

const UPSERT = `INSERT INTO events (${COLUMNS.join(", ")})
SELECT ${COLUMNS.map((c) => `json_extract(value, '$.${c}')`).join(", ")} FROM json_each(?1) WHERE true
ON CONFLICT (source_id, external_id) DO UPDATE SET
  ${Object.entries(SYNCED)
    .map(([col, field]) => `${col} = CASE WHEN instr(events.locked_fields, '"${field}"') > 0 THEN events.${col} ELSE excluded.${col} END`)
    .join(",\n  ")},
  dedupe_hash = excluded.dedupe_hash, last_synced_at = excluded.last_synced_at, updated_at = excluded.last_synced_at`;

export async function runPagedSource(
  db: DB,
  env: Env,
  source: EventSourceRow,
  adapter: EventSourceAdapter,
): Promise<SourceRunResult & { more: boolean }> {
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(source.config) as Record<string, unknown>;
  } catch {
    /* start over */
  }
  let cursor: unknown = config.cursor ?? null;
  let written = 0;
  let skipped = 0;
  let error = "";
  let more = false;
  const now = Math.floor(Date.now() / 1000);

  for (let page = 0; page < PAGES_PER_RUN; page++) {
    try {
      const got = await adapter.fetchPage!(env, source, cursor);
      const rows = got.raw.flatMap((r) => {
        const n = normalizeEvent(r);
        if (!n) {
          skipped++;
          return [];
        }
        return [{
          id: newId(), source_id: source.id, external_id: n.externalId, dedupe_hash: dedupeHash(n.title, n.startsAt, n.city),
          source: source.name.slice(0, 80), source_url: n.url, verification_status: "unverified", image_source: n.imageSource,
          last_synced_at: now, title: n.title, description: n.description, kind: n.kind, category_id: n.categoryId,
          subcategory: n.subcategory, venue_name: n.venueName, address: n.address, city: n.city, lat: n.lat, lng: n.lng,
          starts_at: n.startsAt, ends_at: n.endsAt, sessions: n.sessions ? JSON.stringify(n.sessions) : null, min_age: n.minAge,
          status: n.status, price_type: n.priceType, price_min_cents: n.priceMinCents, price_max_cents: n.priceMaxCents,
          url: n.url, ticket_url: n.ticketUrl, image_url: n.imageUrl, image_attribution: n.imageAttribution,
        }];
      });
      if (rows.length) await env.DB.prepare(UPSERT).bind(JSON.stringify(rows)).run();
      written += rows.length;
      cursor = got.cursor;
      more = cursor != null;
      if (!more) break;
    } catch (e) {
      if (e instanceof SourceNotConfigured) return { ok: false, added: 0, updated: 0, skipped: 0, errors: 0, message: e.message, more: false };
      // the cursor stays where it was: the next run tries this page again
      error = e instanceof Error ? e.message.slice(0, 200) : "fetch failed";
      more = false;
      break;
    }
  }

  await db.update(eventSources).set({ config: JSON.stringify({ ...config, cursor }) }).where(eq(eventSources.id, source.id));
  return {
    ok: !error,
    added: written,
    updated: 0,
    skipped,
    errors: error ? 1 : 0,
    message: `${written} written, ${skipped} skipped${more ? ", more to come" : ""}${error ? `, ${error}` : ""}`,
    more,
  };
}
