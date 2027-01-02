/**
 * Voting without an account.
 *   publicGuestRoutes  (no sign-in)  invite preview, "I'm Sara, start swiping", sign in with a personal link
 *   guestRoutes        (a guest)     personal link, leave an e-mail address, delete my data
 */
import { Hono, type Context } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { groupInvites, groupMembers, groupSettings, groups, profiles, users } from "../db/schema";
import { parseBody, displayNameSchema, emailSchema } from "../lib/validate";
import { AppError, badRequest, forbidden, notFound } from "../lib/errors";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { requireCaptcha } from "../lib/captcha";
import { newId } from "../lib/id";
import { censor } from "../lib/profanity";
import { track } from "../lib/analytics";
import { notifyGroup, systemMessage } from "../lib/notify";
import { clearSessionCookie, setCsrfCookie, setSessionCookie } from "../lib/cookies";
import { createSession, trackUserSession } from "../lib/session";
import { anonymizeGuest, createGuestLink, createGuestUser, redeemGuestLink } from "../lib/guests";
import { guestLinkMail, sendEmail } from "../lib/email";
import { LIMITS } from "@shared/constants";
import { loadInvite } from "./invites";

type Ctx = { Bindings: Env; Variables: Vars };

/** Most guest memberships one group can ever collect (removed ones included): a leaked link cannot grow without end. */
const MAX_GUESTS_PER_GROUP = 60;
const code = (c: Context<Ctx>) => c.req.param("code") ?? "";
const nowS = () => Math.floor(Date.now() / 1000);

async function startGuestSession(c: Context<Ctx>, userId: string) {
  const { sessionId, csrf } = await createSession(c.env, userId, c.req.header("user-agent") ?? "", true);
  await trackUserSession(c.env, userId, sessionId);
  setSessionCookie(c, sessionId);
  setCsrfCookie(c, csrf);
}

async function throttleLookups(c: Context<Ctx>) {
  await rateLimit(c.env, "invite-public-ip", clientIp(c.req.raw), 60, 10 * 60);
}

export const publicGuestRoutes = new Hono<Ctx>();

/* what the invite page shows: who invites you to what */
publicGuestRoutes.get("/invites/:code", async (c) => {
  await throttleLookups(c);
  const db = createDb(c.env);
  const { group } = await loadInvite(db, code(c), c.get("userId"));
  const [inviter, members, settings] = await Promise.all([
    db.query.profiles.findFirst({ where: eq(profiles.userId, group.creatorId), columns: { displayName: true } }),
    db.select({ userId: groupMembers.userId, status: groupMembers.status }).from(groupMembers).where(eq(groupMembers.groupId, group.id)),
    db.query.groupSettings.findFirst({ where: eq(groupSettings.groupId, group.id), columns: { openChoicesSince: true } }),
  ]);
  const userId = c.get("userId");
  const mine = userId ? members.find((m) => m.userId === userId) : undefined;
  return c.json({
    invite: {
      groupId: group.id,
      groupName: group.name,
      inviterName: inviter?.displayName.split(/\s+/)[0] ?? "VIBIN",
      memberCount: members.filter((m) => m.status === "active" || m.status === "inactive").length,
      alreadyMember: mine?.status === "active" || mine?.status === "inactive",
      removed: mine?.status === "removed",
      openChoices: settings?.openChoicesSince != null,
    },
  });
});

/* counted once per visit of the invite page (the client asks once per browser tab; nothing about the visitor is stored) */
publicGuestRoutes.post("/invites/:code/open", async (c) => {
  await throttleLookups(c);
  const db = createDb(c.env);
  const { group } = await loadInvite(db, code(c), c.get("userId"));
  track(c, "invite_link_opened", { groupId: group.id });
  return c.json({ ok: true });
});

