/**
 * Which activities may a user ever see? One rule, used everywhere a user can meet an activity (the swipe deck, the queue, the catalogue list).
 *
 *  - it is active (not hidden by the owner or by the quality audit), and
 *  - it is no gambling or adult-only business (see ADULT_ONLY_WORDS), and
 *  - there is a photo of the PLACE ITSELF: from its own website or one that was checked to show it. A stock picture of "a bowling alley" does
 *    not count (image_is_generic = 1), and neither does no picture at all. This was the owner's rule for the catalogue: no photo of the venue,
 *    no card. Admins still see everything, so such an activity can be fixed instead of lost.
 *
 * (A match or plan that already exists keeps working: the detail page of one activity only asks for "active".)
 */
import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { activities } from "../db/schema";

export const hasOwnPhoto = () => and(isNotNull(activities.imageUrl), ne(activities.imageUrl, ""), eq(activities.imageIsGeneric, 0));

/**
 * Never shown to members, whatever photo they have: gambling places (Belgium bans advertising for games of chance, and playing is 21+) and
 * adult-only shops and clubs (members can be 13). The catalogue clean-up removes them; this keeps one that slips back in out of sight.
 * Words in the name, in lower case. A wrong hit only hides a card: admins still see it.
 */
export const ADULT_ONLY_WORDS = ["casino", "golden palace", "madison", "ladbrokes", "wedkantoor", "bookmaker", "sexshop", "sex shop", "sexy world", "erotic", "erotiek", "striptease"];

export const isAdultOnly = (title: string): boolean => ADULT_ONLY_WORDS.some((w) => title.toLowerCase().includes(w));

/** The words are fixed text from this file (never from a visitor) and are written into the SQL, so they cost none of D1's 100 bound values. */
export const notAdultOnly = () => and(...ADULT_ONLY_WORDS.map((w) => sql`lower(${activities.title}) NOT LIKE ${sql.raw(`'%${w}%'`)}`));

/**
 * Alcohol activities often have no minimum age in the catalogue. For a group whose youngest person is too young for them, the kind of
 * activity decides (Belgium: no beer or wine under 16, no spirits under 18). Words in the subcategory, lower case.
 */
export const ALCOHOL_WORDS: Record<16 | 18, string[]> = {
  16: ["brew", "brouw", "beer", "bier", "wine", "wijn", "vineyard"],
  18: ["distill", "stokerij", "jenever", "whisky", "whiskey", "cocktail", " gin ", " rum "],
};

export const alcoholWordsFor = (youngestAge: number): string[] => [...(youngestAge < 16 ? ALCOHOL_WORDS[16] : []), ...(youngestAge < 18 ? ALCOHOL_WORDS[18] : [])];

/** Fixed text from this file, written into the SQL (see notAdultOnly). Undefined when nothing has to be left out. */
export const noAlcoholUnderAge = (youngestAge: number) =>
  and(...alcoholWordsFor(youngestAge).map((w) => sql`(' ' || lower(coalesce(${activities.subcategory}, '')) || ' ') NOT LIKE ${sql.raw(`'%${w}%'`)}`));

/** The WHERE part for "a user may be shown this activity". */
/** A live event card disappears the moment the event is over (ordinary activities have no end). */
export const notEnded = () => or(isNull(activities.eventEndsAt), sql`${activities.eventEndsAt} > unixepoch()`);

export const userVisible = () => and(eq(activities.active, 1), hasOwnPhoto(), notAdultOnly(), notEnded());
