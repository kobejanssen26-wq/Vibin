/**
 * The public landing page: what a visitor sees at https://vibin.be while the site is in "binnenkort" mode (Admin → Settings).
 *
 * A "stay updated" page, in the style of the pre-launch pages of other sites: one screen, one message, one action (an e-mail field), in the dark
 * VIBIN colours with a bit of life: the logo draws itself once and its dot drops into the V, two big faint V's drift in the corners, and there is
 * confetti after signing up. Deliberately short. VIBIN is in an early phase and may change direction, so the page says where things stand and
 * nothing more about the product: no explanation of what VIBIN is, no feature sections, no promises. The form for companies is folded away under one line.
 *
 * English is the default. A small row of links at the bottom switches the page to Dutch, French or German (`?lang=nl`, see landing-i18n.ts): no cookie,
 * the choice travels in the address and in a hidden field of every form, and is stored with the sign-up so the welcome mail has the same language.
 * After signing up the visitor gets, below the thank-you, a button to share the page with friends and two optional questions (what they would like to
 * do with friends, which activity they want to see); both also work without JavaScript.
 *
 * It is one self-contained HTML page made here, not part of the React app, so it loads fast, works without JavaScript (the forms are plain
 * forms; the small script only makes them smoother) and keeps working while the app itself is switched off. The page policy
 * (middleware/web-hardening.ts) allows no inline script, so the script is a separate file served by the Worker at LANDING_JS_PATH; the texts it needs
 * travel in a JSON block (<script type="application/json">, which is data, not script).
 *
 * What it avoids on purpose (see docs/landing-page.md): sections that explain a product, rows of three cards with icons, a made-up product picture,
 * gradients and glow, endless bobbing, stock phrases and buzzwords. landing-page.test.ts keeps it that way.
 *
 * Everything a visitor can influence (the owner's notice, the flash message, the advertisement tags, the referrer) passes through `esc()`
 * or a whitelist before it reaches the HTML.
 */
import { companyLine } from "@shared/company";
import { CONTACT_EMAIL, socialProofText, type Attribution } from "./signups";
import { copyFor, DEFAULT_LANG, fill, INTEREST_KEYS, LANG_LABEL, LANGS, OG_LOCALE, type Lang, type LandingCopy } from "./landing-i18n";

export const LANDING_TITLE = copyFor("en").title;
export const LANDING_DESCRIPTION = copyFor("en").description;
/** The maintenance message the owner never changed: not worth a banner. */
export const DEFAULT_NOTICE = "We werken aan iets moois. Tot snel!";
export { CONTACT_EMAIL };

/** For everything a visitor or the owner can influence: all five characters. */
export const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** For our own texts (the copy in landing-i18n.ts): the same, but an apostrophe may stay (it is harmless in text and in double-quoted attributes). */
const tx = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ------------------------------------------------------------------------------------------ *
 * What the address bar can say after a plain form post (the page works without JavaScript)
 * ------------------------------------------------------------------------------------------ */

export type FlashKind = "gebruiker" | "bedrijf";
export interface Flash {
  type: "ok" | "fout" | "wacht" | "storing" | "robot";
  kind: FlashKind;
  field?: "email" | "company" | "website";
  /** After a sign-up of a person: the token that lets the page take their two answers (also without JavaScript). */
  token?: string;
  /** The two questions were answered (or skipped): do not ask again. */
  answered?: boolean;
}

/** Read ?aangemeld=…&soort=…&veld=…&t=…&antwoord=ok against a whitelist; anything else is ignored. */
export function parseFlash(get: (k: string) => string | null | undefined): Flash | null {
  const type = get("aangemeld");
  if (type !== "ok" && type !== "fout" && type !== "wacht" && type !== "storing" && type !== "robot") return null;
  const kind: FlashKind = get("soort") === "bedrijf" ? "bedrijf" : "gebruiker";
  const f = get("veld");
  const field = f === "email" || f === "company" || f === "website" ? f : undefined;
  const t = get("t");
  // the token is only ever put in a hidden field (escaped); this keeps rubbish out of it all the same
  const token = typeof t === "string" && /^[A-Za-z0-9_.-]{20,120}$/.test(t) ? t : undefined;
  return { type, kind, field, ...(token ? { token } : {}), ...(get("antwoord") === "ok" ? { answered: true } : {}) };
}

const flashText = (f: Flash | null, kind: FlashKind, c: LandingCopy): string => {
  if (!f || f.kind !== kind || f.type === "ok") return "";
  if (f.type === "wacht") return c.tooMany;
  if (f.type === "storing") return c.serverTrouble;
  if (f.type === "robot") return c.robotCheck;
  return f.field === "company" ? c.badCompany : f.field === "website" ? c.badWebsite : c.badEmail;
};

/* ------------------------------------------------------------------------------------------ *
 * Small pieces
 * ------------------------------------------------------------------------------------------ */

const LOGO = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path class="s1" d="M10 8L24 40" fill="none" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><path class="s2" d="M38 8L24 40" fill="none" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/><circle class="dot" cx="24" cy="40" r="4.2" fill="#f7f8fc"/></svg>`;
const BIG_V = (cls: string) =>
  `<svg class="bgv ${cls}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><line x1="10" y1="8" x2="24" y2="40" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><line x1="38" y1="8" x2="24" y2="40" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/><circle cx="24" cy="40" r="4.2" fill="#f7f8fc"/></svg>`;


