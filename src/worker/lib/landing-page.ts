/**
 * The public landing page: what a visitor sees at https://vibin.be while the site is in "binnenkort" mode (Admin → Settings).
 *
 * Deliberately small. VIBIN is in an early phase and may change direction, so the page says where things stand and nothing more about the
 * product: a headline, one honest sentence, a field to stay informed, a small form for companies, and the footer. No explanation of what
 * VIBIN is, no feature sections, no promises.
 *
 * It is one self-contained HTML page made here, not part of the React app, so it loads fast, works without JavaScript (the forms are plain
 * forms; the small script only makes them smoother) and keeps working while the app itself is switched off. The page policy
 * (middleware/web-hardening.ts) allows no inline script, so the script is a separate file served by the Worker at LANDING_JS_PATH.
 *
 * It looks and reads like a person made it on purpose: one narrow column, no gradients, glow, cards, icons or animation, no stock phrases.
 * landing-page.test.ts keeps it that way: it fails when such things come back.
 *
 * Everything a visitor can influence (the owner's notice, the flash message, the advertisement tags, the referrer) passes through `esc()`
 * or a whitelist before it reaches the HTML.
 */
import { socialProofText, type Attribution } from "./signups";

export const LANDING_TITLE = "VIBIN | Blijf op de hoogte";
export const LANDING_DESCRIPTION = "VIBIN is nog in de maak. Laat je e-mailadres achter en blijf op de hoogte.";
/** The maintenance message the owner never changed: not worth a banner. */
export const DEFAULT_NOTICE = "We werken aan iets moois. Tot snel!";
export const CONTACT_EMAIL = "hello@vibin.be";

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

