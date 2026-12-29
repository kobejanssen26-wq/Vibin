/**
 * The public landing page: what a visitor sees at https://vibin.be while the site is in "binnenkort" mode (Admin → Settings).
 *
 * It is one self-contained HTML page made here, not part of the React app, on purpose: it must load fast on a phone coming from an
 * advertisement, work without JavaScript (the forms are plain forms; the small script only makes them smoother), and keep working while
 * the app itself is switched off. The page policy (middleware/web-hardening.ts) allows no inline script, so the script is a separate
 * file served by the Worker at LANDING_JS_PATH; styles are inline.
 *
 * Everything a visitor can influence (the owner's notice, the flash message, the advertisement tags, the referrer) passes through
 * `esc()` or a whitelist before it reaches the HTML.
 */
import { SOCIAL_PROOF_MIN, socialProofText, type Attribution } from "./signups";

export const LANDING_TITLE = "VIBIN — Vind je vibe. Maak een plan. | Binnenkort in België";
export const LANDING_DESCRIPTION =
  "VIBIN laat je vrienden swipen op echte activiteiten in België. Het is pas een match als iedereen meedoet. Zet je op de lijst en hoor het als eerste bij de lancering.";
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

const MARK = (size: number, dot = "#fff") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><line x1="10" y1="8" x2="24" y2="40" stroke="#3155ff" stroke-width="9" stroke-linecap="round"/><line x1="38" y1="8" x2="24" y2="40" stroke="#b8f23d" stroke-width="9" stroke-linecap="round"/><circle cx="24" cy="40" r="4.2" fill="${dot}"/></svg>`;

const CHECK = `<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const ICON_ALL = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
const ICON_HIDDEN = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
const ICON_PIN = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;

const CATEGORIES: [string, string][] = [
  ["🏅", "Sport"],
  ["🧗", "Avontuur"],
  ["🍽️", "Eten & drinken"],
  ["🌃", "Uitgaan"],
  ["🎨", "Creatief"],
  ["🧖", "Ontspanning"],
  ["🏛️", "Cultuur"],
  ["🌲", "Natuur"],
  ["🎮", "Gaming"],
  ["🎬", "Entertainment"],
  ["📚", "Leren"],
];

/** The hidden fields that carry the advertisement and the referrer along with a sign-up (so it also works without JavaScript). */
const hidden = (kind: "user" | "business", a: Attribution, ref: string): string =>
  `<input type="hidden" name="kind" value="${kind}">` +
  (a.source ? `<input type="hidden" name="utm_source" value="${esc(a.source)}">` : "") +
  (a.medium ? `<input type="hidden" name="utm_medium" value="${esc(a.medium)}">` : "") +
  (a.campaign ? `<input type="hidden" name="utm_campaign" value="${esc(a.campaign)}">` : "") +
  (a.content ? `<input type="hidden" name="utm_content" value="${esc(a.content)}">` : "") +
  (ref ? `<input type="hidden" name="ref" value="${esc(ref)}">` : "") +
  `<div class="hp" aria-hidden="true"><label>Laat dit veld leeg <input type="text" name="nickname" tabindex="-1" autocomplete="off"></label></div>`;

const shareUrl = (origin: string) => `${origin}/?utm_source=delen&utm_medium=link`;
const whatsappHref = (origin: string) =>
  "https://wa.me/?text=" +
  encodeURIComponent(`Kijk eens naar VIBIN: samen met je vrienden swipen om te kiezen wat jullie gaan doen. Zet je op de lijst: ${origin}/?utm_source=delen&utm_medium=whatsapp`);

/** What replaces a form once it worked (also the content of the <template> the script copies). */
const successUser = (origin: string): string =>
  `<div class="ok" role="status" tabindex="-1"><span class="ok-badge">${CHECK}</span><p class="ok-title">Top, je staat op de lijst!</p>` +
  `<p>We sturen je een berichtje zodra VIBIN live gaat. Het is het leukst met een groep: deel het met je vrienden.</p>` +
  `<div class="share"><a class="btn" href="${esc(whatsappHref(origin))}" target="_blank" rel="noopener noreferrer">Deel via WhatsApp</a>` +
  `<button type="button" class="btn btn-ghost" data-copy="${esc(shareUrl(origin))}" hidden>Kopieer link</button>` +
  `<button type="button" class="btn btn-ghost" data-share="${esc(shareUrl(origin))}" hidden>Deel…</button></div></div>`;
const successBusiness = (): string =>
  `<div class="ok" role="status" tabindex="-1"><span class="ok-badge">${CHECK}</span><p class="ok-title">Bedankt voor je bericht!</p>` +
  `<p>We hebben je aanvraag ontvangen en nemen persoonlijk contact met je op.</p></div>`;

