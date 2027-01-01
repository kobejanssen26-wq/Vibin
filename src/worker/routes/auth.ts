import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  displayNameSchema,
  emailSchema,
  parseBody,
  passwordSchema,
} from "../lib/validate";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { emailTokens, groupMembers, guestTokens, notificationPrefs, profiles, users } from "../db/schema";
import { mergeGuest } from "../lib/guests";
import { hashPassword, sha256Hex, verifyPassword } from "../lib/password";
import {
  createSession,
  destroyAllSessions,
  destroySession,
  trackUserSession,
} from "../lib/session";
import {
  clearSessionCookie,
  setCsrfCookie,
  setSessionCookie,
} from "../lib/cookies";
import { badRequest, unauthorized } from "../lib/errors";
import { rateLimit, clientIp } from "../lib/ratelimit";
import { newId } from "../lib/id";
import { track } from "../lib/analytics";
import { loadMe } from "../lib/me";
import { CLIENT_HEADER, CLIENT_MOBILE, TERMS_VERSION } from "@shared/constants";
import {
  passwordChangedBody,
  resetEmailBody,
  sendEmail,
  verifyEmailBody,
} from "../lib/email";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const HOUR = 3600;

async function startSession(c: Context<Ctx>, userId: string) {
  const ua = c.req.header("user-agent") ?? "";
  const { sessionId, csrf } = await createSession(c.env, userId, ua);
  await trackUserSession(c.env, userId, sessionId);
  setSessionCookie(c, sessionId);
  setCsrfCookie(c, csrf);
  return { sessionId, csrf };
}

/**
 * Auth response body. Web gets `{ user }` and relies on the Set-Cookie headers.
 * A native client (`X-Vibin-Client: mobile`) additionally gets the bearer
 * `token` (= session id) and `csrf` to keep in secure storage.
 */
function authBody(
  c: Context<Ctx>,
  user: unknown,
  session: { sessionId: string; csrf: string },
) {
  if (c.req.header(CLIENT_HEADER) === CLIENT_MOBILE) {
    return { user, token: session.sessionId, csrf: session.csrf };
  }
  return { user };
}

