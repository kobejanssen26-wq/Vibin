/**
 * Blocking: a person stops seeing what somebody else writes in their groups (chat messages and the "how was it" sentences) and no longer gets
 * notifications about what that person does. It is private (the other person is not told) and it never changes the group itself.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../db/client";
import { groupMembers, userBlocks } from "../db/schema";

/** More than this is not a person being careful, it is a list being misused. */
export const MAX_BLOCKS = 200;

/** The people this person has blocked. */
export async function blockedIds(db: DB, userId: string): Promise<string[]> {
  const rows = await db.select({ id: userBlocks.blockedId }).from(userBlocks).where(eq(userBlocks.blockerId, userId));
  return rows.map((r) => r.id);
}

/** Which of these people have blocked `userId` (used to leave them out of notifications about what `userId` does). */
export async function blockersAmong(db: DB, userId: string, among: string[]): Promise<Set<string>> {
  if (among.length === 0) return new Set();
  const rows = await db
    .select({ id: userBlocks.blockerId })
    .from(userBlocks)
    .where(and(eq(userBlocks.blockedId, userId), inArray(userBlocks.blockerId, among)));
  return new Set(rows.map((r) => r.id));
}

/**
 * People only meet in VIBIN through a group, so blocking is limited to somebody the person has shared a group with (any status: a person who
 * was removed can still have said things that are in the chat). This keeps the list from being used to find out which ids exist.
 */
export async function sharesAGroup(db: DB, a: string, b: string): Promise<boolean> {
  const mine = db.select({ g: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, a));
  const rows = await db
    .select({ g: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, b), inArray(groupMembers.groupId, mine)))
    .limit(1);
  return rows.length > 0;
}