/** The e-mail form (hero and closing band). `id` keeps the field ids unique. */
function userBox(id: string, o: LandingOptions): string {
  if (o.flash?.type === "ok" && o.flash.kind === "gebruiker") return `<div class="signup" data-signup-box>${successUser(o.origin)}</div>`;
  const err = flashText(o.flash, "gebruiker");
  return `<div class="signup" data-signup-box>
<form method="post" action="/api/waitlist" data-signup="user" novalidate>
${hidden("user", o.attribution, o.referrer)}
<label class="signup-label" for="${id}">Zet je op de lijst en hoor het als eerste wanneer VIBIN live gaat</label>
<div class="field"><input id="${id}" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="jouw@e-mailadres.be" required maxlength="254" aria-describedby="${id}-msg"><button class="btn" type="submit">Zet me op de lijst</button></div>
<p class="msg${err ? " err" : ""}" id="${id}-msg" ${err ? 'role="alert"' : 'aria-live="polite"'}>${esc(err)}</p>
<p class="fine">Gratis en vrijblijvend. We gebruiken je e-mailadres alleen om je te laten weten dat VIBIN live gaat. Lees onze <a href="/privacy">privacyverklaring</a>.</p>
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

const FAQ: [string, string][] = [
  ["Wanneer gaat VIBIN live?", "Binnenkort. Wie op de lijst staat, hoort het als eerste: we sturen je een berichtje zodra het zover is."],
  ["Wat kost het?", "VIBIN is gratis te gebruiken en je hebt geen bankkaart nodig. Je aanmelden op de lijst is gratis en verplicht je tot niets."],
  ["Is dit een datingapp?", "Nee. VIBIN matcht activiteiten en data voor een groep die je al hebt. Het matcht nooit mensen."],
  ["Waar werkt het?", "De eerste catalogus dekt België: Antwerpen, Brussel, Gent, Leuven, Brugge en omgeving. Gebouwd om meer plekken en aanbieders toe te voegen."],
  ["Moeten we eerst een datum kiezen?", "Nee. Kies ‘we weten het nog niet’ en VIBIN doet een korte tweede ronde om een tijdstip te vinden zodra jullie een activiteit gematcht hebben."],
  [
    "Wat doen jullie met mijn e-mailadres?",
    "We gebruiken het alleen om je te laten weten dat VIBIN live gaat. We verkopen je gegevens niet en gebruiken geen advertentietrackers van derden. Wil je van de lijst of je gegevens laten verwijderen? Mail naar privacy@vibin.be. Meer lees je in de <a href=\"/privacy\">privacyverklaring</a>.",
  ],
];

export function renderLanding(o: LandingOptions): string {
  const proof = socialProofText(o.count);
  const gateNote = o.gate && Object.prototype.hasOwnProperty.call(GATE_NOTE, o.gate) ? GATE_NOTE[o.gate] : "";
  const bizErr = flashText(o.flash, "bedrijf");
  const bizOk = o.flash?.type === "ok" && o.flash.kind === "bedrijf";
  const robots = o.indexable ? "index,follow,max-image-preview:large" : "noindex,nofollow";
  const url = `${o.origin}/`;
  const ogImage = `${o.origin}/og.png`;
  return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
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
<meta property="og:title" content="VIBIN — Vind je vibe. Maak een plan.">
<meta property="og:description" content="Swipe met je groep op activiteiten. Het is pas een match als iedereen meedoet. Zet je op de lijst voor de lancering.">
<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="VIBIN — Vind je vibe. Maak een plan.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="VIBIN — Vind je vibe. Maak een plan.">
<meta name="twitter:description" content="Swipe met je groep op activiteiten. Het is pas een match als iedereen meedoet.">
<meta name="twitter:image" content="${esc(ogImage)}">
<style>${LANDING_CSS}</style></head>
<body>
<a class="skip" href="#main">Naar de inhoud</a>
<header class="top-bar"><div class="wrap top"><a class="brand" href="/" aria-label="VIBIN, naar het begin">${MARK(34)}<span>VIBIN</span></a>
<nav class="nav" aria-label="Menu"><a class="hide-sm" href="#zo-werkt-het">Zo werkt het</a><a class="btn-ghost" href="#bedrijven">Voor bedrijven</a></nav></div></header>
<main id="main">
<div class="hero">
${o.notice ? `<p class="wrap notice" role="note">${esc(o.notice)}</p>` : ""}
<section class="wrap hero-grid" aria-labelledby="titel">
<div>
<span class="pill rise"><i class="dot"></i>Binnenkort beschikbaar in België</span>
<h1 id="titel" class="rise d1">Eindelijk een plan waar <em>iedereen</em> zin in heeft.</h1>
<p class="lede rise d2">VIBIN laat je vrienden swipen op echte activiteiten. Pas als iedereen “ja” zegt, is het een match. Daarna zoekt VIBIN een tijdstip dat past en geeft je de boekingslink.</p>
<div class="rise d3" id="aanmelden">${userBox("email-hero", o)}</div>
${proof ? `<p class="proof rise d3" id="teller"><span class="live"></span><span><b>${esc(proof)}</b></span></p>` : ""}
<ul class="chips rise d3"><li>${CHECK}Gratis te gebruiken</li><li>${CHECK}Gebouwd in de EU</li><li>${CHECK}Geen advertentietrackers</li></ul>
</div>
<div class="stage rise d2" aria-hidden="true"><div class="glow"></div>${PHONE}</div>
</section>
</div>

<section class="sec light" id="zo-werkt-het" aria-labelledby="h-steps"><div class="wrap">
<span class="kicker">Zo werkt het</span>
<h2 id="h-steps">Drie stappen, geen chatgedoe</h2>
<ol class="steps-grid">
<li class="step"><span class="num">1</span><h3>Zet de sfeer</h3><p>Categorieën, regio, budget en een datum als je die al hebt. Twee tikken als het je niet uitmaakt.</p></li>
<li class="step"><span class="num">2</span><h3>Iedereen swipet</h3><p>Elke persoon swipet op zijn eigen telefoon. Geen groepschat, niemand die het plan overneemt.</p></li>
<li class="step"><span class="num">3</span><h3>Het wordt een plan</h3><p>Een match heeft iedereen nodig. Daarna zoekt VIBIN een tijdstip dat past en geeft je de boekingslink.</p></li>
</ol>
<ul class="cats" aria-label="Soorten activiteiten">${CATEGORIES.map(([i, l]) => `<li><span aria-hidden="true">${i}</span>${esc(l)}</li>`).join("")}</ul>
</div></section>

<section class="sec dark" aria-labelledby="h-why"><div class="wrap">
<span class="kicker kicker-lime">Waarom groepen erbij blijven</span>
<h2 id="h-why">Kleine keuzes die veranderen hoe een groep beslist</h2>
<div class="why-grid">
<article class="why"><span class="ico">${ICON_ALL}</span><h3>Unaniem, met opzet</h3><p>Bij een meerderheidsstem haakt er altijd wel iemand af. Eén keer ‘nee’ en het is geen match, dus het plan is er een dat iedereen echt gekozen heeft.</p></article>
<article class="why"><span class="ico">${ICON_HIDDEN}</span><h3>Niemand ziet wie er nee zei</h3><p>VIBIN toont het groepsresultaat, nooit de individuele stemmen. Zo swipet iedereen eerlijk in plaats van beleefd.</p></article>
<article class="why"><span class="ico">${ICON_PIN}</span><h3>Echte plekken, echte prijzen</h3><p>Een uitgekozen Belgische catalogus met echte aanbieders, eerlijke prijzen en boekingslinks. Niets verzonnen om een kaart te vullen.</p></article>
</div>
<div class="cities" aria-label="Waar het eerst werkt"><strong>Start in</strong><span>Antwerpen</span><span>Brussel</span><span>Gent</span><span>Leuven</span><span>Brugge</span><span>en omgeving</span></div>
</div></section>

<section class="sec light" id="bedrijven" aria-labelledby="h-biz"><div class="wrap biz-grid">
<div>
<span class="kicker">Voor bedrijven en organisatoren</span>
<h2 id="h-biz">Heb je een activiteit, locatie of ervaring?</h2>
<p class="sub">Groepen die samen iets willen doen, zoeken een plek. Laat zien wat jij te bieden hebt en word ontdekt door groepen die een uitje plannen.</p>
<ul class="ticks">
<li>${CHECK}<span>Je activiteit verschijnt bij groepen die op zoek zijn naar iets leuks om samen te doen.</span></li>
<li>${CHECK}<span>Groepen gaan rechtstreeks naar je eigen boekingspagina.</span></li>
<li>${CHECK}<span>Vrijblijvend kennismaken: we nemen persoonlijk contact met je op.</span></li>
</ul>
<p class="mailalt">Liever mailen? <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
</div>
<div class="card" data-signup-box id="zakelijk">
${
  bizOk
    ? successBusiness()
    : `<form method="post" action="/api/waitlist" data-signup="business" novalidate>
${hidden("business", o.attribution, o.referrer)}
<h3>Vertel ons kort wie je bent</h3>
<div class="form-grid">
<label class="l" for="biz-company"><span>Bedrijf of organisatie</span><input class="in" id="biz-company" name="company" type="text" autocomplete="organization" required maxlength="160"></label>
<div class="two">
<label class="l" for="biz-name"><span>Jouw naam <small>(optioneel)</small></span><input class="in" id="biz-name" name="name" type="text" autocomplete="name" maxlength="120"></label>
<label class="l" for="biz-email"><span>E-mailadres</span><input class="in" id="biz-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254"></label>
</div>
<label class="l" for="biz-website"><span>Website <small>(optioneel)</small></span><input class="in" id="biz-website" name="website" type="text" inputmode="url" autocomplete="url" autocapitalize="off" placeholder="www.jouwbedrijf.be" maxlength="200"></label>
<label class="l" for="biz-message"><span>Wat bied je aan? <small>(optioneel)</small></span><textarea class="in" id="biz-message" name="message" maxlength="2000" rows="4" placeholder="Bv. een escape room in Gent voor groepen van 2 tot 8 personen."></textarea></label>
</div>
<p class="msg${bizErr ? " err" : ""}" id="biz-msg" ${bizErr ? 'role="alert"' : 'aria-live="polite"'}>${esc(bizErr)}</p>
<button class="btn btn-blue btn-wide" type="submit">Neem contact met me op</button>
<p class="fine fine-dark">We gebruiken je gegevens alleen om contact met je op te nemen. Lees onze <a href="/privacy">privacyverklaring</a>.</p>
</form>`
}
</div>
</div></section>

<section class="sec light faq" aria-labelledby="h-faq"><div class="wrap">
<span class="kicker">Goed om te weten</span>
<h2 id="h-faq">Veelgestelde vragen</h2>
<div class="faq-list">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${a}</p></details>`).join("")}</div>
</div></section>

