import { getActiveLang } from "./i18n";

/**
 * The worker answers with fixed English error messages (src/worker/lib/errors.ts
 * and the routes). Users see them in forms and dialogs, so the user-facing ones
 * are re-rendered per language here, keyed by the exact English text. If the
 * worker's wording ever changes, that message simply falls back to English —
 * never a wrong translation (api-errors.test.ts also checks every key still
 * exists in the worker source). Admin/owner/setup messages stay English.
 */
const NL: Record<string, string> = {
  "You need to sign in.": "Je moet inloggen.",
  "Please complete the robot check and try again.": "Rond even de robotcontrole af en probeer opnieuw.",
  "That code has expired. Ask for a new one.": "Die code is verlopen. Vraag een nieuwe aan.",
  "That code is not right.": "Die code klopt niet.",
  "This took too long. Ask for a new code.": "Dat duurde te lang. Vraag een nieuwe code aan.",
  "This took too long. Please try again.": "Dat duurde te lang. Probeer opnieuw.",
  "This account can't be used. Write to contact@vibin.be.": "Dit account kan niet gebruikt worden. Mail contact@vibin.be.",
  "This passkey doesn't work here. Sign in another way.": "Deze inlogsleutel werkt hier niet. Log op een andere manier in.",
  "That didn't work. Please try again.": "Dat lukte niet. Probeer opnieuw.",
  "Remove a device first.": "Verwijder eerst een toestel.",
  "Use your password for this.": "Gebruik hiervoor je wachtwoord.",
  "This browser is already used by another guest.": "Deze browser wordt al door een andere gast gebruikt.",
  "Pick a deadline that is still to come, at most two months ahead.": "Kies een deadline die nog moet komen, hoogstens twee maanden vooruit.",
  "This group swipes without rounds.": "Deze groep swipet zonder rondes.",
  "That's enough rounds for one group.": "Dat zijn genoeg rondes voor één groep.",
  "There are no more activities with these filters.": "Er zijn geen activiteiten meer met deze filters.",
  "This browser's notification service isn't supported.": "De meldingsdienst van deze browser wordt niet ondersteund.",
  "You can only answer this in the two weeks after the plan.": "Je kunt dit alleen in de twee weken na het plan beantwoorden.",
  "You already answered this.": "Je hebt dit al beantwoord.",
  "Make an account to do this.": "Maak een account om dit te doen.",
  "You're already signed in.": "Je bent al ingelogd.",
  "Fill in your first name.": "Vul je voornaam in.",
  "Pick another name.": "Kies een andere naam.",
  "This personal link doesn't work any more.": "Deze persoonlijke link werkt niet meer.",
  "Use a real e-mail address.": "Gebruik een echt e-mailadres.",
  "Confirm that you are at least 13 and accept the terms.": "Bevestig dat je minstens 13 jaar bent en de voorwaarden accepteert.",
  "You don't have access to this.": "Je hebt hier geen toegang toe.",
  "Not found.": "Niet gevonden.",
  "Too many requests. Slow down a little.": "Te veel verzoeken. Doe het even rustiger aan.",
  "Something went wrong on our side.": "Er ging iets mis aan onze kant.",
  "Some fields are invalid.": "Sommige velden zijn ongeldig.",
  "Invalid query parameters.": "Ongeldige zoekparameters.",
  "Invalid or missing CSRF token. Refresh and retry.": "Ongeldig of ontbrekend beveiligingstoken. Vernieuw de pagina en probeer opnieuw.",
  "An account with that email already exists.": "Er bestaat al een account met dat e-mailadres.",
  "Email or password is incorrect.": "E-mailadres of wachtwoord is onjuist.",
  "That email is already in use.": "Dat e-mailadres is al in gebruik.",
  "That's already your email.": "Dat is al je e-mailadres.",
  "Current password is incorrect.": "Huidig wachtwoord is onjuist.",
  "Password is incorrect.": "Wachtwoord is onjuist.",
  "Password re-entry failed.": "Het wachtwoord opnieuw invoeren is mislukt.",
  "This reset link is invalid or has expired.": "Deze resetlink is ongeldig of verlopen.",
  "This verification link is invalid or has expired.": "Deze verificatielink is ongeldig of verlopen.",
  "Group not found.": "Groep niet gevonden.",
  "That group doesn't exist.": "Die groep bestaat niet.",
  "That group is no longer available.": "Die groep is niet meer beschikbaar.",
  "Group isn't archived.": "De groep is niet gearchiveerd.",
  "That invite link isn't valid.": "Die uitnodigingslink is niet geldig.",
  "This invite link has already been used up.": "Deze uitnodigingslink is al opgebruikt.",
  "This invite link has been revoked.": "Deze uitnodigingslink is ingetrokken.",
  "This invite link has expired. Ask for a new one.": "Deze uitnodigingslink is verlopen. Vraag een nieuwe aan.",
  "Only the group creator can do that.": "Alleen de maker van de groep kan dat doen.",
  "You're not a member of this group.": "Je bent geen lid van deze groep.",
  "You're currently marked inactive in this group.": "Je staat momenteel als inactief in deze groep.",
  "That person isn't in this group.": "Die persoon zit niet in deze groep.",
  "You can't change your own status.": "Je kunt je eigen status niet wijzigen.",
  "Configure the group first.": "Stel eerst de groep in.",
  "Group has no settings yet.": "De groep heeft nog geen instellingen.",
  "Settings are locked once a plan is in progress.": "Instellingen zijn vergrendeld zodra er een plan loopt.",
  "Pick at least one category, or choose “All activities”.": "Kies minstens één categorie, of kies ‘Alle activiteiten’.",
  "Set up the group before swiping.": "Stel de groep in voor je begint te swipen.",
  "This group isn't swiping right now.": "Deze groep is momenteel niet aan het swipen.",
  "This group has already moved past swiping.": "Deze groep is al voorbij het swipen.",
  "Nothing to undo.": "Niets om ongedaan te maken.",
  "That card already matched, so it can't be undone.": "Die kaart is al gematcht, dus dat kan niet meer ongedaan worden gemaakt.",
  "That activity isn't in this group's deck.": "Die activiteit zit niet in de stapel van deze groep.",
  "This group already has a plan. Restarting would lose it.": "Deze groep heeft al een plan. Opnieuw beginnen zou dat kwijtmaken.",
  "Activity not found.": "Activiteit niet gevonden.",
  "Plan not found.": "Plan niet gevonden.",
  "This plan doesn't have a confirmed date yet.": "Dit plan heeft nog geen bevestigde datum.",
  "Choose a specific date.": "Kies een specifieke datum.",
  "Pick a time at least an hour from now.": "Kies een tijdstip minstens een uur vanaf nu.",
  "That time is already an option.": "Dat tijdstip is al een optie.",
  "That's enough options. Vote on these.": "Dat zijn genoeg opties. Stem op een van deze.",
  "The date is already decided.": "De datum ligt al vast.",
  "The date is already locked in for this plan.": "De datum ligt al vast voor dit plan.",
  "No match is waiting on a date yet.": "Er wacht nog geen match op een datum.",
  "No match is waiting on a date.": "Er wacht nog geen match op een datum.",
  "That date option doesn't belong to this group.": "Die datumoptie hoort niet bij deze groep.",
  "This activity has no outbound link of that kind.": "Deze activiteit heeft geen link van dat type.",
  "Image must be under 5 MB.": "De afbeelding moet kleiner zijn dan 5 MB.",
  "Use a JPEG, PNG or WebP image.": "Gebruik een JPEG-, PNG- of WebP-afbeelding.",
  "No file uploaded.": "Geen bestand geüpload.",
  "Image not found.": "Afbeelding niet gevonden.",
  "This ticket is closed. Start a new one.": "Dit gesprek is gesloten. Begin een nieuw gesprek.",
  "Ticket not found.": "Gesprek niet gevonden.",
  "Report not found.": "Melding niet gevonden.",
  "You cannot delete your own account.": "Je kunt je eigen account niet verwijderen.",
  "Account not found.": "Account niet gevonden.",
  "User not found.": "Account niet gevonden.",
  "Nothing to update.": "Niets om bij te werken.",
  "Thanks, our team will take a look.": "Bedankt, ons team kijkt ernaar.",
  "This deal isn't available for this plan.": "Deze deal is niet beschikbaar voor dit plan.",
  "Your group is still too small for this deal.": "Jullie groep is nog te klein voor deze deal.",
  "This deal is used up.": "Deze deal is op.",
  "This reward isn't available any more.": "Deze beloning is niet meer beschikbaar.",
  "This reward could not be taken. Try again.": "De beloning kon niet genomen worden. Probeer opnieuw.",
  "That code can't be cancelled.": "Die code kan niet geannuleerd worden.",
  "This code was already used.": "Deze code is al gebruikt.",
  "This code has expired or was cancelled.": "Deze code is verlopen of geannuleerd.",
  "You already took this reward.": "Je hebt deze beloning al genomen.",
  "This reward is sold out.": "Deze beloning is op.",
  "You don't have enough points yet.": "Je hebt nog niet genoeg punten.",
  "Somebody else is already booking.": "Iemand anders boekt al.",
  "Only the person who is booking can tick this.": "Alleen wie boekt kan dit aanvinken.",
  "More people are already riding with you.": "Er rijden al meer mensen met je mee.",
  "That person isn't driving.": "Die persoon rijdt niet.",
  "That car is full.": "Die auto zit vol.",
  "You're driving yourself. Stop driving first.": "Je rijdt zelf. Stop eerst met rijden.",
  "It's already booked, so the plan stays.": "Het is al geboekt, dus het plan blijft.",
  "That place isn't one of the suggestions.": "Die plek staat niet bij de voorstellen.",
  "We don't know this code.": "Deze code kennen we niet.",
  "This link doesn't work (any more). Ask VIBIN for a new one.": "Deze link werkt niet (meer). Vraag VIBIN een nieuwe.",
};

const PATTERNS_NL: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Groups are capped at (\d+) members\.$/, (m) => `Groepen zijn beperkt tot ${m[1]} leden.`],
];

/** Exported for the drift test. */
export const API_ERROR_KEYS = Object.keys(NL);

export function localizeApiError(message: string): string {
  if (getActiveLang() !== "nl") return message;
  const hit = NL[message];
  if (hit) return hit;
  for (const [re, fn] of PATTERNS_NL) {
    const m = re.exec(message);
    if (m) return fn(m);
  }
  return message;
}