/** The hidden fields that carry the advertisement, the referrer and the language along with a sign-up (so it also works without JavaScript). */
const hidden = (kind: "user" | "business", a: Attribution, ref: string, lang: Lang, c: LandingCopy): string =>
  `<input type="hidden" name="kind" value="${kind}">` +
  `<input type="hidden" name="lang" value="${lang}">` +
  (a.source ? `<input type="hidden" name="utm_source" value="${esc(a.source)}">` : "") +
  (a.medium ? `<input type="hidden" name="utm_medium" value="${esc(a.medium)}">` : "") +
  (a.campaign ? `<input type="hidden" name="utm_campaign" value="${esc(a.campaign)}">` : "") +
  (a.content ? `<input type="hidden" name="utm_content" value="${esc(a.content)}">` : "") +
  (ref ? `<input type="hidden" name="ref" value="${esc(ref)}">` : "") +
  `<div class="hp" aria-hidden="true"><label>${tx(c.honeypot)} <input type="text" name="nickname" tabindex="-1" autocomplete="off"></label></div>`;

/**
 * The robot check (Cloudflare Turnstile), only while it is configured: the script fills this spot and adds the hidden field with the answer.
 * Nothing shows unless Cloudflare needs a tick. It needs JavaScript, so without it the visitor is told to turn it on.
 */
const captchaBox = (o: LandingOptions, c: LandingCopy): string =>
  o.captcha ? `\n<div class="captcha" data-captcha="${esc(o.captcha)}"></div><noscript><p class="msg err">${tx(c.needsScript)}</p></noscript>` : "";

/** The link people share: this page, marked as coming from a friend (so the owner sees how many came this way), in the language they use. */
export const shareUrl = (origin: string, lang: Lang): string => `${origin}/?utm_source=share&utm_medium=friend${lang === DEFAULT_LANG ? "" : `&lang=${lang}`}`;

/** The button to share the page with friends. Works without JavaScript (a WhatsApp link); the script adds the share sheet and "copy link". */
function shareBlock(c: LandingCopy, origin: string, lang: Lang): string {
  const url = shareUrl(origin, lang);
  const wa = `https://wa.me/?text=${encodeURIComponent(`${c.shareMessage} ${url}`)}`;
  return `<div class="share" data-share data-url="${esc(url)}" data-text="${tx(c.shareMessage)}" data-copied="${tx(c.shareCopied)}">
<p class="share-title">${tx(c.shareTitle)}</p><p>${tx(c.shareText)}</p>
<div class="share-row"><button class="btn" type="button" data-share-native hidden>${tx(c.shareButton)}</button><a class="chip-btn" href="${esc(wa)}" target="_blank" rel="noopener">${tx(c.shareWhatsapp)}</a><button class="chip-btn" type="button" data-share-copy hidden>${tx(c.shareCopy)}</button></div>
</div>`;
}

/** The two optional questions (a plain form: it works without JavaScript; the script sends it without leaving the page). */
function askBlock(c: LandingCopy, lang: Lang, token: string): string {
  const chips = INTEREST_KEYS.map((k) => `<label class="chip"><input type="checkbox" name="interests" value="${k}"><span>${tx(c.interests[k])}</span></label>`).join("");
  return `<form class="ask" method="post" action="/api/waitlist/answers" data-answers novalidate>
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="lang" value="${lang}">
<p class="ask-title">${tx(c.askTitle)}</p><p>${tx(c.askIntro)}</p>
<fieldset><legend>${tx(c.askInterests)}</legend><div class="chips">${chips}</div></fieldset>
<label class="l" for="wish">${tx(c.askWish)}</label><input id="wish" name="wish" type="text" maxlength="300" placeholder="${tx(c.askWishPlaceholder)}" autocomplete="off">
<div class="ask-actions"><button class="btn" type="submit">${tx(c.askSend)}</button><button class="linkbtn" type="button" data-ask-skip>${tx(c.askSkip)}</button></div>
</form>`;
}

/** What replaces the sign-up form once it worked (also the content of the <template> the script copies): the thank-you, the share button, the questions. */
const successUser = (c: LandingCopy, o: { origin: string; lang: Lang; token: string; answered: boolean }): string =>
  `<div class="ok" role="status" tabindex="-1"><p class="ok-title">${tx(c.okTitle)}</p><p>${tx(c.okText)}</p></div>
<div class="after">${shareBlock(c, o.origin, o.lang)}${o.answered ? `<p class="thanks" role="status">${tx(c.askThanks)}</p>` : o.token ? askBlock(c, o.lang, o.token) : `<div data-ask-slot></div>`}</div>`;
const successBusiness = (c: LandingCopy): string =>
  `<div class="ok" role="status" tabindex="-1"><p class="ok-title">${tx(c.bizOkTitle)}</p><p>${tx(c.bizOkText)}</p></div>`;

/** "…read our <a>privacy statement</a>." */
const legalHref = (page: "privacy" | "terms", lang: Lang): string => `/${page}${lang === DEFAULT_LANG ? "" : `?lang=${lang}`}`;
const withPrivacy = (text: string, c: LandingCopy, lang: Lang): string => tx(text).replace("{privacy}", `<a href="${legalHref("privacy", lang)}">${tx(c.privacy)}</a>`);