<section class="sec final" aria-labelledby="h-final"><div class="wrap">
<h2 id="h-final">Wees erbij vanaf dag één.</h2>
<p class="sub">Zet je op de lijst en we laten het je weten zodra VIBIN live gaat.</p>
${userBox("email-final", o)}
</div></section>
</main>

<footer class="foot"><div class="wrap">
<div class="foot-grid">
<div><a class="brand brand-sm" href="/">${MARK(28)}<span>VIBIN</span></a><p class="foot-tag">Groepsplannen, zonder de chaos van de groepschat.</p></div>
<nav aria-label="Informatie" class="foot-links"><a href="/privacy">Privacy</a><a href="/terms">Voorwaarden</a><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></nav>
</div>
<details class="access"${o.gate ? " open" : ""}><summary>Heb je een toegangscode?</summary>
<form method="post" action="/api/access" autocomplete="off">
<input name="code" type="password" placeholder="Toegangscode" aria-label="Toegangscode" autocomplete="off" autocapitalize="off" required maxlength="128"${o.gate ? " autofocus" : ""}>
<button class="btn btn-sm" type="submit">Open</button>
</form>${gateNote ? `<p class="err" role="alert">${gateNote}</p>` : ""}</details>
<p class="copy">© ${o.year} VIBIN · <a href="/admin">Beheer</a></p>
</div></footer>

