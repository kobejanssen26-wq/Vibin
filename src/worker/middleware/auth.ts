import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import {
  CSRF_HEADER,
  SESSION_COOKIE,
} from "@shared/constants";
import type { Env, Vars } from "../env";
import { forbidden, unauthorized } from "../lib/errors";
import { getSession, touchSession, SESSION_TOUCH_THRESHOLD_SECONDS } from "../lib/session";
import { setCsrfCookie, setSessionCookie } from "../lib/cookies";

type Ctx = { Bindings: Env; Variables: Vars };

/**
 * Public routes that never read the normal session: the landing page's sign-up and its access code. They do the same for everybody, so a visitor who
 * also holds an app session (the owner testing the app, a returning user) must not be turned away by that session's CSRF check ("Invalid or missing
 * CSRF token"). Cross-site abuse of these routes is stopped by the same-origin rule (sameOriginWrites) and the rate limits.
 */
const SESSION_FREE_PATHS = new Set(["/api/waitlist", "/api/waitlist/answers", "/api/access"]);

/** `Authorization: Bearer <token>` — the token is the KV session id. */
function bearer(c: { req: { header: (n: string) => string | undefined } }) {
  const h = c.req.header("authorization");
  if (!h) return null;
  const m = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(h.trim());
  return m ? m[1]! : null;
}

/**
 * Resolve the session (if any) and stash userId/sessionId on the context.
 * The session id comes from the `vibin_session` cookie (web) or an
 * `Authorization: Bearer` header (native apps). Cookie-backed mutating requests
 * still get the double-submit CSRF check; bearer-backed requests skip it — the
 * token is not an ambient credential and can't be attached cross-site.
 */
export const withSession: MiddlewareHandler<Ctx> = async (c, next) => {
  c.set("userId", null);
  c.set("sessionId", null);
  c.set("isGuest", false);

  // The Owner Command Center has its own session + CSRF scheme
  // (vibin_admin / x-vibin-admin-csrf). Don't let a normal-user vibin_session
  // that the owner also happens to hold trip the app CSRF check on
  // /api/admin/* — those routes never read the normal session anyway.
  const path = new URL(c.req.url).pathname;
  // The company pages have their own secret-link cookie and never read the normal session (routes/venue.ts).
  if (path.startsWith("/api/admin/") || path.startsWith("/api/zaak/") || SESSION_FREE_PATHS.has(path)) {
    return next();
  }

  const cookieSid = getCookie(c, SESSION_COOKIE);
  const bearerSid = cookieSid ? null : bearer(c);
  const sid = cookieSid ?? bearerSid;
  if (sid) {
    const session = await getSession(c.env, sid);
    if (session) {
      c.set("userId", session.userId);
      c.set("sessionId", sid);
      c.set("isGuest", session.guest === true);
      // Double-submit CSRF check — only for cookie (ambient) credentials.
      const method = c.req.method.toUpperCase();
      if (
        !bearerSid &&
        method !== "GET" &&
        method !== "HEAD" &&
        method !== "OPTIONS"
      ) {
        const header = c.req.header(CSRF_HEADER);
        if (!header || header !== session.csrf) {
          throw forbidden("Invalid or missing CSRF token. Refresh and retry.");
        }
      }

      // Sliding expiration: a user active within the inactivity window stays
      // logged in indefinitely — only real inactivity signs them out. Throttled
      // so an active session gets one extra KV write (and, for cookie sessions,
      // one Set-Cookie) per day rather than on every request.
      const now = Math.floor(Date.now() / 1000);
      if (now - session.lastSeenAt > SESSION_TOUCH_THRESHOLD_SECONDS) {
        await touchSession(c.env, sid, session);
        if (cookieSid) {
          // Bearer (mobile) sessions have no cookie to refresh — the KV TTL
          // extension above is all they need; the client just keeps using
          // the same token.
          setSessionCookie(c, sid);
          setCsrfCookie(c, session.csrf);
        }
      }
    }
  }
  await next();
};

/** Gate: 401 unless authenticated. */
export const requireAuth: MiddlewareHandler<Ctx> = async (c, next) => {
  if (!c.get("userId")) throw unauthorized();
  await next();
};

/*
 * Owner Command Center authorization moved to middleware/admin.ts
 * (`requireOwner`) — it uses a separate MFA-verified admin session, not the
 * normal app session, so holding `vibin_session` never grants admin access.
 */