/** The e-mail form. */
function userBox(o: LandingOptions, c: LandingCopy): string {
  if (o.flash?.type === "ok" && o.flash.kind === "gebruiker") {
    return `<div class="box" id="aanmelden" data-signup-box>${successUser(c, { origin: o.origin, lang: o.lang, token: o.flash.token ?? "", answered: !!o.flash.answered })}</div>`;
  }
  const err = flashText(o.flash, "gebruiker", c);
  const proof = socialProofText(o.count, o.lang);
  return `<div class="box" id="aanmelden" data-signup-box>
<form method="post" action="/api/waitlist" data-signup="user" novalidate>
${hidden("user", o.attribution, o.referrer, o.lang, c)}
<label class="sr" for="email">${tx(c.emailLabel)}</label>
<div class="row"><input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="${tx(c.emailPlaceholder)}" required maxlength="254" aria-describedby="email-msg"><button class="btn" type="submit">${tx(c.button)}</button></div>${captchaBox(o, c)}
<p class="msg${err ? " err" : ""}" id="email-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>
<p class="fine">${withPrivacy(c.fine, c, o.lang)}</p>${proof ? `\n<p class="fine">${tx(proof)}.</p>` : ""}
</form></div>`;
}

/** The small form for companies. */
function businessBox(o: LandingOptions, c: LandingCopy): string {
  if (o.flash?.type === "ok" && o.flash.kind === "bedrijf") return `<div class="box" id="zakelijk" data-signup-box>${successBusiness(c)}</div>`;
  const err = flashText(o.flash, "bedrijf", c);
  const opt = ` <small>${tx(c.optional)}</small>`;
  return `<div class="box" id="zakelijk" data-signup-box>
<form method="post" action="/api/waitlist" data-signup="business" novalidate>
${hidden("business", o.attribution, o.referrer, o.lang, c)}
<div class="grid2">
<div><label class="l" for="biz-company">${tx(c.bizCompany)}</label><input id="biz-company" name="company" type="text" autocomplete="organization" required maxlength="160"></div>
<div><label class="l" for="biz-website">${tx(c.bizWebsite)}${opt}</label><input id="biz-website" name="website" type="text" inputmode="url" autocomplete="url" autocapitalize="off" maxlength="200"></div>
<div><label class="l" for="biz-name">${tx(c.bizName)}${opt}</label><input id="biz-name" name="name" type="text" autocomplete="name" maxlength="120"></div>
<div><label class="l" for="biz-email">${tx(c.bizEmail)}</label><input id="biz-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254"></div>
</div>
<label class="l" for="biz-message">${tx(c.bizMessage)}${opt}</label><textarea id="biz-message" name="message" maxlength="2000" rows="3"></textarea>
<p class="msg${err ? " err" : ""}" id="biz-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>${captchaBox(o, c)}
<button class="btn" type="submit">${tx(c.bizButton)}</button>
<p class="fine">${withPrivacy(c.bizFine, c, o.lang)}</p>
</form></div>`;
}

/* ------------------------------------------------------------------------------------------ *
 * The page
 * ------------------------------------------------------------------------------------------ */

export interface LandingOptions {
  /** https://vibin.be (no trailing slash): for the canonical link and the share picture. */
  origin: string;
  /** The language of the page (English unless the visitor chose another). */
  lang: Lang;
  /** The owner's own maintenance message ("" when it is still the default). */
  notice: string;
  /** ?toegang=… : the preview access form was used and failed. */
  gate: string | null;
  flash: Flash | null;
  attribution: Attribution;
  referrer: string;
  /** People on the list, when known. */
  count: number | null;
  /** The home page may be indexed; the other addresses that show this page may not. */
  indexable: boolean;
  year: number;
  jsPath: string;
  /** The robot check's public key, or nothing while it is switched off. */
  captcha?: string | null;
}

/** The address of this page in a language, keeping the advertisement tags (so switching language never loses where a visitor came from). */
function langHref(lang: Lang, a: Attribution): string {
  const q = new URLSearchParams();
  if (lang !== DEFAULT_LANG) q.set("lang", lang);
  if (a.source) q.set("utm_source", a.source);
  if (a.medium) q.set("utm_medium", a.medium);
  if (a.campaign) q.set("utm_campaign", a.campaign);
  if (a.content) q.set("utm_content", a.content);
  const s = q.toString();
  return s ? `/?${s}` : "/";
}

/** The texts the script needs, as data. Closing tags cannot occur in them (the values are escaped as JSON and "<" is written as \u003c). */
function scriptTexts(c: LandingCopy): string {
  const t = { badEmail: c.badEmail, badCompany: c.badCompany, moment: c.moment, didYouMean: c.didYouMean, noConnection: c.noConnection, genericError: c.genericError, done: c.done, shareCopied: c.shareCopied, askThanks: c.askThanks, robotCheck: c.robotCheck };
  return JSON.stringify(t).replace(/</g, "\\u003c");
}

