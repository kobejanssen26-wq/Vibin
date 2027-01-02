/**
 * Short-lived sign-in state in D1 (not KV: codes must be used at most once, and wrong guesses counted exactly).
 * Only a hash of the key is stored; codes are stored hashed too.
 */
import { and, eq, gt, lt, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { authChallenges } from "../db/schema";
import { sha256Hex } from "./password";

export type ChallengeKind = "code" | "confirm" | "signup" | "oauth" | "passkey-add" | "passkey-login" | "two-step";
export const MAX_CODE_ATTEMPTS = 5;

const nowS = () => Math.floor(Date.now() / 1000);
const idOf = async (kind: ChallengeKind, key: string) => `${kind}:${await sha256Hex(key)}`;

/** Store (or replace) one. */
export async function putChallenge(db: DB, kind: ChallengeKind, key: string, value: { secretHash?: string; data?: unknown }, ttlSec: number): Promise<void> {
  const row = {
    id: await idOf(kind, key),
    secretHash: value.secretHash ?? null,
    data: value.data === undefined ? null : JSON.stringify(value.data),
    attempts: 0,
    expiresAt: nowS() + ttlSec,
  };
  await db.insert(authChallenges).values(row).onConflictDoUpdate({ target: authChallenges.id, set: row });
}

/** Use one up: returns its data exactly once, or null when unknown or expired. */
export async function takeChallenge<T>(db: DB, kind: ChallengeKind, key: string): Promise<T | null> {
  const [row] = await db.delete(authChallenges).where(eq(authChallenges.id, await idOf(kind, key))).returning();
  if (!row || row.expiresAt <= nowS()) return null;
  return (row.data ? JSON.parse(row.data) : {}) as T;
}

/**
 * Look at one without using it up, for a step where a typo must not mean starting over. Every look counts: after
 * MAX_CODE_ATTEMPTS (or when unknown or expired) it is null. Use it up with takeChallenge once the answer was right.
 */
export async function peekChallenge<T>(db: DB, kind: ChallengeKind, key: string): Promise<T | null> {
  const [row] = await db
    .update(authChallenges)
    .set({ attempts: sql`${authChallenges.attempts} + 1` })
    .where(and(eq(authChallenges.id, await idOf(kind, key)), gt(authChallenges.expiresAt, nowS()), lt(authChallenges.attempts, MAX_CODE_ATTEMPTS)))
    .returning({ data: authChallenges.data });
  if (!row) return null;
  return (row.data ? JSON.parse(row.data) : {}) as T;
}

/**
 * Check a code. Every try counts (also right ones), at most MAX_CODE_ATTEMPTS per code; a right code is used up.
 * "gone" = no code, expired or tried too often: a new one is needed.
 */
export async function tryCode(db: DB, kind: "code" | "confirm", key: string, codeHash: string): Promise<"ok" | "wrong" | "gone"> {
  const id = await idOf(kind, key);
  const [row] = await db
    .update(authChallenges)
    .set({ attempts: sql`${authChallenges.attempts} + 1` })
    .where(and(eq(authChallenges.id, id), gt(authChallenges.expiresAt, nowS()), lt(authChallenges.attempts, MAX_CODE_ATTEMPTS)))
    .returning({ secretHash: authChallenges.secretHash });
  if (!row) return "gone";
  if (row.secretHash !== codeHash) return "wrong";
  const used = await db.delete(authChallenges).where(and(eq(authChallenges.id, id), eq(authChallenges.secretHash, codeHash))).returning({ id: authChallenges.id });
  return used.length ? "ok" : "gone";
}

/** Cron: remove what has expired. */
export async function sweepChallenges(db: DB, now = nowS()): Promise<void> {
  await db.delete(authChallenges).where(lt(authChallenges.expiresAt, now));
}

/** A random 6-digit code ("004213" is a code too). */
export function newLoginCode(): string {
  const buf = new Uint32Array(1);
  // reject the top of the range so every code is equally likely
  do crypto.getRandomValues(buf);
  while (buf[0]! >= 4_294_000_000);
  return String(buf[0]! % 1_000_000).padStart(6, "0");
}
