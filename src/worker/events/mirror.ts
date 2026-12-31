/**
 * Live events are not a separate part of the site: every event that is coming up gets an ordinary activity card (id "ev_<event id>"), so
 * it is swiped, matched and planned like anything else. The card carries the moments it can be visited (event_sessions) and its last end
 * (event_ends_at); once that has passed, userVisible() hides it everywhere. Runs after every sync and after an admin edit.
 */
import type { Env } from "../env";

const PROVIDER_ID = "provider_events";
const DEFAULT_WINDOW_DAYS = 60;
const NOW = "unixepoch()";

/** One event per name, day and town: two sources often carry the same show. */
const CHOSEN = `SELECT MIN(id) FROM events
  WHERE active = 1 AND verification_status <> 'archived' AND status NOT IN ('cancelled', 'postponed', 'completed')
    AND lat IS NOT NULL AND lng IS NOT NULL
    AND COALESCE(ends_at, starts_at + 14400) > ${NOW}
    AND starts_at <= ${NOW} + COALESCE(visibility_window_days, ${DEFAULT_WINDOW_DAYS}) * 86400
  GROUP BY dedupe_hash`;

const COPIED = [
  "title", "description", "category_id", "subcategory", "provider", "location_label", "address", "city", "lat", "lng", "price_type",
  "price_band", "price_min_cents", "price_max_cents", "min_age", "website_url", "ticket_url", "image_url", "image_attribution",
  "image_is_generic", "source", "source_url", "event_sessions", "event_ends_at",
];

const UPSERT = `INSERT INTO activities (id, provider_id, external_id, ${COPIED.join(", ")}, image_source, status, active)
SELECT 'ev_' || e.id, '${PROVIDER_ID}', e.id,
  e.title, e.description,
  COALESCE((SELECT c.id FROM activity_categories c WHERE c.id = e.category_id), 'other'),
  e.subcategory,
  e.venue_name,
  COALESCE(NULLIF(TRIM(COALESCE(e.venue_name, '') || CASE WHEN e.venue_name IS NOT NULL AND e.city IS NOT NULL THEN ', ' ELSE '' END || COALESCE(e.city, '')), ''), 'Belgium'),
  e.address, e.city, e.lat, e.lng,
  CASE WHEN e.price_type = 'free' THEN 'free' ELSE 'varies' END,
  CASE WHEN e.price_type = 'free' THEN 'free'
       WHEN e.price_min_cents IS NULL THEN '10_25'
       WHEN e.price_min_cents <= 1000 THEN '0_10'
       WHEN e.price_min_cents <= 2500 THEN '10_25'
       WHEN e.price_min_cents <= 5000 THEN '25_50'
       WHEN e.price_min_cents <= 10000 THEN '50_100'
       ELSE '100_plus' END,
  e.price_min_cents, e.price_max_cents,
  COALESCE(e.min_age, CASE WHEN e.kind = 'nightlife' THEN 18 END),
  e.url, e.ticket_url, e.image_url, e.image_attribution,
  0, 'event', e.source_url,
  COALESCE(e.sessions, json_array(json_array(e.starts_at, COALESCE(e.ends_at, e.starts_at + 14400)))),
  COALESCE(e.ends_at, e.starts_at + 14400),
  'Live event', 'verified', 1
FROM events e WHERE e.id IN (${CHOSEN})
ON CONFLICT (id) DO UPDATE SET
  ${COPIED.map((c) => `${c} = excluded.${c}`).join(", ")},
  active = CASE WHEN activities.status = 'inactive' THEN 0 ELSE 1 END,
  updated_at = ${NOW}`;

export async function mirrorEvents(env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO providers (id, name, kind) VALUES ('${PROVIDER_ID}', 'Live events', 'event_api')`),
    env.DB.prepare(UPSERT),
    // cancelled, postponed, archived or removed: the card goes too (ended ones stay readable for the plans that used them)
    env.DB.prepare(
      `UPDATE activities SET active = 0, updated_at = ${NOW}
        WHERE event_ends_at > ${NOW} AND active = 1 AND substr(id, 4) NOT IN (${CHOSEN})`,
    ),
    // a month after the end, cards nobody planned anything with are thrown away, and the old events themselves
    env.DB.prepare(
      `DELETE FROM activities WHERE event_ends_at < ${NOW} - 30 * 86400
        AND id NOT IN (SELECT activity_id FROM matches) AND id NOT IN (SELECT activity_id FROM plans) AND id NOT IN (SELECT activity_id FROM deals)`,
    ),
    env.DB.prepare(`DELETE FROM events WHERE source <> 'manual' AND COALESCE(ends_at, starts_at) < ${NOW} - 30 * 86400`),
  ]);
}
