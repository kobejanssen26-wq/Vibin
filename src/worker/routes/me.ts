import { Hono } from "hono";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import {
  activityVotes,
  dateVotes,
  emailTokens,
  groupMembers,
  groupSettings,
  groups,
  messages,
  notificationPrefs,
  notifications,
  plans,
  profiles,
  pushTokens,
  userBlocks,
  users,
  webPushSubs,
  reviews,
  passkeys,
  userIdentities,
} from "../db/schema";
import { planAddons, planRoles, planSwapVotes, planVisits, pointsLedger, redemptions } from "../db/schema-rewards";
import { emailSchema, parseBody, passwordSchema } from "../lib/validate";
import { loadMe } from "../lib/me";
import { planRowToDTO } from "../lib/plan-view";
import { AppError, badRequest, notFound } from "../lib/errors";
import { confirmOwner, hasPassword, sendConfirmCode } from "../lib/accounts";
import { hashPassword, sha256Hex } from "../lib/password";
import { destroyAllSessions } from "../lib/session";
import { clearSessionCookie } from "../lib/cookies";
import { newId } from "../lib/id";
import { accountMail, mailLang, sendEmail } from "../lib/email";
import { isPushEndpoint, vapidKeys } from "../lib/webpush";
import { rateLimit } from "../lib/ratelimit";
import { sniffImageType } from "../lib/image-sniff";
import { blockedIds, MAX_BLOCKS, sharesAGroup } from "../lib/blocks";
import { canStorePayout, readPayout, removePayout, writePayout } from "../lib/payout";
import { cleanIban } from "@shared/money";
import { twoStepSince } from "../lib/two-step";
import { toPublicUser } from "../lib/dto";
import type { NotificationDTO } from "@shared/types";
import { LIMITS } from "@shared/constants";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

app.get("/", async (c) => {
  const db = createDb(c.env);
  return c.json({ user: await loadMe(db, uid(c)) });
});

app.patch("/", async (c) => {
  const body = await parseBody(
    c,
    z.object({
      displayName: z
        .string()
        .trim()
        .min(LIMITS.displayName.min)
        .max(LIMITS.displayName.max)
        .optional(),
      age: z.number().int().min(13).max(120).nullable().optional(),
      locationLabel: z.string().trim().max(120).nullable().optional(),
      bio: z.string().trim().max(LIMITS.bio.max).nullable().optional(),
    }),
  );
  const db = createDb(c.env);
  await db
    .update(profiles)
    .set({ ...body, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(profiles.userId, uid(c)));
  return c.json({ user: await loadMe(db, uid(c)) });
});

app.post("/avatar", async (c) => {
  if (!c.env.MEDIA) {
    throw new AppError(
      503,
      "unavailable",
      "Photo uploads aren't enabled on this deployment yet.",
    );
  }
  await rateLimit(c.env, "avatar", uid(c), 10, 3600);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("No file uploaded.");
  if (file.size > 5 * 1024 * 1024) throw badRequest("Image must be under 5 MB.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw badRequest("Use a JPEG, PNG or WebP image.");
  }
  // Trust the bytes, not the label the browser put on them: the stored type comes from the content itself.
  const bytes = await file.arrayBuffer();
  const real = sniffImageType(new Uint8Array(bytes));
  if (!real) throw badRequest("That file isn't a valid JPEG, PNG or WebP image.");
  const ext = real.split("/")[1]!.replace("jpeg", "jpg");
  const key = `avatars/${uid(c)}/${newId()}.${ext}`;
  await c.env.MEDIA!.put(key, bytes, {
    httpMetadata: { contentType: real },
  });
  const db = createDb(c.env);
  await db
    .update(profiles)
    .set({ avatarKey: key, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(profiles.userId, uid(c)));
  return c.json({ user: await loadMe(db, uid(c)) });
});

/* --------------------------- notifications ---------------------------- */
app.get("/notifications", async (c) => {
  const db = createDb(c.env);
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, uid(c)))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  const dto: NotificationDTO[] = rows.map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    data: JSON.parse(n.data) as Record<string, unknown>,
    read: n.readAt != null,
    createdAt: n.createdAt,
  }));
  return c.json({ notifications: dto, unread: dto.filter((n) => !n.read).length });
});

