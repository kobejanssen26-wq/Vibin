import { afterAll, describe, expect, it } from "vitest";
import { setActiveLang } from "./i18n";
import { localizeServerText } from "./server-text";
import { REMOVED_MESSAGE, accountStatusMail, excerptOf, messageRemovedNotice, reportDecidedNotice, reportReceivedNotice, reviewHiddenNotice } from "../../worker/lib/moderation";

describe("moderation notices", () => {
  afterAll(() => setActiveLang("en"));

  it("every notice has a Dutch and a French translation in the app", () => {
    const notices = [
      reportReceivedNotice(),
      reportDecidedNotice("resolved"),
      reportDecidedNotice("dismissed"),
      ...["harassment", "inappropriate", "spam", "incorrect_info", "other", "something-new"].map((r) => messageRemovedNotice(r, 'He said "go away"\nand more')),
      ...["harassment", "other"].map((r) => reviewHiddenNotice(r, 'The "best" night, not')),
    ];
    const texts = [REMOVED_MESSAGE, ...notices.flatMap((n) => [n.title, n.body])];
    for (const lang of ["nl", "fr"] as const) {
      setActiveLang(lang);
      for (const text of texts) expect(localizeServerText(text), `${lang}: ${text}`).not.toBe(text);
    }
  });

  it("the Dutch removal notice keeps the reason, the message, the address and the term to disagree", () => {
    setActiveLang("nl");
    const out = localizeServerText(messageRemovedNotice("harassment", "You are the worst").body);
    expect(out).toContain("pesten of intimidatie");
    expect(out).toContain("You are the worst");
    expect(out).toContain("hello@vibin.be");
    expect(out).toContain("6 maanden");
  });

  it("shortens a long message in the notice", () => {
    expect(excerptOf("a".repeat(200))).toHaveLength(80);
    expect(excerptOf("  two\n  lines ")).toBe("two lines");
  });

  it("the suspension mail is a statement of reasons", () => {
    const m = accountStatusMail("suspended", "Spam in three groups.", "https://vibin.be/");
    for (const part of ["Spam in three groups.", "https://vibin.be/terms?lang=nl#regels", "not made automatically", "6 months", "6 maanden", "court", "rechtbank", "privacy@vibin.be"]) {
      expect(m.text).toContain(part);
    }
    expect(m.subject).toContain("suspended");
    expect(accountStatusMail("active", "", "https://vibin.be").text).toContain("sign in again");
  });
});
