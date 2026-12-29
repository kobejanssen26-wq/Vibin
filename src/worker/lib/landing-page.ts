/**
 * The public landing page: what a visitor sees at https://vibin.be while the site is in "binnenkort" mode (Admin → Settings).
 *
 * A "blijf op de hoogte" page, in the style of the pre-launch pages of other sites: one screen, one message, one action (an e-mail field),
 * in the dark VIBIN colours with a bit of life: the logo moves, a small progress line says where things stand, there is confetti after signing up.
 * Deliberately short. VIBIN is in an early phase and may change direction, so the page says where things stand and nothing more about the
 * product: no explanation of what VIBIN is, no feature sections, no promises. The form for companies is folded away under one line.
 *
 * It is one self-contained HTML page made here, not part of the React app, so it loads fast, works without JavaScript (the forms are plain
 * forms; the small script only makes them smoother) and keeps working while the app itself is switched off. The page policy
 * (middleware/web-hardening.ts) allows no inline script, so the script is a separate file served by the Worker at LANDING_JS_PATH.
 *
 * What it avoids on purpose (see docs/landing-page.md): sections that explain a product, rows of three cards with icons, a made-up product picture,
 * gradients and glow, stock phrases and buzzwords. landing-page.test.ts keeps it that way.
 *
 * Everything a visitor can influence (the owner's notice, the flash message, the advertisement tags, the referrer) passes through `esc()`
 * or a whitelist before it reaches the HTML.
 */
import { CONTACT_EMAIL, socialProofText, type Attribution } from "./signups";

export const LANDING_TITLE = "VIBIN | Blijf op de hoogte";
export const LANDING_DESCRIPTION = "VIBIN is nog in de maak. Laat je e-mailadres achter en blijf op de hoogte.";
/** The maintenance message the owner never changed: not worth a banner. */
export const DEFAULT_NOTICE = "We werken aan iets moois. Tot snel!";
export { CONTACT_EMAIL };

export const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* ------------------------------------------------------------------------------------------ *
 * What the address bar can say after a plain form post (the page works without JavaScript)
 * ------------------------------------------------------------------------------------------ */

export type FlashKind = "gebruiker" | "bedrijf";
export interface Flash {
  type: "ok" | "fout" | "wacht" | "storing";
  kind: FlashKind;
  field?: "email" | "company" | "website";
}

/** Read ?aangemeld=…&soort=…&veld=… against a whitelist; anything else is ignored. */
export function parseFlash(get: (k: string) => string | null | undefined): Flash | null {
  const type = get("aangemeld");
  if (type !== "ok" && type !== "fout" && type !== "wacht" && type !== "storing") return null;
  const kind: FlashKind = get("soort") === "bedrijf" ? "bedrijf" : "gebruiker";
  const f = get("veld");
  const field = f === "email" || f === "company" || f === "website" ? f : undefined;
  return { type, kind, field };
}

const FLASH_TEXT: Record<string, string> = {
  email: "Dat e-mailadres lijkt niet te kloppen. Controleer het even.",
  company: "Vul de naam van je bedrijf of organisatie in.",
  website: "Dat webadres lijkt niet te kloppen. Laat het leeg of vul bv. www.jouwbedrijf.be in.",
  wacht: "Even geduld: er zijn te veel pogingen vanaf dit toestel. Probeer het over een paar minuten opnieuw.",
  storing: "Er ging iets mis aan onze kant. Probeer het over een paar minuten opnieuw, of mail ons.",
};
const flashText = (f: Flash | null, kind: FlashKind): string => {
  if (!f || f.kind !== kind || f.type === "ok") return "";
  return f.type === "fout" ? (FLASH_TEXT[f.field ?? "email"] ?? FLASH_TEXT.email!) : FLASH_TEXT[f.type]!;
};

/* ------------------------------------------------------------------------------------------ *
 * Small pieces
 * ------------------------------------------------------------------------------------------ */

/** The logo's V with its dot: the strokes and the dot move a little (see the style). */
const LOGO = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><line class="s1" x1="10" y1="8" x2="24" y2="40" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><line class="s2" x1="38" y1="8" x2="24" y2="40" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/><circle class="dot" cx="24" cy="40" r="4.2" fill="#f7f8fc"/></svg>`;
/** The same V, huge and faint, in two corners of the page. */
const BIG_V = (cls: string) =>
  `<svg class="bgv ${cls}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><line x1="10" y1="8" x2="24" y2="40" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><line x1="38" y1="8" x2="24" y2="40" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/></svg>`;

