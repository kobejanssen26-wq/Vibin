import { describe, expect, it } from "vitest";
import { attributionFrom, checkSignup, fieldMessage, FIELD_MESSAGES, parseInterests, cleanTag, isProbablyBot, multiLine, normalizeEmail, normalizeWebsite, oneLine, refHost, socialProofText, SOCIAL_PROOF_MIN } from "./signups";

describe("normalizeEmail", () => {
  it("lower-cases and trims a normal address", () => {
    expect(normalizeEmail("  Jan.Peeters+vibin@Telenet.BE ")).toBe("jan.peeters+vibin@telenet.be");
    expect(normalizeEmail("a_b-c@sub.domain.co.uk")).toBe("a_b-c@sub.domain.co.uk");
  });
  it("refuses what is not an address", () => {
    for (const bad of ["", "   ", "jan", "jan@", "@x.be", "jan@x", "jan@x.", "jan@@x.be", "jan @x.be", "jan@x .be", "a@b.c", ".jan@x.be", "jan.@x.be", "ja..n@x.be", "jan@-x.be", "jan@x_y.be", "jan@x.be\nbcc:evil@x.be", "jan@x.be, piet@y.be", "<script>@x.be", "jan@münchen.de", "jan@x.123", "javascript:alert(1)"]) {
      expect(normalizeEmail(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
    expect(normalizeEmail({})).toBeNull();
  });
  it("refuses an address that is too long, in total or in the first part", () => {
    expect(normalizeEmail(`${"a".repeat(65)}@x.be`)).toBeNull();
    expect(normalizeEmail(`a@${"b".repeat(250)}.be`)).toBeNull();
  });
});

describe("oneLine / multiLine", () => {
  it("turns control and invisible characters into spaces, collapses white space and cuts the length", () => {
    expect(oneLine("  Jan \u0000\u202e Peeters\n\tBV \u200b", 50)).toBe("Jan Peeters BV");
    expect(oneLine("x".repeat(500), 20)).toHaveLength(20);
    expect(oneLine(undefined, 5)).toBe("");
    expect(oneLine(12, 5)).toBe("");
  });
  it("keeps line breaks in a message but nothing invisible, and at most one empty line in a row", () => {
    expect(multiLine("Hallo\r\n\r\n\r\n\r\nWereld\u202e\u0000!  \n", 100)).toBe("Hallo\n\nWereld!");
    expect(multiLine("a".repeat(5000), 2000)).toHaveLength(2000);
  });
});

describe("normalizeWebsite", () => {
  it("adds https and keeps a plain address", () => {
    expect(normalizeWebsite("www.jouwbedrijf.be")).toBe("https://www.jouwbedrijf.be/");
    expect(normalizeWebsite("http://escape.be/groepen")).toBe("http://escape.be/groepen");
    expect(normalizeWebsite("")).toBeNull();
  });
  it("refuses anything that is not a plain web address", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,<b>", "ftp://x.be", "mailto:a@b.be", "https://user:pass@x.be", "localhost", "http://intranet", "not a url at all", "https://"]) {
      expect(normalizeWebsite(bad), bad).toBeNull();
    }
  });
});

describe("cleanTag / refHost / attributionFrom", () => {
  it("keeps a tag small, lower case and plain", () => {
    expect(cleanTag("Zomer Actie_2026")).toBe("zomer actie_2026");
    expect(cleanTag('<img src=x onerror=alert(1)>')).toBe("img srcx onerroralert1");
    expect(cleanTag("a".repeat(500))).toHaveLength(80);
    expect(cleanTag(undefined)).toBe("");
  });
  it("reduces a referrer to a host name, and ignores our own site", () => {
    expect(refHost("https://l.instagram.com/?u=https%3A%2F%2Fvibin.be")).toBe("l.instagram.com");
    expect(refHost("https://www.google.com/search?q=vibin")).toBe("google.com");
    expect(refHost("https://vibin.be/privacy", "vibin.be")).toBe("");
    expect(refHost("https://www.vibin.be/", "vibin.be")).toBe("");
    expect(refHost("not a host")).toBe("");
    expect(refHost("javascript:alert(1)")).toBe("");
    expect(refHost("")).toBe("");
    expect(refHost("localhost")).toBe("");
  });
  it("reads the four utm values", () => {
    const q: Record<string, string> = { utm_source: "Instagram", utm_medium: "advertentie", utm_campaign: "Lancering 1", utm_content: "video-a" };
    expect(attributionFrom((k) => q[k])).toEqual({ source: "instagram", medium: "advertentie", campaign: "lancering 1", content: "video-a" });
    expect(attributionFrom(() => undefined)).toEqual({ source: "", medium: "", campaign: "", content: "" });
  });
});

describe("checkSignup", () => {
  it("accepts a person with just an e-mail address", () => {
    const r = checkSignup({ email: " Piet@Gmail.com ", utm_source: "TikTok", ref: "https://www.tiktok.com/" }, "vibin.be");
    expect(r).toEqual({ ok: true, value: { kind: "user", email: "piet@gmail.com", name: null, company: null, website: null, message: null, attribution: { source: "tiktok", medium: "", campaign: "", content: "" }, referrer: "tiktok.com", lang: "en" } });
  });
  it("treats anything but 'business' as a person, and ignores company fields for a person", () => {
    const r = checkSignup({ kind: "admin", email: "a@b.be", company: "Evil BV", message: "x" });
    expect(r.ok && r.value.kind).toBe("user");
    expect(r.ok && r.value.company).toBeNull();
    expect(r.ok && r.value.message).toBeNull();
  });
  it("says which field is wrong", () => {
    expect(checkSignup({ email: "nope" })).toEqual({ ok: false, field: "email" });
    expect(checkSignup({ kind: "business", email: "a@b.be", company: " x " })).toEqual({ ok: false, field: "company" });
    expect(checkSignup({ kind: "business", email: "a@b.be", company: "Escape BV", website: "javascript:alert(1)" })).toEqual({ ok: false, field: "website" });
    expect(checkSignup({ kind: "business", email: "bad", company: "Escape BV" })).toEqual({ ok: false, field: "email" });
  });
  it("accepts a company with all details and cleans them", () => {
    const r = checkSignup({ kind: "business", email: "Info@Escape.be", company: "  Escape\u202e BV ", name: "An  Peeters", website: "escape.be", message: "Hallo\r\n\r\n\r\nWij bieden…" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({ kind: "business", email: "info@escape.be", company: "Escape BV", name: "An Peeters", website: "https://escape.be/", message: "Hallo\n\nWij bieden…" });
    }
  });
  it("copes with garbage input without throwing", () => {
    for (const raw of [{}, { email: null }, { email: [] }, { email: { a: 1 }, kind: "business" }, { kind: ["business"], email: "a@b.be" }]) {
      expect(() => checkSignup(raw as Record<string, unknown>)).not.toThrow();
    }
  });
});

describe("the count on the page and visit counting", () => {
  it("only shows a count once it means something", () => {
    expect(socialProofText(null)).toBeNull();
    expect(socialProofText(0)).toBeNull();
    expect(socialProofText(SOCIAL_PROOF_MIN - 1)).toBeNull();
    expect(socialProofText(SOCIAL_PROOF_MIN)).toBe(`${SOCIAL_PROOF_MIN} people are already on the list`);
    expect(socialProofText(1234)).toMatch(/^1[,.\s\u00a0]?234 people are already on the list$/);
  });
  it("does not count robots, link previews and scripts as a visit", () => {
    for (const ua of ["Googlebot/2.1", "facebookexternalhit/1.1", "WhatsApp/2.23", "Mozilla/5.0 (compatible; bingbot/2.0)", "curl/8.4.0", "python-requests/2.31", "Mozilla/5.0 HeadlessChrome/120", "Slackbot-LinkExpanding 1.0", "", undefined, null]) {
      expect(isProbablyBot(ua as string | undefined), String(ua)).toBe(true);
    }
    expect(isProbablyBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isProbablyBot("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")).toBe(false);
  });
});

describe("the language of a sign-up", () => {
  it("is taken from the page (any spelling), and English when nothing sensible is given", () => {
    const lang = (raw: Record<string, unknown>) => (checkSignup({ email: "a@b.be", ...raw }) as { ok: true; value: { lang: string } }).value.lang;
    expect(lang({ lang: "nl" })).toBe("nl");
    expect(lang({ lang: "FR-be" })).toBe("fr");
    expect(lang({ lang: "de" })).toBe("de");
    for (const odd of [undefined, "", "xx", "klingon", 7, {}, "<script>"]) expect(lang({ lang: odd })).toBe("en");
  });
  it("gives the visitor the messages in their language", () => {
    expect(fieldMessage("email", "nl")).toContain("e-mailadres");
    expect(fieldMessage("company", "fr")).toContain("entreprise");
    expect(fieldMessage("website", "de")).toContain("Webadresse");
    expect(fieldMessage("email", "en")).toBe(FIELD_MESSAGES.email);
  });
  it("shows how many people are on the list in that language", () => {
    expect(socialProofText(30, "nl")).toBe("30 mensen staan al op de lijst");
    expect(socialProofText(30, "fr")).toBe("30 personnes sont déjà sur la liste");
    expect(socialProofText(30, "de")).toBe("30 Menschen stehen schon auf der Liste");
    expect(socialProofText(10, "nl")).toBeNull();
  });
});

describe("the interests people tick", () => {
  it("only lets known keys through (a stored value is whitelisted again on the way out)", () => {
    expect(parseInterests(JSON.stringify(["sport", "hack", "food", 7, null, "sport"]))).toEqual(["sport", "food", "sport"]);
    expect(parseInterests("not json")).toEqual([]);
    expect(parseInterests(null)).toEqual([]);
    expect(parseInterests('{"a":1}')).toEqual([]);
  });
});