export function renderLanding(o: LandingOptions): string {
  const c = copyFor(o.lang);
  const gateNote = o.gate === "fout" ? c.gateWrong : o.gate === "wacht" ? c.gateWait : "";
  const robots = o.indexable ? "index,follow,max-image-preview:large" : "noindex,nofollow";
  const url = o.lang === DEFAULT_LANG ? `${o.origin}/` : `${o.origin}/?lang=${o.lang}`;
  const ogImage = `${o.origin}/og.png`;
  const bizOpen = o.flash && o.flash.kind === "bedrijf" ? " open" : "";
  const mail = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(c.bizMailSubject)}`;
  const alternates = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(l === DEFAULT_LANG ? `${o.origin}/` : `${o.origin}/?lang=${l}`)}">`).join("\n") + `\n<link rel="alternate" hreflang="x-default" href="${esc(`${o.origin}/`)}">`;
  const switcher = LANGS.map((l) => `<a href="${esc(langHref(l, o.attribution))}" lang="${l}" hreflang="${l}"${l === o.lang ? ' aria-current="true"' : ""}>${tx(LANG_LABEL[l])}</a>`).join('<span class="sep" aria-hidden="true">·</span>');
  const bizIntro = tx(c.bizIntro).replace("{mail}", `<a href="${esc(mail)}">${CONTACT_EMAIL}</a>`);
  return `<!doctype html>
<html lang="${o.lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#101426">
<meta name="robots" content="${robots}">
<title>${tx(c.title)}</title>
<meta name="description" content="${tx(c.description)}">
<link rel="canonical" href="${esc(url)}">
${alternates}
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="VIBIN"><meta property="og:locale" content="${OG_LOCALE[o.lang]}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="VIBIN">
<meta property="og:description" content="${tx(c.shortDescription)}">
<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="VIBIN">
<meta name="twitter:description" content="${tx(c.shortDescription)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<link rel="preload" href="${FONT_URL}" as="font" type="font/woff2" crossorigin>
<style>${LANDING_CSS}</style></head>
<body data-page="landing">
<a class="skip" href="#main">${tx(c.skip)}</a>
<div class="bg" aria-hidden="true">${BIG_V("v1")}${BIG_V("v2")}</div>
<div class="page">
<main id="main">
${o.notice ? `<p class="notice" role="note">${esc(o.notice)}</p>` : ""}
<section class="hero" aria-labelledby="titel">
${LOGO}
<h1 id="titel">${tx(c.h1)}</h1>
<p class="lede">${tx(c.lede)}</p>
<p class="about">${tx(c.about)}</p>
${userBox(o, c)}
</section>
<section class="biz" aria-label="${tx(c.bizSummary)}">
<details id="bedrijven"${bizOpen}><summary>${tx(c.bizSummary)}</summary>
<div class="panel">
<p>${bizIntro}</p>
${businessBox(o, c)}
</div></details>
</section>
</main>
<footer class="foot">
<div class="links"><a href="${legalHref("privacy", o.lang)}">${tx(c.privacy.charAt(0).toUpperCase() + c.privacy.slice(1))}</a><a href="${legalHref("terms", o.lang)}">${tx(c.terms)}</a><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></div>
<nav class="langs" aria-label="${tx(c.languageLabel)}">${switcher}</nav>
<details class="access"${o.gate ? " open" : ""}><summary>${tx(c.accessSummary)}</summary>
<form method="post" action="/api/access" autocomplete="off">
<input type="hidden" name="lang" value="${o.lang}">
<input name="code" type="password" placeholder="${tx(c.accessPlaceholder)}" aria-label="${tx(c.accessPlaceholder)}" autocomplete="off" autocapitalize="off" required maxlength="128"${o.gate ? " autofocus" : ""}>
<button class="btn" type="submit">${tx(c.accessButton)}</button>
</form>${gateNote ? `<p class="err" role="alert">${tx(gateNote)}</p>` : ""}</details>
${companyLine() ? `<p class="copy">${tx(companyLine())}</p>\n` : ""}<p class="copy">© ${o.year} VIBIN</p>
</footer>
</div>
<template id="tpl-user-ok">${successUser(c, { origin: o.origin, lang: o.lang, token: "", answered: false })}</template>
<template id="tpl-business-ok">${successBusiness(c)}</template>
<template id="tpl-ask">${askBlock(c, o.lang, "")}</template>
<script type="application/json" id="i18n">${scriptTexts(c)}</script>
<script src="${esc(o.jsPath)}" defer></script>
</body></html>`;
}

/* ------------------------------------------------------------------------------------------ *
 * Style: the dark VIBIN colours, flat, with a little life
 * ------------------------------------------------------------------------------------------ */

/** The brand font, one file for every weight, from our own site (public/fonts, licence next to it). */
const FONT_URL = "/fonts/plus-jakarta-sans-latin.woff2";
export const FONT_FACE = `@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:200 800;font-display:swap;src:url(${FONT_URL}) format("woff2")}`;

