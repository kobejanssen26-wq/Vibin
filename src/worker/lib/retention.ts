/**
 * The storage periods promised in the privacy statement (src/client/pages/legal), enforced. Change both together.
 */
import type { Env } from "../env";
import { settleAllExpired } from "./codes";

const MONTH = 30 * 24 * 3600;

export async function runRetentionTick(env: Env, now = Math.floor(Date.now() / 1000)): Promise<void> {
  await settleAllExpired(env, now); // first, so points come back before any old code is removed
  await env.DB.batch([
    // usage statistics: at most 25 months; error reports: at most 12 months
    env.DB.prepare(`DELETE FROM analytics_events WHERE created_at < ?1`).bind(now - 25 * MONTH),
    env.DB.prepare(`DELETE FROM analytics_events WHERE name IN ('client_error','server_error') AND created_at < ?1`).bind(now - 12 * MONTH),
    // the admin's log of who did what (with IP address): at most 24 months
    env.DB.prepare(`DELETE FROM audit_log WHERE created_at < ?1`).bind(now - 24 * MONTH),
    // closed support questions (their messages go with them): at most 24 months after the last change
    env.DB.prepare(`DELETE FROM support_tickets WHERE status IN ('resolved','closed') AND updated_at < ?1`).bind(now - 24 * MONTH),
    // business enquiries: at most 24 months after the last contact (handled), or after they came in
    env.DB.prepare(`DELETE FROM signups WHERE kind = 'business' AND COALESCE(handled_at, created_at) < ?1`).bind(now - 24 * MONTH),
    // the log of e-mails and browser notifications that were sent (or not): at most 12 months
    env.DB.prepare(`DELETE FROM outbox WHERE created_at < ?1`).bind(now - 12 * MONTH),
    // deal and reward codes: unused ones at most 24 months; used ones (bookkeeping) at most 10 years
    env.DB.prepare(`DELETE FROM redemptions WHERE status IN ('cancelled','expired') AND created_at < ?1`).bind(now - 24 * MONTH),
    env.DB.prepare(`DELETE FROM redemptions WHERE status = 'confirmed' AND confirmed_at < ?1`).bind(now - 120 * MONTH),
    // used-up e-mail links
    env.DB.prepare(`DELETE FROM email_tokens WHERE expires_at < ?1`).bind(now - MONTH),
  ]);
}
