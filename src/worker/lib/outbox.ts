/**
 * Messages by e-mail and web push. Something happens → a row per person and channel (a unique key, so never twice) →
 * `flushOutbox` sends what is allowed right now:
 *   - nothing between 22:00 and 08:00 (Belgium); it waits
 *   - at most 2 mails per person per day, and only a match or plan may be the second one
 *   - at most DAILY_MAIL_CAP mails a day for the whole site (the mail service allows 100 a day, shared with sign-in mails)
 *   - only to a confirmed address, only when that kind is not switched off, one switch in the Command Center stops all mails
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import type { DB } from "../db/client";
import type { Env } from "../env";
import { groupMembers, groups, notificationPrefs, outbox, users, webPushSubs } from "../db/schema";
import { newId } from "./id";
import { companyLine } from "@shared/company";
import { chunk, rowsPerInsert } from "./chunk";
import { isQuietHour, startOfBrusselsDay } from "./deadline";
import { deliverEmail } from "./email";
import { getSetting, SETTINGS } from "./system-settings";
import { signOptOut } from "./outreach-core";
import { createGuestLink } from "./guests";
import { isMailableAddress } from "./signup-mail";
import { sendWebPush } from "./webpush";
import { pushToUsers } from "./push";
import { composeMessage, type MessageData } from "./outbox-text";

export type MessageKind = "match" | "near" | "deadline" | "plan" | "after";
export const MESSAGE_KINDS: MessageKind[] = ["match", "near", "deadline", "plan", "after"];
const PRIORITY: MessageKind[] = ["match", "plan"];
const MAILS_PER_PERSON = 2;
export const DAILY_MAIL_CAP = 60;
const nowS = () => Math.floor(Date.now() / 1000);

let waiting = false;
/** True (once) when something was queued since the last look: the request that queued it sends it after answering. */
export function takePending(): boolean {
  const was = waiting;
  waiting = false;
  return was;
}

/**
 * Queue one message per person and channel. Returns the people for whom this is new (never told before about this key).
 */
export async function enqueue(
  db: DB,
  o: { userIds: string[]; groupId: string; kind: MessageKind; key: string; data: MessageData; expiresAt?: number },
): Promise<string[]> {
  const now = nowS();
  const rows = o.userIds.flatMap((userId) =>
    (["mail", "push"] as const).map((channel) => ({
      id: newId(),
      userId,
      groupId: o.groupId,
      channel,
      kind: o.kind,
      dedupeKey: `${channel}:${o.key}:${userId}`,
      data: JSON.stringify(o.data),
      expiresAt: o.expiresAt ?? now + 2 * 86400,
      createdAt: now,
    })),
  );
  const fresh = new Set<string>();
  for (const b of chunk(rows, rowsPerInsert(9))) {
    const made = await db.insert(outbox).values(b).onConflictDoNothing().returning({ userId: outbox.userId });
    for (const m of made) fresh.add(m.userId);
  }
  if (fresh.size) waiting = true;
  return [...fresh];
}