/** The hidden fields that carry the advertisement and the referrer along with a sign-up (so it also works without JavaScript). */
const hidden = (kind: "user" | "business", a: Attribution, ref: string): string =>
  `<input type="hidden" name="kind" value="${kind}">` +
  (a.source ? `<input type="hidden" name="utm_source" value="${esc(a.source)}">` : "") +
  (a.medium ? `<input type="hidden" name="utm_medium" value="${esc(a.medium)}">` : "") +
  (a.campaign ? `<input type="hidden" name="utm_campaign" value="${esc(a.campaign)}">` : "") +
  (a.content ? `<input type="hidden" name="utm_content" value="${esc(a.content)}">` : "") +
  (ref ? `<input type="hidden" name="ref" value="${esc(ref)}">` : "") +
  `<div class="hp" aria-hidden="true"><label>Laat dit veld leeg <input type="text" name="nickname" tabindex="-1" autocomplete="off"></label></div>`;

/** What replaces a form once it worked (also the content of the <template> the script copies). */
const successUser = (): string =>
  `<div class="ok" role="status" tabindex="-1"><p class="ok-title">Top, bedankt!</p><p>We laten je weten wanneer er iets te zien is.</p></div>`;
const successBusiness = (): string =>
  `<div class="ok" role="status" tabindex="-1"><p class="ok-title">Bedankt.</p><p>We hebben je bericht ontvangen en nemen contact met je op.</p></div>`;

/** The e-mail form. */
function userBox(o: LandingOptions): string {
  if (o.flash?.type === "ok" && o.flash.kind === "gebruiker") return `<div class="box" id="aanmelden" data-signup-box>${successUser()}</div>`;
  const err = flashText(o.flash, "gebruiker");
  const proof = socialProofText(o.count);
  return `<div class="box" id="aanmelden" data-signup-box>
<form method="post" action="/api/waitlist" data-signup="user" novalidate>
${hidden("user", o.attribution, o.referrer)}
<label class="sr" for="email">Je e-mailadres</label>
<div class="row"><input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="jouw@e-mailadres.be" required maxlength="254" aria-describedby="email-msg"><button class="btn" type="submit">Blijf op de hoogte</button></div>
<p class="msg${err ? " err" : ""}" id="email-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>
<p class="fine">We gebruiken je e-mailadres alleen om je op de hoogte te houden van VIBIN. Lees de <a href="/privacy">privacyverklaring</a>.</p>${proof ? `\n<p class="fine">${esc(proof)}.</p>` : ""}
</form></div>`;
}

/** Where things stand: the three stages, with a marker on the current one. */
const PROGRESS = `<ol class="steps" aria-label="Hoe ver we zijn">
<li class="done"><span class="pip"></span>Idee</li>
<li class="now" aria-current="step"><span class="pip"></span>Concept<small>we zitten hier</small></li>
<li><span class="pip"></span>Eerste versie</li>
</ol>`;

/** The small form for companies. */
function businessBox(o: LandingOptions): string {
  if (o.flash?.type === "ok" && o.flash.kind === "bedrijf") return `<div class="box" id="zakelijk" data-signup-box>${successBusiness()}</div>`;
  const err = flashText(o.flash, "bedrijf");
  return `<div class="box" id="zakelijk" data-signup-box>
<form method="post" action="/api/waitlist" data-signup="business" novalidate>
${hidden("business", o.attribution, o.referrer)}
<div class="grid2">
<div><label class="l" for="biz-company">Bedrijf of organisatie</label><input id="biz-company" name="company" type="text" autocomplete="organization" required maxlength="160"></div>
<div><label class="l" for="biz-website">Website <small>(optioneel)</small></label><input id="biz-website" name="website" type="text" inputmode="url" autocomplete="url" autocapitalize="off" maxlength="200"></div>
<div><label class="l" for="biz-name">Jouw naam <small>(optioneel)</small></label><input id="biz-name" name="name" type="text" autocomplete="name" maxlength="120"></div>
<div><label class="l" for="biz-email">E-mailadres</label><input id="biz-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254"></div>
</div>
<label class="l" for="biz-message">Bericht <small>(optioneel)</small></label><textarea id="biz-message" name="message" maxlength="2000" rows="3"></textarea>
<p class="msg${err ? " err" : ""}" id="biz-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>
<button class="btn" type="submit">Neem contact met me op</button>
<p class="fine">We gebruiken je gegevens alleen om contact met je op te nemen. Lees de <a href="/privacy">privacyverklaring</a>.</p>
</form></div>`;
}

