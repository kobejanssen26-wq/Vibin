/**
 * Guests: people who vote through an invite link with only a first name. A guest is a normal `users` row with is_guest = 1,
 * a fake ".invalid" address (mail refuses it) and no usable password, so groups, votes and matches work unchanged.
 */
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import type { Env } from "../env";
import {
  activityVotes,
  dateVotes,
  groupExpenses,
  groupExpenseShares,
  groupMembers,
  groupPayments,
  groupSettings,
  payoutAccounts,
  groups,
  guestTokens,
  messages,
  notificationPrefs,
  notifications,
  outbox,
  profiles,
  reviews,
  users,
  webPushSubs,
} from "../db/schema";
import { planAddons, planRoles, planSwapVotes, planVisits, pointsLedger, redemptions } from "../db/schema-rewards";
import { GUEST_EMAIL_DOMAIN, GUEST_KEEP_DAYS, TERMS_VERSION } from "@shared/constants";
import { newId, newSessionId } from "./id";
import { sha256Hex } from "./password";
import { recomputeMatches } from "./engine-run";
import { NO_WISHES } from "./wishes";
import { destroyAllSessions } from "./session";

/** Never a valid password hash, so no password can ever match a guest. */
const NO_PASSWORD = "!";
const MAX_LINKS_PER_GUEST = 10;
const nowS = () => Math.floor(Date.now() / 1000);

const DEFAULT_PREFS = JSON.stringify({ invites: true, joins: true, activityMatch: true, dateVoting: true, dateMatch: true, upcoming: true, messages: true });

export async function createGuestUser(db: DB, name: string, acceptedTerms = false): Promise<string> {
  const id = newId();
  const now = nowS();
  const email = `g-${id.toLowerCase()}-${newSessionId().slice(0, 6).toLowerCase()}@${GUEST_EMAIL_DOMAIN}`;
  await db.batch([
    db.insert(users).values({
      id, email, emailNormalized: email, passwordHash: NO_PASSWORD, isGuest: 1,
      ...(acceptedTerms ? { termsAcceptedAt: now, termsVersion: TERMS_VERSION } : {}),
      createdAt: now, updatedAt: now,
    }),
    db.insert(profiles).values({ userId: id, displayName: name, updatedAt: now }),
    db.insert(notificationPrefs).values({ userId: id, channels: DEFAULT_PREFS, updatedAt: now }),
  ]);
  return id;
}

/** A new personal link. Only the hash is stored, so the code can be shown this one time. */
export async function createGuestLink(db: DB, appUrl: string, userId: string, email: string | null = null): Promise<string> {
  const token = `${newSessionId()}${newSessionId().slice(0, 8)}`;
  await db.insert(guestTokens).values({ id: newId(), userId, tokenHash: await sha256Hex(token), email, createdAt: nowS() });
  // links sent by mail and links copied by hand are trimmed apart: a row of reminder mails never kills a saved link
  const all = await db
    .select({ id: guestTokens.id })
    .from(guestTokens)
    .where(and(eq(guestTokens.userId, userId), email ? isNotNull(guestTokens.email) : isNull(guestTokens.email)))
    .orderBy(asc(guestTokens.createdAt));
  const old = all.slice(0, Math.max(0, all.length - MAX_LINKS_PER_GUEST)).map((t) => t.id);
  if (old.length) await db.delete(guestTokens).where(inArray(guestTokens.id, old));
  // the code sits after "#": browsers never send that part to a server, so it stays out of logs and referrers
  return `${appUrl.replace(/\/+$/, "")}/terug#${token}`;
}