app.post("/notifications/read", async (c) => {
  const body = await parseBody(
    c,
    z.object({ ids: z.array(z.string()).max(200).optional() }),
  );
  const db = createDb(c.env);
  const now = Math.floor(Date.now() / 1000);
  const cond = body.ids?.length
    ? and(eq(notifications.userId, uid(c)), inArray(notifications.id, body.ids))
    : eq(notifications.userId, uid(c));
  await db.update(notifications).set({ readAt: now }).where(cond);
  return c.json({ ok: true });
});

app.get("/notification-prefs", async (c) => {
  const db = createDb(c.env);
  const row = await db.query.notificationPrefs.findFirst({
    where: eq(notificationPrefs.userId, uid(c)),
  });
  return c.json({ prefs: JSON.parse(row?.channels ?? "{}") });
});

app.put("/notification-prefs", async (c) => {
  const body = await parseBody(c, z.record(z.string().max(40), z.boolean()));
  const db = createDb(c.env);
  const row = await db.query.notificationPrefs.findFirst({ where: eq(notificationPrefs.userId, uid(c)) });
  // merged, so an app that doesn't know the newer switches leaves them alone
  const next: Record<string, boolean> = { ...(JSON.parse(row?.channels ?? "{}") as Record<string, boolean>), ...body };
  // switching a kind back on also undoes an "unsubscribe" from a mail
  for (const [k, v] of Object.entries(body)) if (v && k.startsWith("n_")) delete next[`mail_${k.slice(2)}`];
  const channels = JSON.stringify(next);
  await db
    .insert(notificationPrefs)
    .values({ userId: uid(c), channels, updatedAt: Math.floor(Date.now() / 1000) })
    .onConflictDoUpdate({ target: notificationPrefs.userId, set: { channels, updatedAt: Math.floor(Date.now() / 1000) } });
  return c.json({ prefs: next });
});

/* --------------------------- web push (browser) --------------------- */
app.get("/push-key", async (c) => c.json({ publicKey: (await vapidKeys(c.env))?.publicKey ?? null }));

app.post("/web-push", async (c) => {
  await rateLimit(c.env, "web-push", uid(c), 30, 3600);
  const body = await parseBody(
    c,
    z.object({ endpoint: z.string().max(600), keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(40) }) }),
  );
  if (!isPushEndpoint(body.endpoint)) throw badRequest("This browser's notification service isn't supported.");
  const db = createDb(c.env);
  const row = { userId: uid(c), p256dh: body.keys.p256dh, auth: body.keys.auth };
  await db
    .insert(webPushSubs)
    .values({ id: newId(), endpoint: body.endpoint, ...row })
    .onConflictDoUpdate({ target: webPushSubs.endpoint, set: row });
  // at most a handful of browsers per person
  const mine = await db.select({ id: webPushSubs.id }).from(webPushSubs).where(eq(webPushSubs.userId, uid(c))).orderBy(desc(webPushSubs.createdAt));
  if (mine.length > 8) await db.delete(webPushSubs).where(inArray(webPushSubs.id, mine.slice(8).map((s) => s.id)));
  return c.json({ ok: true });
});

app.delete("/web-push", async (c) => {
  const body = await parseBody(c, z.object({ endpoint: z.string().max(600) }));
  await createDb(c.env).delete(webPushSubs).where(and(eq(webPushSubs.endpoint, body.endpoint), eq(webPushSubs.userId, uid(c))));
  return c.json({ ok: true });
});

