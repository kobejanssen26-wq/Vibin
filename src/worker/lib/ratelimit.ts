import type { Env } from "../env";
import { tooMany } from "./errors";

/**
 * Per-instance fallback counter. Used only while KV is unavailable (outage or an exhausted plan
 * quota), so that sign-in, invitation and recovery endpoints keep *some* brute-force protection
 * instead of none. It is per Worker instance, so it is weaker than the KV counter — never a
 * replacement for it — but it can never lock out more than `limit` requests per instance and window.
 */
const fallback = new Map<string, { count: number; resetAt: number }>();
const FALLBACK_MAX_KEYS = 5000;

function fallbackHit(key: string, limit: number, windowSec: number): void {
  const now = Date.now();
  if (fallback.size >= FALLBACK_MAX_KEYS) {
    for (const [k, v] of fallback) if (v.resetAt <= now) fallback.delete(k);
    if (fallback.size >= FALLBACK_MAX_KEYS) fallback.clear(); // hard cap: a window may reset early, memory stays bounded
  }
  const cur = fallback.get(key);
  if (!cur || cur.resetAt <= now) {
    fallback.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return;
  }
  if (cur.count >= limit) throw tooMany();
  cur.count++;
}

/**
 * Fixed-window rate limiter backed by KV. Not perfectly precise under heavy
 * concurrency (KV is eventually consistent) but entirely adequate for abuse
 * prevention on auth + write endpoints. For hot paths, swap in a Durable Object.
 */
export async function rateLimit(
  env: Env,
  bucket: string,
  key: string,
  limit: number,
  windowSec: number,
): Promise<void> {
  // Disabled locally so end-to-end tests can create many accounts quickly.
  if (env.APP_ENV === "development") return;
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / windowSec);
  const kvKey = `rl:${bucket}:${key}:${window}`;
  // The limiter is an abuse guard, not a gate: if KV itself is unavailable the request is NOT refused
  // (that would take login/signup down with it) but it is counted in memory instead of not at all.
  let current: number;
  try {
    current = Number((await env.KV.get(kvKey)) ?? "0");
  } catch (err) {
    console.error("rate limiter: KV read failed, counting in memory:", bucket, err);
    fallbackHit(kvKey, limit, windowSec);
    return;
  }
  if (current >= limit) throw tooMany();
  try {
    await env.KV.put(kvKey, String(current + 1), { expirationTtl: windowSec + 5 });
  } catch (err) {
    console.error("rate limiter: KV write failed, counting in memory:", bucket, err);
    fallbackHit(kvKey, limit, windowSec);
  }
}

/**
 * Per-instance limiter that never touches KV (no write quota used). For cheap, chatty endpoints where
 * the goal is only to stop one account from hammering something expensive behind us (e.g. the shared
 * GitHub token behind the File Manager), not to stop a determined attacker.
 */
export function rateLimitLocal(
  bucket: string,
  key: string,
  limit: number,
  windowSec: number,
  env?: Env,
): void {
  if (env?.APP_ENV === "development") return; // local end-to-end tests make many calls, quickly
  if (!Number.isFinite(limit) || limit <= 0) throw tooMany();
  fallbackHit(`local:${bucket}:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`, limit, windowSec);
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
