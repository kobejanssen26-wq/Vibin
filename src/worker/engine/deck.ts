/**
 * Builds the group's activity deck from its settings. The deck is materialised
 * into `group_activity_pool` in batches: the first batch when swiping starts,
 * then more are appended (see routes/votes.ts `/swipe/extend`) as members near
 * the end, so it feels like one endless stack. Every member shares the same
 * pool in the same order, so undo is stable and a match still means "everyone
 * liked the same card".
 */
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { DB } from "../db/client";
import { activities, activityVotes, groupActivityPool, matches } from "../db/schema";
import { LIMITS, type BudgetBand } from "@shared/constants";
import type { Activity, GroupSettings } from "../db/schema";
import { rankActivities, type RankContext } from "./rank";
import { noAlcoholUnderAge, userVisible } from "../lib/visibility";
import { haversineKm } from "../lib/geo";
import { loadWishes, type Wish } from "../lib/wishes";
import { chunk } from "../lib/chunk";

export { haversineKm };

/**
 * Personalization is a suggestion, not a decision: only this many leading
 * cards of a batch come from the ranker (highest-scored first); everything
 * else is a fair diverse shuffle of the remaining candidates. This keeps a
 * user's own taste history from dominating a whole new group's deck — it
 * nudges what shows up first, nothing more.
 */
const RANK_SUGGESTION_SLOTS = 3;

/** Live events are few next to the whole catalogue: one card in this many is kept for one, so they are not lost in the shuffle. */
const EVENT_EVERY = 5;

/**
 * Lat/lng delta (in *1e6 integer units, matching the DB) that bounds a
 * `radiusKm` circle around `latE6`. Cheap SQL pre-filter before exact haversine;
 * a 2 km margin covers rounding at the edge.
 */
export function boundingBoxE6(latE6: number, radiusKm: number) {
  const lat = latE6 / 1e6;
  const km = radiusKm + 2;
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { dLatE6: Math.ceil(dLat * 1e6), dLngE6: Math.ceil(dLng * 1e6) };
}

const BUDGET_TO_BANDS: Record<string, string[]> = {
  any: ["free", "0_10", "10_25", "25_50", "50_100", "100_plus"],
  free: ["free"],
  "0_10": ["free", "0_10"],
  "10_25": ["free", "0_10", "10_25"],
  "25_50": ["free", "0_10", "10_25", "25_50"],
  "50_100": ["free", "0_10", "10_25", "25_50", "50_100"],
  "100_plus": ["free", "0_10", "10_25", "25_50", "50_100", "100_plus"],
};

/** Fisher–Yates — an unbiased in-place shuffle. */
function shuffle<T>(xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
}

const ALL_BANDS = BUDGET_TO_BANDS.any!;
const bandsOf = (budget: BudgetBand | string) => BUDGET_TO_BANDS[budget] ?? ALL_BANDS;

/** A circle a card has to be inside. lat/lng are degrees * 1e6, like the database. */
export interface Circle {
  lat: number;
  lng: number;
  radiusKm: number;
}

/** What limits the cards by place and money. Every circle must contain the place; the price has to be in `bands`. */
export interface Limits {
  circles: Circle[];
  bands: string[];
}

/**
 * The group's limits. Normally the organiser's place, distance and budget. With "everyone chooses their own": everybody's circles
 * together, and only the price levels that everybody's budget includes (that is the lowest budget).
 */
export function limitsOf(settings: Pick<GroupSettings, "lat" | "lng" | "radiusKm" | "budgetBand" | "ownWishes">, wishes: Wish[] = []): Limits {
  const people = settings.ownWishes && wishes.length ? wishes : [settings];
  const seen = new Set<string>();
  const circles: Circle[] = [];
  for (const p of people) {
    if (p.lat == null || p.lng == null) continue;
    const key = `${p.lat}:${p.lng}:${p.radiusKm}`;
    if (seen.has(key)) continue;
    seen.add(key);
    circles.push({ lat: p.lat, lng: p.lng, radiusKm: p.radiusKm });
  }
  return { circles, bands: ALL_BANDS.filter((b) => people.every((p) => bandsOf(p.budgetBand).includes(b))) };
}