/* Messages only go to a confirmed address: ask for the confirmation mail again. */
app.post("/verify-email", async (c) => {
  await rateLimit(c.env, "verify-again", uid(c), 3, 3600);
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({ where: eq(users.id, uid(c)) });
  if (!user) throw notFound();
  if (user.emailVerifiedAt == null) {
    const now = Math.floor(Date.now() / 1000);
    const token = crypto.randomUUID();
    await db.insert(emailTokens).values({ id: newId(), userId: user.id, kind: "verify", tokenHash: await sha256Hex(token), expiresAt: now + 24 * 3600, createdAt: now });
    await sendEmail(c.env, { to: user.email, ...accountMail("verify", mailLang(c.req.header("x-vibin-lang")), `${c.env.APP_URL}/verify-email?token=${token}`) });
  }
  return c.json({ ok: true });
});

/* ----------------------- push notification tokens ------------------- */
/** Register (or refresh) this device's Expo push token. Idempotent. */
app.post("/push-tokens", async (c) => {
  const body = await parseBody(
    c,
    z.object({
      token: z.string().trim().min(1).max(400),
      platform: z.enum(["ios", "android", "web"]),
      deviceName: z.string().trim().max(120).nullish(),
    }),
  );
  const db = createDb(c.env);
  const now = Math.floor(Date.now() / 1000);
  await db
    .insert(pushTokens)
    .values({
      id: newId(),
      userId: uid(c),
      token: body.token,
      platform: body.platform,
      deviceName: body.deviceName ?? null,
      createdAt: now,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: pushTokens.token,
      set: { userId: uid(c), platform: body.platform, lastSeenAt: now },
    });
  return c.json({ ok: true });
});

/** Drop this device's token (called on sign-out). */
app.delete("/push-tokens", async (c) => {
  const body = await parseBody(c, z.object({ token: z.string().min(1).max(400) }));
  const db = createDb(c.env);
  await db.delete(pushTokens).where(and(eq(pushTokens.token, body.token), eq(pushTokens.userId, uid(c))));
  return c.json({ ok: true });
});

/* ----------------------- plans across all groups -------------------- */
/** Every plan from a group the user is in — for the mobile "Plans" tab. */
app.get("/plans", async (c) => {
  const db = createDb(c.env);
  const memberships = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.userId, uid(c)),
        inArray(groupMembers.status, ["active", "inactive"]),
      ),
    );
  const groupIds = memberships.map((m) => m.groupId);
  if (groupIds.length === 0) return c.json({ plans: [] });

  const rows = await db
    .select()
    .from(plans)
    .where(inArray(plans.groupId, groupIds))
    .orderBy(desc(plans.createdAt))
    .limit(100);

  const dtos = await Promise.all(
    rows.map((p) => planRowToDTO(db, p, c.env.APP_URL)),
  );
  // upcoming first (nulls / past last), then most-recently created
  dtos.sort((a, b) => {
    const now = Math.floor(Date.now() / 1000);
    const av = a.startsAt && a.startsAt >= now ? a.startsAt : Infinity;
    const bv = b.startsAt && b.startsAt >= now ? b.startsAt : Infinity;
    return av - bv;
  });
  return c.json({ plans: dtos });
});

/* ------------------------------ blocking -------------------------------- */
/** The people you blocked, newest first. */
app.get("/blocks", async (c) => {
  const db = createDb(c.env);
  const rows = await db
    .select({ userId: userBlocks.blockedId, at: userBlocks.createdAt, displayName: profiles.displayName, avatarKey: profiles.avatarKey })
    .from(userBlocks)
    .innerJoin(profiles, eq(profiles.userId, userBlocks.blockedId))
    .where(eq(userBlocks.blockerId, uid(c)))
    .orderBy(desc(userBlocks.createdAt));
  return c.json({ blocks: rows.map((r) => ({ ...toPublicUser(r), blockedAt: r.at })) });
});