const prefsOf = (raw: string | undefined): Record<string, boolean> => {
  try {
    return JSON.parse(raw ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
};

export async function flushOutbox(env: Env, now = nowS()): Promise<{ sent: number; skipped: number }> {
  const result = { sent: 0, skipped: 0 };
  // OUTBOX_ANY_HOUR exists for the local test suite only (it may run at night)
  if (isQuietHour(now) && !(env.APP_ENV === "development" && env.OUTBOX_ANY_HOUR === "1")) return result;
  const db = createDb(env);
  const open = await db
    .select()
    .from(outbox)
    .where(sql`${outbox.sentAt} is null and ${outbox.skippedAt} is null and (${outbox.claimedAt} is null or ${outbox.claimedAt} < ${now - 600})`)
    .orderBy(sql`case ${outbox.kind} when 'match' then 0 when 'plan' then 1 when 'deadline' then 2 when 'near' then 3 else 4 end`, outbox.createdAt)
    .limit(100);
  if (open.length === 0) return result;

  const mailsOff = (await getSetting(env, SETTINGS.notificationMails)) === "0";
  const today = startOfBrusselsDay(now);
  const count = async (where: ReturnType<typeof sql>) =>
    (await db.select({ n: sql<number>`count(*)` }).from(outbox).where(where))[0]?.n ?? 0;
  let mailsToday = await count(sql`${outbox.channel} = 'mail' and ${outbox.sentAt} >= ${today}`);

  const skip = async (id: string, reason: string) => {
    result.skipped++;
    await db.update(outbox).set({ skippedAt: now, skipReason: reason, claimedAt: null }).where(eq(outbox.id, id));
  };

  for (const row of open) {
    if (row.channel === "mail" && !mailsOff && mailsToday >= DAILY_MAIL_CAP) continue; // tomorrow, if still useful
    const claimed = await db
      .update(outbox)
      .set({ claimedAt: now })
      .where(sql`${outbox.id} = ${row.id} and ${outbox.sentAt} is null and ${outbox.skippedAt} is null and (${outbox.claimedAt} is null or ${outbox.claimedAt} < ${now - 600})`)
      .returning({ id: outbox.id });
    if (claimed.length === 0) continue;

    if (row.expiresAt != null && row.expiresAt < now) {
      await skip(row.id, "too late");
      continue;
    }
    const [user, prefRow, group, member] = await Promise.all([
      db.query.users.findFirst({ where: eq(users.id, row.userId) }),
      db.query.notificationPrefs.findFirst({ where: eq(notificationPrefs.userId, row.userId) }),
      row.groupId ? db.query.groups.findFirst({ where: eq(groups.id, row.groupId) }) : undefined,
      row.groupId ? db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, row.groupId), eq(groupMembers.userId, row.userId)) }) : undefined,
    ]);
    if (!user || user.status !== "active" || !group || group.status === "archived" || !member || (member.status !== "active" && member.status !== "inactive")) {
      await skip(row.id, "no longer in the group");
      continue;
    }
    if (row.kind === "deadline" && (member.doneAt != null || member.status !== "active")) {
      await skip(row.id, "already done");
      continue;
    }
    const prefs = prefsOf(prefRow?.channels);
    if (prefs[`n_${row.kind}`] === false) {
      await skip(row.id, "switched off");
      continue;
    }
    // one "almost" message a day per person
    if (row.kind === "near" && (await count(sql`${outbox.userId} = ${row.userId} and ${outbox.kind} = 'near' and ${outbox.channel} = ${row.channel} and ${outbox.sentAt} >= ${today}`)) > 0) {
      await skip(row.id, "one a day");
      continue;
    }
    const data = JSON.parse(row.data) as MessageData;

    if (row.channel === "push") {
      const subs = await db.select().from(webPushSubs).where(eq(webPushSubs.userId, row.userId));
      const msg = composeMessage(row.kind, user.lang, { ...data, groupName: group.name }, row.groupId!);
      let delivered = false;
      const gone: string[] = [];
      for (const s of subs) {
        const r = await sendWebPush(env, s, { title: msg.title, body: msg.body, url: msg.path, tag: `${row.kind}:${row.groupId}` });
        if (r === "sent") delivered = true;
        if (r === "gone") gone.push(s.id);
      }
      if (gone.length) await db.delete(webPushSubs).where(inArray(webPushSubs.id, gone));
      // the phone app, with the same words and the same page to open
      if (await pushToUsers(db, [row.userId], { kind: row.kind, title: msg.title, body: msg.body, data: { groupId: row.groupId, url: msg.path } })) delivered = true;
      if (delivered) {
        result.sent++;
        await db.update(outbox).set({ sentAt: now, claimedAt: null }).where(eq(outbox.id, row.id));
      } else await skip(row.id, "no browser or app");
      continue;
    }

    if (mailsOff) {
      await skip(row.id, "mails switched off");
      continue;
    }
    if (prefs.mail_all === false || prefs[`mail_${row.kind}`] === false) {
      await skip(row.id, "switched off");
      continue;
    }
    const address = user.isGuest ? (user.contactEmailVerifiedAt ? user.contactEmail : null) : user.emailVerifiedAt ? user.email : null;
    // test addresses never leave the building in production
    if (!address || (env.APP_ENV === "production" && !isMailableAddress(address))) {
      await skip(row.id, "no confirmed address");
      continue;
    }
    const mine = await count(sql`${outbox.userId} = ${row.userId} and ${outbox.channel} = 'mail' and ${outbox.sentAt} >= ${today}`);
    const allowed = PRIORITY.includes(row.kind) ? MAILS_PER_PERSON : MAILS_PER_PERSON - 1;
    if (mine >= allowed) {
      // a match or plan waits for tomorrow; the rest would be old news by then
      if (PRIORITY.includes(row.kind)) await db.update(outbox).set({ claimedAt: null }).where(eq(outbox.id, row.id));
      else await skip(row.id, "two mails a day");
      continue;
    }
    const msg = composeMessage(row.kind, user.lang, { ...data, groupName: group.name }, row.groupId!);
    const base = env.APP_URL.replace(/\/+$/, "");
    // a guest has no password: their mail carries a personal link, which lands in their group
    const link = user.isGuest ? await createGuestLink(db, env.APP_URL, user.id, user.contactEmail) : `${base}${msg.path}`;
    const off = env.ENCRYPTION_KEY ? `${base}/optout/n/${await signOptOut(env.ENCRYPTION_KEY, `nm:${user.id}:${row.kind}`)}` : `${base}/settings`;
    const sent = await deliverEmail(env, {
      from: env.EMAIL_FROM || "VIBIN <noreply@vibin.be>",
      to: address,
      originalTo: address,
      replyTo: "contact@vibin.be",
      subject: msg.title,
      text: `${msg.body}\n\n${msg.open}: ${link}\n\n${msg.unsubscribe}: ${off}${companyLine() ? `\n\n${companyLine()}` : ""}`,
      headers: { "List-Unsubscribe": `<${off}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      idempotencyKey: `notify-${row.id}`,
    });
    if (sent.ok) {
      result.sent++;
      mailsToday++;
      await db.update(outbox).set({ sentAt: now, claimedAt: null }).where(eq(outbox.id, row.id));
    } else if (sent.retryable) {
      await db.update(outbox).set({ claimedAt: null }).where(eq(outbox.id, row.id));
    } else await skip(row.id, sent.error.slice(0, 120));
  }
  return result;
}
