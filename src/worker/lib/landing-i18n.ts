/**
 * The languages of the public sign-up page, the sign-up answers and the welcome mail.
 *
 * English is the default everywhere (VIBIN is for everybody who lives in Belgium, not only for people who speak Dutch) and nothing is guessed from the
 * browser: a visitor picks another language with a small link at the bottom of the page (`?lang=nl`). The choice is kept in the address and in a hidden
 * field of the forms, never in a cookie, and is stored with the sign-up so that the welcome mail comes in the same language.
 *
 * Every language has every text: landing-i18n.test.ts fails when one is missing or empty.
 */
export const LANGS = ["en", "nl", "fr", "de"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";
export const LANG_LABEL: Record<Lang, string> = { en: "English", nl: "Nederlands", fr: "Français", de: "Deutsch" };
/** `og:locale` of the share picture. */
export const OG_LOCALE: Record<Lang, string> = { en: "en_GB", nl: "nl_BE", fr: "fr_BE", de: "de_BE" };

/** "nl", "nl-BE", "NL" -> "nl"; anything unknown -> English. */
export function normLang(v: unknown): Lang {
  if (typeof v !== "string") return DEFAULT_LANG;
  const two = v.trim().toLowerCase().slice(0, 2);
  return (LANGS as readonly string[]).includes(two) ? (two as Lang) : DEFAULT_LANG;
}

/** What people may tick as things they would like to do with friends (the keys are stored, the words are shown). */
export const INTEREST_KEYS = ["sport", "adventure", "games", "fun", "creative", "food", "culture", "nature", "wellness"] as const;
export type InterestKey = (typeof INTEREST_KEYS)[number];

export interface LandingCopy {
  title: string;
  description: string;
  shortDescription: string;
  skip: string;
  h1: string;
  lede: string;
  /** What the app is for: Google's sign-in check requires the home page to say this. */
  about: string;
  emailLabel: string;
  emailPlaceholder: string;
  button: string;
  /** "{privacy}" is replaced by the link to the privacy statement. */
  fine: string;
  privacy: string;
  terms: string;
  /** "{n}" people are already on the list. */
  proofMany: string;
  proofOne: string;
  okTitle: string;
  okText: string;
  shareTitle: string;
  shareText: string;
  shareButton: string;
  shareCopy: string;
  shareCopied: string;
  shareWhatsapp: string;
  /** The text that goes with the link when it is shared. */
  shareMessage: string;
  askTitle: string;
  askIntro: string;
  askInterests: string;
  interests: Record<InterestKey, string>;
  askWish: string;
  askWishPlaceholder: string;
  askSend: string;
  askThanks: string;
  askSkip: string;
  bizSummary: string;
  /** "{mail}" is replaced by the e-mail link. */
  bizIntro: string;
  bizMailSubject: string;
  bizCompany: string;
  bizWebsite: string;
  optional: string;
  bizName: string;
  bizEmail: string;
  bizMessage: string;
  bizButton: string;
  bizFine: string;
  bizOkTitle: string;
  bizOkText: string;
  accessSummary: string;
  accessPlaceholder: string;
  accessButton: string;
  gateWrong: string;
  gateWait: string;
  languageLabel: string;
  honeypot: string;
  /** Messages shown next to a field (the server and the script use the same texts). */
  badEmail: string;
  badCompany: string;
  badWebsite: string;
  tooMany: string;
  serverTrouble: string;
  /** The robot check did not pass (only while it is switched on). */
  robotCheck: string;
  needsScript: string;
  moment: string;
  /** "{email}" is the better address. */
  didYouMean: string;
  noConnection: string;
  genericError: string;
  done: string;
  /** The notice the access-code form API answers with. */
  codeWrongApi: string;
  codeWaitApi: string;
}

const en: LandingCopy = {
  title: "VIBIN | Stay updated",
  description: "VIBIN is still in the making. Leave your email address and we'll keep you posted.",
  shortDescription: "VIBIN is still in the making. Stay updated.",
  skip: "Skip to content",
  h1: "VIBIN is still in the making.",
  lede: "We're turning an idea into a concept. Leave your email address and we'll let you know when there's something to see.",
  about: "VIBIN is an app that helps a group of friends choose something to do together and pick a date for it. If you sign in with Google, we only use your name and email address for your account.",
  emailLabel: "Your email address",
  emailPlaceholder: "you@example.com",
  button: "Keep me posted",
  fine: "We only use your email address to keep you posted about VIBIN. Read our {privacy}.",
  privacy: "privacy statement",
  terms: "Terms",
  proofMany: "{n} people are already on the list",
  proofOne: "1 person is already on the list",
  okTitle: "You're on the list!",
  okText: "We'll let you know when there's something to see.",
  shareTitle: "Doing this with your group?",
  shareText: "Share VIBIN with your friends now, so they can get in early too.",
  shareButton: "Share with friends",
  shareCopy: "Copy link",
  shareCopied: "Link copied",
  shareWhatsapp: "WhatsApp",
  shareMessage: "I just put my name on the list for VIBIN, to find things to do with friends. Want to come along?",
  askTitle: "Two quick questions, if you like",
  askIntro: "They help us a lot to build the right thing.",
  askInterests: "What would you love to do with your friends?",
  interests: {
    sport: "Sport & active",
    adventure: "Adventure & outdoors",
    games: "Games & escape rooms",
    fun: "Fun & entertainment",
    creative: "Creative workshops",
    food: "Food & drink experiences",
    culture: "Culture & museums",
    nature: "Nature & animals",
    wellness: "Relax & wellness",
  },
  askWish: "Which activity do you definitely want to see in VIBIN?",
  askWishPlaceholder: "For example: indoor skydiving",
  askSend: "Send",
  askThanks: "Thanks, that helps!",
  askSkip: "No thanks",
  bizSummary: "Are you a business or an organiser?",
  bizIntro: "Do you organise activities or run a venue? Let us know and we'll get in touch. Prefer email? {mail}",
  bizMailSubject: "Question from a business",
  bizCompany: "Company or organisation",
  bizWebsite: "Website",
  optional: "(optional)",
  bizName: "Your name",
  bizEmail: "Email address",
  bizMessage: "Message",
  bizButton: "Get in touch",
  bizFine: "We only use your details to get in touch with you. Read our {privacy}.",
  bizOkTitle: "Thanks.",
  bizOkText: "We've received your message and will get back to you.",
  accessSummary: "Have an access code?",
  accessPlaceholder: "Access code",
  accessButton: "Open",
  gateWrong: "That code isn't right.",
  gateWait: "Too many attempts. Try again in a few minutes.",
  languageLabel: "Language",
  honeypot: "Leave this field empty",
  badEmail: "That email address doesn't look right. Please check it.",
  badCompany: "Please enter the name of your company or organisation.",
  badWebsite: "That web address doesn't look right. Leave it empty or use something like www.yourcompany.com.",
  tooMany: "Too many attempts from this device. Please try again in a few minutes.",
  serverTrouble: "Something went wrong on our side. Please try again in a few minutes, or email us.",
  robotCheck: "Please complete the robot check and try again. Don't see it? Reload the page.",
  needsScript: "Signing up needs JavaScript. Turn it on and reload the page.",
  moment: "One moment…",
  didYouMean: "Did you mean {email}?",
  noConnection: "No connection. Check your internet and try again.",
  genericError: "Something went wrong. Please try again in a moment.",
  done: "Done.",
  codeWrongApi: "That code isn't right.",
  codeWaitApi: "Too many attempts. Try again later.",
};

const nl: LandingCopy = {
  title: "VIBIN | Blijf op de hoogte",
  description: "VIBIN is nog in de maak. Laat je e-mailadres achter, dan houden we je op de hoogte.",
  shortDescription: "VIBIN is nog in de maak. Blijf op de hoogte.",
  skip: "Naar de inhoud",
  h1: "VIBIN is nog in de maak.",
  lede: "We maken van een idee een concept. Laat je e-mailadres achter, dan laten we je weten wanneer er iets te zien is.",
  about: "VIBIN is een app die een vriendengroep helpt om samen iets te kiezen om te doen en er een datum voor te prikken. Meld je je aan met Google, dan gebruiken we alleen je naam en e-mailadres voor je account.",
  emailLabel: "Je e-mailadres",
  emailPlaceholder: "jij@voorbeeld.be",
  button: "Hou me op de hoogte",
  fine: "We gebruiken je e-mailadres alleen om je op de hoogte te houden over VIBIN. Lees onze {privacy}.",
  privacy: "privacyverklaring",
  terms: "Voorwaarden",
  proofMany: "{n} mensen staan al op de lijst",
  proofOne: "1 persoon staat al op de lijst",
  okTitle: "Je staat op de lijst!",
  okText: "We laten je weten wanneer er iets te zien is.",
  shareTitle: "Doe je dit binnenkort met je groep?",
  shareText: "Deel VIBIN nu met je vrienden, zodat zij ook eerder binnen kunnen.",
  shareButton: "Deel met vrienden",
  shareCopy: "Kopieer link",
  shareCopied: "Link gekopieerd",
  shareWhatsapp: "WhatsApp",
  shareMessage: "Ik heb me net aangemeld voor VIBIN, om leuke dingen te vinden om met vrienden te doen. Kom je mee?",
  askTitle: "Twee korte vragen, als je wilt",
  askIntro: "Ze helpen ons enorm om het juiste te bouwen.",
  askInterests: "Wat zou je graag met je vrienden doen?",
  interests: {
    sport: "Sport & actief",
    adventure: "Avontuur & buiten",
    games: "Spelletjes & escape rooms",
    fun: "Plezier & entertainment",
    creative: "Creatieve workshops",
    food: "Eten & drinken beleven",
    culture: "Cultuur & musea",
    nature: "Natuur & dieren",
    wellness: "Ontspannen & wellness",
  },
  askWish: "Welke activiteit wil je zeker zien in VIBIN?",
  askWishPlaceholder: "Bijvoorbeeld: indoor skydiven",
  askSend: "Versturen",
  askThanks: "Bedankt, dat helpt!",
  askSkip: "Nee, bedankt",
  bizSummary: "Ben je een bedrijf of organisator?",
  bizIntro: "Organiseer je activiteiten of run je een locatie? Laat het ons weten, dan nemen we contact op. Liever mailen? {mail}",
  bizMailSubject: "Vraag van een bedrijf",
  bizCompany: "Bedrijf of organisatie",
  bizWebsite: "Website",
  optional: "(optioneel)",
  bizName: "Je naam",
  bizEmail: "E-mailadres",
  bizMessage: "Bericht",
  bizButton: "Neem contact op",
  bizFine: "We gebruiken je gegevens alleen om contact met je op te nemen. Lees onze {privacy}.",
  bizOkTitle: "Bedankt.",
  bizOkText: "We hebben je bericht ontvangen en nemen contact met je op.",
  accessSummary: "Heb je een toegangscode?",
  accessPlaceholder: "Toegangscode",
  accessButton: "Open",
  gateWrong: "Die code klopt niet.",
  gateWait: "Te veel pogingen. Probeer het over een paar minuten opnieuw.",
  languageLabel: "Taal",
  honeypot: "Laat dit veld leeg",
  badEmail: "Dat e-mailadres lijkt niet te kloppen. Controleer het even.",
  badCompany: "Vul de naam van je bedrijf of organisatie in.",
  badWebsite: "Dat webadres lijkt niet te kloppen. Laat het leeg of gebruik zoiets als www.jouwbedrijf.be.",
  tooMany: "Te veel pogingen vanaf dit toestel. Probeer het over een paar minuten opnieuw.",
  serverTrouble: "Er ging iets mis aan onze kant. Probeer het over een paar minuten opnieuw, of mail ons.",
  robotCheck: "Rond even de robotcontrole af en probeer opnieuw. Zie je niets? Herlaad de pagina.",
  needsScript: "Om je aan te melden moet JavaScript aanstaan. Zet het aan en herlaad de pagina.",
  moment: "Even geduld…",
  didYouMean: "Bedoel je {email}?",
  noConnection: "Geen verbinding. Controleer je internet en probeer opnieuw.",
  genericError: "Er ging iets mis. Probeer het zo meteen opnieuw.",
  done: "Klaar.",
  codeWrongApi: "Die code klopt niet.",
  codeWaitApi: "Te veel pogingen. Probeer het later opnieuw.",
};

const fr: LandingCopy = {
  title: "VIBIN | Restez informé",
  description: "VIBIN est encore en préparation. Laissez votre adresse e-mail et nous vous tiendrons au courant.",
  shortDescription: "VIBIN est encore en préparation. Restez informé.",
  skip: "Aller au contenu",
  h1: "VIBIN est encore en préparation.",
  lede: "Nous transformons une idée en concept. Laissez votre adresse e-mail et nous vous dirons quand il y aura quelque chose à voir.",
  about: "VIBIN est une application qui aide un groupe d'amis à choisir une activité à faire ensemble et à fixer une date. Si vous vous connectez avec Google, nous n'utilisons que votre nom et votre adresse e-mail pour votre compte.",
  emailLabel: "Votre adresse e-mail",
  emailPlaceholder: "vous@exemple.be",
  button: "Tenez-moi au courant",
  fine: "Nous n'utilisons votre adresse e-mail que pour vous tenir au courant de VIBIN. Lisez notre {privacy}.",
  privacy: "déclaration de confidentialité",
  terms: "Conditions",
  proofMany: "{n} personnes sont déjà sur la liste",
  proofOne: "1 personne est déjà sur la liste",
  okTitle: "Vous êtes sur la liste !",
  okText: "Nous vous dirons quand il y aura quelque chose à voir.",
  shareTitle: "Vous le ferez bientôt avec votre groupe ?",
  shareText: "Partagez VIBIN dès maintenant avec vos amis, pour qu'ils puissent entrer plus tôt eux aussi.",
  shareButton: "Partager avec des amis",
  shareCopy: "Copier le lien",
  shareCopied: "Lien copié",
  shareWhatsapp: "WhatsApp",
  shareMessage: "Je viens de m'inscrire sur VIBIN, pour trouver des choses à faire entre amis. Tu viens avec moi ?",
  askTitle: "Deux petites questions, si vous voulez",
  askIntro: "Elles nous aident beaucoup à construire la bonne chose.",
  askInterests: "Qu'aimeriez-vous faire avec vos amis ?",
  interests: {
    sport: "Sport & actif",
    adventure: "Aventure & plein air",
    games: "Jeux & escape games",
    fun: "Fun & divertissement",
    creative: "Ateliers créatifs",
    food: "Expériences gourmandes",
    culture: "Culture & musées",
    nature: "Nature & animaux",
    wellness: "Détente & bien-être",
  },
  askWish: "Quelle activité voulez-vous absolument voir dans VIBIN ?",
  askWishPlaceholder: "Par exemple : parachutisme en soufflerie",
  askSend: "Envoyer",
  askThanks: "Merci, ça nous aide !",
  askSkip: "Non merci",
  bizSummary: "Vous êtes une entreprise ou un organisateur ?",
  bizIntro: "Vous organisez des activités ou gérez un lieu ? Dites-le-nous et nous vous contacterons. Vous préférez écrire ? {mail}",
  bizMailSubject: "Question d'une entreprise",
  bizCompany: "Entreprise ou organisation",
  bizWebsite: "Site web",
  optional: "(facultatif)",
  bizName: "Votre nom",
  bizEmail: "Adresse e-mail",
  bizMessage: "Message",
  bizButton: "Prendre contact",
  bizFine: "Nous n'utilisons vos données que pour vous contacter. Lisez notre {privacy}.",
  bizOkTitle: "Merci.",
  bizOkText: "Nous avons bien reçu votre message et nous vous répondrons.",
  accessSummary: "Vous avez un code d'accès ?",
  accessPlaceholder: "Code d'accès",
  accessButton: "Ouvrir",
  gateWrong: "Ce code n'est pas correct.",
  gateWait: "Trop de tentatives. Réessayez dans quelques minutes.",
  languageLabel: "Langue",
  honeypot: "Laissez ce champ vide",
  badEmail: "Cette adresse e-mail ne semble pas correcte. Vérifiez-la.",
  badCompany: "Veuillez indiquer le nom de votre entreprise ou organisation.",
  badWebsite: "Cette adresse web ne semble pas correcte. Laissez-la vide ou utilisez par exemple www.votreentreprise.be.",
  tooMany: "Trop de tentatives depuis cet appareil. Réessayez dans quelques minutes.",
  serverTrouble: "Un problème est survenu de notre côté. Réessayez dans quelques minutes, ou écrivez-nous.",
  robotCheck: "Terminez la vérification anti-robot puis réessayez. Vous ne la voyez pas ? Rechargez la page.",
  needsScript: "L'inscription nécessite JavaScript. Activez-le et rechargez la page.",
  moment: "Un instant…",
  didYouMean: "Vous vouliez dire {email} ?",
  noConnection: "Pas de connexion. Vérifiez votre internet et réessayez.",
  genericError: "Un problème est survenu. Réessayez dans un instant.",
  done: "C'est fait.",
  codeWrongApi: "Ce code n'est pas correct.",
  codeWaitApi: "Trop de tentatives. Réessayez plus tard.",
};

const de: LandingCopy = {
  title: "VIBIN | Bleib auf dem Laufenden",
  description: "VIBIN ist noch in Arbeit. Hinterlasse deine E-Mail-Adresse und wir halten dich auf dem Laufenden.",
  shortDescription: "VIBIN ist noch in Arbeit. Bleib auf dem Laufenden.",
  skip: "Zum Inhalt springen",
  h1: "VIBIN ist noch in Arbeit.",
  lede: "Wir machen aus einer Idee ein Konzept. Hinterlasse deine E-Mail-Adresse und wir sagen dir Bescheid, sobald es etwas zu sehen gibt.",
  about: "VIBIN ist eine App, die einer Gruppe von Freunden hilft, gemeinsam eine Unternehmung auszuwählen und einen Termin dafür zu finden. Wenn du dich mit Google anmeldest, verwenden wir nur deinen Namen und deine E-Mail-Adresse für dein Konto.",
  emailLabel: "Deine E-Mail-Adresse",
  emailPlaceholder: "du@beispiel.be",
  button: "Halte mich auf dem Laufenden",
  fine: "Wir verwenden deine E-Mail-Adresse nur, um dich über VIBIN auf dem Laufenden zu halten. Lies unsere {privacy}.",
  privacy: "Datenschutzerklärung",
  terms: "Bedingungen",
  proofMany: "{n} Menschen stehen schon auf der Liste",
  proofOne: "1 Person steht schon auf der Liste",
  okTitle: "Du stehst auf der Liste!",
  okText: "Wir sagen dir Bescheid, sobald es etwas zu sehen gibt.",
  shareTitle: "Machst du das bald mit deiner Gruppe?",
  shareText: "Teile VIBIN jetzt mit deinen Freunden, damit sie auch früher dabei sein können.",
  shareButton: "Mit Freunden teilen",
  shareCopy: "Link kopieren",
  shareCopied: "Link kopiert",
  shareWhatsapp: "WhatsApp",
  shareMessage: "Ich habe mich gerade für VIBIN eingetragen, um Dinge zu finden, die man mit Freunden unternehmen kann. Kommst du mit?",
  askTitle: "Zwei kurze Fragen, wenn du magst",
  askIntro: "Sie helfen uns sehr dabei, das Richtige zu bauen.",
  askInterests: "Was würdest du gern mit deinen Freunden machen?",
  interests: {
    sport: "Sport & Bewegung",
    adventure: "Abenteuer & draußen",
    games: "Spiele & Escape Rooms",
    fun: "Spaß & Unterhaltung",
    creative: "Kreative Workshops",
    food: "Essen & Trinken erleben",
    culture: "Kultur & Museen",
    nature: "Natur & Tiere",
    wellness: "Entspannung & Wellness",
  },
  askWish: "Welche Aktivität möchtest du unbedingt in VIBIN sehen?",
  askWishPlaceholder: "Zum Beispiel: Indoor-Skydiving",
  askSend: "Senden",
  askThanks: "Danke, das hilft!",
  askSkip: "Nein, danke",
  bizSummary: "Bist du ein Unternehmen oder Veranstalter?",
  bizIntro: "Organisierst du Aktivitäten oder betreibst du einen Ort? Sag uns Bescheid, dann melden wir uns. Lieber per E-Mail? {mail}",
  bizMailSubject: "Frage von einem Unternehmen",
  bizCompany: "Unternehmen oder Organisation",
  bizWebsite: "Website",
  optional: "(optional)",
  bizName: "Dein Name",
  bizEmail: "E-Mail-Adresse",
  bizMessage: "Nachricht",
  bizButton: "Kontakt aufnehmen",
  bizFine: "Wir verwenden deine Angaben nur, um dich zu kontaktieren. Lies unsere {privacy}.",
  bizOkTitle: "Danke.",
  bizOkText: "Wir haben deine Nachricht erhalten und melden uns bei dir.",
  accessSummary: "Hast du einen Zugangscode?",
  accessPlaceholder: "Zugangscode",
  accessButton: "Öffnen",
  gateWrong: "Dieser Code stimmt nicht.",
  gateWait: "Zu viele Versuche. Versuche es in ein paar Minuten noch einmal.",
  languageLabel: "Sprache",
  honeypot: "Dieses Feld leer lassen",
  badEmail: "Diese E-Mail-Adresse scheint nicht zu stimmen. Bitte prüfe sie.",
  badCompany: "Bitte gib den Namen deines Unternehmens oder deiner Organisation ein.",
  badWebsite: "Diese Webadresse scheint nicht zu stimmen. Lass das Feld leer oder nutze etwa www.deinunternehmen.be.",
  tooMany: "Zu viele Versuche von diesem Gerät. Bitte versuche es in ein paar Minuten noch einmal.",
  serverTrouble: "Auf unserer Seite ist etwas schiefgegangen. Versuche es in ein paar Minuten noch einmal, oder schreib uns.",
  robotCheck: "Bitte schließe die Roboter-Prüfung ab und versuche es erneut. Siehst du nichts? Lade die Seite neu.",
  needsScript: "Für die Anmeldung muss JavaScript aktiv sein. Schalte es ein und lade die Seite neu.",
  moment: "Einen Moment…",
  didYouMean: "Meinst du {email}?",
  noConnection: "Keine Verbindung. Prüfe dein Internet und versuche es noch einmal.",
  genericError: "Etwas ist schiefgegangen. Bitte versuche es gleich noch einmal.",
  done: "Fertig.",
  codeWrongApi: "Dieser Code stimmt nicht.",
  codeWaitApi: "Zu viele Versuche. Versuche es später noch einmal.",
};

export const COPY: Record<Lang, LandingCopy> = { en, nl, fr, de };
export const copyFor = (lang: Lang): LandingCopy => COPY[lang] ?? en;

/** Fill "{name}" holes. */
export const fill = (text: string, vars: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** The welcome mail and the questions page, per language. The mail itself is drawn in signup-mail.ts. */
export interface MailCopy {
  subject: string;
  /** Big title in the mail. */
  title: string;
  thanks: string;
  /** "Early bird bonus:" and what follows. */
  bonusLabel: string;
  bonus: string;
  shareLine: string;
  shareLink: string;
  askLine: string;
  askLink: string;
  bye: string;
  team: string;
  /** "{email}" was entered on vibin.be. */
  why: string;
  remove: string;
  removeHere: string;
  preheader: string;
}

export const MAIL: Record<Lang, MailCopy> = {
  en: {
    subject: "You're on the VIBIN list",
    title: "You're on the list!",
    thanks: "Thanks for signing up. We're still building VIBIN, and as soon as there's something to see, we'll send it to this address.",
    bonusLabel: "Early bird bonus:",
    bonus: "you get in a week before everyone else.",
    shareLine: "Doing this with your group? Share VIBIN with your friends now, so they can get in early too:",
    shareLink: "Share vibin.be",
    askLine: "Two quick questions would help us a lot, and they take a minute:",
    askLink: "Answer the questions",
    bye: "That's all for now. See you soon!",
    team: "The VIBIN team",
    why: "You're getting this because {email} was entered on vibin.be.",
    remove: "Not you, or changed your mind?",
    removeHere: "Remove this address from the list",
    preheader: "You're on the list, and you get in a week before everyone else.",
  },
  nl: {
    subject: "Je staat op de VIBIN-lijst",
    title: "Je staat op de lijst!",
    thanks: "Bedankt voor je aanmelding. We zijn VIBIN nog aan het bouwen, en zodra er iets te zien is, sturen we het naar dit adres.",
    bonusLabel: "Early bird-bonus:",
    bonus: "je mag een week eerder binnen dan iedereen.",
    shareLine: "Doe je dit binnenkort met je groep? Deel VIBIN nu met je vrienden, zodat zij ook eerder binnen kunnen:",
    shareLink: "Deel vibin.be",
    askLine: "Twee korte vragen zouden ons enorm helpen, en ze kosten een minuutje:",
    askLink: "Beantwoord de vragen",
    bye: "Dat was het voor nu. Tot snel!",
    team: "Het VIBIN-team",
    why: "Je krijgt dit omdat {email} is ingevuld op vibin.be.",
    remove: "Niet jij, of bedacht je je?",
    removeHere: "Haal dit adres van de lijst",
    preheader: "Je staat op de lijst, en je mag een week eerder binnen dan iedereen.",
  },
  fr: {
    subject: "Vous êtes sur la liste VIBIN",
    title: "Vous êtes sur la liste !",
    thanks: "Merci pour votre inscription. Nous construisons encore VIBIN, et dès qu'il y aura quelque chose à voir, nous l'enverrons à cette adresse.",
    bonusLabel: "Bonus early bird :",
    bonus: "vous entrez une semaine avant tout le monde.",
    shareLine: "Vous le ferez bientôt avec votre groupe ? Partagez VIBIN dès maintenant avec vos amis, pour qu'ils puissent entrer plus tôt eux aussi :",
    shareLink: "Partager vibin.be",
    askLine: "Deux petites questions nous aideraient beaucoup, et cela prend une minute :",
    askLink: "Répondre aux questions",
    bye: "C'est tout pour l'instant. À bientôt !",
    team: "L'équipe VIBIN",
    why: "Vous recevez ceci parce que {email} a été saisi sur vibin.be.",
    remove: "Ce n'est pas vous, ou vous avez changé d'avis ?",
    removeHere: "Retirer cette adresse de la liste",
    preheader: "Vous êtes sur la liste, et vous entrez une semaine avant tout le monde.",
  },
  de: {
    subject: "Du stehst auf der VIBIN-Liste",
    title: "Du stehst auf der Liste!",
    thanks: "Danke für deine Anmeldung. Wir bauen VIBIN noch, und sobald es etwas zu sehen gibt, schicken wir es an diese Adresse.",
    bonusLabel: "Early-Bird-Bonus:",
    bonus: "du kommst eine Woche vor allen anderen rein.",
    shareLine: "Machst du das bald mit deiner Gruppe? Teile VIBIN jetzt mit deinen Freunden, damit sie auch früher dabei sein können:",
    shareLink: "vibin.be teilen",
    askLine: "Zwei kurze Fragen würden uns sehr helfen, und sie dauern nur eine Minute:",
    askLink: "Fragen beantworten",
    bye: "Das war's für jetzt. Bis bald!",
    team: "Das VIBIN-Team",
    why: "Du bekommst das, weil {email} auf vibin.be eingetragen wurde.",
    remove: "Nicht du, oder hast du es dir anders überlegt?",
    removeHere: "Diese Adresse von der Liste entfernen",
    preheader: "Du stehst auf der Liste und kommst eine Woche vor allen anderen rein.",
  },
};

/** The small pages behind the links of the welcome mail ("remove me" and "answer two questions"). */
export interface PageCopy {
  removeTitle: string;
  removeText: string;
  removeButton: string;
  removedTitle: string;
  removedText: string;
  removedMistake: string;
  invalidTitle: string;
  invalidText: string;
  answersTitle: string;
  answersThanksTitle: string;
  answersThanksText: string;
  home: string;
}

export const PAGES: Record<Lang, PageCopy> = {
  en: {
    removeTitle: "Remove this address from the list?",
    removeText: "You won't hear from us about VIBIN anymore. Nothing changes until you click.",
    removeButton: "Yes, remove me",
    removedTitle: "You're off the list",
    removedText: "We won't email this address about VIBIN again.",
    removedMistake: "Removed by accident? Write to {mail}.",
    invalidTitle: "This link is not valid",
    invalidText: "Send us an email with “unsubscribe” if you don't want to hear from us.",
    answersTitle: "Two quick questions",
    answersThanksTitle: "Thanks, that helps!",
    answersThanksText: "We read every answer.",
    home: "Back to vibin.be",
  },
  nl: {
    removeTitle: "Dit adres van de lijst halen?",
    removeText: "Je hoort dan niets meer van ons over VIBIN. Er verandert niets tot je klikt.",
    removeButton: "Ja, haal me eraf",
    removedTitle: "Je staat niet meer op de lijst",
    removedText: "We mailen dit adres niet meer over VIBIN.",
    removedMistake: "Per ongeluk verwijderd? Schrijf naar {mail}.",
    invalidTitle: "Deze link is niet geldig",
    invalidText: "Stuur ons een mailtje met “afmelden” als je niets meer van ons wilt horen.",
    answersTitle: "Twee korte vragen",
    answersThanksTitle: "Bedankt, dat helpt!",
    answersThanksText: "We lezen elk antwoord.",
    home: "Terug naar vibin.be",
  },
  fr: {
    removeTitle: "Retirer cette adresse de la liste ?",
    removeText: "Vous n'aurez plus de nouvelles de nous au sujet de VIBIN. Rien ne change tant que vous ne cliquez pas.",
    removeButton: "Oui, retirez-moi",
    removedTitle: "Vous n'êtes plus sur la liste",
    removedText: "Nous n'enverrons plus d'e-mail à cette adresse au sujet de VIBIN.",
    removedMistake: "Retiré par erreur ? Écrivez à {mail}.",
    invalidTitle: "Ce lien n'est pas valide",
    invalidText: "Envoyez-nous un e-mail avec « se désabonner » si vous ne voulez plus de nos nouvelles.",
    answersTitle: "Deux petites questions",
    answersThanksTitle: "Merci, ça nous aide !",
    answersThanksText: "Nous lisons chaque réponse.",
    home: "Retour à vibin.be",
  },
  de: {
    removeTitle: "Diese Adresse von der Liste entfernen?",
    removeText: "Du hörst dann nichts mehr von uns über VIBIN. Es ändert sich nichts, bis du klickst.",
    removeButton: "Ja, entferne mich",
    removedTitle: "Du stehst nicht mehr auf der Liste",
    removedText: "Wir schreiben dieser Adresse nicht mehr über VIBIN.",
    removedMistake: "Aus Versehen entfernt? Schreib an {mail}.",
    invalidTitle: "Dieser Link ist nicht gültig",
    invalidText: "Schick uns eine E-Mail mit „abmelden“, wenn du nichts mehr von uns hören möchtest.",
    answersTitle: "Zwei kurze Fragen",
    answersThanksTitle: "Danke, das hilft!",
    answersThanksText: "Wir lesen jede Antwort.",
    home: "Zurück zu vibin.be",
  },
};
