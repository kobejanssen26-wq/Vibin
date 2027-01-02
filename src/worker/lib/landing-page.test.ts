import { describe, expect, it } from "vitest";
import { DEFAULT_NOTICE, LANDING_JS, LANDING_JS_PATH, parseFlash, renderLanding, esc, type LandingOptions } from "./landing-page";

const base: LandingOptions = {
  origin: "https://vibin.be",
  lang: "en" as const,
  notice: "",
  gate: null,
  flash: null,
  attribution: { source: "", medium: "", campaign: "", content: "" },
  referrer: "",
  count: null,
  indexable: true,
  year: 2026,
  jsPath: LANDING_JS_PATH,
};
const page = (o: Partial<LandingOptions> = {}) => renderLanding({ ...base, ...o });
/** What a visitor can read: the page without its styles, script, templates and tags. */
const visibleText = (html: string): string =>
  html
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const styleOf = (html: string): string => html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";

describe("the landing page", () => {
  it("is small: where things stand, a field to stay informed, a form for companies", () => {
    const html = page();
    expect(html).toContain("<title>VIBIN | Stay updated</title>");
    expect(html).toContain('<h1 id="titel">VIBIN is still in the making.</h1>');
    expect(html).toContain("turning an idea into a concept");
    expect(html).toContain('action="/api/waitlist"');
    expect(html).toContain('name="email"');
    expect(html).toContain(">Keep me posted</button>");
    expect(html).toContain('<details id="bedrijven"'); // the company form is folded away under one line
    expect(html).toContain('data-signup="business"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('action="/api/access"'); // the team's access code is still there, out of the way
    expect(html).toContain('name="code"');
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('<body data-page="landing">');
    expect(html).toContain('rel="canonical" href="https://vibin.be/"');
    expect(html).toContain('property="og:image" content="https://vibin.be/og.png"');
  });
  it("has no link to the admin area: the team types vibin.be/admin", () => {
    expect(page()).not.toContain('href="/admin');
  });
  it("shows the contact address contact@vibin.be (not hello@)", () => {
    const html = page();
    expect(html).toContain('href="mailto:contact@vibin.be"');
    expect(html).toContain("mailto:contact@vibin.be?subject=Question%20from%20a%20business");
    expect(html).not.toContain("hello@vibin.be");
  });
  it("keeps what it says about VIBIN to the one sentence Google requires: little text, one product-free headline, no feature sections", () => {
    const text = visibleText(page());
    expect(text.split(" ").length).toBeLessThan(230);
    expect((page().match(/<section\b/g) ?? []).length).toBe(2);
    expect(page()).not.toMatch(/<h3\b/);
    for (const word of ["swipe", "match", "activities that", "book", "steps", "free", "catalogue", "belgium", "antwerp", "brussels", "ghent"]) {
      expect(text.toLowerCase(), word).not.toContain(word.toLowerCase());
    }
  });
  it("may be indexed on the home page only", () => {
    expect(page({ indexable: true })).toContain("index,follow");
    expect(page({ indexable: false })).toContain('content="noindex,nofollow"');
  });
  it("has proper landmarks: one main around both sections, one footer after it", () => {
    const html = page();
    const at = (re: RegExp) => html.search(re);
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html.match(/<footer\b/g)).toHaveLength(1);
    expect(at(/<\/main>/)).toBeLessThan(at(/<footer\b/));
    const sections = [...html.matchAll(/<section\b/g)].map((m) => m.index!);
    expect(sections.every((i) => i > at(/<main\b/) && i < at(/<\/main>/))).toBe(true);
    expect(html).toContain('<a class="skip" href="#main">Skip to content</a>');
  });
  it("runs no inline script, no inline event handler and no javascript: link (the page policy would block them, and they would be a hole)", () => {
    const html = page({ flash: { type: "fout", kind: "gebruiker", field: "email" }, count: 500, notice: "Even geduld", gate: "fout" });
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    // the one script is a file of ours; the other block is DATA (the texts the script uses), which the browser never runs
    expect(scripts).toEqual(['<script type="application/json" id="i18n">', `<script src="${LANDING_JS_PATH}" defer>`]);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
  });
  it("loads nothing from other sites", () => {
    const html = page();
    const external = [...html.matchAll(/(?:src|href|action)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]!).filter((u) => !u.startsWith("https://vibin.be"));
    // the only address outside vibin.be is the WhatsApp link of the share button (a link people click, nothing the page loads)
    expect([...new Set(external.map((u) => u.split("?")[0]))]).toEqual(["https://wa.me/"]);
    expect([...html.matchAll(/(?:src)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("https://vibin.be"))).toEqual([]);
    expect(html).not.toMatch(/<link[^>]+stylesheet/i);
    expect(html).not.toMatch(/@import|url\(\s*["']?https?:/i);
  });
  it("escapes everything a visitor or the owner typed", () => {
    const evil = '"><script>alert(1)</script>';
    const html = page({
      notice: evil,
      referrer: evil,
      attribution: { source: evil, medium: evil, campaign: evil, content: evil },
      gate: evil,
      origin: "https://vibin.be",
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect((html.match(/<script\b/gi) ?? []).length).toBe(2); // the data block and our script file: nothing a visitor typed became a script
  });
  it("carries the advertisement along in hidden fields, so sign-ups work without JavaScript too", () => {
    const html = page({ attribution: { source: "instagram", medium: "advertentie", campaign: "lancering", content: "" }, referrer: "l.instagram.com" });
    expect(html).toContain('name="utm_source" value="instagram"');
    expect(html).toContain('name="utm_campaign" value="lancering"');
    expect(html).toContain('name="ref" value="l.instagram.com"');
    expect(html).not.toContain('name="utm_content"');
    expect(html).toContain('name="nickname"'); // the field only a robot fills in
    expect(html).toContain('name="kind" value="user"');
    expect(html).toContain('name="kind" value="business"');
  });
  it("shows a plain thank-you instead of the form after a successful plain form post", () => {
    const user = page({ flash: { type: "ok", kind: "gebruiker" } });
    expect(user).toContain(`<p class="ok-title">You're on the list!</p><p>We'll let you know when there's something to see.</p>`);
    expect(user).not.toContain('id="email"');
    const biz = page({ flash: { type: "ok", kind: "bedrijf" } });
    expect(biz).toContain("We've received your message");
    expect(biz).toContain('id="email"'); // the person form is untouched
    expect(biz).not.toContain('id="biz-company"');
    expect(biz).toMatch(/<details id="bedrijven" open>/); // the folded company part opens by itself
    expect(page()).not.toMatch(/<details id="bedrijven" open>/);
  });
  it("explains a failed plain form post next to the right form", () => {
    expect(page({ flash: { type: "fout", kind: "gebruiker", field: "email" } })).toContain("That email address doesn&#39;t look right"); // (escaped like all text that is put on the page)
    expect(page({ flash: { type: "fout", kind: "bedrijf", field: "company" } })).toContain("Please enter the name of your company");
    expect(page({ flash: { type: "fout", kind: "bedrijf", field: "company" } })).toMatch(/<details id="bedrijven" open>/);
    expect(page({ flash: { type: "wacht", kind: "gebruiker" } })).toContain("Too many attempts");
    expect(page({ flash: { type: "storing", kind: "bedrijf" } })).toContain("Something went wrong on our side");
  });
  it("shows how many people are on the list only when it is a decent number", () => {
    expect(page({ count: null })).not.toContain("already on the list");
    expect(page({ count: 24 })).not.toContain("already on the list");
    expect(page({ count: 25 })).toContain("25 people are already on the list.");
  });
  it("shows the owner's own notice, but not the default one", () => {
    expect(page({ notice: "We zijn terug op 1 maart." })).toContain('role="note">We zijn terug op 1 maart.');
    expect(page({ notice: "" })).not.toContain('role="note"');
    expect(DEFAULT_NOTICE.length).toBeGreaterThan(5);
  });
  it("opens the access code form with a message after a wrong code, and never prints object keys", () => {
    expect(page({ gate: "fout" })).toContain("That code isn't right.");
    expect(page({ gate: "fout" })).toMatch(/<details class="access" open>/);
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(page({ gate: key })).not.toContain("native code");
      expect(page({ gate: key })).not.toContain("function Object");
      expect(page({ gate: key })).not.toContain("undefined");
    }
  });
  it("is small enough to load at once on any phone", () => {
    expect(Buffer.byteLength(page({ count: 100 }))).toBeLessThan(30_000);
    expect(Buffer.byteLength(LANDING_JS)).toBeLessThan(16_000);
  });
});

/**
 * What makes a website look or sound AI-made (researched December 2026, see docs/landing-page.md): purple-to-blue gradients and glow, three equal
 * rounded cards with icons, a made-up product picture, a headline that fits any product, buzzwords, padded lists of three, em-dash asides,
 * emoji, generic buttons, sections that explain a product. The page has the dark VIBIN colours and some life (the owner wants that), but none of these.
 */
describe("it does not look or read as AI-made", () => {
  const html = page({ count: 100, notice: "Een bericht" });
  const css = styleOf(html);
  const text = visibleText(html);

  it("is flat: no gradient, glow, shadow or blur", () => {
    for (const bad of ["gradient", "box-shadow", "text-shadow", "filter", "backdrop", "mask"]) {
      expect(css, bad).not.toContain(bad);
    }
  });
  it("has life, but switches it all off for people who asked for less motion", () => {
    expect(css).toContain("@keyframes");
    expect(css).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important\}\}/);
  });
  it("has no cards with icons, no picture of a made-up product, no stock photo", () => {
    expect(html).not.toMatch(/<h3\b/);
    expect(html).not.toMatch(/<img\b/);
    expect(html.match(/<svg\b/g) ?? []).toHaveLength(3); // the logo and the two big faint V's of the background: nothing else
    expect(html.match(/<ul\b/g) ?? []).toHaveLength(0);
    expect(html.match(/<ol\b/g) ?? []).toHaveLength(0); // no progress line, no steps
  });
  it("uses the brand colours only", () => {
    const colours = new Set([...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]!.toLowerCase()));
    const allowed = new Set(["#101426", "#f7f8fc", "#aab1d3", "#b8f23d", "#3155ff", "#7d96ff", "#ff9aa8", "#8f97bd", "#fff"]);
    expect([...colours].filter((c) => !allowed.has(c))).toEqual([]);
  });
  it("has no emoji and no dash asides in the text", () => {
    expect(text).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2190}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u); // emoji, arrows and dingbats (the © of the footer is fine)
    expect(text).not.toContain("—");
    expect(text).not.toContain("–");
    expect(html.match(/<title>[^<]*<\/title>/)![0]).not.toMatch(/[—–]/);
  });
  it("uses none of the stock words and phrases", () => {
    for (const phrase of [
      "finally", "seamless", "revolutionary", "discover", "powerful", "innovative", "next level", "game-changer", "gamechanger", "from day one", "unlock", "elevate", "unique", "solution", "platform", "get started",
      "ready to", "your next", "in the world of", "it's all about", "dive in", "hassle-free", "no hassle", "free", "safe and", "fast and", "simple and", "cutting-edge", "reimagine",
    ]) {
      expect(text.toLowerCase(), phrase).not.toContain(phrase);
    }
  });
  it("has buttons that say what they do, not 'Get started' or 'Verstuur'", () => {
    const buttons = [...html.matchAll(/<button class="btn" type="submit">([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(buttons).toEqual(["Keep me posted", "Get in touch", "Open", "Send"]); // (the last one is in the template shown after signing up)
  });
  it("says where things stand, and in one sentence what the app is for (Google requires that for its sign-in)", () => {
    expect(text).toContain("We're turning an idea into a concept.");
    expect(text).toContain("helps a group of friends choose something to do together");
    expect(text).not.toMatch(/idea\s+concept\s+we're here|first version/i); // the progress line is gone
  });
  it("shows the logo exactly as the brand files do: the light dot at the bottom of the V, in the page and in the big faint V's", () => {
    const logos = [...html.matchAll(/<svg class="(?:mark|bgv [^"]+)"[\s\S]*?<\/svg>/g)].map((m) => m[0]);
    expect(logos).toHaveLength(3);
    for (const svg of logos) {
      expect(svg, svg.slice(0, 40)).toContain('<circle');
      expect(svg).toContain('cx="24" cy="40" r="4.2" fill="#f7f8fc"');
      expect(svg).toMatch(/x1="10" y1="8" x2="24" y2="40"|d="M10 8L24 40"/);
      expect(svg).toMatch(/x1="38" y1="8" x2="24" y2="40"|d="M38 8L24 40"/);
    }
  });
  it("lets the logo draw itself and the dot drop into the V once, then keep still (no endless bobbing)", () => {
    expect(css).toMatch(/\.mark \.dot\{animation:drop [^}]*both\}/);
    expect(css).not.toMatch(/\.mark[^{]*\{[^}]*infinite/);
    expect(css).not.toMatch(/@keyframes (float|sway|hop|bob)/);
    expect(css.match(/infinite/g) ?? []).toHaveLength(2); // only the two big V's drift
  });
});

describe("the flash message in the address bar", () => {
  const get = (q: Record<string, string>) => (k: string) => q[k];
  it("is read against a whitelist", () => {
    expect(parseFlash(get({}))).toBeNull();
    expect(parseFlash(get({ aangemeld: "<script>" }))).toBeNull();
    expect(parseFlash(get({ aangemeld: "ok" }))).toEqual({ type: "ok", kind: "gebruiker", field: undefined });
    expect(parseFlash(get({ aangemeld: "fout", soort: "bedrijf", veld: "company" }))).toEqual({ type: "fout", kind: "bedrijf", field: "company" });
    expect(parseFlash(get({ aangemeld: "fout", soort: "x", veld: "<b>" }))).toEqual({ type: "fout", kind: "gebruiker", field: undefined });
  });
});

describe("the script", () => {
  it("is valid JavaScript with a fingerprinted address that changes with the content", () => {
    expect(() => new Function(LANDING_JS)).not.toThrow();
    expect(LANDING_JS_PATH).toMatch(/^\/landing-[0-9a-f]{8}\.js$/);
    expect(LANDING_JS).not.toMatch(/\beval\s*\(|document\.write|new Function/);
  });
  it("only sends the forms to our own sign-up routes, and does nothing else (the share button and its copy-link are the only extras; no tracking); confetti only for people who did not ask for less motion", () => {
    const urls = [...LANDING_JS.matchAll(/fetch\(\s*"([^"]+)"/g)].map((m) => m[1]);
    expect([...urls].sort()).toEqual(["/api/waitlist", "/api/waitlist/answers"]);
    expect(LANDING_JS).toContain("prefers-reduced-motion: reduce");
    // sharing and "copy link" are deliberate (the share button); tracking and storage are not. The one outside address is
    // Cloudflare's robot check, fetched only when the page carries one (data-captcha, i.e. when its keys are set)
    const check = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    expect(LANDING_JS.split(check)).toHaveLength(2);
    expect(LANDING_JS.replace(check, "")).not.toMatch(/XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie|https?:\/\//);
  });
});

describe("esc", () => {
  it("escapes the five characters that matter", () => {
    expect(esc(`<a href="x" title='y'>&`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;");
  });
});

describe("the languages of the page", () => {
  const ask = (over: Partial<LandingOptions> = {}) => renderLanding({ ...base, ...over });
  it("is English unless a visitor chose another language", () => {
    const html = ask();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<h1 id="titel">VIBIN is still in the making.</h1>');
    expect(html).toContain('<link rel="canonical" href="https://vibin.be/">');
  });
  it("shows the same page in Dutch, French and German", () => {
    const nl = ask({ lang: "nl" });
    expect(nl).toContain('<html lang="nl">');
    expect(nl).toContain("VIBIN is nog in de maak.");
    expect(nl).toContain("Hou me op de hoogte");
    expect(nl).toContain('<link rel="canonical" href="https://vibin.be/?lang=nl">');
    expect(nl).toContain('content="nl_BE"');
    expect(nl).not.toContain("VIBIN is still in the making.");
    expect(ask({ lang: "fr" })).toContain("VIBIN est encore en préparation.");
    expect(ask({ lang: "de" })).toContain("VIBIN ist noch in Arbeit.");
  });
  it("has a row of links to switch language, with the current one marked, that keeps the advertisement", () => {
    const html = ask({ lang: "fr", attribution: { source: "instagram", medium: "", campaign: "lancering", content: "" } });
    const nav = /<nav class="langs"[\s\S]*?<\/nav>/.exec(html)![0];
    for (const l of ["English", "Nederlands", "Français", "Deutsch"]) expect(nav).toContain(l);
    expect(nav).toMatch(/hreflang="fr" aria-current="true"/);
    expect(nav).toContain("/?utm_source=instagram&amp;utm_campaign=lancering");
    expect(nav).toContain("lang=nl&amp;utm_source=instagram");
  });
  it("tells search engines about every language", () => {
    const html = ask();
    for (const l of ["en", "nl", "fr", "de", "x-default"]) expect(html).toContain(`hreflang="${l}"`);
  });
  it("carries the language in every form, so the answer, the sign-up and the mail follow it", () => {
    const html = ask({ lang: "nl" });
    expect((html.match(/<input type="hidden" name="lang" value="nl">/g) ?? []).length).toBeGreaterThanOrEqual(4); // person, company, access code, questions template
  });
  it("hands the script its texts in the page's language, as data", () => {
    const data = /<script type="application\/json" id="i18n">([^<]+)<\/script>/.exec(ask({ lang: "nl" }))![1]!;
    expect(JSON.parse(data).badEmail).toContain("e-mailadres");
    expect(JSON.parse(data).didYouMean).toContain("{email}");
  });
});

describe("after signing up: share with friends and two optional questions", () => {
  const ok = (over: Partial<LandingOptions> = {}) => renderLanding({ ...base, flash: { type: "ok", kind: "gebruiker", token: "an-token.0123456789abcdef0123456789abcdef" }, ...over });
  it("shows the thank-you, a button to share the page and the questions (with the token in a hidden field)", () => {
    const html = ok();
    expect(html).toContain('<p class="ok-title">You\'re on the list!</p>');
    expect(html).toContain("Doing this with your group?");
    expect(html).toContain("data-share");
    expect(html).toContain("https://wa.me/?text=");
    expect(html).toContain('<input type="hidden" name="token" value="an-token.0123456789abcdef0123456789abcdef">');
    expect(html).toContain('action="/api/waitlist/answers"');
  });
  it("shares a link marked as coming from a friend, in the page's language", () => {
    expect(ok()).toContain('data-url="https://vibin.be/?utm_source=share&amp;utm_medium=friend"');
    expect(ok({ lang: "nl" })).toContain("utm_source=share&amp;utm_medium=friend&amp;lang=nl");
  });
  it("asks the questions in the page's language, with the nine things to tick", () => {
    const html = ok({ lang: "nl" });
    expect(html).toContain("Wat zou je graag met je vrienden doen?");
    expect((html.match(/name="interests"/g) ?? []).length).toBeGreaterThanOrEqual(9);
  });
  it("does not ask again once the questions were answered, and says thanks", () => {
    const html = ok({ flash: { type: "ok", kind: "gebruiker", answered: true } });
    expect(html).toContain("Thanks, that helps!");
    expect(html.replace(/<template[\s\S]*?<\/template>/g, "")).not.toContain('<form class="ask"'); // (the template the script copies from is always there)
    expect(html).toContain("data-share"); // the share button stays
  });
  it("leaves out the questions for a company, which gets only its own thank-you", () => {
    const html = renderLanding({ ...base, flash: { type: "ok", kind: "bedrijf" } });
    expect(html).toContain("We've received your message");
  });
  it("never puts a strange token in the page", () => {
    expect(parseFlash((k) => ({ aangemeld: "ok", soort: "gebruiker", t: '"><script>x</script>' })[k])?.token).toBeUndefined();
    expect(parseFlash((k) => ({ aangemeld: "ok", soort: "gebruiker", t: "an-token.0123456789abcdef0123456789abcdef" })[k])?.token).toBe("an-token.0123456789abcdef0123456789abcdef");
  });
});

describe("the robot check on the page", () => {
  it("is absent while switched off", () => {
    expect(page()).not.toContain("data-captcha");
    expect(page()).not.toContain("<noscript>");
  });
  it("sits in both forms when switched on, says why without JavaScript, and loads nothing from the page itself", () => {
    const html = page({ captcha: '1x00000000000000000000AA"><x' });
    expect(html.match(/data-captcha="1x00000000000000000000AA&quot;&gt;&lt;x"/g)).toHaveLength(2);
    expect(html.match(/<noscript>/g)).toHaveLength(2);
    expect(html).not.toMatch(/src="https?:\/\/challenges/);
  });
  it("shows its own message after a plain form post that failed the check", () => {
    const html = page({ lang: "nl", flash: parseFlash((k) => ({ aangemeld: "robot" })[k]) });
    expect(html).toContain("Rond even de robotcontrole af");
  });
});
