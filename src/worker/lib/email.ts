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

/** The language a message to a person is written in: what their browser or app sent, English when unknown. */
export type MailLang = "en" | "nl" | "fr";
export const mailLang = (v: string | null | undefined): MailLang => (v === "nl" || v === "fr" ? v : "en");

export function guestLinkMail(url: string, lang?: string): { subject: string; text: string } {
  const l = lang === "en" || lang === "fr" ? lang : "nl";
  return {
    en: {
      subject: "Your personal VIBIN link",
      text: `Here is your personal link. Open it to get back to your group, on any device. Opening it also confirms this e-mail address.\n\n${url}\n\nDon't share this link: whoever has it can vote as you. Didn't ask for this? Ignore this message and nothing happens.`,
    },
    nl: {
      subject: "Je persoonlijke VIBIN-link",
      text: `Hier is je persoonlijke link. Open hem om op elk toestel terug bij je groep te komen. Door hem te openen bevestig je ook dit e-mailadres.\n\n${url}\n\nDeel deze link niet: wie hem heeft, kan in jouw naam stemmen. Niet zelf gevraagd? Negeer dit bericht, dan gebeurt er niets.`,
    },
    fr: {
      subject: "Votre lien personnel VIBIN",
      text: `Voici votre lien personnel. Ouvrez-le pour retrouver votre groupe sur n'importe quel appareil. En l'ouvrant, vous confirmez aussi cette adresse e-mail.\n\n${url}\n\nNe partagez pas ce lien : quiconque l'a peut voter à votre place. Vous n'avez rien demandé ? Ignorez ce message, il ne se passe rien.`,
    },
  }[l];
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

type AccountKind = "verify" | "changeEmail" | "reset" | "passwordChanged" | "emailChanged";
const ACCOUNT: Record<AccountKind, Record<MailLang, { subject: string; text: (arg: string) => string }>> = {
  verify: {
    en: {
      subject: "Confirm your VIBIN account",
      text: (url) => `Welcome to VIBIN!\n\nConfirm your email address to finish setting up your account:\n${url}\n\nThis link expires in 24 hours. If you didn't sign up, ignore this message.`,
    },
    nl: {
      subject: "Bevestig je VIBIN-account",
      text: (url) => `Welkom bij VIBIN!\n\nBevestig je e-mailadres om je account af te ronden:\n${url}\n\nDeze link verloopt over 24 uur. Heb je je niet aangemeld? Negeer dit bericht.`,
    },
    fr: {
      subject: "Confirmez votre compte VIBIN",
      text: (url) => `Bienvenue sur VIBIN !\n\nConfirmez votre adresse e-mail pour terminer la création de votre compte :\n${url}\n\nCe lien expire dans 24 heures. Si vous ne vous êtes pas inscrit(e), ignorez ce message.`,
    },
  },
  changeEmail: {
    en: {
      subject: "Confirm your new VIBIN email",
      text: (url) => `Confirm this is your new VIBIN email address:\n${url}\n\nThis link expires in 24 hours. If you didn't request this change, contact us. Your old email can still be used to reach support.`,
    },
    nl: {
      subject: "Bevestig je nieuwe VIBIN-e-mailadres",
      text: (url) => `Bevestig dat dit je nieuwe e-mailadres voor VIBIN is:\n${url}\n\nDeze link verloopt over 24 uur. Heb je deze wijziging niet aangevraagd? Neem contact met ons op. Met je oude e-mailadres kun je de support nog steeds bereiken.`,
    },
    fr: {
      subject: "Confirmez votre nouvelle adresse e-mail VIBIN",
      text: (url) => `Confirmez que c'est votre nouvelle adresse e-mail VIBIN :\n${url}\n\nCe lien expire dans 24 heures. Si vous n'avez pas demandé ce changement, contactez-nous. Votre ancienne adresse reste utilisable pour joindre l'assistance.`,
    },
  },
  reset: {
    en: {
      subject: "Reset your VIBIN password",
      text: (url) => `Someone (hopefully you) asked to reset your VIBIN password.\n\nReset it here:\n${url}\n\nThis link expires in 1 hour. If you didn't request this, ignore this message and your password won't change.`,
    },
    nl: {
      subject: "Stel je VIBIN-wachtwoord opnieuw in",
      text: (url) => `Iemand (hopelijk jij) vroeg om je VIBIN-wachtwoord opnieuw in te stellen.\n\nStel het hier opnieuw in:\n${url}\n\nDeze link verloopt over 1 uur. Heb je dit niet aangevraagd? Negeer dit bericht, dan verandert je wachtwoord niet.`,
    },
    fr: {
      subject: "Réinitialisez votre mot de passe VIBIN",
      text: (url) => `Quelqu'un (vous, on l'espère) a demandé la réinitialisation de votre mot de passe VIBIN.\n\nRéinitialisez-le ici :\n${url}\n\nCe lien expire dans 1 heure. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne changera pas.`,
    },
  },
  // Security notices: sent to the address on the account so a takeover doesn't go unnoticed.
  passwordChanged: {
    en: {
      subject: "Your VIBIN password was changed",
      text: () => `Your VIBIN password was just changed.\n\nIf that was you, there's nothing to do. If it wasn't, reset your password right away (Forgot password on the sign-in page) and contact us at contact@vibin.be.`,
    },
    nl: {
      subject: "Je VIBIN-wachtwoord is gewijzigd",
      text: () => `Je VIBIN-wachtwoord is zojuist gewijzigd.\n\nWas jij dat? Dan hoef je niets te doen. Was jij het niet? Stel je wachtwoord dan meteen opnieuw in (Wachtwoord vergeten op de inlogpagina) en neem contact met ons op via contact@vibin.be.`,
    },
    fr: {
      subject: "Votre mot de passe VIBIN a été modifié",
      text: () => `Votre mot de passe VIBIN vient d'être modifié.\n\nSi c'était vous, il n'y a rien à faire. Sinon, réinitialisez votre mot de passe immédiatement (« Mot de passe oublié » sur la page de connexion) et contactez-nous à contact@vibin.be.`,
    },
  },
  emailChanged: {
    en: {
      subject: "The email address on your VIBIN account was changed",
      text: (newEmail) => `The email address on your VIBIN account was just changed to ${newEmail}.\n\nIf that was you, there's nothing to do. If it wasn't, contact us at contact@vibin.be straight away so we can secure your account.`,
    },
    nl: {
      subject: "Het e-mailadres van je VIBIN-account is gewijzigd",
      text: (newEmail) => `Het e-mailadres van je VIBIN-account is zojuist gewijzigd naar ${newEmail}.\n\nWas jij dat? Dan hoef je niets te doen. Was jij het niet? Neem dan meteen contact met ons op via contact@vibin.be, zodat we je account kunnen beveiligen.`,
    },
    fr: {
      subject: "L'adresse e-mail de votre compte VIBIN a été modifiée",
      text: (newEmail) => `L'adresse e-mail de votre compte VIBIN vient d'être modifiée en ${newEmail}.\n\nSi c'était vous, il n'y a rien à faire. Sinon, contactez-nous tout de suite à contact@vibin.be afin que nous puissions sécuriser votre compte.`,
    },
  },
};

/** Subject and text of a mail about the account, in the language the person is using the site in. `arg` is the link, or the new address for "emailChanged". */
export function accountMail(kind: AccountKind, lang: MailLang, arg = ""): { subject: string; text: string } {
  const m = ACCOUNT[kind][lang];
  return { subject: m.subject, text: m.text(arg) };
}

/** English texts, for the owner recovery mail. */
export const verifyEmailBody = (url: string): OutboundEmail["text"] => accountMail("verify", "en", url).text;
export const changeEmailVerifyBody = (url: string): OutboundEmail["text"] => accountMail("changeEmail", "en", url).text;
export const resetEmailBody = (url: string): OutboundEmail["text"] => accountMail("reset", "en", url).text;
export const passwordChangedBody = (): OutboundEmail["text"] => accountMail("passwordChanged", "en").text;
export const emailChangedNoticeBody = (newEmail: string): OutboundEmail["text"] => accountMail("emailChanged", "en", newEmail).text;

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
