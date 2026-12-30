/**
 * What people are told when we moderate (EU Digital Services Act, art. 16 and 17):
 *  - whoever reports something hears that it arrived and what was decided, with how to disagree;
 *  - whoever loses a chat message or their account hears what happened, why, on which ground and how to disagree.
 *
 * The in-app texts are fixed English templates: the web app translates them (src/client/lib/server-text.ts),
 * so a change here needs the matching rule there. Accounts have no stored language, so the suspension mail is in English and Dutch.
 */
import { CONTACT } from "@shared/company";

export const REMOVED_MESSAGE = "Message removed by VIBIN";

const WHY: Record<string, string> = {
  harassment: "harassment or bullying",
  inappropriate: "inappropriate content",
  spam: "spam",
  incorrect_info: "incorrect information",
  other: "breaking our rules",
};

export const reasonPhrase = (reason: string): string => WHY[reason] ?? WHY.other!;

/** The first 80 characters of the message, so its author knows which one is meant. */
export function excerptOf(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
}

export const reportReceivedNotice = () => ({
  kind: "report_update",
  title: "We received your report",
  body: "We'll look at it and tell you what we decided.",
});

export function reportDecidedNotice(status: "resolved" | "dismissed") {
  const redress = `Disagree? Email ${CONTACT.general} within 6 months. You can also go to court.`;
  return {
    kind: "report_update",
    title: "Your report has been handled",
    body:
      status === "resolved"
        ? `We reviewed what you reported and took the steps we found necessary. ${redress}`
        : `We reviewed what you reported and found it doesn't break our rules, so we left it as it is. ${redress}`,
  };
}

export function messageRemovedNotice(reason: string, body: string) {
  return {
    kind: "content_removed",
    title: "We removed one of your chat messages",
    body: `It was reported for ${reasonPhrase(reason)}: "${excerptOf(body)}". It breaks our rules (vibin.be/terms). A person made this decision. Disagree? Email ${CONTACT.general} within 6 months, or go to court.`,
  };
}

/** The statement of reasons when a sentence after an activity is hidden from the group. */
export function reviewHiddenNotice(reason: string, sentence: string) {
  return {
    kind: "content_removed",
    title: "We hid the sentence you wrote",
    body: `Your sentence "${excerptOf(sentence)}" is no longer shown to your group, for ${reasonPhrase(reason)}. It breaks our rules (vibin.be/terms). A person made this decision. Disagree? Email ${CONTACT.general} within 6 months, or go to court.`,
  };
}

/** The statement of reasons for a suspended account, or the note that it works again. */
export function accountStatusMail(status: "suspended" | "active", reason: string, appUrl: string): { subject: string; text: string } {
  const base = appUrl.replace(/\/+$/, "");
  if (status === "active") {
    return {
      subject: "Your VIBIN account works again / Je VIBIN-account werkt weer",
      text: [
        "Hi,",
        "",
        "We reviewed your account and switched it back on. You can sign in again.",
        "",
        "----",
        "",
        "Hallo,",
        "",
        "We hebben je account opnieuw bekeken en weer aangezet. Je kan opnieuw inloggen.",
        "",
        `${base}`,
      ].join("\n"),
    };
  }
  return {
    subject: "Your VIBIN account has been suspended / Je VIBIN-account is geschorst",
    text: [
      "Hi,",
      "",
      "We suspended your VIBIN account. You cannot sign in or use VIBIN until further notice.",
      "",
      `Why: ${reason}`,
      `Ground: the rules in our terms of use, ${base}/terms?lang=en#regels`,
      "A person at VIBIN took this decision. It was not made automatically.",
      "",
      `Disagree? Write to ${CONTACT.general} within 6 months and we will look at it again. You can also go to court.`,
      `You can still ask for a copy of your data, or have your account deleted: ${CONTACT.privacy}.`,
      "",
      "----",
      "",
      "Hallo,",
      "",
      "We hebben je VIBIN-account geschorst. Je kan niet inloggen en VIBIN niet gebruiken tot nader bericht.",
      "",
      `Reden: ${reason}`,
      `Grond: de regels in onze gebruiksvoorwaarden, ${base}/terms?lang=nl#regels`,
      "Een medewerker van VIBIN nam deze beslissing. Ze is niet automatisch genomen.",
      "",
      `Niet akkoord? Schrijf binnen 6 maanden naar ${CONTACT.general}, dan bekijken we het opnieuw. Je kan ook naar de rechtbank stappen.`,
      `Je kan nog altijd een kopie van je gegevens vragen of je account laten verwijderen: ${CONTACT.privacy}.`,
    ].join("\n"),
  };
}