export async function limitsFor(db: DB, settings: GroupSettings): Promise<Limits> {
  return limitsOf(settings, settings.ownWishes ? await loadWishes(db, settings) : []);
}

export function insideAll(circles: Circle[], lat: number | null, lng: number | null): boolean {
  if (circles.length === 0) return true;
  if (lat == null || lng == null) return false;
  return circles.every((c) => haversineKm(c.lat / 1e6, c.lng / 1e6, lat / 1e6, lng / 1e6) <= c.radiusKm);
}

/** What this group may be offered at all: visible, right for its youngest person, still existing and within the budget. */
export function safetyWhere(settings: GroupSettings, bands: string[] = bandsOf(settings.budgetBand)): SQL[] {
  return [
    // active, and with a photo of the venue itself (lib/visibility.ts)
    userVisible()!,
    // "Who's coming?": nothing the youngest person may not do (an activity without a minimum age is for everybody, except alcohol)
    ...(settings.youngestAge != null ? [or(isNull(activities.minAge), lte(activities.minAge, settings.youngestAge))!] : []),
    ...(settings.youngestAge != null && settings.youngestAge < 18 ? [noAlcoholUnderAge(settings.youngestAge)!] : []),
    ne(activities.status, "outdated"),
    ne(activities.status, "inactive"),
    inArray(activities.priceBand, bands as Activity["priceBand"][]),
  ];
}

/** The shared WHERE for "an activity this group could be shown", minus geo. */
function baseWhere(settings: GroupSettings, bands: string[] = bandsOf(settings.budgetBand)) {
  const cats: string[] = settings.allActivities
    ? []
    : (JSON.parse(settings.categories) as string[]);
  return [...safetyWhere(settings, bands), ...(cats.length ? [inArray(activities.categoryId, cats)] : [])];
}

/**
 * "Inside this circle" in plain arithmetic on a flat map (D1 has no trigonometry), with a small margin: the exact check follows
 * in the code. Only needed when there are several circles: their boxes can overlap where the circles don't.
 */
function circleWhere(c: Circle): SQL {
  const ky = 111.32 / 1e6; // km per unit of latitude (degrees * 1e6)
  const kx = ky * Math.cos((c.lat / 1e6) * (Math.PI / 180));
  const r = c.radiusKm * 1.01 + 0.5;
  const n = (v: number) => sql.raw(String(Number(v)));
  const dy = sql`((${activities.lat} - ${n(c.lat)}) * ${n(ky)})`;
  const dx = sql`((${activities.lng} - ${n(c.lng)}) * ${n(kx)})`;
  return sql`${dy} * ${dy} + ${dx} * ${dx} <= ${n(r * r)}`;
}

function geoWhere(circles: Circle[]): SQL[] {
  if (circles.length === 0) return [];
  // the overlap of every circle's bounding box
  let latMin = -Infinity;
  let latMax = Infinity;
  let lngMin = -Infinity;
  let lngMax = Infinity;
  for (const c of circles) {
    const { dLatE6, dLngE6 } = boundingBoxE6(c.lat, c.radiusKm);
    latMin = Math.max(latMin, c.lat - dLatE6);
    latMax = Math.min(latMax, c.lat + dLatE6);
    lngMin = Math.max(lngMin, c.lng - dLngE6);
    lngMax = Math.min(lngMax, c.lng + dLngE6);
  }
  if (latMin > latMax || lngMin > lngMax) return [sql`0`]; // too far apart: nothing can be inside all of them
  return [
    gte(activities.lat, latMin),
    lte(activities.lat, latMax),
    gte(activities.lng, lngMin),
    lte(activities.lng, lngMax),
    ...(circles.length > 1 ? circles.map(circleWhere) : []),
  ];
}

