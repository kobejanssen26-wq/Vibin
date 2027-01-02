/**
 * What every way of signing in shares: making an account (a guest who does so stays the same person), starting a session,
 * and the extra care for ways that prove someone owns an e-mail address (code by mail, Google).
 */
import type { Context } from "hono";
import { eq } from "drizzle-orm";
import { CLIENT_HEADER, CLIENT_MOBILE, TERMS_VERSION } from "@shared/constants";
import type { Env, Vars } from "../env";
import type { DB } from "../db/client";
import { groupMembers, guestTokens, notificationPrefs, passkeys, profiles, userIdentities, users } from "../db/schema";
import { track } from "./analytics";
import { setCsrfCookie, setSessionCookie } from "./cookies";
import { passwordOffMail, sendEmail, confirmCodeMail, mailLang, type MailLang } from "./email";
import { badRequest } from "./errors";
import { mergeGuest } from "./guests";
import { newId, newSessionId } from "./id";
import { sha256Hex, verifyPassword } from "./password";
import { rateLimit } from "./ratelimit";
import { createSession, destroyAllSessions, trackUserSession } from "./session";
import { newLoginCode, putChallenge, tryCode } from "./challenges";
import { twoStepSince } from "./two-step";

type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

/** Never a valid password hash: accounts made with an e-mail code or Google have no password (they can set one later). */
export const NO_PASSWORD = "!";
export const hasPassword = (passwordHash: string): boolean => passwordHash !== NO_PASSWORD;

const nowS = () => Math.floor(Date.now() / 1000);
const viaOf = (c: Ctx): "app" | "web" => (c.req.header(CLIENT_HEADER) === CLIENT_MOBILE ? "app" : "web");

/** The language for a mail: what the page is in, else what they used last, else English. */
export const requestMailLang = (c: Ctx, stored?: string | null): MailLang => mailLang(c.req.header("x-vibin-lang") ?? stored);

const DEFAULT_PREFS = JSON.stringify({ invites: true, joins: true, activityMatch: true, dateVoting: true, dateMatch: true, upcoming: true, messages: true });