<template id="tpl-user-ok">${successUser(o.origin)}</template>
<template id="tpl-business-ok">${successBusiness()}</template>
<script src="${esc(o.jsPath)}" defer></script>
</body></html>`;
}

/* ------------------------------------------------------------------------------------------ *
 * The phone in the hero: a picture of the app drawn with HTML and CSS (an example, not a screenshot)
 * ------------------------------------------------------------------------------------------ */

const PHONE = `<div class="device"><div class="phone"><div class="screen">
<div class="s-top"><span class="s-mark">${MARK(22, "#101426")}</span><span class="s-group">Vrijdagavond · 4 vrienden</span></div>
<div class="deck">
<div class="c c3"></div><div class="c c2"></div>
<div class="c c1">
<div class="art"><svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" focusable="false"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8aa2ff"/><stop offset="1" stop-color="#dbe6ff"/></linearGradient></defs><rect width="300" height="200" fill="url(#sky)"/><circle cx="232" cy="54" r="28" fill="#fff3bf"/><path d="M0 118q38-16 75 0t75 0 75 0 75 0v82H0z" fill="#4766ff" opacity=".9"/><path d="M0 142q38-16 75 0t75 0 75 0 75 0v58H0z" fill="#2240dd"/><path d="M62 130q82 26 178-8-86 12-178 8z" fill="#b8f23d"/><path d="M150 118l8-24 6 24z" fill="#101426"/></svg><span class="tag">Avontuur</span></div>
<div class="meta"><b>Kajakken op de Leie</b><small>Gent · € 18 p.p. · 2 uur</small></div>
</div>
</div>
<div class="acts"><span class="a a-no"><svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span><span class="a a-star"><svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg></span><span class="a a-yes"><svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.4C.9 8 3 4.5 6.5 4.5c2 0 3.5 1 5.5 3 2-2 3.5-3 5.5-3 3.5 0 5.6 3.5 4.1 7.1C19.5 16.4 12 21 12 21z"/></svg></span></div>
</div></div>
<div class="toast"><span class="avs"><i>KJ</i><i>LP</i><i>SD</i><i>MV</i></span><span class="t-txt"><b>Iedereen is mee!</b><small>Het is een match</small></span></div>
<p class="caption">Voorbeeld van hoe VIBIN eruitziet</p>
</div>`;

/* ------------------------------------------------------------------------------------------ *
 * Style
 * ------------------------------------------------------------------------------------------ */

const LANDING_CSS = String.raw`
:root{--navy:#101426;--navy2:#0b0e1c;--ink:#f7f8fc;--blue:#3155ff;--blue2:#7d96ff;--lime:#b8f23d;--paper:#f7f8fc;--line:#e3e6f2}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--navy2);color:var(--ink);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
svg{display:block;max-width:100%}
a{color:inherit}
:focus-visible{outline:3px solid var(--blue2);outline-offset:2px;border-radius:6px}
.wrap{width:min(1120px,100% - 40px);margin-inline:auto}
.skip{position:absolute;left:12px;top:-64px;z-index:60;background:#fff;color:var(--navy);padding:10px 14px;border-radius:10px;font-weight:700}
.skip:focus{top:12px}
.hp{position:absolute!important;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}

.hero{position:relative;overflow:hidden;padding-top:80px;background:radial-gradient(900px 520px at 82% -8%,rgba(49,85,255,.55),transparent 62%),radial-gradient(640px 380px at -4% 8%,rgba(184,242,61,.13),transparent 60%),linear-gradient(180deg,#0b0e1c 0%,#101426 100%)}
.hero::before{content:"";position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px);background-size:22px 22px;-webkit-mask-image:linear-gradient(180deg,#000,transparent 85%);mask-image:linear-gradient(180deg,#000,transparent 85%)}
.top-bar{position:absolute;left:0;right:0;top:0;z-index:5}
.top{display:flex;align-items:center;justify-content:space-between;padding:18px 0}
.brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none;font-weight:800;font-size:23px;letter-spacing:-.045em;color:#fff}
.brand-sm{font-size:20px}
.nav{display:flex;align-items:center;gap:6px}
.nav a{padding:10px 14px;border-radius:12px;text-decoration:none;font-weight:600;font-size:15px;color:#dfe3f7}
.nav a:hover{background:rgba(255,255,255,.09)}
.nav .btn-ghost{border:1px solid rgba(255,255,255,.24)}
.notice{position:relative;z-index:5;margin:6px auto 0;padding:10px 16px;border-radius:14px;background:rgba(184,242,61,.12);border:1px solid rgba(184,242,61,.35);color:#eaffb8;font-weight:600;font-size:15px}

.hero-grid{position:relative;display:grid;gap:36px;align-items:center;padding:22px 0 64px}
.hero-grid>*,.biz-grid>*{min-width:0}
.pill{display:inline-flex;align-items:center;gap:9px;padding:7px 14px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);color:#e8ebfb;font-size:14px;font-weight:600}
.dot{display:block;width:8px;height:8px;border-radius:50%;background:var(--lime);box-shadow:0 0 0 4px rgba(184,242,61,.2)}
h1{margin:18px 0 0;font-size:clamp(2.3rem,6.6vw + .5rem,4.4rem);line-height:1.03;letter-spacing:-.04em;font-weight:800;text-wrap:balance}
h1 em{font-style:normal;color:var(--lime)}
.lede{margin:18px 0 0;max-width:33em;font-size:clamp(1.05rem,.5vw + 1rem,1.22rem);color:#c8cdea}

.signup{margin-top:26px;max-width:540px}
.signup-label{display:block;margin:0 0 10px;font-weight:700;font-size:15px;color:#e8ebfb}
.field{display:flex;gap:8px;padding:6px;border-radius:18px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.22);transition:border-color .15s,box-shadow .15s}
.field:focus-within{border-color:var(--blue2);box-shadow:0 0 0 4px rgba(125,150,255,.28)}
.field input{flex:1;width:100%;min-width:0;border:0;background:transparent;color:#fff;font:inherit;font-size:17px;padding:12px 14px;border-radius:12px}
.field input::placeholder{color:#8f97bd}
.field input:focus{outline:none}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:13px 22px;border:0;border-radius:13px;background:var(--lime);color:var(--navy);font:inherit;font-weight:800;font-size:16px;line-height:1.2;cursor:pointer;text-decoration:none;white-space:nowrap;box-shadow:0 12px 30px -12px rgba(184,242,61,.65);transition:transform .12s,filter .2s}
.btn:hover{filter:brightness(1.06);transform:translateY(-1px)}
.btn:active{transform:none}
.btn[disabled]{opacity:.65;cursor:progress;transform:none}
.btn-ghost{background:rgba(255,255,255,.1);color:#fff;box-shadow:none;border:1px solid rgba(255,255,255,.22)}
.btn-blue{background:var(--blue);color:#fff;box-shadow:0 14px 30px -14px rgba(49,85,255,.75)}
.btn-wide{width:100%;margin-top:6px}
.btn-sm{padding:10px 16px;font-size:15px}
.msg{min-height:1.5em;margin:10px 2px 0;font-size:14px;font-weight:600;color:#d3dbff}
.msg.err{color:#ffb4c0}
.fine{margin:6px 2px 0;font-size:13px;line-height:1.5;color:#aab1d3}
.fine a{color:#d9e0ff}
.fine-dark{color:#6b7394}
.fine-dark a{color:#3155ff}
.hint{margin-top:4px;padding:0;border:0;background:none;color:var(--lime);font:inherit;font-weight:700;font-size:14px;text-decoration:underline;cursor:pointer}
.proof{display:flex;align-items:center;gap:10px;margin:14px 0 0;font-size:14px;color:#dfe4ff}
.live{width:9px;height:9px;border-radius:50%;background:var(--lime);box-shadow:0 0 0 0 rgba(184,242,61,.6);animation:ping 2.2s ease-out infinite}
.chips{display:flex;flex-wrap:wrap;gap:8px 18px;margin:22px 0 0;padding:0;list-style:none}
.chips li{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;color:#cdd3f1}
.chips svg{color:var(--lime);flex:none}

.ok{max-width:540px;padding:22px;border-radius:22px;background:rgba(255,255,255,.09);border:1px solid rgba(184,242,61,.4);outline:none}
.ok-title{margin:12px 0 6px!important;font-size:1.35rem;font-weight:800;letter-spacing:-.02em;color:inherit!important}
.ok p{margin:0 0 16px;color:#d4d9f2}
.ok-badge{display:inline-grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--lime);color:var(--navy)}
.share{display:flex;flex-wrap:wrap;gap:10px}
.card .ok{background:#f1f7e2;border-color:#b8f23d;color:var(--navy)}
.card .ok p{color:#3d4565}
.final .ok{margin-inline:auto;text-align:left}

.stage{position:relative;display:grid;place-items:center;padding:10px 0 30px}
.glow{position:absolute;width:min(460px,100%);aspect-ratio:1;border-radius:50%;background:radial-gradient(closest-side,rgba(49,85,255,.6),rgba(49,85,255,0));filter:blur(8px)}
.device{position:relative;font-size:min(15px,calc((100vw - 56px)/20));width:20em;margin-bottom:2.8em}
.phone{position:relative;width:100%;height:37em;border-radius:2.8em;padding:.8em;background:linear-gradient(160deg,#2c3470,#141937);box-shadow:0 40px 80px -30px rgba(0,0,0,.75),inset 0 0 0 2px rgba(255,255,255,.09);transform:rotate(2.2deg)}
.screen{position:relative;height:100%;border-radius:2.1em;overflow:hidden;background:linear-gradient(180deg,#f7f8fc,#e7ecfb);color:var(--navy)}
.s-top{display:flex;align-items:center;justify-content:space-between;padding:1.1em 1.1em .5em}
.s-group{font-size:.78em;font-weight:700;color:#4b5478;background:#fff;border-radius:999px;padding:.35em .8em;box-shadow:0 1px 3px rgba(16,20,38,.12)}
.deck{position:relative;margin:.6em 1.1em 0;height:25.5em}
.c{position:absolute;inset:0;border-radius:1.4em;background:#fff;box-shadow:0 1.2em 2.2em -1.2em rgba(16,20,38,.45);overflow:hidden}
.c3{transform:translateY(-.9em) scale(.88);background:#cfd8ff;opacity:.8}
.c2{transform:translateY(-.45em) scale(.94);background:#b9c6ff}
.c1{transform-origin:50% 100%;animation:sway 6s ease-in-out infinite}
.art{position:relative;height:16em}
.art svg{width:100%;height:100%}
.tag{position:absolute;left:.9em;top:.9em;padding:.3em .8em;border-radius:999px;background:rgba(16,20,38,.72);color:#fff;font-size:.72em;font-weight:700}
.meta{padding:1em 1.1em}
.meta b{display:block;font-size:1.25em;letter-spacing:-.02em;line-height:1.2}
.meta small{display:block;margin-top:.35em;font-size:.82em;color:#59628a}
.acts{position:absolute;left:0;right:0;bottom:1.3em;display:flex;justify-content:center;align-items:center;gap:1.3em}
.a{display:block;width:3.5em;height:3.5em;padding:1em;border-radius:50%;background:#fff;box-shadow:0 .7em 1.4em -.6em rgba(16,20,38,.5)}
.a-no{color:#ff5a7a}
.a-star{color:#3155ff;width:3em;height:3em;padding:.8em}
.a-yes{color:#fff;background:#3155ff;width:4em;height:4em;padding:1.15em;animation:beat 2.4s ease-in-out infinite}
.toast{position:absolute;left:-1.5em;top:15em;display:flex;align-items:center;gap:.9em;padding:.8em 1.1em;border-radius:1.2em;background:#fff;color:var(--navy);box-shadow:0 1.6em 3em -1em rgba(0,0,0,.55);animation:bob 5s ease-in-out infinite;transform:rotate(-2.2deg)}
.avs{display:flex;font-size:.62em}
.avs i{display:grid;place-items:center;width:3em;height:3em;margin-left:-.5em;border:.2em solid #fff;border-radius:50%;background:#3155ff;color:#fff;font-style:normal;font-weight:800;line-height:1}
.avs i:first-child{margin-left:0}
.avs i:nth-child(2){background:#101426}.avs i:nth-child(3){background:#6f8cff}.avs i:nth-child(4){background:#7ab800;color:#101426}
.t-txt b{display:block;font-size:1em;line-height:1.15}
.t-txt small{display:block;font-size:.78em;color:#59628a}
.caption{position:absolute;left:0;right:0;bottom:-2.6em;margin:0;text-align:center;font-size:.82em;color:#8f97bd;transform:rotate(-2.2deg)}

.sec{padding:68px 0}
.sec h2{margin:10px 0 0;font-size:clamp(1.75rem,3.2vw + .9rem,2.85rem);line-height:1.08;letter-spacing:-.035em;font-weight:800;text-wrap:balance}
.sub{margin:14px 0 0;max-width:38em;font-size:1.08rem}
.kicker{display:inline-block;font-size:13px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--blue)}
.kicker-lime{color:var(--lime)}
.light{background:var(--paper);color:var(--navy)}
.light .sub{color:#515a7d}
.dark{background:var(--navy2);color:var(--ink)}
.steps-grid{display:grid;gap:16px;margin:38px 0 0;padding:0;list-style:none}
.step{background:#fff;border:1px solid var(--line);border-radius:24px;padding:26px 24px;box-shadow:0 18px 40px -30px rgba(16,20,38,.3)}
.num{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:linear-gradient(135deg,#3155ff,#6f8cff);color:#fff;font-weight:800;font-size:18px}
.step h3{margin:18px 0 6px;font-size:1.2rem;letter-spacing:-.02em}
.step p{margin:0;color:#515a7d}
.cats{display:flex;flex-wrap:wrap;gap:10px;margin:34px 0 0;padding:0;list-style:none}
.cats li{display:inline-flex;align-items:center;gap:8px;padding:9px 15px;border-radius:999px;background:#fff;border:1px solid var(--line);font-weight:600;font-size:14.5px;color:#2b3252}
.why-grid{display:grid;gap:16px;margin-top:38px}
.why{padding:26px 24px;border-radius:24px;background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.13)}
.ico{display:grid;place-items:center;width:50px;height:50px;border-radius:15px;background:rgba(184,242,61,.14);color:var(--lime)}
.why h3{margin:18px 0 8px;font-size:1.2rem;letter-spacing:-.02em}
.why p{margin:0;color:#b9bfdc}
.cities{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:34px;color:#b9bfdc}
.cities strong{margin-right:4px;color:#fff}
.cities span{padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);font-weight:600;font-size:14px;color:#e1e6ff}

.biz-grid{display:grid;gap:34px;align-items:start}
.ticks{display:grid;gap:14px;margin:26px 0 0;padding:0;list-style:none}
.ticks li{display:flex;gap:12px;color:#2b3252}
.ticks svg{flex:none;margin-top:3px;color:var(--blue)}
.mailalt{margin:22px 0 0;color:#515a7d}
.mailalt a{color:var(--blue);font-weight:700}
.card{background:#fff;border:1px solid var(--line);border-radius:26px;padding:26px;box-shadow:0 34px 60px -38px rgba(16,20,38,.4)}
.card h3{margin:0;font-size:1.25rem;letter-spacing:-.02em}
.form-grid{display:grid;gap:14px;margin-top:18px}
.two{display:grid;gap:14px}
.l{display:grid;gap:6px;font-weight:700;font-size:14px;color:#2b3252}
.l span{display:block}
.l small{font-weight:500;color:#6b7394}
.in{width:100%;min-width:0;padding:13px 14px;border-radius:12px;border:1.5px solid #d6daec;background:#fff;color:var(--navy);font:inherit;font-size:16px;font-weight:400}
.in:focus{outline:none;border-color:var(--blue);box-shadow:0 0 0 4px rgba(49,85,255,.16)}
textarea.in{min-height:104px;resize:vertical}
.card .msg{color:#2b3252}
.card .msg.err{color:#c01f45}

.faq{padding-top:0}
.faq-list{display:grid;gap:12px;max-width:820px;margin-top:30px}
.faq-list details{background:#fff;border:1px solid var(--line);border-radius:18px;padding:0 20px}
.faq-list summary{position:relative;cursor:pointer;list-style:none;padding:18px 30px 18px 0;font-weight:700}
.faq-list summary::-webkit-details-marker{display:none}
.faq-list summary::after{content:"";position:absolute;right:3px;top:50%;width:9px;height:9px;border-right:2.5px solid var(--blue);border-bottom:2.5px solid var(--blue);transform:translateY(-70%) rotate(45deg);transition:transform .2s}
.faq-list details[open] summary::after{transform:translateY(-30%) rotate(-135deg)}
.faq-list p{margin:0 0 18px;color:#515a7d}
.faq-list p a{color:var(--blue);font-weight:600}

.final{background:linear-gradient(135deg,#2139c9,#3155ff 48%,#5a7cff);color:#fff;text-align:center}
.final .sub{margin-inline:auto;color:#e2e8ff}
.final .signup{margin-inline:auto;text-align:left}
.final .fine,.final .msg{color:#e2e8ff}
.final .msg.err{color:#ffd0d8}
.final .signup-label{display:none}
.final .fine a{color:#fff}

.foot{background:var(--navy2);color:#aab1d3;padding:44px 0 34px;font-size:14px}
.foot a{color:#d3dbff;text-decoration:none}
.foot a:hover{text-decoration:underline}
.foot .brand{color:#fff}
.foot .brand:hover{text-decoration:none}
.foot-grid{display:flex;flex-wrap:wrap;gap:22px 48px;justify-content:space-between;align-items:flex-start}
.foot-tag{margin:10px 0 0;max-width:22em}
.foot-links{display:flex;flex-wrap:wrap;gap:8px 22px}
.access{margin-top:28px}
.access summary{display:inline-flex;align-items:center;min-height:44px;cursor:pointer;color:#8f97bd;font-size:13px;list-style:none}
.access summary::-webkit-details-marker{display:none}
.access form{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.access input{width:200px;max-width:100%;padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:#fff;font:inherit;text-align:center;letter-spacing:.08em}
.access .err{margin:10px 0 0;color:#ff9aa8;font-size:13px}
.copy{margin:26px 0 0;font-size:13px;color:#7f87ac}

@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes sway{0%,100%{transform:rotate(-1.4deg) translateX(0)}50%{transform:rotate(1.8deg) translateX(.35em)}}
@keyframes bob{0%,100%{transform:translateY(0) rotate(-2.2deg)}50%{transform:translateY(-.55em) rotate(-2.2deg)}}
@keyframes beat{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
@keyframes ping{0%{box-shadow:0 0 0 0 rgba(184,242,61,.55)}80%,100%{box-shadow:0 0 0 10px rgba(184,242,61,0)}}
.rise{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}
.d1{animation-delay:.07s}.d2{animation-delay:.14s}.d3{animation-delay:.21s}

@media (max-width:520px){.hide-sm{display:none}.field{flex-direction:column}.field .btn{width:100%}.card{padding:20px}}
@media (min-width:560px){.two{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:820px){.steps-grid,.why-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.sec{padding:96px 0}}
@media (min-width:920px){.hero-grid{grid-template-columns:minmax(0,1.12fr) minmax(0,.88fr);gap:56px;padding:44px 0 96px}.biz-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:60px}.card{padding:32px}}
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
    if (!box || !tpl) { setMessage(form, "Gelukt!", false); return; }
    box.innerHTML = "";
    box.appendChild(tpl.content.cloneNode(true));
    reveal(box);
    var ok = box.querySelector(".ok");
    if (ok) { ok.focus(); }
  }

  function reveal(scope) {
    var copy = scope.querySelectorAll("[data-copy]"), share = scope.querySelectorAll("[data-share]"), i;
    for (i = 0; i < copy.length; i++) { if (navigator.clipboard && navigator.clipboard.writeText) { copy[i].hidden = false; } }
    for (i = 0; i < share.length; i++) { if (navigator.share) { share[i].hidden = false; } }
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
    var data = {}, fd = new FormData(form), pair;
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
    reveal(document);
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest("[data-copy],[data-share]") : null;
      if (!t) { return; }
      var url = t.getAttribute("data-copy") || t.getAttribute("data-share") || "";
      if (t.hasAttribute("data-share") && navigator.share) {
        navigator.share({ title: "VIBIN", text: "Kijk eens naar VIBIN: samen met je vrienden swipen om te kiezen wat jullie gaan doen.", url: url }).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () {
          var old = t.textContent; t.textContent = "Gekopieerd!";
          setTimeout(function () { t.textContent = old; }, 2000);
        }).catch(function () {});
      }
    });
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

/** Re-exported so callers do not need to know where the threshold lives. */
export { SOCIAL_PROOF_MIN };
