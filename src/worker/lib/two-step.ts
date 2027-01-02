/**
 * Two-step verification for ordinary accounts, for whoever turns it on (Profile → Two-step verification): after the password,
 * the mailed code or Google, one more code from an authenticator app on their phone. Passkeys are not asked: they already are
 * two things (the device, and your face, finger or device code). The shared secret is stored encrypted, the reserve codes only
 * as a hash. The admin panel has its own, compulsory one (routes/admin-auth.ts).
 */
import { and, eq, isNull } from "drizzle-orm";
import type { DB } from "../db/client";
import type { Env } from "../env";
import { twoStep, twoStepCodes } from "../db/schema";
import { decryptSecret, encryptSecret } from "./crypto-box";
import { sha256Hex } from "./password";
import { newRecoveryCode, normaliseCode } from "./recovery-codes";
import { claimTotpStep } from "./totp-replay";
import { generateTotpSecret, otpauthUri, verifyTotpStep } from "./totp";

export const RESERVE_CODES = 10;

const nowS = () => Math.floor(Date.now() / 1000);
/** One use per 30-second code, counted apart from the admin panel's own authenticator. */
const replayKey = (userId: string) => `login:${userId}`;

/** Since when it is on, or null when it is off (also while someone is still setting it up). */
export async function twoStepSince(db: DB, userId: string): Promise<number | null> {
  const row = await db.query.twoStep.findFirst({ where: eq(twoStep.userId, userId), columns: { confirmedAt: true } });
  return row?.confirmedAt ?? null;
}

export async function reserveCodesLeft(db: DB, userId: string): Promise<number> {
  const rows = await db.select({ h: twoStepCodes.codeHash }).from(twoStepCodes).where(and(eq(twoStepCodes.userId, userId), isNull(twoStepCodes.usedAt)));
  return rows.length;
}

/** A new secret to put in the app. It counts for nothing until enableTwoStep saw a code made with it. */
export async function startTwoStep(env: Env, db: DB, userId: string, accountLabel: string): Promise<{ secret: string; uri: string }> {
  const secret = generateTotpSecret();
  const row = { userId, secretEnc: await encryptSecret(env, secret), confirmedAt: null, createdAt: nowS() };
  // never over one that is already on, also when two requests cross each other
  await db.insert(twoStep).values(row).onConflictDoUpdate({ target: twoStep.userId, set: row, setWhere: isNull(twoStep.confirmedAt) });
  return { secret, uri: otpauthUri({ secretB32: secret, issuer: "VIBIN", account: accountLabel }) };
}

/** The first right code switches it on. Returns the reserve codes (the only time they can be read), or null for a wrong code. */
export async function enableTwoStep(env: Env, db: DB, userId: string, code: string): Promise<string[] | null> {
  const row = await db.query.twoStep.findFirst({ where: eq(twoStep.userId, userId) });
  if (!row || row.confirmedAt) return null;
  const step = await verifyTotpStep(await decryptSecret(env, row.secretEnc), code);
  if (step === null || !(await claimTotpStep(env, replayKey(userId), step))) return null;
  const codes = await newReserveCodes(db, userId);
  await db.update(twoStep).set({ confirmedAt: nowS() }).where(eq(twoStep.userId, userId));
  return codes;
}

/** A fresh set of reserve codes; the old ones stop working. */
export async function newReserveCodes(db: DB, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RESERVE_CODES }, newRecoveryCode);
  const rows = await Promise.all(codes.map(async (code) => ({ userId, codeHash: await sha256Hex(normaliseCode(code)) })));
  await db.batch([db.delete(twoStepCodes).where(eq(twoStepCodes.userId, userId)), db.insert(twoStepCodes).values(rows)]);
  return codes;
}

/**
 * The second step: 6 digits from the app, or one of the reserve codes. Each can be used once.
 * Returns which of the two it was, or null when it is not right (or two-step verification is off).
 */
export async function checkTwoStepCode(env: Env, db: DB, userId: string, input: string): Promise<"app" | "reserve" | null> {
  const row = await db.query.twoStep.findFirst({ where: eq(twoStep.userId, userId) });
  if (!row?.confirmedAt) return null;
  const digits = input.replace(/\s+/g, "");
  if (/^\d{6}$/.test(digits)) {
    const step = await verifyTotpStep(await decryptSecret(env, row.secretEnc), digits);
    return step !== null && (await claimTotpStep(env, replayKey(userId), step)) ? "app" : null;
  }
  // one statement finds the unused code and marks it used, so the same code can't be spent twice at once
  const used = await db
    .update(twoStepCodes)
    .set({ usedAt: nowS() })
    .where(and(eq(twoStepCodes.userId, userId), eq(twoStepCodes.codeHash, await sha256Hex(normaliseCode(input))), isNull(twoStepCodes.usedAt)))
    .returning({ h: twoStepCodes.codeHash });
  return used.length ? "reserve" : null;
}

export async function removeTwoStep(db: DB, userId: string): Promise<void> {
  await db.batch([db.delete(twoStep).where(eq(twoStep.userId, userId)), db.delete(twoStepCodes).where(eq(twoStepCodes.userId, userId))]);
}
