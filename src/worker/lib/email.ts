import type { Env } from "../env";

/**
 * Transactional email. In development (no EMAIL_API_KEY) the message is written
 * to the Worker log instead of being sent — the verification/reset link is
 * printed so you can copy it. This is deliberately visible, not fake: the app
 * tells the user "check your email (or the server console in dev)".
 *
 * To enable real delivery, set EMAIL_API_KEY and implement `send` against your
 * provider (e.g. Resend, Postmark, MailChannels). The interface stays the same.
 */
export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
}

/** A guest's placeholder address (…@gast.invalid) or any other ".invalid" one can never receive mail: never even try. */
export const isUndeliverable = (address: string): boolean => /\.invalid$/i.test(address.trim());

export function guestLinkMail(url: string, lang?: string): { subject: string; text: string } {
  return lang === "en"
    ? {
        subject: "Your personal VIBIN link",
        text: `Here is your personal link. Open it to get back to your group, on any device. Opening it also confirms this e-mail address.\n\n${url}\n\nDon't share this link: whoever has it can vote as you. Didn't ask for this? Ignore this message and nothing happens.`,
      }
    : {
        subject: "Je persoonlijke VIBIN-link",
        text: `Hier is je persoonlijke link. Open hem om op elk toestel terug bij je groep te komen. Door hem te openen bevestig je ook dit e-mailadres.\n\n${url}\n\nDeel deze link niet: wie hem heeft, kan in jouw naam stemmen. Niet zelf gevraagd? Negeer dit bericht, dan gebeurt er niets.`,
      };
}

export async function sendEmail(env: Env, msg: OutboundEmail): Promise<void> {
  if (isUndeliverable(msg.to)) return;
  if (!env.EMAIL_API_KEY) {
    if (env.APP_ENV === "development") {
      // Dev convenience: the verification / reset link is printed to the
      // Worker console so you can copy it. Never do this in production.
      console.log(
        `\n[email:dev] To: ${msg.to}\n[email:dev] Subject: ${msg.subject}\n[email:dev] ${msg.text}\n`,
      );
    } else {
      // Production with no provider configured: do NOT log the link (it could
      // contain a reset token). Surface a warning for the operator instead.
      console.warn(
        `Email not sent to ${msg.to} ("${msg.subject}") — EMAIL_API_KEY is not set.`,
      );
    }
    return;
  }
  // Resend. A provider hiccup (outage, rate-limit, transient 5xx) must never
  // break the caller's flow — a failed verification / reset mail is recoverable
  // (the user can ask for another), a 500 on signup is not. Log and move on.
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM ?? "VIBIN <noreply@vibin.be>",
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
      }),
    });
    if (!res.ok) {
      console.error("Email send failed:", res.status, (await res.text()).slice(0, 300));
    }
  } catch (err) {
    console.error("Email send threw:", err instanceof Error ? err.message : String(err));
  }
}

export function verifyEmailBody(url: string): OutboundEmail["text"] {
  return `Welcome to VIBIN!\n\nConfirm your email address to finish setting up your account:\n${url}\n\nThis link expires in 24 hours. If you didn't sign up, ignore this message.`;
}

export function changeEmailVerifyBody(url: string): OutboundEmail["text"] {
  return `Confirm this is your new VIBIN email address:\n${url}\n\nThis link expires in 24 hours. If you didn't request this change, contact us. Your old email can still be used to reach support.`;
}

export function resetEmailBody(url: string): OutboundEmail["text"] {
  return `Someone (hopefully you) asked to reset your VIBIN password.\n\nReset it here:\n${url}\n\nThis link expires in 1 hour. If you didn't request this, ignore this message and your password won't change.`;
}

/** Security notices: sent to the address on the account so a takeover doesn't go unnoticed. */
export function passwordChangedBody(): OutboundEmail["text"] {
  return `Your VIBIN password was just changed.\n\nIf that was you, there's nothing to do. If it wasn't, reset your password right away (Forgot password on the sign-in page) and contact us at contact@vibin.be.`;
}

export function emailChangedNoticeBody(newEmail: string): OutboundEmail["text"] {
  return `The email address on your VIBIN account was just changed to ${newEmail}.\n\nIf that was you, there's nothing to do. If it wasn't, contact us at contact@vibin.be straight away so we can secure your account.`;
}

/* ------------------------------------------------------------------------------------------ *
 * Delivery with a result (used by the outreach mails and the sign-up welcome mail)
 * ------------------------------------------------------------------------------------------ */

export type ProviderResult =
  | { ok: true; id: string }
  | { ok: false; error: string; retryable: boolean };

export interface DeliverMail {
  from: string;
  to: string;
  /** The real intended recipient (differs from `to` in test mode). */
  originalTo: string;
  replyTo: string;
  subject: string;
  text: string;
  html?: string;
  headers: Record<string, string>;
  idempotencyKey: string;
}

export async function deliverEmail(env: Env, mail: DeliverMail): Promise<ProviderResult> {
  if (isUndeliverable(mail.to)) return { ok: false, error: "undeliverable address", retryable: false };
  // Outside production NO external system is ever contacted.
  if (env.APP_ENV !== "production") {
    // Test hook, non-production only: an address whose local part is "providerfail" simulates a provider error.
    if (env.OUTREACH_MOCK_PROVIDER === "fail" || mail.originalTo.startsWith("providerfail@")) {
      return { ok: false, error: "mock provider: simulated failure", retryable: true };
    }
    return { ok: true, id: `mock-${mail.idempotencyKey}` };
  }
  if (!env.EMAIL_API_KEY) return { ok: false, error: "geen e-mailprovider-sleutel", retryable: false };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": mail.idempotencyKey,
      },
      body: JSON.stringify({
        from: mail.from,
        to: [mail.to],
        reply_to: mail.replyTo,
        subject: mail.subject,
        text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
        headers: mail.headers,
      }),
    });
    const body = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        error: `provider ${res.status}: ${body.slice(0, 200)}`,
        retryable: res.status >= 500 || res.status === 429,
      };
    }
    let id = "unknown";
    try {
      id = (JSON.parse(body) as { id?: string }).id ?? id;
    } catch {
      /* keep "unknown" */
    }
    return { ok: true, id };
  } catch (e) {
    // The request may or may not have been processed; the idempotency key makes a retry safe.
    return { ok: false, error: `netwerkfout: ${e instanceof Error ? e.message.slice(0, 120) : "onbekend"}`, retryable: true };
  }
}