const LANDING_CSS = `
${FONT_FACE}
:root{--navy:#101426;--ink:#f7f8fc;--muted:#aab1d3;--line:rgba(255,255,255,.26);--lime:#b8f23d;--blue:#3155ff;--blue2:#7d96ff;--red:#ff9aa8}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--navy);color:var(--ink);font:17px/1.6 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
a{color:inherit}
:focus-visible{outline:3px solid var(--blue2);outline-offset:3px;border-radius:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:12px;top:-64px;z-index:30;padding:10px 14px;border-radius:10px;background:var(--lime);color:var(--navy);font-weight:700}
.skip:focus{top:12px}
.hp{position:absolute!important;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}

.bg{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none}
.bgv{position:absolute;height:auto;opacity:.13}
.v1{width:min(80vmin,640px);right:-16vmin;bottom:-18vmin;animation:drift 18s ease-in-out infinite}
.v2{width:min(46vmin,380px);left:-11vmin;top:-9vmin;transform:rotate(-16deg);animation:drift2 22s ease-in-out infinite}

.page{position:relative;z-index:1;display:flex;flex-direction:column;min-height:100vh;min-height:100svh}
main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:44px 22px 20px;text-align:center}
.notice{width:100%;max-width:36rem;margin:0 0 22px;padding:10px 14px;border:1.5px solid var(--line);border-radius:12px;font-size:15px}
.hero{width:100%;max-width:36rem}
.mark{display:block;width:84px;height:84px;margin:0 auto 20px;overflow:visible}
.mark .s1,.mark .s2{stroke-dasharray:35;animation:draw .55s cubic-bezier(.3,.7,.3,1) both}
.mark .s2{animation-delay:.12s}
.mark .dot{animation:drop .75s .6s both}
h1{margin:0;font-size:clamp(2.3rem,8vw,4.1rem);line-height:1.06;letter-spacing:-.03em;font-weight:800;text-wrap:balance}
.lede{max-width:28em;margin:18px auto 0;color:var(--muted);font-size:1.08rem;text-wrap:pretty}
.about{max-width:32em;margin:14px auto 0;color:var(--muted);font-size:.95rem;text-wrap:pretty}
.box{margin:30px auto 0;max-width:32rem;text-align:left}
.row{display:flex;gap:8px;padding:6px;border:1.5px solid var(--line);border-radius:16px;background:rgba(255,255,255,.07)}
.row:focus-within{border-color:var(--blue2)}
.row input{flex:1;min-width:0;border:0;background:transparent;color:#fff;font:inherit;font-size:17px;padding:11px 12px;border-radius:10px}
.row input:focus{outline:none}
.btn{padding:12px 20px;border:0;border-radius:11px;background:var(--lime);color:var(--navy);font:inherit;font-weight:800;line-height:1.3;white-space:nowrap;cursor:pointer;transition:transform .15s}
.btn:hover{transform:translateY(-2px)}
.btn[disabled]{opacity:.6;cursor:progress;transform:none}
input::placeholder,textarea::placeholder{color:#8f97bd}
.captcha>div{margin-top:8px;max-width:100%}
.msg{min-height:1.4em;margin:9px 2px 0;font-size:14px;font-weight:600;color:var(--muted)}
.msg.err{color:var(--red)}
.fine{margin:4px 2px 0;font-size:13.5px;color:var(--muted)}
.fine a{color:var(--ink)}
.hint{margin:2px 0 0;padding:0;border:0;background:none;color:var(--lime);font:inherit;font-size:14px;font-weight:700;text-decoration:underline;cursor:pointer}
.ok{padding:18px 20px;border:1.5px solid var(--lime);border-radius:16px;background:rgba(184,242,61,.1);text-align:center;outline:none}
.ok p{margin:0}
.ok-title{margin-bottom:2px!important;font-size:1.25rem;font-weight:800}

.biz{width:100%;max-width:36rem;margin-top:40px}
.biz summary,.access summary{list-style:none;cursor:pointer}
.biz summary::-webkit-details-marker,.access summary::-webkit-details-marker{display:none}
.biz summary{display:inline-flex;align-items:center;gap:10px;min-height:46px;padding:0 20px;border:1.5px solid var(--line);border-radius:999px;font-size:15px;font-weight:600}
.biz summary:hover{border-color:var(--lime)}
.biz summary::after{content:"+";color:var(--lime);font-size:20px;line-height:1}
.biz details[open] summary::after{content:"−"}
.panel{margin-top:16px;padding:22px;border:1.5px solid var(--line);border-radius:18px;background:rgba(255,255,255,.04);text-align:left}
.panel>p{max-width:32em;margin:0 0 4px;color:var(--muted)}
.panel>p a{color:var(--ink)}
.panel .box{margin-top:18px;max-width:none}
.grid2{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-bottom:14px}
.l{display:block;margin:0 0 6px;font-size:14px;font-weight:700}
.l small{font-weight:400;color:var(--muted)}
.panel input,.panel textarea{display:block;width:100%;min-width:0;padding:12px 13px;border:1.5px solid var(--line);border-radius:10px;background:rgba(255,255,255,.07);color:#fff;font:inherit}
.panel input:focus,.panel textarea:focus{outline:none;border-color:var(--blue2)}
.panel textarea{min-height:88px;resize:vertical}
.panel .btn{margin-top:2px}

.foot{padding:22px 22px 34px;text-align:center;font-size:14px;color:var(--muted)}
.foot a{color:var(--muted)}
.foot a:hover{color:var(--ink)}
.links{display:flex;flex-wrap:wrap;justify-content:center;gap:0 20px}
.links a{display:inline-flex;align-items:center;min-height:40px}
.access{margin-top:4px}
.access summary{display:inline-flex;align-items:center;min-height:44px;font-size:13px}
.access form{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:4px}
.access input{width:210px;max-width:100%;padding:10px 14px;border:1.5px solid var(--line);border-radius:10px;background:rgba(255,255,255,.07);color:#fff;font:inherit;text-align:center;letter-spacing:.06em}
.access .err{margin:8px 0 0;color:var(--red);font-size:13px}
.copy{margin:10px 0 0;font-size:13px}

.confetti{position:fixed;z-index:40;width:0;height:0;pointer-events:none}
.confetti i{position:absolute;left:-4px;top:-7px;width:9px;height:14px;border-radius:2px;animation:burst 1.3s cubic-bezier(.15,.7,.3,1) both}

.hero>*{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}
.hero>:nth-child(2){animation-delay:.06s}.hero>:nth-child(3){animation-delay:.12s}.hero>:nth-child(4){animation-delay:.18s}
.biz{animation:rise .7s .3s cubic-bezier(.2,.7,.2,1) both}

@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes draw{from{stroke-dashoffset:35}to{stroke-dashoffset:0}}
@keyframes drop{0%{transform:translateY(-36px);opacity:0;animation-timing-function:ease-in}12%{opacity:1}58%{transform:translateY(0);animation-timing-function:ease-out}76%{transform:translateY(-5px);animation-timing-function:ease-in}100%{transform:translateY(0)}}
@keyframes drift{0%,100%{transform:translate(0,0) rotate(0)}50%{transform:translate(-2vmin,-3vmin) rotate(3deg)}}
@keyframes drift2{0%,100%{transform:rotate(-16deg) translate(0,0)}50%{transform:rotate(-11deg) translate(2vmin,3vmin)}}
@keyframes burst{0%{transform:translate(0,0) rotate(0);opacity:1}65%{opacity:1}100%{transform:translate(var(--x),calc(var(--y) + 90px)) rotate(var(--r));opacity:0}}

@media (max-width:480px){.row{flex-direction:column}.row .btn,.panel .btn{width:100%}.row input{text-align:left}}
@media (min-width:560px){.grid2{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}

.after{margin:22px auto 0;max-width:32rem;text-align:left}
.after>*+*{margin-top:22px}
.share{padding:18px 20px;border:1.5px solid var(--line);border-radius:16px;background:rgba(255,255,255,.04)}
.share-title,.ask-title{margin:0;font-size:1.05rem;font-weight:800}
.share p{margin:4px 0 0;color:var(--muted);font-size:15px}
.share-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.share-row .btn{padding:10px 16px}
.chip-btn{display:inline-flex;align-items:center;min-height:42px;padding:0 16px;border:1.5px solid var(--line);border-radius:999px;background:transparent;color:var(--ink);font:inherit;font-size:15px;font-weight:600;text-decoration:none;cursor:pointer}
.chip-btn:hover{border-color:var(--lime)}
.ask{padding:18px 20px;border:1.5px solid var(--line);border-radius:16px;background:rgba(255,255,255,.04)}
.ask p{margin:4px 0 0;color:var(--muted);font-size:15px}
.ask fieldset{margin:14px 0 0;padding:0;border:0;min-width:0}
.ask legend{padding:0;margin:0 0 8px;font-size:14px;font-weight:700}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{position:relative;display:inline-flex}
.chip input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.chip span{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border:1.5px solid var(--line);border-radius:999px;font-size:14.5px;font-weight:600}
.chip input:checked+span{border-color:var(--lime);background:rgba(184,242,61,.14)}
.chip input:focus-visible+span{outline:3px solid var(--blue2);outline-offset:2px}
.ask .l{margin-top:16px}
.ask input[type=text]{display:block;width:100%;min-width:0;padding:12px 13px;border:1.5px solid var(--line);border-radius:10px;background:rgba(255,255,255,.07);color:#fff;font:inherit}
.ask input[type=text]:focus{outline:none;border-color:var(--blue2)}
.ask-actions{display:flex;flex-wrap:wrap;align-items:center;gap:14px;margin-top:16px}
.linkbtn{padding:0;border:0;background:none;color:var(--muted);font:inherit;font-size:14px;text-decoration:underline;cursor:pointer}
.linkbtn:hover{color:var(--ink)}
.thanks{padding:14px 18px;border:1.5px solid var(--lime);border-radius:14px;background:rgba(184,242,61,.1);font-weight:700}
.langs{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:0 6px;margin:10px 0 0;font-size:13px}
.langs a{display:inline-flex;align-items:center;min-height:36px;padding:0 6px}
.langs a[aria-current=true]{color:var(--ink);font-weight:700;text-decoration:none}
.langs .sep{opacity:.4}
`;