/** Sign-in with a personal link. Returns the guest's id and newest group, or null. */
export async function redeemGuestLink(db: DB, token: string): Promise<{ userId: string; groupId: string | null } | null> {
  const row = await db.query.guestTokens.findFirst({ where: eq(guestTokens.tokenHash, await sha256Hex(token)) });
  if (!row) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, row.userId) });
  if (!user || user.isGuest !== 1 || user.status !== "active") return null;
  const now = nowS();
  await db.update(guestTokens).set({ lastUsedAt: now }).where(eq(guestTokens.id, row.id));
  await db.update(users).set({ updatedAt: now }).where(eq(users.id, user.id));
  // Opening the link from the mail proves the address is theirs. The address is matched inside the UPDATE itself, so changing it
  // at the same moment can never get another address marked as confirmed.
  if (row.email) {
    await db
      .update(users)
      .set({ contactEmailVerifiedAt: now })
      .where(and(eq(users.id, user.id), eq(users.contactEmail, row.email), isNull(users.contactEmailVerifiedAt)));
  }
  const membership = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, user.id), inArray(groupMembers.status, ["active", "inactive"])))
    .orderBy(sql`coalesce(${groupMembers.lastActiveAt}, ${groupMembers.joinedAt}) desc`)
    .limit(1);
  return { userId: user.id, groupId: membership[0]?.groupId ?? null };
}

/**
 * Take the name and address away from a guest. Votes and thumbs stay (the history of the group stays right), memberships end.
 * The sentence after an activity, the browser notification address and the log of messages sent go too.
 */
export async function anonymizeGuest(db: DB, env: Env, userId: string): Promise<void> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user || user.isGuest !== 1) return;
  const mine = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), inArray(groupMembers.status, ["active", "inactive"])));
  const now = nowS();
  await db.batch([
    db.update(users).set({ status: "deleted", contactEmail: null, contactEmailVerifiedAt: null, updatedAt: now }).where(eq(users.id, userId)),
    db.update(profiles).set({ displayName: "Gast", avatarKey: null, updatedAt: now }).where(eq(profiles.userId, userId)),
    db.delete(guestTokens).where(eq(guestTokens.userId, userId)),
    db.delete(webPushSubs).where(eq(webPushSubs.userId, userId)),
    db.delete(outbox).where(eq(outbox.userId, userId)),
    db.update(reviews).set({ comment: null }).where(eq(reviews.userId, userId)),
    db.delete(notifications).where(eq(notifications.userId, userId)),
    db.delete(notifications).where(sql`json_extract(${notifications.data}, '$.memberId') = ${userId}`),
    db.update(messages).set({ body: "Gast joined the group." }).where(sql`${messages.kind} = 'system' and json_extract(${messages.meta}, '$.userId') = ${userId}`),
    db.update(groupMembers).set({ status: "left" }).where(and(eq(groupMembers.userId, userId), inArray(groupMembers.status, ["active", "inactive"]))),
    // where they started from is theirs: gone, also from groups they had already left
    db.update(groupMembers).set(NO_WISHES).where(eq(groupMembers.userId, userId)),
    // their bank account goes; the ledger of their groups stays, under "Gast"
    db.delete(payoutAccounts).where(eq(payoutAccounts.userId, userId)),
    db.update(groupSettings).set({ surpriseFor: null }).where(eq(groupSettings.surpriseFor, userId)),
  ]);
  await destroyAllSessions(env, userId);
  for (const m of mine) await recomputeMatches(db, env, m.groupId, userId);
}

/** A guest's costs and payments become the account's (in the groups the account is now in). */
async function moveLedger(db: DB, guestId: string, userId: string): Promise<void> {
  const mine = sql`select group_id from ${groupMembers} where user_id = ${userId} and status in ('active', 'inactive')`;
  const theirExpenses = sql`select id from ${groupExpenses} where group_id in (${mine})`;
  // both had a part in one cost: the parts are added up
  await db.run(sql`update ${groupExpenseShares} set share_cents = share_cents + (select g.share_cents from ${groupExpenseShares} g where g.expense_id = ${groupExpenseShares}.expense_id and g.user_id = ${guestId})
    where user_id = ${userId} and expense_id in (${theirExpenses}) and expense_id in (select expense_id from ${groupExpenseShares} where user_id = ${guestId})`);
  await db.run(sql`delete from ${groupExpenseShares} where user_id = ${guestId} and expense_id in (${theirExpenses}) and expense_id in (select expense_id from ${groupExpenseShares} where user_id = ${userId})`);
  await db.run(sql`update ${groupExpenseShares} set user_id = ${userId} where user_id = ${guestId} and expense_id in (${theirExpenses})`);
  await db.run(sql`update ${groupExpenses} set paid_by = ${userId} where paid_by = ${guestId} and group_id in (${mine})`);
  await db.run(sql`update ${groupExpenses} set created_by = ${userId} where created_by = ${guestId} and group_id in (${mine})`);
  await db.run(sql`update ${groupPayments} set from_user = ${userId} where from_user = ${guestId} and group_id in (${mine})`);
  await db.run(sql`update ${groupPayments} set to_user = ${userId} where to_user = ${guestId} and group_id in (${mine})`);
  await db.run(sql`update ${groupPayments} set created_by = ${userId} where created_by = ${guestId} and group_id in (${mine})`);
  await db.run(sql`delete from ${groupPayments} where from_user = to_user and group_id in (${mine})`);
  // their bank account too, unless the account already has one
  await db.run(sql`update or ignore ${payoutAccounts} set user_id = ${userId} where user_id = ${guestId}`);
}