export interface DeckBatch {
  ids: string[];
  /** more eligible activities exist beyond what this group has already seen */
  hasMore: boolean;
}

/**
 * Exclude, via constant-size subqueries (never a big `NOT IN (?, ?, …)` — that
 * blows SQLite's parameter/expression limits once the pool grows), every
 * activity already in this group's pool or already voted on by anyone in it.
 */
function seenByGroup(db: DB, groupId: string) {
  return [
    notInArray(
      activities.id,
      db
        .select({ id: groupActivityPool.activityId })
        .from(groupActivityPool)
        .where(eq(groupActivityPool.groupId, groupId)),
    ),
    notInArray(
      activities.id,
      db
        .select({ id: activityVotes.activityId })
        .from(activityVotes)
        .where(eq(activityVotes.groupId, groupId)),
    ),
  ];
}

/**
 * The next slice of the deck for a group — never repeats a card the group has
 * already pooled or voted on. `limit` defaults to LIMITS.deckSize.
 *
 * With `opts.rank` the candidate pool is scored + diversified by the
 * recommendation engine (see rank.ts); ~15% of every batch stays pure-random so
 * the deck can't collapse into a filter bubble. Without it, the batch is a fair
 * shuffle of the eligible set (used before a group has any swipe history).
 */
export async function buildDeckBatch(
  db: DB,
  settings: GroupSettings,
  opts: { groupId?: string; limit?: number; rank?: RankContext | null } = {},
): Promise<DeckBatch> {
  const limit = opts.limit ?? LIMITS.deckSize;
  const limits = await limitsFor(db, settings);
  const hasRadius = limits.circles.length > 0;

  const where = [
    ...baseWhere(settings, limits.bands),
    ...geoWhere(limits.circles),
    ...(opts.groupId ? seenByGroup(db, opts.groupId) : []),
  ];

  // Pull a generous random candidate sample (bounded — fair to the whole
  // catalogue), then keep only what's truly inside the circle(s).
  const cap = hasRadius ? Math.max(limit * 12, 600) : Math.max(limit * 6, 300);
  let rows = await db
    .select()
    .from(activities)
    .where(and(...where))
    .orderBy(sql`RANDOM()`)
    .limit(cap);

  if (hasRadius) rows = rows.filter((a) => insideAll(limits.circles, a.lat, a.lng));

  // events are drawn on their own (soonest first), then mixed in between the ordinary cards
  const eventRows = await db
    .select()
    .from(activities)
    .where(and(...where, isNotNull(activities.eventEndsAt)))
    .orderBy(activities.eventEndsAt)
    .limit(cap);
  const nearEvents = hasRadius ? eventRows.filter((a) => insideAll(limits.circles, a.lat, a.lng)) : eventRows;
  rows = rows.filter((a) => a.eventEndsAt == null);
  const eventCount = Math.min(nearEvents.length, Math.max(Math.ceil(limit / EVENT_EVERY), limit - rows.length));
  const eventIds = shuffle(nearEvents.slice(0, eventCount * 4)).slice(0, eventCount).map((a) => a.id);
  const plainLimit = limit - eventIds.length;

  let ids: string[];
  if (opts.rank) {
    const suggestN = Math.min(rows.length, RANK_SUGGESTION_SLOTS, plainLimit);
    const suggested = rankActivities(rows, opts.rank, suggestN).map((r) => r.id);
    const taken = new Set(suggested);
    const rest = shuffle(rows.filter((a) => !taken.has(a.id)))
      .slice(0, plainLimit - suggestN)
      .map((a) => a.id);
    ids = [...suggested, ...rest];
  } else {
    ids = shuffle(rows)
      .slice(0, plainLimit)
      .map((a) => a.id);
  }
  // one event as the second card, then one every few cards
  eventIds.forEach((id, i) => ids.splice(Math.min(ids.length, 1 + i * EVENT_EVERY), 0, id));

  // hasMore: is the eligible-not-excluded set larger than what we just took?
  // Counted over the bounding box (a superset of the circle) so it can slightly
  // over-report near the edge. The swipe state itself does not rely on this value:
  // it asks countEligibleActivities(), which checks the last few candidates against
  // the exact circle, so a finished deck reports hasMore = false.
  let hasMore = false;
  if (ids.length === limit) {
    const countRows = await db
      .select({ n: sql<number>`count(*)` })
      .from(activities)
      .where(and(...where));
    hasMore = (countRows[0]?.n ?? 0) > ids.length;
  }

  return { ids, hasMore };
}

