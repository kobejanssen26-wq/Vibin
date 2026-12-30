/**
 * Sessions live in KV (fast, edge-local, TTL'd) — never trusted from the client.
 * Key:   session:<sessionId>
 * Value: { userId, csrf, createdAt, lastSeenAt, ua }
 *
 * Expiration is a SLIDING window keyed on activity, not a fixed lifetime from
 * login: every authenticated request within SESSION_INACTIVITY_DAYS extends
 * it (see `touchSession` + middleware/auth.ts), so "log in once, stay logged
 * in while actively using VIBIN" — only real inactivity signs the user out.
 */
import { and, eq, isNull } from "drizzle-orm";
import type { Env } from "../env";
import { createDb } from "../db/client";
import { adminSessions } from "../db/schema";
import { newCsrfToken } from "./cookies";
import { newSessionId } from "./id";
import { sessionInactivitySeconds } from "./session-config";
export { sessionInactivitySeconds } from "./session-config";

export interface SessionRecord {
  userId: string;
  csrf: string;
  createdAt: number;
  lastSeenAt: number;
  ua: string;
  /** Set for guest sessions: they may only reach the few routes in middleware/guest.ts. */
  guest?: boolean;
}

const key = (id: string) => `session:${id}`;

/** Only re-extend the KV TTL / cookie at most this often, not on every single
 *  request — a day of slack is negligible against a 14-day window and keeps
 *  KV writes (and Set-Cookie churn) low. */
export const SESSION_TOUCH_THRESHOLD_SECONDS = 24 * 60 * 60;

export async function createSession(
  env: Env,
  userId: string,
  ua: string,
  guest = false,
): Promise<{ sessionId: string; csrf: string }> {
  const sessionId = newSessionId();
  const csrf = newCsrfToken();
  const now = Math.floor(Date.now() / 1000);
  const record: SessionRecord = {
    userId,
    csrf,
    createdAt: now,
    lastSeenAt: now,
    ua: ua.slice(0, 200),
    ...(guest ? { guest: true } : {}),
  };
  await env.KV.put(key(sessionId), JSON.stringify(record), {
    expirationTtl: sessionInactivitySeconds(env),
  });
  return { sessionId, csrf };
}

export async function getSession(
  env: Env,
  sessionId: string,
): Promise<SessionRecord | null> {
  const raw = await env.KV.get(key(sessionId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SessionRecord>;
    // Tolerate sessions written before lastSeenAt existed.
    if (typeof parsed.lastSeenAt !== "number") parsed.lastSeenAt = parsed.createdAt ?? 0;
    return parsed as SessionRecord;
  } catch {
    return null;
  }
}

/** One small KV key per live session of a user. Unlike a JSON list under one key there is no
 *  read-modify-write race and no cap, and the key is refreshed with the session (see touchSession), so a
 *  long-lived sliding session can never fall out of the index. */
const indexKey = (userId: string, sessionId: string) => `usess:${userId}:${sessionId}`;

/** Slides the session's expiration forward. Idempotent no-op if it was
 *  already touched recently (see SESSION_TOUCH_THRESHOLD_SECONDS) — callers
 *  should check that themselves to also decide whether to reissue cookies. */
export async function touchSession(
  env: Env,
  sessionId: string,
  record: SessionRecord,
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const ttl = { expirationTtl: sessionInactivitySeconds(env) };
  await Promise.all([
    env.KV.put(key(sessionId), JSON.stringify({ ...record, lastSeenAt: now }), ttl),
    env.KV.put(indexKey(record.userId, sessionId), "1", ttl),
  ]);
}

export async function destroySession(env: Env, sessionId: string): Promise<void> {
  const record = await getSession(env, sessionId);
  await env.KV.delete(key(sessionId));
  if (record) await env.KV.delete(indexKey(record.userId, sessionId));
}

/** Invalidate every session for a user (password reset, account deletion,
 *  suspension, password/email change). Pass `exceptSessionId` to keep the session making
 *  the current request alive (e.g. changing your own password shouldn't log
 *  out the device you're changing it from). Admin-panel sessions (a separate,
 *  D1-backed kind used by the owner / admins / developers) are ALWAYS ended too:
 *  changing or resetting a password must lock out whoever was signed in with the old one. */
export async function destroyAllSessions(
  env: Env,
  userId: string,
  exceptSessionId?: string,
): Promise<void> {
  await createDb(env)
    .update(adminSessions)
    .set({ revokedAt: Math.floor(Date.now() / 1000) })
    .where(and(eq(adminSessions.userId, userId), isNull(adminSessions.revokedAt)));

  const ids = new Set<string>();
  // Current index: one key per session.
  const prefix = `usess:${userId}:`;
  let cursor: string | undefined;
  do {
    const page = await env.KV.list({ prefix, cursor });
    for (const k of page.keys) ids.add(k.name.slice(prefix.length));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  // Older sessions were listed in one JSON array (kept readable so they can still be ended).
  const legacyKey = `user_sessions:${userId}`;
  const legacy = await env.KV.get(legacyKey);
  if (legacy) {
    try {
      for (const id of JSON.parse(legacy) as string[]) if (typeof id === "string") ids.add(id);
    } catch {
      /* a corrupt legacy index is simply ignored */
    }
  }

  const doomed = [...ids].filter((id) => id !== exceptSessionId);
  await Promise.all(doomed.flatMap((id) => [env.KV.delete(key(id)), env.KV.delete(indexKey(userId, id))]));
  if (legacy) {
    if (exceptSessionId) {
      await env.KV.put(legacyKey, JSON.stringify([exceptSessionId]), {
        expirationTtl: sessionInactivitySeconds(env),
      });
    } else {
      await env.KV.delete(legacyKey);
    }
  }
}

export async function trackUserSession(
  env: Env,
  userId: string,
  sessionId: string,
): Promise<void> {
  await env.KV.put(indexKey(userId, sessionId), "1", {
    expirationTtl: sessionInactivitySeconds(env),
  });
}
