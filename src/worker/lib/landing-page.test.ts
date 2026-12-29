import { describe, expect, it } from "vitest";
import { DEFAULT_NOTICE, LANDING_JS, LANDING_JS_PATH, parseFlash, renderLanding, esc, type LandingOptions } from "./landing-page";

const base: LandingOptions = {
  origin: "https://vibin.be",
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

describe("the landing page", () => {
  it("has what a visitor from an advertisement needs", () => {
    const html = page();
    expect(html).toContain("<title>VIBIN — Vind je vibe. Maak een plan.");
    expect(html).toContain("Binnenkort beschikbaar");
    expect(html).toContain('<h1 id="titel"');
    expect(html).toContain('action="/api/waitlist"');
    expect(html).toContain('name="email"');
    expect(html).toContain("Zet me op de lijst");
    expect(html).toContain('id="bedrijven"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('action="/api/access"'); // the team's access code is still there, out of the way
    expect(html).toContain('name="code"');
    expect(html).toContain('lang="nl"');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('rel="canonical" href="https://vibin.be/"');
    expect(html).toContain('property="og:image" content="https://vibin.be/og.png"');
  });
  it("has proper landmarks: one header before, one main around every section, one footer after", () => {
    const html = page();
    const at = (re: RegExp) => html.search(re);
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html.match(/<header\b/g)).toHaveLength(1);
    expect(html.match(/<footer\b/g)).toHaveLength(1);
    expect(at(/<header\b/)).toBeLessThan(at(/<main\b/));
    expect(at(/<\/main>/)).toBeLessThan(at(/<footer\b/));
    const sections = [...html.matchAll(/<section\b/g)].map((m) => m.index!);
    expect(sections.length).toBeGreaterThanOrEqual(6);
    expect(sections.every((i) => i > at(/<main\b/) && i < at(/<\/main>/))).toBe(true);
    expect(html).toContain('<a class="skip" href="#main">');
  });
  it("tells link previews how big the share picture is", () => {
    const html = page();
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
  });
  it("may be indexed on the home page only", () => {
    expect(page({ indexable: true })).toContain("index,follow");
    expect(page({ indexable: false })).toContain('content="noindex,nofollow"');
  });
  it("runs no inline script, no inline event handler and no javascript: link (the page policy would block them, and they would be a hole)", () => {
    const html = page({ flash: { type: "fout", kind: "gebruiker", field: "email" }, count: 500, notice: "Even geduld", gate: "fout" });
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    expect(scripts).toEqual([`<script src="${LANDING_JS_PATH}" defer>`]);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
  });
  it("loads nothing from other sites (only a link to WhatsApp for sharing)", () => {
    const html = page();
    const external = [...html.matchAll(/(?:src|href|action)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]!).filter((u) => !u.startsWith("https://vibin.be"));
    expect(external.every((u) => u.startsWith("https://wa.me/"))).toBe(true);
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
    expect((html.match(/<script\b/gi) ?? []).length).toBe(1);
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
  it("shows a thank-you instead of the form after a successful plain form post", () => {
    const user = page({ flash: { type: "ok", kind: "gebruiker" } });
    expect(user).toContain("Top, je staat op de lijst!");
    expect(user).toContain("https://wa.me/?text=");
    expect(user).not.toContain('id="email-hero"');
    const biz = page({ flash: { type: "ok", kind: "bedrijf" } });
    expect(biz).toContain("Bedankt voor je bericht!");
    expect(biz).toContain('id="email-hero"'); // the person form is untouched
    expect(biz).not.toContain('id="biz-company"');
  });
  it("explains a failed plain form post next to the right form", () => {
    expect(page({ flash: { type: "fout", kind: "gebruiker", field: "email" } })).toContain("Dat e-mailadres lijkt niet te kloppen");
    expect(page({ flash: { type: "fout", kind: "bedrijf", field: "company" } })).toContain("Vul de naam van je bedrijf");
    expect(page({ flash: { type: "wacht", kind: "gebruiker" } })).toContain("te veel pogingen");
    expect(page({ flash: { type: "storing", kind: "bedrijf" } })).toContain("Er ging iets mis aan onze kant");
  });
  it("shows how many people are on the list only when it is a decent number", () => {
    expect(page({ count: null })).not.toContain("staan op de lijst</b>");
    expect(page({ count: 24 })).not.toContain("mensen staan op de lijst");
    expect(page({ count: 25 })).toContain("Al 25 mensen staan op de lijst");
  });
  it("shows the owner's own notice, but not the default one", () => {
    expect(page({ notice: "We zijn terug op 1 maart." })).toContain('role="note">We zijn terug op 1 maart.');
    expect(page({ notice: "" })).not.toContain('role="note"');
    expect(DEFAULT_NOTICE.length).toBeGreaterThan(5);
  });
  it("opens the access code form with a message after a wrong code, and never prints object keys", () => {
    expect(page({ gate: "fout" })).toContain("Die code klopt niet.");
    expect(page({ gate: "fout" })).toMatch(/<details class="access" open>/);
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(page({ gate: key })).not.toContain("function");
  });
  it("makes the page's own styling and script small enough to load fast on a phone", () => {
    const html = page({ count: 100 });
    expect(Buffer.byteLength(html)).toBeLessThan(60_000);
    expect(Buffer.byteLength(LANDING_JS)).toBeLessThan(12_000);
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
  it("only sends the form to our own sign-up route", () => {
    const urls = [...LANDING_JS.matchAll(/fetch\(\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(urls).toEqual(["/api/waitlist"]);
  });
});

describe("esc", () => {
  it("escapes the five characters that matter", () => {
    expect(esc(`<a href="x" title='y'>&`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;");
  });
});