/** Cron: anonymise guests who have not been seen for GUEST_KEEP_DAYS. */
export async function anonymizeStaleGuests(db: DB, env: Env, now = nowS()): Promise<number> {
  const cutoff = now - GUEST_KEEP_DAYS * 86400;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      sql`${users.isGuest} = 1 and ${users.status} = 'active' and ${users.updatedAt} < ${cutoff}
        and not exists (select 1 from group_members gm where gm.user_id = users.id and coalesce(gm.last_active_at, gm.joined_at) >= ${cutoff})`,
    )
    .limit(100);
  for (const r of rows) await anonymizeGuest(db, env, r.id);
  return rows.length;
}

/**
 * A guest signs in to an account they already had: their groups and votes move over to it. Where the account is already in
 * a group, its own votes win and the guest row disappears.
 */
export async function mergeGuest(db: DB, env: Env, guestId: string, userId: string): Promise<void> {
  const guest = await db.query.users.findFirst({ where: eq(users.id, guestId) });
  if (!guest || guest.isGuest !== 1 || guest.status !== "active" || guestId === userId) return;
  const theirs = await db.select().from(groupMembers).where(eq(groupMembers.userId, guestId));
  for (const m of theirs) {
    if (m.status === "removed") continue; // a removed guest must not slip back in this way
    const existing = await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, m.groupId), eq(groupMembers.userId, userId)) });
    if (existing?.status === "removed") continue;
    await db.run(sql`update or ignore ${activityVotes} set user_id = ${userId} where user_id = ${guestId} and group_id = ${m.groupId}`);
    await db.run(sql`update or ignore ${dateVotes} set user_id = ${userId} where user_id = ${guestId} and match_id in (select id from matches where group_id = ${m.groupId})`);
    await db.run(sql`update or ignore ${reviews} set user_id = ${userId} where user_id = ${guestId} and group_id = ${m.groupId}`);
    // "who does what", "we went" and the rainy-day choice on this group's plans (a driver keeps their riders)
    for (const t of [planVisits, planRoles, planSwapVotes]) {
      await db.run(sql`update or ignore ${t} set user_id = ${userId} where user_id = ${guestId} and plan_id in (select id from plans where group_id = ${m.groupId})`);
    }
    await db.run(sql`update ${planRoles} set driver_id = ${userId} where driver_id = ${guestId} and plan_id in (select id from plans where group_id = ${m.groupId})`);
    await db.run(sql`update ${planAddons} set added_by = ${userId} where added_by = ${guestId} and plan_id in (select id from plans where group_id = ${m.groupId})`);
    if (existing) {
      await db.delete(groupMembers).where(eq(groupMembers.id, m.id));
    } else {
      await db.update(groupMembers).set({ userId }).where(eq(groupMembers.id, m.id));
    }
    await recomputeMatches(db, env, m.groupId, userId);
  }
  // what they paid and still owe moves with them
  await moveLedger(db, guestId, userId);
  // points and codes are the person's own, not the group's
  await db.run(sql`update or ignore ${pointsLedger} set user_id = ${userId} where user_id = ${guestId}`);
  await db.run(sql`update ${redemptions} set user_id = ${userId} where user_id = ${guestId}`);
  await anonymizeGuest(db, env, guestId);
}
