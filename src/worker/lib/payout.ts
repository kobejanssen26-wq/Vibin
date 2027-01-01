/**
 * The bank account somebody wants to be paid back on: the holder's name and an IBAN, encrypted at rest.
 */
import { eq } from "drizzle-orm";
import type { Env } from "../env";
import type { DB } from "../db/client";
import { payoutAccounts } from "../db/schema";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "./crypto-box";
import type { PayoutDTO } from "@shared/types";

export const canStorePayout = (env: Env): boolean => hasEncryptionKey(env);

/** null when there is none, or when it can't be opened (the key changed): then they simply fill it in again. */
export async function readPayout(db: DB, env: Env, userId: string): Promise<PayoutDTO | null> {
  const row = await db.query.payoutAccounts.findFirst({ where: eq(payoutAccounts.userId, userId) });
  if (!row) return null;
  try {
    return { holderName: row.holderName, iban: await decryptSecret(env, row.ibanEnc) };
  } catch {
    return null;
  }
}

export async function writePayout(db: DB, env: Env, userId: string, p: PayoutDTO): Promise<void> {
  const values = { userId, holderName: p.holderName, ibanEnc: await encryptSecret(env, p.iban), updatedAt: Math.floor(Date.now() / 1000) };
  await db.insert(payoutAccounts).values(values).onConflictDoUpdate({ target: payoutAccounts.userId, set: { holderName: values.holderName, ibanEnc: values.ibanEnc, updatedAt: values.updatedAt } });
}

export async function removePayout(db: DB, userId: string): Promise<void> {
  await db.delete(payoutAccounts).where(eq(payoutAccounts.userId, userId));
}
