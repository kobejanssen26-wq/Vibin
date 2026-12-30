/**
 * Cards that are close to a match: who said yes, who said no, who hasn't voted. Only members that count are considered.
 */
import { and, asc, eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { activities, activityVotes, groupActivityPool, matches } from "../db/schema";
import { activeMemberIds } from "./access";
import { userVisible } from "./visibility";
import { nearThreshold } from "@shared/constants";

export interface NearCard {
  activityId: string;
  title: string;
  yes: string[];
  no: string[];
  total: number;
  supers: number;
  sort: number;
}

/** "Almost": enough yes, but not everyone. */
export function isNear(c: NearCard): boolean {
  const need = nearThreshold(c.total);
  return need != null && c.yes.length >= need && c.yes.length < c.total;
}

/** Every unmatched card with at least one yes, best first. */
export async function cardTallies(db: DB, groupId: string): Promise<NearCard[]> {
  const members = new Set(await activeMemberIds(db, groupId));
  const rows = await db
    .select({ activityId: activityVotes.activityId, userId: activityVotes.userId, value: activityVotes.value, sort: groupActivityPool.sort, title: activities.title })
    .from(activityVotes)
    .innerJoin(groupActivityPool, and(eq(groupActivityPool.groupId, activityVotes.groupId), eq(groupActivityPool.activityId, activityVotes.activityId)))
    .innerJoin(activities, eq(activities.id, activityVotes.activityId))
    .where(and(eq(activityVotes.groupId, groupId), userVisible()))
    .orderBy(asc(groupActivityPool.sort));
  const matched = new Set((await db.select({ a: matches.activityId }).from(matches).where(eq(matches.groupId, groupId))).map((m) => m.a));
  const cards = new Map<string, NearCard>();
  for (const r of rows) {
    if (matched.has(r.activityId) || !members.has(r.userId)) continue;
    const card = cards.get(r.activityId) ?? { activityId: r.activityId, title: r.title, yes: [], no: [], total: members.size, supers: 0, sort: r.sort };
    (r.value === "nope" ? card.no : card.yes).push(r.userId);
    if (r.value === "superlike") card.supers++;
    cards.set(r.activityId, card);
  }
  return [...cards.values()]
    .filter((c) => c.yes.length > 0)
    .sort((a, b) => b.yes.length - a.yes.length || b.supers - a.supers || a.sort - b.sort);
}