/** Stop seeing what somebody writes (and stop hearing about what they do). Private: they are not told. */
app.post("/blocks", async (c) => {
  await rateLimit(c.env, "block", uid(c), 60, 3600);
  const { userId: target } = await parseBody(c, z.object({ userId: z.string().min(1).max(64) }));
  if (target === uid(c)) throw badRequest("You can't block yourself.");
  const db = createDb(c.env);
  // only somebody you share (or shared) a group with; anything else is simply "not found"
  if (!(await sharesAGroup(db, uid(c), target))) throw notFound();
  const mine = await blockedIds(db, uid(c));
  if (!mine.includes(target)) {
    if (mine.length >= MAX_BLOCKS) throw badRequest("That's enough blocked people.");
    await db.insert(userBlocks).values({ blockerId: uid(c), blockedId: target }).onConflictDoNothing();
    // what they already sent you disappears from your notifications too
    await c.env.DB.prepare(
      "DELETE FROM notifications WHERE user_id = ?1 AND kind = 'message' AND json_extract(data, '$.messageId') IN (SELECT id FROM messages WHERE user_id = ?2)",
    )
      .bind(uid(c), target)
      .run();
  }
  return c.json({ ok: true });
});

app.delete("/blocks/:userId", async (c) => {
  const db = createDb(c.env);
  await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, uid(c)), eq(userBlocks.blockedId, c.req.param("userId"))));
  return c.json({ ok: true });
});

/* ------------------------ GDPR: export & delete ---------------------- */
/* ----------------- the bank account others pay you back on ----------------- */
app.get("/payout", async (c) => c.json({ payout: await readPayout(createDb(c.env), c.env, uid(c)) }));

app.put("/payout", async (c) => {
  const body = await parseBody(c, z.object({ holderName: z.string().trim().min(2).max(70), iban: z.string().max(60) }));
  const iban = cleanIban(body.iban);
  if (!iban) throw badRequest("That IBAN isn't right. Check the numbers.");
  if (!canStorePayout(c.env)) throw badRequest("Saving a bank account isn't possible right now.");
  await rateLimit(c.env, "payout", uid(c), 20, 60 * 60);
  const payout = { holderName: body.holderName.replace(/\s+/g, " "), iban };
  await writePayout(createDb(c.env), c.env, uid(c), payout);
  return c.json({ payout });
});

app.delete("/payout", async (c) => {
  await removePayout(createDb(c.env), uid(c));
  return c.json({ payout: null });
});

app.get("/export", async (c) => {
  const db = createDb(c.env);
  const userId = uid(c);
  const [user, profile, memberships, votes, dVotes, msgs, answers, points, codes, roles, visits, swaps, signInMethods, devicesWithPasskey, blocks, addons] = await Promise.all([
    db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { passwordHash: false },
    }),
    db.query.profiles.findFirst({ where: eq(profiles.userId, userId) }),
    db.select().from(groupMembers).where(eq(groupMembers.userId, userId)),
    db.select().from(activityVotes).where(eq(activityVotes.userId, userId)),
    db.select().from(dateVotes).where(eq(dateVotes.userId, userId)),
    db.select().from(messages).where(eq(messages.userId, userId)),
    db.select().from(reviews).where(eq(reviews.userId, userId)),
    db.select().from(pointsLedger).where(eq(pointsLedger.userId, userId)),
    db.select().from(redemptions).where(eq(redemptions.userId, userId)),
    db.select().from(planRoles).where(eq(planRoles.userId, userId)),
    db.select().from(planVisits).where(eq(planVisits.userId, userId)),
    db.select().from(planSwapVotes).where(eq(planSwapVotes.userId, userId)),
    db.select({ provider: userIdentities.provider, createdAt: userIdentities.createdAt }).from(userIdentities).where(eq(userIdentities.userId, userId)),
    db.select({ label: passkeys.label, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt }).from(passkeys).where(eq(passkeys.userId, userId)),
    db.select().from(userBlocks).where(eq(userBlocks.blockerId, userId)),
    db.select().from(planAddons).where(eq(planAddons.addedBy, userId)),
  ]);
  return c.json({
    exportedAt: new Date().toISOString(),
    user,
    profile,
    memberships,
    activityVotes: votes,
    dateVotes: dVotes,
    messages: msgs,
    reviews: answers,
    points,
    codes,
    planRoles: roles,
    planVisits: visits,
    rainChoices: swaps,
    dayOutAdded: addons,
    signInMethods,
    passkeys: devicesWithPasskey,
    // on or off and since when; the secret and the reserve codes are never handed out
    twoStepVerificationSince: await twoStepSince(db, userId),
    blockedPeople: blocks,
    bankAccount: await readPayout(db, c.env, userId),
    ...(await costData(c.env, userId)),
    ...(await otherPersonalData(c.env, userId, user?.emailNormalized ?? "")),
  });
});

