/**
 * "Continue with Google": the ordinary server-side OpenID Connect round trip (authorization code + PKCE). No Google script runs on
 * our pages. It only works once GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (docs/inloggen-en-robotcontrole.md).
 *
 *   GET /api/auth/google            → Google (state is bound to this browser with a cookie)
 *   GET /api/auth/google/callback   → back into the app, signed in
 */
import { Hono, type Context } from "hono";
import { and, eq } from "drizzle-orm";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { userIdentities, users } from "../db/schema";
import { NO_PASSWORD, TWO_STEP_COOKIE, TWO_STEP_COOKIE_PATH, TWO_STEP_TTL, createAccount, signIn, signInOneFactor } from "../lib/accounts";
import { putChallenge, takeChallenge } from "../lib/challenges";
import { notFound } from "../lib/errors";
import { newSessionId } from "../lib/id";
import { censor } from "../lib/profanity";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { track } from "../lib/analytics";
import { LIMITS } from "@shared/constants";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const STATE_COOKIE = "vibin_oauth";
const COOKIE_PATH = "/api/auth/google";

export const googleEnabled = (env: Env): boolean => !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET;

const origin = (env: Env) => new URL(env.APP_URL).origin;
export const redirectUri = (env: Env) => `${origin(env)}/api/auth/google/callback`;

/** Where to go afterwards: only a path on this site ("/app", "/groups/x"), never another website. */
export function safeFrom(value: string | undefined, appUrl: string): string {
  if (!value || value.length > 300 || !/^\/(?![/\\])[^\s\\]*$/.test(value)) return "/app";
  const base = new URL(appUrl).origin;
  return new URL(value, base).origin === base ? value : "/app";
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomB64url = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export type GoogleClaims = { sub: string; email?: string; email_verified?: boolean | string; hd?: string; name?: string; given_name?: string; nonce?: string; iss?: string; aud?: string; exp?: number };

/** The payload of a JWT (no signature check: see exchange()). */
export function readClaims(idToken: string): GoogleClaims | null {
  try {
    const part = idToken.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(part), (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as GoogleClaims;
  } catch {
    return null;
  }
}

/**
 * Swap the code for Google's statement about who this is. The id token comes straight from Google over TLS, so its signature needs no
 * separate check (OpenID Connect Core 3.1.3.7); issuer, audience and expiry are checked all the same.
 */
async function exchange(env: Env, code: string, verifier: string): Promise<GoogleClaims | null> {
  const url = env.APP_ENV === "development" && env.GOOGLE_TOKEN_URL ? env.GOOGLE_TOKEN_URL : "https://oauth2.googleapis.com/token";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(env) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("google token exchange failed:", res.status, (await res.text()).slice(0, 200));
      return null;
    }
    const claims = readClaims(((await res.json()) as { id_token?: string }).id_token ?? "");
    if (!claims?.sub) return null;
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") return null;
    if (claims.aud !== env.GOOGLE_CLIENT_ID || typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) return null;
    return claims;
  } catch (err) {
    console.error("google token exchange threw:", err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Google only stands behind addresses it hosts itself (Gmail, Workspace). For any other address its "verified" dates from when the
 * Google account was made and the address may have changed hands since: not enough to open an existing VIBIN account with.
 */
export const googleVouches = (email: string, claims: GoogleClaims): boolean => /@(gmail|googlemail)\.com$/.test(email) || !!claims.hd;

/** A first name from what Google knows, that passes the same rules as a typed one. */
export function nameFrom(claims: GoogleClaims): string {
  const { min, max } = LIMITS.displayName;
  for (const raw of [claims.given_name, claims.name, claims.email?.split("@")[0]]) {
    const name = (raw ?? "").trim().slice(0, max);
    if (name.length >= min && !censor(name).flagged) return name;
  }
  return "VIBIN";
}

app.get("/", async (c) => {
  if (!googleEnabled(c.env)) throw notFound();
  await rateLimit(c.env, "google-start", clientIp(c.req.raw), 20, 10 * 60);
  const from = safeFrom(c.req.query("from"), c.env.APP_URL);
  if (c.get("userId") && !c.get("isGuest")) return c.redirect(from, 302);
  const state = newSessionId();
  const verifier = randomB64url(32);
  const nonce = newSessionId();
  await putChallenge(createDb(c.env), "oauth", state, { data: { verifier, nonce, from, lang: c.req.query("lang") === "nl" ? "nl" : "en" } }, 10 * 60);
  setCookie(c, STATE_COOKIE, state, { httpOnly: true, secure: c.env.APP_ENV !== "development", sameSite: "Lax", path: COOKIE_PATH, maxAge: 10 * 60 });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(c.env),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return c.redirect(url.toString(), 302);
});

const back = (c: Context<Ctx>, why: "cancelled" | "expired" | "failed" | "unverified" | "blocked" | "other") => c.redirect(`/login?google=${why}`, 302);

app.get("/callback", async (c) => {
  const cookie = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: COOKIE_PATH });
  if (!googleEnabled(c.env)) return back(c, "failed");
  await rateLimit(c.env, "google-callback", clientIp(c.req.raw), 30, 10 * 60);
  if (c.req.query("error")) return back(c, "cancelled");
  const state = c.req.query("state") ?? "";
  const code = c.req.query("code") ?? "";
  // the state must come back to the same browser that left: nobody can be signed in to someone else's account with a crafted link
  if (!state || !code || state !== cookie) return back(c, "expired");
  const db = createDb(c.env);
  const pending = await takeChallenge<{ verifier: string; nonce: string; from: string; lang: string }>(db, "oauth", state);
  if (!pending) return back(c, "expired");
  const claims = await exchange(c.env, code, pending.verifier);
  if (!claims || claims.nonce !== pending.nonce) return back(c, "failed");
  const email = claims.email?.trim().toLowerCase() ?? "";
  if (!email || (claims.email_verified !== true && claims.email_verified !== "true") || email.endsWith(".invalid") || email.length > 254) return back(c, "unverified");

  const identity = await db.query.userIdentities.findFirst({ where: and(eq(userIdentities.provider, "google"), eq(userIdentities.subject, claims.sub)) });
  const user = identity
    ? await db.query.users.findFirst({ where: eq(users.id, identity.userId) })
    : await db.query.users.findFirst({ where: eq(users.emailNormalized, email) });

  if (user) {
    if (user.status !== "active" || user.isGuest === 1) return back(c, "blocked");
    // linking by address: first make sure nobody else set up that account with it (signInOneFactor does that)
    if (!identity && !googleVouches(email, claims)) return back(c, "other");
    const step = await signInOneFactor(c, db, { ...user, lang: user.lang ?? pending.lang }, identity ? { from: pending.from } : { ownsEmail: true, google: claims.sub, from: pending.from });
    if ("ticket" in step) {
      setCookie(c, TWO_STEP_COOKIE, step.ticket, { httpOnly: true, secure: c.env.APP_ENV !== "development", sameSite: "Lax", path: TWO_STEP_COOKIE_PATH, maxAge: TWO_STEP_TTL });
      return c.redirect("/login?step=2", 302);
    }
    return c.redirect(pending.from, 302);
  }
  const userId = await createAccount(c, db, { email, passwordHash: NO_PASSWORD, displayName: nameFrom(claims), acceptedTerms: true, emailVerified: true });
  track(c, "user_registered", { userId, dedupeKey: `user_registered:${userId}` });
  await db.insert(userIdentities).values({ provider: "google", subject: claims.sub, userId }).onConflictDoNothing();
  await signIn(c, db, userId);
  return c.redirect(pending.from, 302);
});

export default app;
