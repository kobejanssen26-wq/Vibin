/**
 * Which activities may a user ever see? One rule, used everywhere a user can meet an activity (the swipe deck, the queue, the catalogue list).
 *
 *  - it is active (not hidden by the owner or by the quality audit), and
 *  - there is a photo of the PLACE ITSELF: from its own website or one that was checked to show it. A stock picture of "a bowling alley" does
 *    not count (image_is_generic = 1), and neither does no picture at all. This was the owner's rule for the catalogue: no photo of the venue,
 *    no card. Admins still see everything, so such an activity can be fixed instead of lost.
 *
 * (A match or plan that already exists keeps working: the detail page of one activity only asks for "active".)
 */
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { activities } from "../db/schema";

export const hasOwnPhoto = () => and(isNotNull(activities.imageUrl), ne(activities.imageUrl, ""), eq(activities.imageIsGeneric, 0));

/** The WHERE part for "a user may be shown this activity". */
export const userVisible = () => and(eq(activities.active, 1), hasOwnPhoto());
