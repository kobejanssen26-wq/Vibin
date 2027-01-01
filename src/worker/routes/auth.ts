import { Hono } from "hono";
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
import { emailTokens, passkeys, users } from "../db/schema";
import { NO_PASSWORD, authBody, claimByOwnership, createAccount, mailLang, signIn, startSession } from "../lib/accounts";
import { captchaSiteKey, requireCaptcha } from "../lib/captcha";
import { newLoginCode, putChallenge, takeChallenge, tryCode } from "../lib/challenges";
import { hashPassword, sha256Hex, verifyPassword } from "../lib/password";
import { destroyAllSessions, destroySession } from "../lib/session";
import { clearSessionCookie } from "../lib/cookies";
import { badRequest, forbidden, notFound, unauthorized } from "../lib/errors";
import { rateLimit, clientIp } from "../lib/ratelimit";
import { newId, newSessionId } from "../lib/id";
import { track } from "../lib/analytics";
import { loadMe } from "../lib/me";
import { googleEnabled } from "./auth-google";
import {
  loginCodeMail,
  passwordChangedBody,
  resetEmailBody,
  sendEmail,
  verifyEmailBody,
} from "../lib/email";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const HOUR = 3600;

/** Codes by mail work when mail can be sent (in development the code is printed to the console). */
const emailCodeEnabled = (env: Env): boolean => !!env.EMAIL_API_KEY || env.APP_ENV === "development";

/* ------------------------------- options -------------------------------- */
/** What the sign-in pages may offer (nothing secret: only whether things are switched on, and the robot check's public key). */
app.get("/options", (c) => c.json({ captcha: captchaSiteKey(c.env), google: googleEnabled(c.env), emailCode: emailCodeEnabled(c.env) }));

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
  await requireCaptcha(c, "signup");

  const existing = await db.query.users.findFirst({
    where: eq(users.emailNormalized, normalized),
    columns: { id: true },
  });
  if (existing) {
    throw badRequest("An account with that email already exists.");
  }

  const now = Math.floor(Date.now() / 1000);
  const userId = await createAccount(c, db, {
    email: normalized,
    passwordHash: await hashPassword(body.password),
    displayName: body.displayName,
    acceptedTerms: body.acceptedTerms === true,
    emailVerified: false,
  });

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
  await requireCaptcha(c, "login");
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

  const session = await signIn(c, db, user.id);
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
  await requireCaptcha(c, "reset");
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
    // a reset is also what someone does after a break-in: a passkey an intruder added must not survive it
    db.delete(passkeys).where(eq(passkeys.userId, tok.userId)),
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

/* ------------------------- sign in with a mailed code --------------------- */
/** Always answers ok, whether or not the address has an account (the next step tells, but only to who reads the mailbox). */
app.post("/code/request", async (c) => {
  await rateLimit(c.env, "code-req", clientIp(c.req.raw), 5, 10 * 60);
  if (!emailCodeEnabled(c.env)) throw notFound();
  const body = await parseBody(c, z.object({ email: emailSchema }));
  if (body.email.endsWith(".invalid")) throw badRequest("Use a real e-mail address.");
  await requireCaptcha(c, "code");
  await rateLimit(c.env, "code-req-email", body.email, 3, 10 * 60);
  await rateLimit(c.env, "code-req-email-day", body.email, 10, 24 * HOUR);
  const code = newLoginCode();
  await putChallenge(createDb(c.env), "code", body.email, { secretHash: await sha256Hex(`${body.email}:${code}`) }, 10 * 60);
  await sendEmail(c.env, { to: body.email, ...loginCodeMail(code, mailLang(c)) });
  return c.json({ ok: true });
});

app.post("/code/verify", async (c) => {
  await rateLimit(c.env, "code-try", clientIp(c.req.raw), 20, 10 * 60);
  const body = await parseBody(c, z.object({ email: emailSchema, code: z.string().trim().regex(/^\d{6}$/) }));
  await rateLimit(c.env, "code-try-email", body.email, 12, 10 * 60);
  const db = createDb(c.env);
  const result = await tryCode(db, "code", body.email, await sha256Hex(`${body.email}:${body.code}`));
  if (result === "gone") throw badRequest("That code has expired. Ask for a new one.");
  if (result !== "ok") throw badRequest("That code is not right.");

  const user = await db.query.users.findFirst({ where: eq(users.emailNormalized, body.email) });
  if (!user) {
    // new here: one more question (their name) before the account exists
    const ticket = newSessionId();
    await putChallenge(db, "signup", ticket, { data: { email: body.email } }, 15 * 60);
    return c.json({ needsName: true, ticket });
  }
  if (user.status !== "active" || user.isGuest === 1) throw forbidden("This account can't be used. Write to contact@vibin.be.");
  await claimByOwnership(c, db, user);
  const session = await signIn(c, db, user.id);
  return c.json(authBody(c, await loadMe(db, user.id), session));
});

app.post("/code/complete", async (c) => {
  await rateLimit(c.env, "code-complete", clientIp(c.req.raw), 10, 10 * 60);
  const body = await parseBody(c, z.object({ ticket: z.string().min(20).max(100), displayName: displayNameSchema, acceptedTerms: z.boolean().optional() }));
  if (body.acceptedTerms !== true) throw badRequest("Confirm that you are at least 13 and accept the terms.");
  const db = createDb(c.env);
  const pending = await takeChallenge<{ email: string }>(db, "signup", body.ticket);
  if (!pending) throw badRequest("This took too long. Ask for a new code.");
  const existing = await db.query.users.findFirst({ where: eq(users.emailNormalized, pending.email) });
  if (existing) {
    if (existing.status !== "active" || existing.isGuest === 1) throw forbidden("This account can't be used. Write to contact@vibin.be.");
    await claimByOwnership(c, db, existing);
    const session = await signIn(c, db, existing.id);
    return c.json(authBody(c, await loadMe(db, existing.id), session));
  }
  const userId = await createAccount(c, db, { email: pending.email, passwordHash: NO_PASSWORD, displayName: body.displayName, acceptedTerms: true, emailVerified: true });
  const session = await startSession(c, userId);
  track(c, "user_registered", { userId, dedupeKey: `user_registered:${userId}` });
  return c.json(authBody(c, await loadMe(db, userId), session), 201);
});

export default app;