/** First batch, used when swiping starts. */
export async function buildDeck(
  db: DB,
  settings: GroupSettings,
  groupId?: string,
  rank?: RankContext | null,
): Promise<string[]> {
  return (await buildDeckBatch(db, settings, { groupId, rank })).ids;
}

/**
 * Eligible activities for a group's current filters (hard filters + exact
 * radius), NOT excluding what's been pooled/voted. Used by the admin
 * rank-explain tool to show scoring over the real candidate set.
 */
export async function eligibleCandidates(
  db: DB,
  settings: GroupSettings,
  cap = 200,
): Promise<Activity[]> {
  const limits = await limitsFor(db, settings);
  const rows = await db
    .select()
    .from(activities)
    .where(and(...baseWhere(settings, limits.bands), ...geoWhere(limits.circles)))
    .orderBy(sql`RANDOM()`)
    .limit(cap);
  return rows.filter((a) => insideAll(limits.circles, a.lat, a.lng));
}

/**
 * With this many candidates or fewer left, they are checked against the exact circle (one extra, small query). Above it the
 * bounding-box count is returned as is: with that many candidates some are certain to lie inside the circle (it fills ~40-78%
 * of its box). With several circles the box count is much less reliable, so the check reaches further.
 */
const EXACT_CHECK_MAX = 200;
const EXACT_CHECK_MAX_SHARED = 1000;

async function countFitting(db: DB, settings: GroupSettings, limits: Limits, extra: SQL[]): Promise<number> {
  const where = [...baseWhere(settings, limits.bands), ...geoWhere(limits.circles), ...extra];
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(activities)
    .where(and(...where));
  const n = rows[0]?.n ?? 0;
  const max = limits.circles.length > 1 ? EXACT_CHECK_MAX_SHARED : EXACT_CHECK_MAX;
  if (n === 0 || n > max || limits.circles.length === 0) return n;

  const points = await db
    .select({ lat: activities.lat, lng: activities.lng })
    .from(activities)
    .where(and(...where))
    .limit(max);
  return points.filter((a) => insideAll(limits.circles, a.lat, a.lng)).length;
}

/**
 * How many activities match the filters that this group hasn't pooled/voted on yet — "can the client
 * ask for another batch?". The SQL pre-filter is a bounding box (circle + a 2 km margin, with its
 * corners), but `buildDeckBatch` only ever pools what is inside the circle. Counting the box alone
 * would therefore leave a few never-pooled activities "available" for ever: `hasMore` stayed true,
 * `finished` never became true and the swipe screen waited for more cards indefinitely. So when only a
 * few candidates remain, they are checked against the exact radius.
 */
export async function countEligibleActivities(
  db: DB,
  settings: GroupSettings,
  groupId: string,
): Promise<number> {
  return countFitting(db, settings, await limitsFor(db, settings), seenByGroup(db, groupId));
}

/** Is there anything at all that fits these limits (also what the group already saw)? */
export async function anythingFits(db: DB, settings: GroupSettings, wishes?: Wish[]): Promise<boolean> {
  const limits = wishes ? limitsOf(settings, wishes) : await limitsFor(db, settings);
  return (await countFitting(db, settings, limits, [])) > 0;
}