/** What they paid, owed and paid back in their groups. */
async function costData(env: Env, userId: string) {
  const all = async (sql: string) => (await env.DB.prepare(sql).bind(userId).all()).results;
  const [costs, costShares, paybacks] = await Promise.all([
    all(`SELECT id, group_id, title, amount_cents, paid_by = ?1 AS you_paid, created_at FROM group_expenses WHERE paid_by = ?1 OR created_by = ?1`),
    all(`SELECT e.group_id, e.title, s.share_cents, e.created_at FROM group_expense_shares s JOIN group_expenses e ON e.id = s.expense_id WHERE s.user_id = ?1`),
    all(`SELECT group_id, amount_cents, from_user = ?1 AS you_paid, created_at FROM group_payments WHERE from_user = ?1 OR to_user = ?1`),
  ]);
  return { costs, costShares, paybacks };
}

/** Everything else tied to this person: support, reports, notifications, devices, usage and a waiting-list entry. */
async function otherPersonalData(env: Env, userId: string, email: string) {
  const all = async (sql: string, arg: string) => (await env.DB.prepare(sql).bind(arg).all()).results;
  const [supportTickets, supportMessages, reports, notificationPreferences, notifications, devices, browserNotifications, messagesSent, usage, waitingList] = await Promise.all([
    all(`SELECT id, subject, category, status, created_at FROM support_tickets WHERE user_id = ?1`, userId),
    all(`SELECT m.* FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id WHERE t.user_id = ?1`, userId),
    all(`SELECT target_type, target_id, reason, detail, status, created_at FROM reports WHERE reporter_id = ?1`, userId),
    all(`SELECT * FROM notification_prefs WHERE user_id = ?1`, userId),
    all(`SELECT * FROM notifications WHERE user_id = ?1`, userId),
    all(`SELECT platform, created_at FROM push_tokens WHERE user_id = ?1`, userId),
    all(`SELECT endpoint, created_at FROM web_push_subs WHERE user_id = ?1`, userId),
    all(`SELECT channel, kind, data, created_at, sent_at, skipped_at, skip_reason FROM outbox WHERE user_id = ?1`, userId),
    all(`SELECT name, group_id, activity_id, props, created_at FROM analytics_events WHERE user_id = ?1`, userId),
    all(`SELECT * FROM signups WHERE lower(email) = ?1`, email),
  ]);
  return { supportTickets, supportMessages, reports, notificationPreferences, notifications, devices, browserNotifications, messagesSent, usage, waitingList };
}

/** For an account without a password (made with a code or Google): mail the code that confirms a change. */
app.post("/confirm-code", async (c) => {
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({ where: eq(users.id, uid(c)) });
  if (!user) throw notFound();
  if (hasPassword(user.passwordHash)) throw badRequest("Use your password for this.");
  await sendConfirmCode(c, db, user);
  return c.json({ ok: true });
});

const confirmation = { password: z.string().max(200).optional(), code: z.string().max(10).optional() };