/* ------------------------------- signup --------------------------------- */
app.post("/signup", async (c) => {
  await rateLimit(c.env, "signup", clientIp(c.req.raw), 5, 10 * 60);
  const body = await parseBody(
    c,
    z.object({
      email: emailSchema,
      password: passwordSchema,
      displayName: displayNameSchema,
      // the "I am at least 13 and accept the terms" box. The sign-up page always sends it, so every real sign-up is on record; an older copy of the page may not send it yet.
      acceptedTerms: z.boolean().optional(),
    }),
  );
  if (body.acceptedTerms === false) throw badRequest("Confirm that you are at least 13 and accept the terms.");
  const db = createDb(c.env);
  const normalized = body.email;
  if (normalized.endsWith(".invalid")) throw badRequest("Use a real e-mail address.");
  const guestId = c.get("isGuest") ? c.get("userId") : null;

  const existing = await db.query.users.findFirst({
    where: eq(users.emailNormalized, normalized),
    columns: { id: true },
  });
  if (existing) {
    throw badRequest("An account with that email already exists.");
  }

  const now = Math.floor(Date.now() / 1000);
  const agreed = body.acceptedTerms ? { termsAcceptedAt: now, termsVersion: TERMS_VERSION } : {};
  // A guest who makes an account stays the same person: groups and votes stay.
  const guest = guestId ? await db.query.users.findFirst({ where: eq(users.id, guestId) }) : undefined;
  const upgrading = !!guest && guest.isGuest === 1 && guest.status === "active";
  const userId = upgrading ? guest.id : newId();
  if (upgrading) {
    const via = c.req.header(CLIENT_HEADER) === CLIENT_MOBILE ? "app" : "web";
    await db.batch([
      db
        .update(users)
        .set({
          email: body.email,
          emailNormalized: normalized,
          passwordHash: await hashPassword(body.password),
          isGuest: 0,
          // already confirmed through the personal link in their mail
          emailVerifiedAt: guest.contactEmail === normalized ? guest.contactEmailVerifiedAt : null,
          contactEmail: null,
          contactEmailVerifiedAt: null,
          convertedAt: now,
          convertedVia: via,
          ...agreed,
          updatedAt: now,
        })
        .where(eq(users.id, userId)),
      db.update(profiles).set({ displayName: body.displayName, updatedAt: now }).where(eq(profiles.userId, userId)),
      db.delete(guestTokens).where(eq(guestTokens.userId, userId)),
      db.update(groupMembers).set({ lastVia: via }).where(eq(groupMembers.userId, userId)),
    ]);
    // after the personal links are gone, so none can open a new guest session in between
    await destroyAllSessions(c.env, userId);
    track(c, "guest_converted", { userId, props: { via, existing: false }, dedupeKey: `guest_converted:${userId}` });
  } else await db.batch([
    db.insert(users).values({
      id: userId,
      email: body.email,
      emailNormalized: normalized,
      passwordHash: await hashPassword(body.password),
      ...agreed,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(profiles).values({
      userId,
      displayName: body.displayName,
      updatedAt: now,
    }),
    db.insert(notificationPrefs).values({
      userId,
      channels: JSON.stringify({
        invites: true,
        joins: true,
        activityMatch: true,
        dateVoting: true,
        dateMatch: true,
        upcoming: true,
        messages: true,
      }),
      updatedAt: now,
    }),
  ]);

  // Email verification token (link logged in dev).
  const token = crypto.randomUUID();
  await db.insert(emailTokens).values({
    id: newId(),
    userId,
    kind: "verify",
    tokenHash: await sha256Hex(token),
    expiresAt: now + 24 * HOUR,
    createdAt: now,
  });
  await sendEmail(c.env, {
    to: body.email,
    subject: "Confirm your VIBIN account",
    text: verifyEmailBody(`${c.env.APP_URL}/verify-email?token=${token}`),
  });

  const session = await startSession(c, userId);
  track(c, "user_registered", { userId, dedupeKey: `user_registered:${userId}` });
  return c.json(authBody(c, await loadMe(db, userId), session), 201);
});

/* -------------------------------- login --------------------------------- */
app.post("/login", async (c) => {
  const ip = clientIp(c.req.raw);
  await rateLimit(c.env, "login", ip, 10, 10 * 60);
  const body = await parseBody(
    c,
    z.object({ email: emailSchema, password: z.string().min(1).max(200) }),
  );
  // Guessing one account's password from many addresses (credential stuffing): count per account too.
  // Per address AND IP: a stranger hammering someone's address only locks out their own IP; the much
  // higher per-address ceiling still brakes a distributed run without handing out a cheap lock-out.
  await rateLimit(c.env, "login-email-ip", `${body.email}:${ip}`, 6, 10 * 60);
  await rateLimit(c.env, "login-email", body.email, 40, 10 * 60);
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({
    where: eq(users.emailNormalized, body.email),
  });

  // Always run a hash to blunt user-enumeration timing.
  const stored =
    user?.passwordHash ??
    "pbkdf2$100000x6$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  const { ok, needsRehash } = await verifyPassword(body.password, stored);

  if (!user || !ok || user.status !== "active") {
    throw unauthorized("Email or password is incorrect.");
  }
  if (needsRehash) {
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(body.password) })
      .where(eq(users.id, user.id));
  }

  // signing in to an existing account while voting as a guest: groups and votes come along
  const guestId = c.get("isGuest") ? c.get("userId") : null;
  if (guestId && guestId !== user.id) {
    await mergeGuest(db, c.env, guestId, user.id);
    await destroyAllSessions(c.env, guestId);
    track(c, "guest_converted", { userId: user.id, props: { existing: true }, dedupeKey: `guest_converted:${guestId}` });
  }

  const session = await startSession(c, user.id);
  return c.json(authBody(c, await loadMe(db, user.id), session));
});

