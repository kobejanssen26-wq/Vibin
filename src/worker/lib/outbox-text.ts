/** The words of every message, English, Dutch and French. No advertising, one thing per message. */
import type { MessageKind } from "./outbox";

export interface MessageData {
  groupName?: string;
  /** activity title */
  title?: string;
  /** deadline reminder: "24" or "2" hours */
  stage?: string;
  /** near-match: "4" of "5" */
  yes?: number;
  total?: number;
}

export function composeMessage(kind: MessageKind, lang: string | null, d: MessageData, groupId: string) {
  const l: "en" | "nl" | "fr" = lang === "nl" || lang === "fr" ? lang : "en";
  const g = d.groupName ?? "VIBIN";
  const t = d.title ?? { en: "an activity", nl: "een activiteit", fr: "une activité" }[l];
  const path = kind === "deadline" ? `/groups/${groupId}/swipe` : kind === "plan" || kind === "after" ? `/groups/${groupId}/plan` : `/groups/${groupId}`;
  const two = d.stage === "2";
  const text: Record<MessageKind, Record<"en" | "nl" | "fr", [string, string]>> = {
    match: {
      en: [`Match in ${g}: ${t}`, `Everyone in ${g} wants to do ${t}. Pick a time together.`],
      nl: [`Match in ${g}: ${t}`, `Iedereen in ${g} wil ${t}. Kies samen wanneer.`],
      fr: [`Match dans ${g} : ${t}`, `Tout le monde dans ${g} veut faire ${t}. Choisissez ensemble un moment.`],
    },
    near: {
      en: [`Almost a match in ${g}`, `${d.yes} of ${d.total} want to do ${t}.`],
      nl: [`Bijna een match in ${g}`, `${d.yes} van ${d.total} willen ${t}.`],
      fr: [`Presque un match dans ${g}`, `${d.yes} sur ${d.total} veulent faire ${t}.`],
    },
    deadline: {
      en: [two ? `2 hours left to swipe for ${g}` : `One day left to swipe for ${g}`, `You haven't finished swiping for ${g} yet.`],
      nl: [two ? `Nog 2 uur om te swipen voor ${g}` : `Nog een dag om te swipen voor ${g}`, `Je bent nog niet klaar met swipen voor ${g}.`],
      fr: [two ? `Plus que 2 heures pour swiper pour ${g}` : `Plus qu'un jour pour swiper pour ${g}`, `Vous n'avez pas encore fini de swiper pour ${g}.`],
    },
    plan: {
      en: [`The plan is set: ${t}`, `${g} is doing ${t}. See when and where.`],
      nl: [`Het plan staat vast: ${t}`, `${g} gaat ${t} doen. Bekijk wanneer en waar.`],
      fr: [`Le plan est fixé : ${t}`, `${g} va faire ${t}. Découvrez quand et où.`],
    },
    after: {
      en: [`How was ${t}?`, `Did you go? Tell ${g} in two taps.`],
      nl: [`Hoe was ${t}?`, `Zijn jullie geweest? Laat het ${g} weten in twee tikken.`],
      fr: [`C'était comment, ${t} ?`, `Y êtes-vous allés ? Dites-le à ${g} en deux touches.`],
    },
  };
  const [title, body] = text[kind][l];
  const open = { en: "Open", nl: "Openen", fr: "Ouvrir" }[l];
  const unsubscribe = { en: "Stop these e-mails", nl: "Geen mails meer", fr: "Ne plus recevoir ces e-mails" }[l];
  return { title, body, path, open, unsubscribe };
}
