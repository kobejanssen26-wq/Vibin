import { describe, expect, it } from "vitest";
import { accountMail, guestLinkMail, mailLang, resetEmailBody } from "./email";
import { composeMessage } from "./outbox-text";

const LANGS = ["en", "nl", "fr"] as const;

describe("mailLang", () => {
  it("takes what the browser sent and falls back to English", () => {
    expect(mailLang("fr")).toBe("fr");
    expect(mailLang("nl")).toBe("nl");
    expect(mailLang("en")).toBe("en");
    expect(mailLang("de")).toBe("en");
    expect(mailLang(undefined)).toBe("en");
    expect(mailLang(null)).toBe("en");
  });
});

describe("account mails", () => {
  const url = "https://vibin.be/verify-email?token=abc";
  it.each(LANGS)("%s: every kind has a subject and carries its link or address", (lang) => {
    for (const kind of ["verify", "changeEmail", "reset"] as const) {
      const m = accountMail(kind, lang, url);
      expect(m.subject.length).toBeGreaterThan(5);
      expect(m.text).toContain(url);
    }
    expect(accountMail("emailChanged", lang, "new@example.com").text).toContain("new@example.com");
    expect(accountMail("passwordChanged", lang).text).toContain("contact@vibin.be");
    for (const kind of ["verify", "changeEmail", "reset", "passwordChanged", "emailChanged"] as const) {
      const m = accountMail(kind, lang, "x");
      expect(`${m.subject} ${m.text}`).not.toMatch(/undefined|\[object/);
    }
  });

  it("the three languages really differ", () => {
    const subjects = LANGS.map((l) => accountMail("reset", l, url).subject);
    expect(new Set(subjects).size).toBe(3);
    expect(accountMail("reset", "fr", url).subject).toBe("Réinitialisez votre mot de passe VIBIN");
  });

  it("the English helper used for the owner recovery mail is unchanged", () => {
    expect(resetEmailBody(url)).toBe(accountMail("reset", "en", url).text);
    expect(resetEmailBody(url)).toContain("Someone (hopefully you) asked to reset your VIBIN password.");
  });
});

describe("guest link mail", () => {
  it("keeps Dutch as the default and adds French", () => {
    const url = "https://vibin.be/terug#code";
    expect(guestLinkMail(url).subject).toBe("Je persoonlijke VIBIN-link");
    expect(guestLinkMail(url, "en").subject).toBe("Your personal VIBIN link");
    expect(guestLinkMail(url, "fr").subject).toBe("Votre lien personnel VIBIN");
    for (const l of LANGS) expect(guestLinkMail(url, l).text).toContain(url);
  });
});

describe("notification mails", () => {
  it.each(LANGS)("%s: every kind has a title, body, path and buttons", (lang) => {
    for (const kind of ["match", "near", "deadline", "plan", "after"] as const) {
      const m = composeMessage(kind, lang, { groupName: "Vrijdag", title: "Bowling", yes: 4, total: 5, stage: "2" }, "g1");
      expect(m.title).toBeTruthy();
      expect(m.body).toBeTruthy();
      expect(m.path).toContain("/groups/g1");
      expect(`${m.title} ${m.body}`).not.toMatch(/undefined|NaN/);
      expect(m.open).toBeTruthy();
      expect(m.unsubscribe).toBeTruthy();
    }
  });

  it("writes French for French users and English for unknown languages", () => {
    const fr = composeMessage("match", "fr", { groupName: "Vrijdag", title: "Bowling" }, "g1");
    expect(fr.title).toBe("Match dans Vrijdag : Bowling");
    expect(fr.open).toBe("Ouvrir");
    expect(composeMessage("match", "de", { groupName: "G", title: "B" }, "g1").open).toBe("Open");
    expect(composeMessage("match", null, {}, "g1").body).toContain("an activity");
    expect(composeMessage("match", "fr", {}, "g1").body).toContain("une activité");
  });

  it("the deadline reminder tells the two stages apart", () => {
    expect(composeMessage("deadline", "fr", { groupName: "G", stage: "2" }, "g").title).toBe("Plus que 2 heures pour swiper pour G");
    expect(composeMessage("deadline", "fr", { groupName: "G", stage: "24" }, "g").title).toBe("Plus qu'un jour pour swiper pour G");
  });
});
