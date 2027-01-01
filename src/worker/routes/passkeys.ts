/**
 * Passkeys: sign in with Face ID, a fingerprint or Windows Hello.
 *
 *   publicPasskeyRoutes  (/api/auth/passkey)  sign in: options, then the device's answer
 *   myPasskeyRoutes      (/api/me/passkeys)   your own: list, add (after confirming it is you), remove
 *
 * The private key never leaves the device; we keep the public half. User verification (face, finger or device code) is required.
 */
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import type { DB } from "../db/client";
import { passkeys, profiles, users } from "../db/schema";
import { authBody, confirmOwner, requestMailLang, signIn } from "../lib/accounts";
import { putChallenge, takeChallenge } from "../lib/challenges";
import { passkeyAddedMail, sendEmail } from "../lib/email";
import { badRequest, notFound, unauthorized } from "../lib/errors";
import { newSessionId } from "../lib/id";
import { loadMe } from "../lib/me";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { parseBody } from "../lib/validate";

type Ctx = { Bindings: Env; Variables: Vars };
const MAX_PASSKEYS = 10;

/** The site these keys belong to. In development any local address may answer. */
export function relyingParty(env: Env, requestOrigin: string | undefined): { id: string; origin: string } {
  const app = new URL(env.APP_URL);
  if (env.APP_ENV === "development" && requestOrigin && /^http:\/\/localhost(:\d+)?$/.test(requestOrigin)) return { id: "localhost", origin: requestOrigin };
  return { id: app.hostname, origin: app.origin };
}

const toB64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));

/** A name people recognise, from what the browser says it is. */
export function deviceLabel(userAgent: string): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return "Android";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Mac OS X|Macintosh/.test(userAgent)) return "Mac";
  if (/Linux/.test(userAgent)) return "Linux";
  return "Toestel";
}

