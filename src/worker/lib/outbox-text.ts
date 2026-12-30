/** The words of every message, Dutch and English. No advertising, one thing per message. */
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
  const nl = lang === "nl";
  const g = d.groupName ?? "VIBIN";
  const t = d.title ?? (nl ? "een activiteit" : "an activity");
  const path = kind === "deadline" ? `/groups/${groupId}/swipe` : kind === "plan" || kind === "after" ? `/groups/${groupId}/plan` : `/groups/${groupId}`;
  const text: Record<MessageKind, [string, string]> = {
    match: nl ? [`Match in ${g}: ${t}`, `Iedereen in ${g} wil ${t}. Kies samen wanneer.`] : [`Match in ${g}: ${t}`, `Everyone in ${g} wants to do ${t}. Pick a time together.`],
    near: nl
      ? [`Bijna een match in ${g}`, `${d.yes} van ${d.total} willen ${t}.`]
      : [`Almost a match in ${g}`, `${d.yes} of ${d.total} want to do ${t}.`],
    deadline: nl
      ? [d.stage === "2" ? `Nog 2 uur om te swipen voor ${g}` : `Nog een dag om te swipen voor ${g}`, `Je bent nog niet klaar met swipen voor ${g}.`]
      : [d.stage === "2" ? `2 hours left to swipe for ${g}` : `One day left to swipe for ${g}`, `You haven't finished swiping for ${g} yet.`],
    plan: nl ? [`Het plan staat vast: ${t}`, `${g} gaat ${t} doen. Bekijk wanneer en waar.`] : [`The plan is set: ${t}`, `${g} is doing ${t}. See when and where.`],
    after: nl ? [`Hoe was ${t}?`, `Zijn jullie geweest? Laat het ${g} weten in twee tikken.`] : [`How was ${t}?`, `Did you go? Tell ${g} in two taps.`],
  };
  const [title, body] = text[kind];
  return { title, body, path, open: nl ? "Openen" : "Open", unsubscribe: nl ? "Geen mails meer" : "Stop these e-mails" };
}