/** The V of the logo (the only picture on the page). */
const MARK = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><line x1="10" y1="8" x2="24" y2="40" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><line x1="38" y1="8" x2="24" y2="40" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/><circle cx="24" cy="40" r="4.2" fill="#101426"/></svg>`;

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
  `<div class="ok" role="status" tabindex="-1"><p class="ok-title">Bedankt.</p><p>We laten je weten wanneer er iets te zien is.</p></div>`;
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
<label class="l" for="email">Je e-mailadres</label>
<div class="row"><input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="naam@voorbeeld.be" required maxlength="254" aria-describedby="email-msg"><button class="btn" type="submit">Blijf op de hoogte</button></div>
<p class="msg${err ? " err" : ""}" id="email-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>
<p class="fine">We gebruiken je e-mailadres alleen om je op de hoogte te houden van VIBIN. Lees de <a href="/privacy">privacyverklaring</a>.</p>${proof ? `\n<p class="fine">${esc(proof)}.</p>` : ""}
</form></div>`;
}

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
  return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f7f8fc">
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
<header><div class="wrap bar"><a class="brand" href="/" aria-label="VIBIN, naar het begin">${MARK(30)}<span>VIBIN</span></a><a class="to-biz" href="#bedrijven">Voor bedrijven</a></div></header>
<main id="main">
${o.notice ? `<p class="wrap notice" role="note">${esc(o.notice)}</p>` : ""}
<section class="wrap hero" aria-labelledby="titel">
<h1 id="titel">VIBIN is nog in de maak.</h1>
<p class="lede">We zijn bezig om van een idee een concept te maken. Laat je e-mailadres achter, dan laten we je weten wanneer er iets te zien is.</p>
${userBox(o)}
</section>
<section class="wrap biz" id="bedrijven" aria-labelledby="h-biz">
<h2 id="h-biz">Ben je een bedrijf of organisator?</h2>
<p>Organiseer je activiteiten of heb je een locatie? Laat het ons weten, dan nemen we contact met je op. Liever mailen? <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
${businessBox(o)}
</section>
</main>
<footer class="foot"><div class="wrap">
<div class="links"><a href="/privacy">Privacy</a><a href="/terms">Voorwaarden</a><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></div>
<details class="access"${o.gate ? " open" : ""}><summary>Heb je een toegangscode?</summary>
<form method="post" action="/api/access" autocomplete="off">
<input name="code" type="password" placeholder="Toegangscode" aria-label="Toegangscode" autocomplete="off" autocapitalize="off" required maxlength="128"${o.gate ? " autofocus" : ""}>
<button class="btn" type="submit">Open</button>
</form>${gateNote ? `<p class="err" role="alert">${gateNote}</p>` : ""}</details>
<p class="copy">© ${o.year} VIBIN · <a href="/admin">Beheer</a></p>
</div></footer>
<template id="tpl-user-ok">${successUser()}</template>
<template id="tpl-business-ok">${successBusiness()}</template>
<script src="${esc(o.jsPath)}" defer></script>
</body></html>`;
}

/* ------------------------------------------------------------------------------------------ *
 * Style: plain on purpose
 * ------------------------------------------------------------------------------------------ */

const LANDING_CSS = String.raw`
:root{--ink:#101426;--muted:#565e7e;--line:#cfd4e4;--paper:#f7f8fc;--blue:#3155ff;--red:#b3123a}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.wrap{max-width:38rem;margin:0 auto;padding:0 22px}
.skip{position:absolute;left:12px;top:-64px;z-index:10;padding:10px 14px;border-radius:4px;background:var(--ink);color:#fff;font-weight:700}
.skip:focus{top:12px}
.hp{position:absolute!important;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}

.bar{display:flex;align-items:center;justify-content:space-between;padding-top:14px;padding-bottom:14px}
.brand{display:inline-flex;align-items:center;gap:9px;min-height:44px;text-decoration:none;font-weight:800;font-size:21px;letter-spacing:-.04em}
.to-biz{display:inline-flex;align-items:center;min-height:44px;font-size:15px;text-underline-offset:3px}
.notice{margin:6px auto 0;padding:10px 14px;border:1.5px solid var(--ink);border-radius:4px;background:#fff;font-size:15px}

.hero{padding-top:clamp(32px,8vw,84px)}
h1{margin:0;font-size:clamp(2.1rem,7.4vw,3.1rem);line-height:1.06;letter-spacing:-.04em;font-weight:800;text-wrap:balance}
.lede{max-width:30em;margin:20px 0 0;font-size:1.12rem;text-wrap:pretty}
.box{margin-top:30px}
.l{display:block;margin:0 0 6px;font-size:14px;font-weight:700}
.l small{font-weight:400;color:var(--muted)}
input,textarea{display:block;width:100%;min-width:0;padding:12px 13px;border:1.5px solid var(--ink);border-radius:4px;background:#fff;color:var(--ink);font:inherit}
input::placeholder,textarea::placeholder{color:#7b839f}
textarea{min-height:92px;resize:vertical}
.row{display:flex;gap:10px}
.btn{padding:12px 20px;border:0;border-radius:4px;background:var(--ink);color:#fff;font:inherit;font-weight:700;line-height:1.3;white-space:nowrap;cursor:pointer}
.btn:hover{background:#262d52}
.btn[disabled]{opacity:.6;cursor:progress}
.msg{min-height:1.4em;margin:8px 0 0;font-size:14px;font-weight:600}
.msg.err{color:var(--red)}
.fine{margin:4px 0 0;font-size:14px;color:var(--muted)}
.fine a{color:var(--ink)}
.hint{margin:2px 0 0;padding:0;border:0;background:none;color:var(--blue);font:inherit;font-size:14px;font-weight:600;text-decoration:underline;cursor:pointer}
.ok{padding:16px 18px;border:1.5px solid var(--ink);border-radius:4px;background:#fff;outline:none}
.ok p{margin:0}
.ok-title{margin-bottom:2px!important;font-weight:800}

.biz{margin-top:72px}
.biz::before,.foot .wrap::before{content:"";display:block;border-top:1px solid var(--line)}
.biz::before{margin-bottom:34px}
h2{margin:0;font-size:1.4rem;line-height:1.2;letter-spacing:-.025em;font-weight:800;text-wrap:balance}
.biz>p{max-width:32em;margin:10px 0 0;text-wrap:pretty}
.biz .box{margin-top:22px}
.grid2{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-bottom:14px}
.biz .btn{margin-top:2px}

.foot{margin-top:80px;padding:0 0 44px;font-size:14px;color:var(--muted)}
.foot .wrap::before{margin-bottom:20px}
.foot a{color:var(--ink)}
.links{display:flex;flex-wrap:wrap;gap:0 20px}
.links a{display:inline-flex;align-items:center;min-height:40px}
.access{margin-top:8px}
.access summary{display:inline-flex;align-items:center;min-height:44px;cursor:pointer;list-style:none;font-size:13px}
.access summary::-webkit-details-marker{display:none}
.access form{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.access input{width:210px;max-width:100%;letter-spacing:.06em}
.access .err{margin:8px 0 0;color:var(--red);font-size:13px}
.copy{margin:12px 0 0;font-size:13px}

@media (max-width:480px){.row{flex-direction:column}.row .btn,.biz .btn{width:100%}}
@media (min-width:560px){.grid2{grid-template-columns:repeat(2,minmax(0,1fr))}}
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
