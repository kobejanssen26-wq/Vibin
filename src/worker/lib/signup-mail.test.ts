import { describe, expect, it } from "vitest";
import { signOptOut } from "./outreach-core";
import { EARLY_ACCESS_LINE, isMailableAddress, optoutToken, readOptoutToken, renderWelcomeMail, WELCOME_SUBJECT } from "./signup-mail";

const SECRET = "unit-test-secret-key";
const mail = (over: Partial<Parameters<typeof renderWelcomeMail>[0]> = {}) =>
  renderWelcomeMail({ email: "anna@mail.be", optoutUrl: "https://vibin.be/optout/s/abc.def", siteUrl: "https://vibin.be/", ...over });

describe("the welcome mail", () => {
  it("says it is a thank-you for signing up, with the early-bird bonus and who it is from", () => {
    const m = mail();
    expect(m.subject).toBe(WELCOME_SUBJECT);
    expect(m.text).toContain("You're on the list!");
    expect(m.text).toContain(`Early bird bonus: ${EARLY_ACCESS_LINE}`);
    expect(m.text).toContain("The VIBIN team");
    expect(m.html).toContain("You're on the list!");
    expect(m.html).toContain("<b>Early bird bonus:</b>");
    expect(m.html).toContain('<html lang="en">');
  });

  it("carries the remove-me link in both versions, and says why the person gets the mail", () => {
    const m = mail();
    expect(m.text).toContain("Remove it here: https://vibin.be/optout/s/abc.def");
    expect(m.html).toContain('href="https://vibin.be/optout/s/abc.def"');
    expect(m.text).toContain("anna@mail.be was entered on vibin.be");
    expect(m.html).toContain("anna@mail.be was entered on");
  });

  it("puts the logo on the site's own address (the slash at the end of the site address does not double)", () => {
    expect(mail().html).toContain('src="https://vibin.be/icons/icon-192.png"');
  });

  it("never lets an address or a link break out of the HTML", () => {
    const m = mail({ email: `"><script>alert(1)</script>@x.be`, optoutUrl: `https://vibin.be/optout/s/a"onmouseover="x` });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain('"onmouseover=');
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&quot;onmouseover=&quot;");
  });

  it("is a test copy only when asked, and says so in the subject", () => {
    expect(mail({ testNote: true }).subject).toBe(`[TEST] ${WELCOME_SUBJECT}`);
    expect(mail().subject).not.toContain("TEST");
  });

  it("keeps to the house style: short, no dashes as punctuation, no emoji, nothing that runs", () => {
    const m = mail();
    for (const part of [m.subject, m.text, m.html.replace(/<style[\s\S]*?<\/style>/g, "")]) {
      expect(part).not.toMatch(/[\u2013\u2014]/); // en and em dash
      expect(part).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    }
    expect(m.html).not.toMatch(/<script|javascript:|<form|<iframe/i);
    expect(m.text.split(/\s+/).length).toBeLessThan(90);
    expect(m.html.length).toBeLessThan(8000); // far below the size where mail programs cut a message off
  });
});

describe("the remove-me link", () => {
  it("round-trips the sign-up id", async () => {
    const token = await optoutToken(SECRET, "abcDEF123_-xyz");
    expect(await readOptoutToken(SECRET, token)).toBe("abcDEF123_-xyz");
  });
  it("refuses another key, a changed id, a changed signature and rubbish", async () => {
    const token = await optoutToken(SECRET, "abcDEF123_-xyz");
    expect(await readOptoutToken("another-secret", token)).toBeNull();
    expect(await readOptoutToken(SECRET, token.replace("abcDEF123_-xyz", "abcDEF123_-xy0"))).toBeNull();
    expect(await readOptoutToken(SECRET, token.slice(0, -1) + (token.endsWith("0") ? "1" : "0"))).toBeNull();
    for (const junk of ["", ".", "x", "a.b", "..", "su-.zzz"]) expect(await readOptoutToken(SECRET, junk)).toBeNull();
  });
  it("is not interchangeable with an outreach opt-out link (different kind of message)", async () => {
    expect(await readOptoutToken(SECRET, await signOptOut(SECRET, "someOutreachMessageId"))).toBeNull();
  });
});

describe("addresses nobody can read", () => {
  it("skips reserved test domains, mails everything else", () => {
    for (const bad of ["a@example.com", "a@mail.example.org", "a@example.net", "a@foo.test", "a@x.invalid", "a@box.localhost", "a@example", "nope", "@x.be"]) {
      expect(isMailableAddress(bad), bad).toBe(false);
    }
    for (const good of ["anna@gmail.com", "a@mail.be", "a.b+c@sub.domain.co.uk", "x@testing.com", "x@exampled.com"]) {
      expect(isMailableAddress(good), good).toBe(true);
    }
  });
});