/* ------------------------------------------------------------------------------------------ *
 * The small script (a separate file: the page policy allows no inline script)
 * ------------------------------------------------------------------------------------------ */

export const LANDING_JS = String.raw`(function () {
  "use strict";
  var KNOWN = { gmail: "com", hotmail: "com", outlook: "com", yahoo: "com", icloud: "com", live: "be", telenet: "be", skynet: "be", proximus: "be" };
  var TLD_TYPOS = { con: 1, cmo: 1, comm: 1, vom: 1, xom: 1, ocm: 1, cim: 1, c0m: 1, bee: 1, ber: 1 };
  var T = {};
  try { T = JSON.parse(document.getElementById("i18n").textContent) || {}; } catch (e) { T = {}; }
  function say(key, fallback) { return T[key] || fallback; }

  function distance(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 1; j <= b.length; j++) { d[0][j] = j; }
    for (i = 1; i <= a.length; i++) {
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) { d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
      }
    }
    return d[a.length][b.length];
  }

  /* "jan@gmial.com" -> "jan@gmail.com": a one-tap correction for the typos that lose the most sign-ups */
  function suggest(email) {
    var at = email.lastIndexOf("@");
    if (at < 1) { return ""; }
    var local = email.slice(0, at), domain = email.slice(at + 1).toLowerCase();
    var dot = domain.lastIndexOf(".");
    if (dot < 1) { return ""; }
    var label = domain.slice(0, dot), tld = domain.slice(dot + 1), k;
    if (KNOWN[label] !== undefined) {
      if (TLD_TYPOS[tld]) { return local + "@" + label + "." + KNOWN[label]; }
      return "";
    }
    for (k in KNOWN) {
      if (Object.prototype.hasOwnProperty.call(KNOWN, k) && label.length >= 5 && distance(label, k) === 1) { return local + "@" + k + "." + (tld === "be" || tld === "nl" || tld === "com" ? tld : KNOWN[k]); }
    }
    return "";
  }

  /* a little confetti where the thank-you appears (not for people who asked for less motion) */
  function confetti(anchor) {
    if (!anchor || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) { return; }
    var box = document.createElement("div"), colors = ["#b8f23d", "#3155ff", "#7d96ff", "#f7f8fc"], r = anchor.getBoundingClientRect(), i;
    box.className = "confetti";
    box.setAttribute("aria-hidden", "true");
    box.style.left = Math.round(r.left + r.width / 2) + "px";
    box.style.top = Math.round(r.top + r.height / 2) + "px";
    for (i = 0; i < 36; i++) {
      var p = document.createElement("i"), angle = Math.random() * Math.PI * 2, dist = 90 + Math.random() * 190;
      p.style.setProperty("--x", Math.round(Math.cos(angle) * dist) + "px");
      p.style.setProperty("--y", Math.round(Math.sin(angle) * dist - 60) + "px");
      p.style.setProperty("--r", Math.round(Math.random() * 540 - 270) + "deg");
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.round(Math.random() * 120) + "ms";
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(function () { if (box.parentNode) { box.parentNode.removeChild(box); } }, 1800);
  }

  function setMessage(form, text, isError) {
    var msg = form.querySelector(".msg");
    if (!msg) { return; }
    msg.textContent = text;
    msg.className = "msg" + (isError ? " err" : "");
    msg.setAttribute("role", isError ? "alert" : "status");
  }

  function field(form, name) { return form.elements[name]; }

  function showHint(form) {
    var old = form.querySelector(".hint");
    if (old) { old.parentNode.removeChild(old); }
    var input = field(form, "email");
    if (!input || !input.value) { return; }
    var better = suggest(input.value.trim());
    if (!better) { return; }
    var b = document.createElement("button");
    b.type = "button"; b.className = "hint"; b.textContent = say("didYouMean", "Did you mean {email}?").replace("{email}", better);
    b.addEventListener("click", function () { input.value = better; b.parentNode.removeChild(b); input.focus(); });
    var msg = form.querySelector(".msg");
    msg.parentNode.insertBefore(b, msg.nextSibling);
  }

  /* the share button: the share sheet of the phone where there is one, "copy link" everywhere else */
  function wireShare(root) {
    var share = (root || document).querySelector("[data-share]");
    if (!share || share.getAttribute("data-wired")) { return; }
    share.setAttribute("data-wired", "1");
    var url = share.getAttribute("data-url"), text = share.getAttribute("data-text");
    var nativeBtn = share.querySelector("[data-share-native]"), copyBtn = share.querySelector("[data-share-copy]");
    if (nativeBtn && navigator.share) {
      nativeBtn.hidden = false;
      nativeBtn.addEventListener("click", function () { navigator.share({ title: "VIBIN", text: text, url: url }).catch(function () {}); });
    }
    if (copyBtn && navigator.clipboard && navigator.clipboard.writeText) {
      copyBtn.hidden = false;
      var label = copyBtn.textContent;
      copyBtn.addEventListener("click", function () {
        navigator.clipboard.writeText(url).then(function () {
          copyBtn.textContent = share.getAttribute("data-copied") || "OK";
          setTimeout(function () { copyBtn.textContent = label; }, 2200);
        }).catch(function () {});
      });
    }
  }

  /* the two optional questions: sent without leaving the page */
  function wireAnswers(root) {
    var form = (root || document).querySelector("form[data-answers]");
    if (!form || form.getAttribute("data-wired")) { return; }
    form.setAttribute("data-wired", "1");
    function thanks() {
      var p = document.createElement("p");
      p.className = "thanks"; p.setAttribute("role", "status"); p.textContent = say("askThanks", "Thanks!");
      form.parentNode.replaceChild(p, form);
    }
    var skip = form.querySelector("[data-ask-skip]");
    if (skip) { skip.addEventListener("click", function () { form.parentNode.removeChild(form); }); }
    form.addEventListener("submit", function (ev) {
      if (!window.fetch || !window.FormData) { return; }
      ev.preventDefault();
      var interests = [], boxes = form.querySelectorAll("input[name=interests]:checked"), i;
      for (i = 0; i < boxes.length; i++) { interests.push(boxes[i].value); }
      var data = { token: field(form, "token").value, lang: field(form, "lang").value, interests: interests, wish: field(form, "wish").value };
      var button = form.querySelector("button[type=submit]");
      if (button) { button.disabled = true; }
      fetch("/api/waitlist/answers", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
        .then(function () { thanks(); })
        .catch(function () { thanks(); });
    });
  }

  /* the robot check (only when the page carries one): the script is fetched then, one widget per form, and an answer works once */
  function renderCheck(box) {
    if (!window.turnstile || box.getAttribute("data-widget")) { return; }
    var details = box.closest("details");
    if (details && !details.open) { details.addEventListener("toggle", function () { if (details.open) { renderCheck(box); } }); return; }
    var size = box.clientWidth && box.clientWidth < 300 ? "compact" : "flexible";
    var id = window.turnstile.render(box, { sitekey: box.getAttribute("data-captcha"), action: "waitlist", appearance: "interaction-only", theme: "dark", size: size, language: document.documentElement.lang });
    box.setAttribute("data-widget", id || "");
  }
  function loadChecks() {
    var boxes = document.querySelectorAll("[data-captcha]");
    if (!boxes.length) { return; }
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = function () { for (var i = 0; i < boxes.length; i++) { renderCheck(boxes[i]); } };
    document.head.appendChild(s);
  }
  /* the answer may still be on its way (a slow connection, or someone very quick): wait a little */
  function checkAnswer(box, done) {
    var tries = 0;
    (function look() {
      var id = box.getAttribute("data-widget");
      var token = window.turnstile && id ? window.turnstile.getResponse(id) : "";
      if (token) { done(token); return; }
      if (++tries > 48) { done(""); return; }
      setTimeout(look, 250);
    })();
  }
  function resetCheck(form) {
    var box = form.querySelector("[data-captcha]");
    if (box && window.turnstile && box.getAttribute("data-widget")) { window.turnstile.reset(box.getAttribute("data-widget")); }
  }

  function success(form, kind, token) {
    var box = form.closest("[data-signup-box]");
    var tpl = document.getElementById(kind === "business" ? "tpl-business-ok" : "tpl-user-ok");
    if (!box || !tpl) { setMessage(form, say("done", "Done."), false); return; }
    box.innerHTML = "";
    box.appendChild(tpl.content.cloneNode(true));
    var ok = box.querySelector(".ok");
    if (kind !== "business") {
      var slot = box.querySelector("[data-ask-slot]"), ask = document.getElementById("tpl-ask");
      if (slot && ask && token) {
        slot.parentNode.replaceChild(ask.content.cloneNode(true), slot);
        var tokenField = box.querySelector("input[name=token]");
        if (tokenField) { tokenField.value = token; }
      }
      wireShare(box);
      wireAnswers(box);
    }
    if (ok) { ok.focus(); }
    if (kind !== "business") { confetti(ok); }
  }

  function submit(form, ev) {
    if (!window.fetch || !window.FormData) { return; }
    ev.preventDefault();
    var kind = form.getAttribute("data-signup");
    var email = field(form, "email");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.value.trim())) {
      setMessage(form, say("badEmail", "That email address doesn't look right. Please check it."), true);
      email.focus();
      return;
    }
    if (kind === "business") {
      var company = field(form, "company");
      if (company && company.value.trim().length < 2) { setMessage(form, say("badCompany", "Please enter the name of your company or organisation."), true); company.focus(); return; }
    }
    var data = {}, fd = new FormData(form);
    fd.forEach(function (v, k) { data[k] = typeof v === "string" ? v : ""; });
    data.kind = kind === "business" ? "business" : "user";
    var button = form.querySelector("button[type=submit]");
    if (button) { button.disabled = true; }
    setMessage(form, say("moment", "One moment…"), false);
    var check = form.querySelector("[data-captcha]");
    if (!check) { send(); return; }
    checkAnswer(check, function (answer) {
      if (answer) { data["cf-turnstile-response"] = answer; send(); return; }
      if (button) { button.disabled = false; }
      setMessage(form, say("robotCheck", "Please complete the robot check and try again."), true);
    });

    function send() {
      fetch("/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { status: res.status, body: body }; }); })
        .then(function (r) {
          if (r.status >= 200 && r.status < 300 && r.body && r.body.ok) { success(form, kind, r.body.token || ""); return; }
          if (button) { button.disabled = false; }
          resetCheck(form);
          var text = r.body && r.body.message ? r.body.message : say("genericError", "Something went wrong. Please try again in a moment.");
          setMessage(form, text, true);
          if (r.body && r.body.field) { var f = field(form, r.body.field); if (f) { f.focus(); } }
        })
        .catch(function () {
          if (button) { button.disabled = false; }
          resetCheck(form);
          setMessage(form, say("noConnection", "No connection. Check your internet and try again."), true);
        });
    }
  }

  function wire() {
    var forms = document.querySelectorAll("form[data-signup]"), i;
    for (i = 0; i < forms.length; i++) {
      (function (form) {
        form.addEventListener("submit", function (ev) { submit(form, ev); });
        var email = field(form, "email");
        if (email) { email.addEventListener("blur", function () { showHint(form); }); }
      })(forms[i]);
    }
    wireShare(document);
    wireAnswers(document);
    loadChecks();
    if (window.history && window.history.replaceState && /[?&]aangemeld=/.test(window.location.search)) {
      var lang = /[?&]lang=([a-z]{2})/.exec(window.location.search);
      window.history.replaceState(null, "", window.location.pathname + (lang ? "?lang=" + lang[1] : "") + window.location.hash);
    }
  }

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", wire); } else { wire(); }
})();
`;

/** A short fingerprint of the script, so a changed script gets a new address and nobody keeps an old copy. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
export const LANDING_JS_PATH = `/landing-${fingerprint(LANDING_JS)}.js`;
