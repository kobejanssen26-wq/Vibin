import type { Env } from "../env";
import { tooMany } from "./errors";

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
  // The limiter is an abuse guard, not a gate: if KV itself is unavailable (outage or an exhausted plan quota)
  // the request is allowed instead of taking login/signup down with it.
  let current: number;
  try {
    current = Number((await env.KV.get(kvKey)) ?? "0");
  } catch (err) {
    console.error("rate limiter unavailable (read), allowing request:", bucket, err);
    return;
  }
  if (current >= limit) throw tooMany();
  try {
    await env.KV.put(kvKey, String(current + 1), { expirationTtl: windowSec + 5 });
  } catch (err) {
    console.error("rate limiter unavailable (write), allowing request:", bucket, err);
  }
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
