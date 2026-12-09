import { Hono } from "hono";
import { eq } from "drizzle-orm";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { activities } from "../db/schema";
import { notFound } from "../lib/errors";
import { clientIp, rateLimitLocal } from "../lib/ratelimit";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

/**
 * A real, specific photo of one activity's exact location, sourced from
 * Google's Street View Static API — server-side only, so GOOGLE_MAPS_API_KEY
 * never reaches the browser (it's never in a URL a client sees, unlike a
 * redirect would leak it). Cached hard at Cloudflare's edge (a given
 * coordinate's street view doesn't change day to day), so after the first
 * viewer in a region, this stops costing API calls entirely.
 *
 * Only serves activities the backfill has already confirmed have real
 * coverage (image_source = 'Google Street View' on that row) — this is a
 * lookup, not a live "does this address have coverage" gamble on every view.
 *
 * MUST be registered before GET /:key{.+} below — that wildcard route would
 * otherwise swallow /streetview/:id (matching it as key="streetview/...")
 * and 404 before this handler ever runs. Same class of bug as the CSV
 * export route shadowing fixed earlier this session.
 */
app.get("/streetview/:id", async (c) => {
  if (!c.env.GOOGLE_MAPS_API_KEY) throw notFound();
  rateLimitLocal("streetview", clientIp(c.req.raw), 60, 60, c.env);
  const id = c.req.param("id");
  // Every upstream call is billed by Google. The edge cache is keyed on the activity ONLY, so a query string
  // (?x=1, ?x=2, ...) can't be used to pay for the same picture over and over.
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(new URL(`/api/media/streetview/${encodeURIComponent(id)}`, c.req.url).toString());
  const cached = await cache.match(cacheKey);
  if (cached) return cached;
  const db = createDb(c.env);
  const a = await db.query.activities.findFirst({
    where: eq(activities.id, id),
    columns: { lat: true, lng: true, imageSource: true, active: true },
  });
  if (!a || !a.active || a.imageSource !== "Google Street View" || a.lat == null || a.lng == null) {
    throw notFound();
  }
  const lat = a.lat / 1e6;
  const lng = a.lng / 1e6;
  const upstream = await fetch(
    `https://maps.googleapis.com/maps/api/streetview?size=1280x800&fov=90&location=${lat},${lng}&key=${c.env.GOOGLE_MAPS_API_KEY}`,
  );
  if (!upstream.ok || !upstream.body) throw notFound();
  const response = new Response(upstream.body, {
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
  c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
});

/**
 * Serves objects from the R2 media bucket (avatars, uploaded activity images).
 * Public read is fine — keys are unguessable nanoids — but we only expose the
 * `avatars/` and `activities/` prefixes and always send safe headers.
 *
 * When R2 isn't bound (not enabled on the account) this just 404s; the app
 * falls back to initials everywhere an avatar would appear.
 */
app.get("/:key{.+}", async (c) => {
  if (!c.env.MEDIA) throw notFound();
  const key = c.req.param("key");
  if (!/^(avatars|activities)\//.test(key)) throw notFound();

  const object = await c.env.MEDIA.get(key);
  if (!object) throw notFound("Image not found.");

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=86400, immutable");
  headers.set("x-content-type-options", "nosniff");
  return new Response(object.body, { headers });
});

export default app;
