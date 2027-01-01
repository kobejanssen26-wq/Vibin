/**
 * The robot check on public forms (Cloudflare Turnstile). It runs only when both keys are configured, so nothing changes for local work
 * or while the keys are missing.
 *
 * The browser sends the widget's token in the `x-vibin-captcha` header (the server-rendered waiting page: a hidden form field) and we ask
 * Cloudflare whether it is good. A token works once. A missing or wrong token is refused. When Cloudflare itself cannot answer, or our own
 * secret is wrong, the request goes through (and is logged): the rate limits still apply, and a configuration slip must never lock everybody out.
 */
import type { Context } from "hono";
import type { Env, Vars } from "../env";
import { AppError } from "./errors";
import { clientIp } from "./ratelimit";

export const CAPTCHA_HEADER = "x-vibin-captcha";
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Cloudflare's codes for "your own setup is wrong" / "try again later": not the visitor's fault. */
const NOT_THE_VISITOR = new Set(["missing-input-secret", "invalid-input-secret", "internal-error"]);

/** The widget's public key, or null when the check is switched off. */
export function captchaSiteKey(env: Env): string | null {
  return env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : null;
}

export type CaptchaResult = "ok" | "missing" | "wrong";

export async function checkCaptcha(env: Env, token: string | undefined, ip: string, action: string): Promise<CaptchaResult> {
  if (!captchaSiteKey(env)) return "ok";
  if (!token || token.length > 4096) return "missing";
  const url = env.APP_ENV === "development" && env.TURNSTILE_VERIFY_URL ? env.TURNSTILE_VERIFY_URL : VERIFY_URL;
  let answer: { success?: boolean; action?: string; "error-codes"?: string[] };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY!, response: token, ...(ip !== "unknown" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
    answer = (await res.json()) as typeof answer;
  } catch (err) {
    console.error("robot check unavailable, letting the request through:", err instanceof Error ? err.message : String(err));
    return "ok";
  }
  if (answer.success === true) {
    // a token made for one form must not work on another
    return answer.action && answer.action !== action ? "wrong" : "ok";
  }
  const codes = answer["error-codes"] ?? [];
  if (codes.some((c) => NOT_THE_VISITOR.has(c))) {
    console.error("robot check misconfigured or unavailable, letting the request through:", codes.join(","));
    return "ok";
  }
  return "wrong";
}

export const CAPTCHA_MESSAGE = "Please complete the robot check and try again.";

/** Refuse the request unless the robot check passed. `action` must be the one the widget was rendered with. */
export async function requireCaptcha(c: Context<{ Bindings: Env; Variables: Vars }>, action: string, token = c.req.header(CAPTCHA_HEADER)): Promise<void> {
  if ((await checkCaptcha(c.env, token, clientIp(c.req.raw), action)) !== "ok") {
    throw new AppError(400, "captcha", CAPTCHA_MESSAGE);
  }
}