/**
 * After the limits changed ("everyone chooses their own"): cards that no longer fit everybody leave the stack (their votes stay
 * stored), and cards that were voted on before and fit (again) come back.
 */
export async function fitPool(db: DB, settings: GroupSettings): Promise<void> {
  const groupId = settings.groupId;
  const limits = await limitsFor(db, settings);
  const fits = (a: { lat: number | null; lng: number | null; priceBand: string | null }) =>
    insideAll(limits.circles, a.lat, a.lng) && (a.priceBand == null || limits.bands.includes(a.priceBand));

  if (settings.ownWishes) {
    const pooled = await db
      .select({ id: activities.id, lat: activities.lat, lng: activities.lng, priceBand: activities.priceBand })
      .from(groupActivityPool)
      .innerJoin(activities, eq(activities.id, groupActivityPool.activityId))
      .where(eq(groupActivityPool.groupId, groupId));
    const drop = pooled.filter((a) => !fits(a)).map((a) => a.id);
    for (const b of chunk(drop, 50)) {
      await db.delete(groupActivityPool).where(and(eq(groupActivityPool.groupId, groupId), inArray(groupActivityPool.activityId, b)));
    }
  }

  const back = await db
    .select({ id: activities.id, lat: activities.lat, lng: activities.lng, priceBand: activities.priceBand })
    .from(activities)
    .where(
      and(
        ...baseWhere(settings, limits.bands),
        ...geoWhere(limits.circles),
        inArray(activities.id, db.select({ id: activityVotes.activityId }).from(activityVotes).where(eq(activityVotes.groupId, groupId))),
        notInArray(activities.id, db.select({ id: groupActivityPool.activityId }).from(groupActivityPool).where(eq(groupActivityPool.groupId, groupId))),
        notInArray(activities.id, db.select({ id: matches.activityId }).from(matches).where(eq(matches.groupId, groupId))),
      ),
    );
  const ids = back.filter(fits).map((a) => a.id);
  if (ids.length === 0) return;
  const last = await db
    .select({ m: sql<number>`coalesce(max(${groupActivityPool.sort}), -1)` })
    .from(groupActivityPool)
    .where(eq(groupActivityPool.groupId, groupId));
  const now = Math.floor(Date.now() / 1000);
  let sort = (last[0]?.m ?? -1) + 1;
  for (const b of chunk(ids, 20)) {
    await db.insert(groupActivityPool).values(b.map((activityId) => ({ groupId, activityId, sort: sort++, addedAt: now }))).onConflictDoNothing();
  }
}

/**
 * Indoor places around a point that fit the group's age and budget limits (the rainy-day suggestions). The chosen categories
 * are deliberately not applied: a group that picked only outdoor things would otherwise get nothing to move to.
 */
export async function indoorNearby(
  db: DB,
  settings: GroupSettings,
  latE6: number,
  lngE6: number,
  excludeIds: string[],
  radiusKm = 15,
): Promise<string[]> {
  const around = { ...settings, allActivities: 1 };
  const { bands } = await limitsFor(db, settings);
  const rows = await db
    .select({ id: activities.id, lat: activities.lat, lng: activities.lng })
    .from(activities)
    .where(
      and(
        ...baseWhere(around, bands),
        ...geoWhere([{ lat: latE6, lng: lngE6, radiusKm }]),
        eq(activities.indoorOutdoor, "indoor"),
        isNull(activities.eventEndsAt),
        ...(excludeIds.length ? [notInArray(activities.id, excludeIds)] : []),
      ),
    )
    .limit(200);
  const km = (r: { lat: number | null; lng: number | null }) =>
    r.lat == null || r.lng == null ? Infinity : haversineKm(latE6 / 1e6, lngE6 / 1e6, r.lat / 1e6, r.lng / 1e6);
  return rows
    .filter((r) => km(r) <= radiusKm)
    .sort((a, b) => km(a) - km(b))
    .map((r) => r.id);
}