/* -------------------------------- logout -------------------------------- */
app.post("/logout", async (c) => {
  const sid = c.get("sessionId");
  if (sid) await destroySession(c.env, sid);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

/* ------------------------------- session -------------------------------- */
app.get("/session", async (c) => {
  const userId = c.get("userId");
  if (!userId) return c.json({ user: null });
  const db = createDb(c.env);
  return c.json({ user: await loadMe(db, userId) });
});

/* ---------------------------- verify email ----------------------------- */
app.post("/verify-email", async (c) => {
  await rateLimit(c.env, "verify-email", clientIp(c.req.raw), 20, 10 * 60);
  const body = await parseBody(c, z.object({ token: z.string().min(10) }));
  const db = createDb(c.env);
  const hash = await sha256Hex(body.token);
  const now = Math.floor(Date.now() / 1000);

  const tok = await db.query.emailTokens.findFirst({
    where: (t, { and, eq: e }) =>
      and(e(t.tokenHash, hash), e(t.kind, "verify")),
  });
  if (!tok || tok.usedAt || tok.expiresAt < now) {
    throw badRequest("This verification link is invalid or has expired.");
  }
  await db.batch([
    db.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, tok.userId)),
    db.update(emailTokens).set({ usedAt: now }).where(eq(emailTokens.id, tok.id)),
  ]);
  track(c, "email_verified", {
    userId: tok.userId,
    dedupeKey: `email_verified:${tok.userId}`,
  });
  return c.json({ ok: true });
});

/* ------------------------- request password reset --------------------- */
app.post("/request-reset", async (c) => {
  await rateLimit(c.env, "reset-req", clientIp(c.req.raw), 5, 15 * 60);
  const body = await parseBody(c, z.object({ email: emailSchema }));
  // Counted whether or not the address exists, so it can't be used to mail-bomb someone or to probe accounts.
  await rateLimit(c.env, "reset-req-email", body.email, 3, 60 * 60);
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({
    where: eq(users.emailNormalized, body.email),
    columns: { id: true, email: true },
  });

  if (user) {
    const now = Math.floor(Date.now() / 1000);
    const token = crypto.randomUUID();
    await db.insert(emailTokens).values({
      id: newId(),
      userId: user.id,
      kind: "reset",
      tokenHash: await sha256Hex(token),
      expiresAt: now + HOUR,
      createdAt: now,
    });
    await sendEmail(c.env, {
      to: user.email,
      subject: "Reset your VIBIN password",
      text: resetEmailBody(`${c.env.APP_URL}/reset-password?token=${token}`),
    });
  }
  // Never reveal whether the email exists.
  return c.json({ ok: true });
});

/* ---------------------------- reset password -------------------------- */
app.post("/reset", async (c) => {
  await rateLimit(c.env, "reset", clientIp(c.req.raw), 15, 15 * 60);
  const body = await parseBody(
    c,
    z.object({ token: z.string().min(10), password: passwordSchema }),
  );
  const db = createDb(c.env);
  const hash = await sha256Hex(body.token);
  const now = Math.floor(Date.now() / 1000);

  const tok = await db.query.emailTokens.findFirst({
    where: (t, { and, eq: e }) => and(e(t.tokenHash, hash), e(t.kind, "reset")),
  });
  if (!tok || tok.usedAt || tok.expiresAt < now) {
    throw badRequest("This reset link is invalid or has expired.");
  }
  await db.batch([
    db
      .update(users)
      .set({ passwordHash: await hashPassword(body.password), updatedAt: now })
      .where(eq(users.id, tok.userId)),
    db.update(emailTokens).set({ usedAt: now }).where(eq(emailTokens.id, tok.id)),
  ]);
  await destroyAllSessions(c.env, tok.userId);
  clearSessionCookie(c);
  const owner = await db.query.users.findFirst({ where: eq(users.id, tok.userId), columns: { email: true } });
  if (owner) {
    await sendEmail(c.env, {
      to: owner.email,
      subject: "Your VIBIN password was changed",
      text: passwordChangedBody(),
    });
  }
  return c.json({ ok: true });
});

export default app;
