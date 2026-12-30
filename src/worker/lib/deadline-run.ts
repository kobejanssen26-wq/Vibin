/**
 * The deadline: reminders a day and two hours before (only to who isn't finished), and afterwards, without a match,
 * either a final with the three closest cards or — when chosen beforehand — the card with the most yes votes wins.
 */
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import type { Env } from "../env";
import { groupMembers, groupSettings, groups, matches } from "../db/schema";
import { reminderStage } from "./deadline";
import { enqueue } from "./outbox";
import { notifyUsers, notifyGroup, systemMessage } from "./notify";
import { cardTallies } from "./near";
import { runActivityMatch } from "./engine-run";
import { trackNow } from "./analytics";

const nowS = () => Math.floor(Date.now() / 1000);

/** Handle a passed deadline, once. Safe to call any time. */
export async function closeDeadline(db: DB, env: Env, groupId: string, now = nowS()): Promise<void> {
  const claimed = await db
    .update(groupSettings)
    .set({ finaleAt: now })
    .where(and(eq(groupSettings.groupId, groupId), isNull(groupSettings.finaleAt), isNotNull(groupSettings.deadlineAt), sql`${groupSettings.deadlineAt} <= ${now}`))
    .returning();
  const settings = claimed[0];
  if (!settings) return;
  const group = await db.query.groups.findFirst({ where: eq(groups.id, groupId) });
  if (!group || group.status !== "swiping") return;
  if (await db.query.matches.findFirst({ where: eq(matches.groupId, groupId) })) return;

  const best = (await cardTallies(db, groupId))[0];
  await trackNow(env, "deadline_passed", { groupId, props: { majority: settings.majorityWins === 1, candidate: !!best }, dedupeKey: `deadline:${groupId}:${settings.deadlineAt}` });
  if (settings.majorityWins === 1 && best) {
    await systemMessage(db, groupId, "Time is up: the activity with the most yes votes wins.");
    await runActivityMatch(db, env, groupId, best.activityId, null, { force: true });
    return;
  }
  await systemMessage(db, groupId, "Time is up: here is the final with the closest activities.");
  await notifyGroup(db, groupId, null, { kind: "finale", title: `The final for ${group.name}`, body: "Choose from the closest activities." });
}

/** Cron: reminders before a deadline and the final after it. */
export async function deadlineTick(db: DB, env: Env, now = nowS()): Promise<void> {
  const rows = await db
    .select({ groupId: groups.id, name: groups.name, deadlineAt: groupSettings.deadlineAt, finaleAt: groupSettings.finaleAt })
    .from(groupSettings)
    .innerJoin(groups, eq(groups.id, groupSettings.groupId))
    .where(and(eq(groups.status, "swiping"), isNotNull(groupSettings.deadlineAt), isNull(groupSettings.finaleAt)))
    .limit(500);
  for (const g of rows) {
    const deadlineAt = g.deadlineAt!;
    if (deadlineAt <= now) {
      await closeDeadline(db, env, g.groupId, now);
      continue;
    }
    const stage = reminderStage(deadlineAt, now);
    if (!stage) continue;
    const open = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, g.groupId), eq(groupMembers.status, "active"), isNull(groupMembers.doneAt)));
    const fresh = await enqueue(db, {
      userIds: open.map((m) => m.userId),
      groupId: g.groupId,
      kind: "deadline",
      key: `deadline${stage}:${g.groupId}:${deadlineAt}`,
      data: { stage },
      expiresAt: deadlineAt,
    });
    await notifyUsers(db, fresh, {
      kind: "deadline_reminder",
      title: stage === "2" ? `2 hours left to swipe for ${g.name}` : `One day left to swipe for ${g.name}`,
      data: { groupId: g.groupId },
    });
  }
}