publicGuestRoutes.post("/invites/:code/join", async (c) => {
  const ip = clientIp(c.req.raw);
  await rateLimit(c.env, "guest-join", ip, 20, 10 * 60);
  await rateLimit(c.env, "guest-join-day", ip, 80, 86400);
  // acceptedTerms: the page says "by starting you confirm you are at least 13 and accept the terms"; older copies of the page may not send it yet
  const body = await parseBody(c, z.object({ name: displayNameSchema.optional(), acceptedTerms: z.boolean().optional() }));
  const current = c.get("userId");
  if (current && !c.get("isGuest")) throw badRequest("You're already signed in.");

  const db = createDb(c.env);
  const { invite, group } = await loadInvite(db, code(c), c.get("userId"));
  if (current) {
    const self = await db.query.users.findFirst({ where: eq(users.id, current), columns: { status: true } });
    if (self?.status !== "active") throw forbidden("You're not a member of this group.");
  }
  const existing = current
    ? await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, current)) })
    : undefined;
  if (existing?.status === "removed") throw forbidden("You're not a member of this group.");
  if (existing && (existing.status === "active" || existing.status === "inactive")) return c.json({ groupId: group.id });

  const everyone = await db
    .select({ status: groupMembers.status, isGuest: users.isGuest })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, group.id));
  if (everyone.filter((m) => m.status === "active").length >= LIMITS.maxActiveMembers) {
    throw badRequest(`Groups are capped at ${LIMITS.maxActiveMembers} members.`);
  }
  if (everyone.filter((m) => m.isGuest === 1).length >= MAX_GUESTS_PER_GROUP) {
    throw badRequest("This invite link has already been used up.");
  }
  await rateLimit(c.env, "guest-join-group", group.id, 40, 3600);

  const now = nowS();
  let userId = current;
  if (!userId) {
    if (!body.name) throw badRequest("Fill in your first name.");
    if (censor(body.name).flagged) throw badRequest("Pick another name.");
    await requireCaptcha(c, "guest-join");
    userId = await createGuestUser(db, body.name, body.acceptedTerms === true);
    await startGuestSession(c, userId);
  }
  if (existing) {
    await db.update(groupMembers).set({ status: "active", joinedAt: now, lastVia: "guest", lastActiveAt: now }).where(eq(groupMembers.id, existing.id));
  } else {
    await db.insert(groupMembers).values({
      id: newId(), groupId: group.id, userId, role: "member", status: "active", joinedAt: now,
      joinedVia: "guest", lastVia: "guest", lastActiveAt: now,
    });
  }
  await db.update(groupInvites).set({ uses: sql`${groupInvites.uses} + 1` }).where(eq(groupInvites.id, invite.id));
  await db.update(groups).set({ updatedAt: now }).where(eq(groups.id, group.id));

  const me = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId), columns: { displayName: true } });
  const name = me?.displayName ?? "Someone";
  await systemMessage(db, group.id, `${name} joined the group.`, { userId });
  await notifyGroup(db, group.id, userId, { kind: "member_joined", title: `${name} joined ${group.name}`, data: { memberId: userId } });
  track(c, "guest_joined", { userId, groupId: group.id, props: { via: "guest" }, dedupeKey: `guest_joined:${group.id}:${userId}` });
  return c.json({ groupId: group.id }, 201);
});

/* come back with the personal link, later or in another browser */
publicGuestRoutes.post("/guest/resume", async (c) => {
  await rateLimit(c.env, "guest-resume", clientIp(c.req.raw), 20, 10 * 60);
  const { token, replace } = await parseBody(c, z.object({ token: z.string().min(20).max(100), replace: z.boolean().optional() }));
  if (c.get("userId") && !c.get("isGuest")) throw badRequest("You're already signed in.");
  const found = await redeemGuestLink(createDb(c.env), token);
  if (!found) throw notFound("This personal link doesn't work any more.");
  // Someone else's link must never silently take over this browser (the votes here could be lost, or moved later): ask first.
  if (c.get("userId") && c.get("userId") !== found.userId && !replace) {
    throw new AppError(409, "other_guest", "This browser is already used by another guest.");
  }
  await startGuestSession(c, found.userId);
  return c.json({ groupId: found.groupId });
});

/* ------------------------------ signed-in guests ------------------------------ */

export const guestRoutes = new Hono<Ctx>();

async function me(c: Context<Ctx>) {
  if (!c.get("isGuest")) throw new AppError(400, "not_a_guest", "You already have an account.");
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({ where: eq(users.id, c.get("userId")!) });
  if (!user || user.status !== "active") throw notFound("Account not found.");
  return { db, user };
}

guestRoutes.get("/", async (c) => {
  const { user } = await me(c);
  return c.json({ email: user.contactEmail, emailVerified: user.contactEmailVerifiedAt != null });
});

guestRoutes.post("/link", async (c) => {
  const { db, user } = await me(c);
  await rateLimit(c.env, "guest-link", user.id, 20, 3600);
  const url = await createGuestLink(db, c.env.APP_URL, user.id);
  track(c, "guest_link_created", { userId: user.id });
  return c.json({ url });
});

guestRoutes.post("/email", async (c) => {
  const { db, user } = await me(c);
  const body = await parseBody(c, z.object({ email: emailSchema, lang: z.string().max(5).optional() }));
  // a guest can type any address: keep the number of mails anyone can cause very small
  await rateLimit(c.env, "guest-email", user.id, 3, 3600);
  await rateLimit(c.env, "guest-email-address", body.email, 3, 86400);
  await rateLimit(c.env, "guest-email-ip", clientIp(c.req.raw), 10, 3600);
  const same = user.contactEmail === body.email;
  await db
    .update(users)
    .set({ contactEmail: body.email, contactEmailVerifiedAt: same ? user.contactEmailVerifiedAt : null, updatedAt: nowS() })
    .where(eq(users.id, user.id));
  const url = await createGuestLink(db, c.env.APP_URL, user.id, body.email);
  await sendEmail(c.env, { to: body.email, ...guestLinkMail(url, body.lang) });
  track(c, "guest_email_left", { userId: user.id, dedupeKey: `guest_email_left:${user.id}` });
  return c.json({ ok: true });
});

guestRoutes.post("/delete", async (c) => {
  const { db, user } = await me(c);
  await anonymizeGuest(db, c.env, user.id); // also ends every session
  clearSessionCookie(c);
  return c.json({ ok: true });
});