export async function startSession(c: Ctx, userId: string) {
  const { sessionId, csrf } = await createSession(c.env, userId, c.req.header("user-agent") ?? "");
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
export function authBody(c: Ctx, user: unknown, session: { sessionId: string; csrf: string }) {
  if (c.req.header(CLIENT_HEADER) === CLIENT_MOBILE) {
    return { user, token: session.sessionId, csrf: session.csrf };
  }
  return { user };
}

/**
 * Make an account. A guest who does this stays the same person: groups and votes stay.
 * `emailVerified` = they just proved the address is theirs (code or Google). Returns the account's id.
 */
export async function createAccount(
  c: Ctx,
  db: DB,
  input: { email: string; passwordHash: string; displayName: string; acceptedTerms: boolean; emailVerified: boolean },
): Promise<string> {
  const guestId = c.get("isGuest") ? c.get("userId") : null;
  const now = nowS();
  const agreed = input.acceptedTerms ? { termsAcceptedAt: now, termsVersion: TERMS_VERSION } : {};
  const guest = guestId ? await db.query.users.findFirst({ where: eq(users.id, guestId) }) : undefined;
  const upgrading = !!guest && guest.isGuest === 1 && guest.status === "active";
  const userId = upgrading ? guest.id : newId();
  if (upgrading) {
    const via = viaOf(c);
    await db.batch([
      db
        .update(users)
        .set({
          email: input.email,
          emailNormalized: input.email,
          passwordHash: input.passwordHash,
          isGuest: 0,
          // either just proved, or already confirmed through the personal link in their mail
          emailVerifiedAt: input.emailVerified ? now : guest.contactEmail === input.email ? guest.contactEmailVerifiedAt : null,
          contactEmail: null,
          contactEmailVerifiedAt: null,
          convertedAt: now,
          convertedVia: via,
          ...agreed,
          updatedAt: now,
        })
        .where(eq(users.id, userId)),
      db.update(profiles).set({ displayName: input.displayName, updatedAt: now }).where(eq(profiles.userId, userId)),
      db.delete(guestTokens).where(eq(guestTokens.userId, userId)),
      db.update(groupMembers).set({ lastVia: via }).where(eq(groupMembers.userId, userId)),
    ]);
    // after the personal links are gone, so none can open a new guest session in between
    await destroyAllSessions(c.env, userId);
    track(c, "guest_converted", { userId, props: { via, existing: false }, dedupeKey: `guest_converted:${userId}` });
  } else {
    await db.batch([
      db.insert(users).values({
        id: userId,
        email: input.email,
        emailNormalized: input.email,
        passwordHash: input.passwordHash,
        ...(input.emailVerified ? { emailVerifiedAt: now } : {}),
        ...agreed,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(profiles).values({ userId, displayName: input.displayName, updatedAt: now }),
      db.insert(notificationPrefs).values({ userId, channels: DEFAULT_PREFS, updatedAt: now }),
    ]);
  }
  return userId;
}

/** Sign in to an existing account. Voting as a guest in this browser? Those groups and votes come along. */
export async function signIn(c: Ctx, db: DB, userId: string) {
  const guestId = c.get("isGuest") ? c.get("userId") : null;
  if (guestId && guestId !== userId) {
    await mergeGuest(db, c.env, guestId, userId);
    await destroyAllSessions(c.env, guestId);
    track(c, "guest_converted", { userId, props: { existing: true }, dedupeKey: `guest_converted:${guestId}` });
  }
  return startSession(c, userId);
}

/** What the waiting second step has to remember. */
export interface PendingSecondStep {
  userId: string;
  /** the first step also showed that the e-mail address is theirs (mailed code, Google) */
  ownsEmail?: boolean;
  /** Google's id for them, to link once the second step passed */
  google?: string;
  /** where to go afterwards (Google, which leaves the page) */
  from?: string;
}

/** Google leaves the page and comes back: its second step finds the ticket in this cookie. */
export const TWO_STEP_COOKIE = "vibin_2fa";
export const TWO_STEP_COOKIE_PATH = "/api/auth";
export const TWO_STEP_TTL = 10 * 60;

/**
 * After ONE proof of who someone is: the password, a mailed code or Google (a passkey is two by itself and goes straight to signIn).
 * With two-step verification on, nobody is signed in and nothing about the account changes yet: they get a ticket for the
 * second step (POST /api/auth/two-step).
 */
export async function signInOneFactor(
  c: Ctx,
  db: DB,
  user: Parameters<typeof claimByOwnership>[2],
  proof: Omit<PendingSecondStep, "userId"> = {},
): Promise<{ ticket: string } | { session: { sessionId: string; csrf: string } }> {
  if (await twoStepSince(db, user.id)) {
    const ticket = newSessionId();
    await putChallenge(db, "two-step", ticket, { data: { userId: user.id, ...proof } satisfies PendingSecondStep }, TWO_STEP_TTL);
    return { ticket };
  }
  if (proof.ownsEmail) await claimByOwnership(c, db, user);
  if (proof.google) await db.insert(userIdentities).values({ provider: "google", subject: proof.google, userId: user.id }).onConflictDoNothing();
  return { session: await signIn(c, db, user.id) };
}

/**
 * Someone proved they own the address (code by mail, Google). If the account never confirmed it, whoever chose its password
 * may not be the owner (somebody else could have signed up with this address first): switch that password off, end every
 * session, drop other sign-in methods, and tell the owner. Staff accounts are never touched this way.
 */
export async function claimByOwnership(
  c: Ctx,
  db: DB,
  user: { id: string; email: string; emailVerifiedAt: number | null; passwordHash: string; role: string; lang: string | null },
): Promise<void> {
  if (user.emailVerifiedAt != null) return;
  const now = nowS();
  const switchOff = user.role === "user" && hasPassword(user.passwordHash);
  await db
    .update(users)
    .set({ emailVerifiedAt: now, ...(switchOff ? { passwordHash: NO_PASSWORD } : {}), updatedAt: now })
    .where(eq(users.id, user.id));
  if (!switchOff) return;
  await db.delete(passkeys).where(eq(passkeys.userId, user.id));
  await db.delete(userIdentities).where(eq(userIdentities.userId, user.id));
  await destroyAllSessions(c.env, user.id);
  await sendEmail(c.env, { to: user.email, ...passwordOffMail(requestMailLang(c, user.lang)) });
}

const CODE_TTL = 10 * 60;

/** Mail a code that lets someone without a password confirm a change to their own account. */
export async function sendConfirmCode(c: Ctx, db: DB, user: { id: string; email: string; lang: string | null }): Promise<void> {
  await rateLimit(c.env, "confirm-code", user.id, 4, 10 * 60);
  await rateLimit(c.env, "confirm-code-day", user.id, 15, 86400);
  const code = newLoginCode();
  await putChallenge(db, "confirm", user.id, { secretHash: await sha256Hex(`${user.id}:${code}`) }, CODE_TTL);
  await sendEmail(c.env, { to: user.email, ...confirmCodeMail(code, requestMailLang(c, user.lang)) });
}

/**
 * Before something that matters (delete the account, a new e-mail or password, adding a passkey): their password,
 * or, for an account without one, the code we mailed them.
 */
export async function confirmOwner(
  c: Ctx,
  db: DB,
  user: { id: string; passwordHash: string },
  given: { password?: string; code?: string },
  wrongPassword = "Password is incorrect.",
): Promise<void> {
  await rateLimit(c.env, "pw-verify", user.id, 6, 15 * 60); // guesses with a stolen session
  if (hasPassword(user.passwordHash)) {
    const { ok } = await verifyPassword(given.password ?? "", user.passwordHash);
    if (!ok) throw badRequest(wrongPassword);
    return;
  }
  const result = given.code ? await tryCode(db, "confirm", user.id, await sha256Hex(`${user.id}:${given.code}`)) : "wrong";
  if (result === "gone") throw badRequest("That code has expired. Ask for a new one.");
  if (result !== "ok") throw badRequest("That code is not right.");
}