const listFor = async (db: DB, userId: string) =>
  db
    .select({ id: passkeys.id, label: passkeys.label, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
    .orderBy(passkeys.createdAt);

const clientResponse = z.object({
  id: z.string().min(10).max(1400),
  rawId: z.string().min(10).max(1400),
  type: z.literal("public-key"),
  response: z.record(z.unknown()),
  clientExtensionResults: z.record(z.unknown()).default({}),
  authenticatorAttachment: z.string().optional(),
});

/* ------------------------------ signing in ------------------------------ */

export const publicPasskeyRoutes = new Hono<Ctx>();

publicPasskeyRoutes.post("/options", async (c) => {
  await rateLimit(c.env, "passkey-options", clientIp(c.req.raw), 30, 10 * 60);
  const rp = relyingParty(c.env, c.req.header("origin"));
  // no list of keys: the device offers the ones it has for this site, so no e-mail address is needed (and none is revealed)
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required", timeout: 60_000 });
  const ticket = newSessionId();
  await putChallenge(createDb(c.env), "passkey-login", ticket, { data: { challenge: options.challenge } }, 5 * 60);
  return c.json({ options, ticket });
});

publicPasskeyRoutes.post("/", async (c) => {
  await rateLimit(c.env, "passkey-login", clientIp(c.req.raw), 20, 10 * 60);
  const body = await parseBody(c, z.object({ ticket: z.string().min(20).max(100), response: clientResponse }));
  const db = createDb(c.env);
  const pending = await takeChallenge<{ challenge: string }>(db, "passkey-login", body.ticket);
  if (!pending) throw badRequest("This took too long. Please try again.");
  const key = await db.query.passkeys.findFirst({ where: eq(passkeys.id, body.response.id) });
  const refused = () => unauthorized("This passkey doesn't work here. Sign in another way.");
  if (!key) throw refused();
  const rp = relyingParty(c.env, c.req.header("origin"));
  let counter: number;
  try {
    const result = await verifyAuthenticationResponse({
      response: body.response as unknown as AuthenticationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      credential: { id: key.id, publicKey: fromB64url(key.publicKey), counter: key.counter, transports: key.transports ? (JSON.parse(key.transports) as AuthenticatorTransportFuture[]) : undefined },
      requireUserVerification: true,
    });
    if (!result.verified) throw new Error("not verified");
    counter = result.authenticationInfo.newCounter;
  } catch (err) {
    console.error("passkey sign-in refused:", err instanceof Error ? err.message : String(err));
    throw refused();
  }
  const user = await db.query.users.findFirst({ where: eq(users.id, key.userId), columns: { status: true, isGuest: true } });
  if (!user || user.status !== "active" || user.isGuest === 1) throw refused();
  await db.update(passkeys).set({ counter, lastUsedAt: Math.floor(Date.now() / 1000) }).where(eq(passkeys.id, key.id));
  const session = await signIn(c, db, key.userId);
  return c.json(authBody(c, await loadMe(db, key.userId), session));
});

/* ------------------------------ your own keys ------------------------------ */

export const myPasskeyRoutes = new Hono<Ctx>();

myPasskeyRoutes.get("/", async (c) => c.json({ passkeys: await listFor(createDb(c.env), c.get("userId")!) }));

/** Adding one gives lasting access to the account, so it asks for the password (or a mailed code) first. */
myPasskeyRoutes.post("/options", async (c) => {
  const userId = c.get("userId")!;
  const body = await parseBody(c, z.object({ password: z.string().max(200).optional(), code: z.string().max(10).optional() }));
  const db = createDb(c.env);
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw notFound();
  await confirmOwner(c, db, user, body);
  const existing = await db.select({ id: passkeys.id, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, userId));
  if (existing.length >= MAX_PASSKEYS) throw badRequest("Remove a device first.");
  const profile = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId), columns: { displayName: true } });
  const rp = relyingParty(c.env, c.req.header("origin"));
  const options = await generateRegistrationOptions({
    rpName: "VIBIN",
    rpID: rp.id,
    userName: user.email,
    userDisplayName: profile?.displayName ?? user.email,
    userID: new Uint8Array(new TextEncoder().encode(userId)),
    attestationType: "none",
    excludeCredentials: existing.map((k) => ({ id: k.id, transports: k.transports ? (JSON.parse(k.transports) as AuthenticatorTransportFuture[]) : undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    timeout: 60_000,
  });
  const ticket = newSessionId();
  await putChallenge(db, "passkey-add", ticket, { data: { challenge: options.challenge, userId } }, 5 * 60);
  return c.json({ options, ticket });
});

myPasskeyRoutes.post("/", async (c) => {
  const userId = c.get("userId")!;
  await rateLimit(c.env, "passkey-add", userId, 20, 3600);
  const body = await parseBody(c, z.object({ ticket: z.string().min(20).max(100), response: clientResponse }));
  const db = createDb(c.env);
  const pending = await takeChallenge<{ challenge: string; userId: string }>(db, "passkey-add", body.ticket);
  if (!pending || pending.userId !== userId) throw badRequest("This took too long. Please try again.");
  const rp = relyingParty(c.env, c.req.header("origin"));
  let info;
  try {
    const result = await verifyRegistrationResponse({
      response: body.response as unknown as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
    });
    info = result.verified ? result.registrationInfo : undefined;
  } catch (err) {
    console.error("passkey registration refused:", err instanceof Error ? err.message : String(err));
  }
  if (!info) throw badRequest("That didn't work. Please try again.");
  const label = deviceLabel(c.req.header("user-agent") ?? "");
  const transports = (body.response.response as { transports?: unknown }).transports;
  await db
    .insert(passkeys)
    .values({
      id: info.credential.id,
      userId,
      publicKey: toB64url(info.credential.publicKey),
      counter: info.credential.counter,
      transports: Array.isArray(transports) ? JSON.stringify(transports.filter((t) => typeof t === "string").slice(0, 6)) : null,
      label,
    })
    .onConflictDoNothing();
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { email: true, lang: true } });
  if (user) await sendEmail(c.env, { to: user.email, ...passkeyAddedMail(label, requestMailLang(c, user.lang)) });
  return c.json({ passkeys: await listFor(db, userId) }, 201);
});

myPasskeyRoutes.delete("/:id", async (c) => {
  const userId = c.get("userId")!;
  const db = createDb(c.env);
  await db.delete(passkeys).where(and(eq(passkeys.userId, userId), eq(passkeys.id, c.req.param("id"))));
  return c.json({ passkeys: await listFor(db, userId) });
});