/* ------------------------------------------------------------------------------------------ *
 * The page
 * ------------------------------------------------------------------------------------------ */

export interface LandingOptions {
  /** https://vibin.be (no trailing slash): for the canonical link and the share picture. */
  origin: string;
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
}

const GATE_NOTE: Record<string, string> = {
  fout: "Die code klopt niet.",
  wacht: "Te veel pogingen. Probeer het over een paar minuten opnieuw.",
};

export function renderLanding(o: LandingOptions): string {
  const gateNote = o.gate && Object.prototype.hasOwnProperty.call(GATE_NOTE, o.gate) ? GATE_NOTE[o.gate] : "";
  const robots = o.indexable ? "index,follow,max-image-preview:large" : "noindex,nofollow";
  const url = `${o.origin}/`;
  const ogImage = `${o.origin}/og.png`;
  const bizOpen = o.flash && o.flash.kind === "bedrijf" ? " open" : "";
  const mail = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Vraag van een bedrijf")}`;
  return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#101426">
<meta name="robots" content="${robots}">
<title>${esc(LANDING_TITLE)}</title>
<meta name="description" content="${esc(LANDING_DESCRIPTION)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="VIBIN"><meta property="og:locale" content="nl_BE">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="VIBIN">
<meta property="og:description" content="VIBIN is nog in de maak. Blijf op de hoogte.">
<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="VIBIN">
<meta name="twitter:description" content="VIBIN is nog in de maak. Blijf op de hoogte.">
<meta name="twitter:image" content="${esc(ogImage)}">
<style>${LANDING_CSS}</style></head>
<body data-page="landing">
<a class="skip" href="#main">Naar de inhoud</a>
<div class="bg" aria-hidden="true">${BIG_V("v1")}${BIG_V("v2")}</div>
<div class="page">
<main id="main">
${o.notice ? `<p class="notice" role="note">${esc(o.notice)}</p>` : ""}
<section class="hero" aria-labelledby="titel">
${LOGO}
<h1 id="titel">VIBIN is nog in de maak.</h1>
<p class="lede">We zijn bezig om van een idee een concept te maken. Laat je e-mailadres achter, dan laten we je weten wanneer er iets te zien is.</p>
${userBox(o)}
${PROGRESS}
</section>
<section class="biz" aria-label="Voor bedrijven">
<details id="bedrijven"${bizOpen}><summary>Ben je een bedrijf of organisator?</summary>
<div class="panel">
<p>Organiseer je activiteiten of heb je een locatie? Laat het ons weten, dan nemen we contact met je op. Liever mailen? <a href="${esc(mail)}">${CONTACT_EMAIL}</a></p>
${businessBox(o)}
</div></details>
</section>
</main>
<footer class="foot">
<div class="links"><a href="/privacy">Privacy</a><a href="/terms">Voorwaarden</a><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></div>
<details class="access"${o.gate ? " open" : ""}><summary>Heb je een toegangscode?</summary>
<form method="post" action="/api/access" autocomplete="off">
<input name="code" type="password" placeholder="Toegangscode" aria-label="Toegangscode" autocomplete="off" autocapitalize="off" required maxlength="128"${o.gate ? " autofocus" : ""}>
<button class="btn" type="submit">Open</button>
</form>${gateNote ? `<p class="err" role="alert">${gateNote}</p>` : ""}</details>
<p class="copy">© ${o.year} VIBIN · <a href="/admin">Beheer</a></p>
</footer>
</div>
<template id="tpl-user-ok">${successUser()}</template>
<template id="tpl-business-ok">${successBusiness()}</template>
<script src="${esc(o.jsPath)}" defer></script>
</body></html>`;
}

/* ------------------------------------------------------------------------------------------ *
 * Style: the dark VIBIN colours, flat, with a little life
 * ------------------------------------------------------------------------------------------ */

const LANDING_CSS = String.raw`
:root{--navy:#101426;--ink:#f7f8fc;--muted:#aab1d3;--line:rgba(255,255,255,.26);--lime:#b8f23d;--blue:#3155ff;--blue2:#7d96ff;--red:#ff9aa8}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--navy);color:var(--ink);font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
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
.mark{display:block;width:84px;height:84px;margin:0 auto 20px;animation:float 5s ease-in-out infinite}
.mark .s1{transform-origin:24px 40px;animation:swayl 3.2s ease-in-out infinite}
.mark .s2{transform-origin:24px 40px;animation:swayr 3.2s ease-in-out infinite}
.mark .dot{animation:hop 1.6s ease-in-out infinite}
h1{margin:0;font-size:clamp(2.3rem,8vw,4.1rem);line-height:1.04;letter-spacing:-.045em;font-weight:800;text-wrap:balance}
.lede{max-width:28em;margin:18px auto 0;color:var(--muted);font-size:1.08rem;text-wrap:pretty}
.box{margin:30px auto 0;max-width:32rem;text-align:left}
.row{display:flex;gap:8px;padding:6px;border:1.5px solid var(--line);border-radius:16px;background:rgba(255,255,255,.07)}
.row:focus-within{border-color:var(--blue2)}
.row input{flex:1;min-width:0;border:0;background:transparent;color:#fff;font:inherit;font-size:17px;padding:11px 12px;border-radius:10px}
.row input:focus{outline:none}
.btn{padding:12px 20px;border:0;border-radius:11px;background:var(--lime);color:var(--navy);font:inherit;font-weight:800;line-height:1.3;white-space:nowrap;cursor:pointer;transition:transform .15s}
.btn:hover{transform:translateY(-2px)}
.btn[disabled]{opacity:.6;cursor:progress;transform:none}
input::placeholder,textarea::placeholder{color:#8f97bd}
.msg{min-height:1.4em;margin:9px 2px 0;font-size:14px;font-weight:600;color:var(--muted)}
.msg.err{color:var(--red)}
.fine{margin:4px 2px 0;font-size:13.5px;color:var(--muted)}
.fine a{color:var(--ink)}
.hint{margin:2px 0 0;padding:0;border:0;background:none;color:var(--lime);font:inherit;font-size:14px;font-weight:700;text-decoration:underline;cursor:pointer}
.ok{padding:18px 20px;border:1.5px solid var(--lime);border-radius:16px;background:rgba(184,242,61,.1);text-align:center;outline:none}
.ok p{margin:0}
.ok-title{margin-bottom:2px!important;font-size:1.25rem;font-weight:800}

.steps{position:relative;display:flex;max-width:23rem;margin:44px auto 0;padding:0;list-style:none}
.steps::before,.steps::after{content:"";position:absolute;top:10px;height:2px;left:16.66%}
.steps::before{right:16.66%;background:var(--line)}
.steps::after{width:33.33%;background:var(--lime)}
.steps li{position:relative;z-index:1;display:flex;flex:1;flex-direction:column;align-items:center;gap:8px;font-size:14px;color:var(--muted)}
.pip{position:relative;display:block;width:22px;height:22px;border:2px solid var(--line);border-radius:50%;background:var(--navy)}
.done .pip{border-color:var(--lime);background:var(--lime)}
.now{color:var(--ink);font-weight:700}
.now .pip{border-color:var(--lime)}
.now .pip::after{content:"";position:absolute;inset:-7px;border:2px solid var(--lime);border-radius:50%;animation:ring 2s ease-out infinite}
.steps small{display:block;margin-top:-4px;color:var(--lime);font-size:12.5px;font-weight:700}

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
.hero>:nth-child(2){animation-delay:.06s}.hero>:nth-child(3){animation-delay:.12s}.hero>:nth-child(4){animation-delay:.18s}.hero>:nth-child(5){animation-delay:.26s}
.hero>.mark{animation:rise .7s cubic-bezier(.2,.7,.2,1) both,float 5s ease-in-out .7s infinite}
.biz{animation:rise .7s .34s cubic-bezier(.2,.7,.2,1) both}

@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
@keyframes swayl{0%,100%{transform:rotate(0)}50%{transform:rotate(-6deg)}}
@keyframes swayr{0%,100%{transform:rotate(0)}50%{transform:rotate(6deg)}}
@keyframes hop{0%,100%{transform:translateY(0)}45%{transform:translateY(-6px)}}
@keyframes drift{0%,100%{transform:translate(0,0) rotate(0)}50%{transform:translate(-2vmin,-3vmin) rotate(3deg)}}
@keyframes drift2{0%,100%{transform:rotate(-16deg) translate(0,0)}50%{transform:rotate(-11deg) translate(2vmin,3vmin)}}
@keyframes ring{0%{transform:scale(.55);opacity:.9}100%{transform:scale(1.5);opacity:0}}
@keyframes burst{0%{transform:translate(0,0) rotate(0);opacity:1}65%{opacity:1}100%{transform:translate(var(--x),calc(var(--y) + 90px)) rotate(var(--r));opacity:0}}

@media (max-width:480px){.row{flex-direction:column}.row .btn,.panel .btn{width:100%}.row input{text-align:left}}
@media (min-width:560px){.grid2{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

/* ------------------------------------------------------------------------------------------ *
 * The small script (a separate file: the page policy allows no inline script)
 * ------------------------------------------------------------------------------------------ */

export const LANDING_JS = String.raw`(function () {
  "use strict";
  var KNOWN = { gmail: "com", hotmail: "com", outlook: "com", yahoo: "com", icloud: "com", live: "be", telenet: "be", skynet: "be", proximus: "be" };
  var TLD_TYPOS = { con: 1, cmo: 1, comm: 1, vom: 1, xom: 1, ocm: 1, cim: 1, c0m: 1, bee: 1, ber: 1 };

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
    b.type = "button"; b.className = "hint"; b.textContent = "Bedoel je " + better + "?";
    b.addEventListener("click", function () { input.value = better; b.parentNode.removeChild(b); input.focus(); });
    var msg = form.querySelector(".msg");
    msg.parentNode.insertBefore(b, msg.nextSibling);
  }

  function success(form, kind) {
    var box = form.closest("[data-signup-box]");
    var tpl = document.getElementById(kind === "business" ? "tpl-business-ok" : "tpl-user-ok");
    if (!box || !tpl) { setMessage(form, "Gelukt.", false); return; }
    box.innerHTML = "";
    box.appendChild(tpl.content.cloneNode(true));
    var ok = box.querySelector(".ok");
    if (ok) { ok.focus(); }
    if (kind !== "business") { confetti(ok); }
  }

  function submit(form, ev) {
    if (!window.fetch || !window.FormData) { return; }
    ev.preventDefault();
    var kind = form.getAttribute("data-signup");
    var email = field(form, "email");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.value.trim())) {
      setMessage(form, "Dat e-mailadres lijkt niet te kloppen. Controleer het even.", true);
      email.focus();
      return;
    }
    if (kind === "business") {
      var company = field(form, "company");
      if (company && company.value.trim().length < 2) { setMessage(form, "Vul de naam van je bedrijf of organisatie in.", true); company.focus(); return; }
    }
    var data = {}, fd = new FormData(form);
    fd.forEach(function (v, k) { data[k] = typeof v === "string" ? v : ""; });
    data.kind = kind === "business" ? "business" : "user";
    var button = form.querySelector("button[type=submit]");
    if (button) { button.disabled = true; }
    setMessage(form, "Even geduld…", false);
    fetch("/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { status: res.status, body: body }; }); })
      .then(function (r) {
        if (r.status >= 200 && r.status < 300 && r.body && r.body.ok) { success(form, kind); return; }
        if (button) { button.disabled = false; }
        var text = r.body && r.body.message ? r.body.message : "Er ging iets mis. Probeer het zo meteen opnieuw.";
        setMessage(form, text, true);
        if (r.body && r.body.field) { var f = field(form, r.body.field); if (f) { f.focus(); } }
      })
      .catch(function () {
        if (button) { button.disabled = false; }
        setMessage(form, "Geen verbinding. Controleer je internet en probeer het opnieuw.", true);
      });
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
    if (window.history && window.history.replaceState && /[?&]aangemeld=/.test(window.location.search)) {
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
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