app.post("/delete", async (c) => {
  const body = await parseBody(c, z.object(confirmation));
  const db = createDb(c.env);
  const userId = uid(c);
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw notFound();
  await confirmOwner(c, db, user, body);

  // Reassign or archive groups this user created so co-members aren't orphaned.
  const owned = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.creatorId, userId));
  for (const g of owned) {
    // never a guest: they can't manage a group. Nor the person who is leaving.
    const [nextCreator] = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(and(eq(groupMembers.groupId, g.id), eq(groupMembers.status, "active"), eq(users.isGuest, 0), ne(users.id, userId)))
      .orderBy(groupMembers.joinedAt)
      .limit(1);
    if (nextCreator) {
      await db.batch([
        db
          .update(groups)
          .set({ creatorId: nextCreator.userId })
          .where(eq(groups.id, g.id)),
        db
          .update(groupMembers)
          .set({ role: "creator" })
          .where(
            and(
              eq(groupMembers.groupId, g.id),
              eq(groupMembers.userId, nextCreator.userId),
            ),
          ),
      ]);
    } else {
      await db.update(groups).set({ status: "archived" }).where(eq(groups.id, g.id));
    }
  }

  await destroyAllSessions(c.env, userId);
  clearSessionCookie(c);
  // a group planning a surprise for them is an ordinary group from now on
  await db.update(groupSettings).set({ surpriseFor: null }).where(eq(groupSettings.surpriseFor, userId));
  // Hard delete — FK cascades remove profile, memberships, votes, tokens, etc.
  await db.delete(users).where(eq(users.id, userId));
  return c.json({ ok: true });
});

/* --------------------------- security settings -------------------------- */
app.patch("/password", async (c) => {
  const body = await parseBody(
    c,
    z.object({ currentPassword: z.string().max(200).optional(), code: z.string().max(10).optional(), newPassword: passwordSchema }),
  );
  const db = createDb(c.env);
  const userId = uid(c);
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw notFound();
  await confirmOwner(c, db, user, { password: body.currentPassword, code: body.code }, "Current password is incorrect.");

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(body.newPassword), updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(users.id, userId));
  // A changed password should sign the account out everywhere else — keep
  // only the session making this request alive.
  await destroyAllSessions(c.env, userId, c.get("sessionId") ?? undefined);
  await sendEmail(c.env, { to: user.email, ...accountMail("passwordChanged", mailLang(c.req.header("x-vibin-lang"))) });
  return c.json({ ok: true });
});

app.patch("/email", async (c) => {
  const body = await parseBody(
    c,
    z.object({ newEmail: emailSchema, currentPassword: z.string().max(200).optional(), code: z.string().max(10).optional() }),
  );
  const db = createDb(c.env);
  const userId = uid(c);
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw notFound();

  // what can be checked without the code comes first, so a typo does not use the code up
  const normalized = body.newEmail.toLowerCase();
  if (normalized === user.emailNormalized) throw badRequest("That's already your email.");
  const taken = await db.query.users.findFirst({ where: eq(users.emailNormalized, normalized) });
  if (taken) throw badRequest("That email is already in use.");
  await confirmOwner(c, db, user, { password: body.currentPassword, code: body.code }, "Current password is incorrect.");

  const now = Math.floor(Date.now() / 1000);
  await db
    .update(users)
    .set({ email: body.newEmail, emailNormalized: normalized, emailVerifiedAt: null, updatedAt: now })
    .where(eq(users.id, userId));

  const token = crypto.randomUUID();
  await db.insert(emailTokens).values({
    id: newId(),
    userId,
    kind: "verify",
    tokenHash: await sha256Hex(token),
    expiresAt: now + 24 * 3600,
    createdAt: now,
  });
  const lang = mailLang(c.req.header("x-vibin-lang"));
  await sendEmail(c.env, { to: body.newEmail, ...accountMail("changeEmail", lang, `${c.env.APP_URL}/verify-email?token=${token}`) });

  // Same reasoning as password change: sign out other devices, not this one.
  await destroyAllSessions(c.env, userId, c.get("sessionId") ?? undefined);
  // Tell the OLD address too — that is where a takeover would otherwise go unnoticed.
  await sendEmail(c.env, { to: user.email, ...accountMail("emailChanged", lang, body.newEmail) });
  return c.json({ ok: true, email: body.newEmail });
});

export default app;
