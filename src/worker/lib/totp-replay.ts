/**
 * One-time use of authenticator codes.
 *
 * A TOTP code stays valid for its 30-second step (and one step either side for clock drift), so a code that was
 * shoulder-surfed, phished or logged could be replayed by someone else within that window. After a successful check
 * the matched step is recorded per account; a code from that step or an earlier one is refused from then on.
 *
 * Stored in system_settings under "totp_step:<userId>" with a single atomic upsert (it only ever moves forward),
 * so two parallel requests carrying the same code can't both win. No schema change needed.
 */
import type { Env } from "../env";

export async function claimTotpStep(env: Env, userId: string, step: number): Promise<boolean> {
  // Local development only: the end-to-end suites sign in many times within one 30-second step. Staging and
  // production always enforce it (tests/web-security.mjs runs against a staging-mode Worker to prove it).
  if (env.APP_ENV === "development") return true;
  const now = Math.floor(Date.now() / 1000);
  const res = await env.DB.prepare(
    `INSERT INTO system_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
     WHERE CAST(system_settings.value AS INTEGER) < CAST(excluded.value AS INTEGER)`,
  )
    .bind(`totp_step:${userId}`, String(step), now)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
