/**
 * Startbestanden: the files VIBIN already has (logos, the social-media share picture, the partner overview, contract templates,
 * policies, letters, guides) in the right folders of "Bestanden". The owner adds them with one button (Admin → Bestanden); nothing
 * is written anywhere else, and a file that is already in its folder is never touched.
 *
 * Pure data, shared with the build (vite.config.ts copies every `from` file into dist/starter-files/ — a folder the Worker never
 * serves to the public, see index.ts — so the Worker can read them through its asset binding) and with the tests, which check that
 * every file exists, has an allowed type and lands in a folder that exists.
 */
export interface StarterFile {
  /** Where the file is in the repository (and, under starter-files/, in the build). */
  from: string;
  /** Key of the standard folder (see STANDARD_TREE in doc-store.ts). */
  folder: string;
  /** The name it gets in Bestanden. */
  name: string;
  note: string;
}

const LOGO = "marketing_logos";
const logo = (from: string, name: string, note: string): StarterFile => ({ from, folder: LOGO, name, note });

export const STARTER_FILES: readonly StarterFile[] = [
  // Marketing -> Logo's
  logo("brand/vibin-mark.svg", "VIBIN merkteken.svg", "Het V-merkteken, transparant, voor lichte achtergronden (vector)."),
  logo("brand/vibin-mark-on-dark.svg", "VIBIN merkteken op donker.svg", "Het V-merkteken met lichte stip, voor donkere achtergronden (vector)."),
  logo("brand/vibin-mark-512.png", "VIBIN merkteken 512.png", "Merkteken, 512 px, transparant."),
  logo("brand/vibin-mark-1024.png", "VIBIN merkteken 1024.png", "Merkteken, 1024 px, transparant."),
  logo("brand/vibin-mark-2048.png", "VIBIN merkteken 2048.png", "Merkteken, 2048 px, transparant."),
  logo("brand/vibin-mark-on-dark-1024.png", "VIBIN merkteken op donker 1024.png", "Merkteken voor donkere achtergronden, 1024 px."),
  logo("brand/vibin-wordmark.svg", "VIBIN woordmerk.svg", "Merkteken + woord VIBIN in marineblauw, transparant (vector)."),
  logo("brand/vibin-wordmark.png", "VIBIN woordmerk.png", "Merkteken + woord VIBIN in marineblauw, transparant."),
  logo("brand/vibin-wordmark-2048.png", "VIBIN woordmerk 2048.png", "Woordmerk, 2048 px breed, transparant."),
  logo("brand/vibin-wordmark-on-dark.svg", "VIBIN woordmerk op donker.svg", "Merkteken + wit woord VIBIN, voor donkere achtergronden (vector)."),
  logo("brand/vibin-wordmark-on-dark.png", "VIBIN woordmerk op donker.png", "Merkteken + wit woord VIBIN, voor donkere achtergronden."),
  logo("brand/vibin-wordmark-on-dark-2048.png", "VIBIN woordmerk op donker 2048.png", "Woordmerk op donker, 2048 px breed."),
  logo("brand/vibin-app-icon.svg", "VIBIN app-icoon.svg", "Het app-icoon: marineblauwe tegel zonder afgeronde hoeken (voor de winkels)."),
  logo("brand/vibin-app-icon-1024.png", "VIBIN app-icoon 1024.png", "App-icoon, 1024 px, zonder afgeronde hoeken."),
  logo("brand/vibin-app-icon-rounded.svg", "VIBIN app-icoon afgerond.svg", "App-icoon met afgeronde hoeken (voorbeeld)."),
  logo("brand/vibin-app-icon-rounded-1024.png", "VIBIN app-icoon afgerond 1024.png", "App-icoon met afgeronde hoeken, 1024 px."),
  logo("public/favicon.svg", "VIBIN favicon.svg", "Het icoontje in het browsertabblad."),
  logo("public/apple-touch-icon.png", "VIBIN Apple-icoon 180.png", "Icoon voor het beginscherm van een iPhone (180 px)."),
  logo("public/icons/icon-192.png", "VIBIN app-icoon 192.png", "Icoon van de webapp, 192 px."),
  logo("public/icons/icon-512.png", "VIBIN app-icoon 512.png", "Icoon van de webapp, 512 px."),
  logo("public/icons/icon-maskable-512.png", "VIBIN app-icoon maskable 512.png", "Icoon van de webapp met veilige rand voor Android (maskable), 512 px."),
  logo("brand/README.md", "Merkgids - kleuren en gebruik.md", "Welk logo waarvoor dient, en de merkkleuren: marineblauw #101426, blauw #3155ff, limoen #b8f23d, papier #f7f8fc."),
  // Marketing -> Social media / Campagnes
  { from: "public/og.png", folder: "marketing_social", name: "Deelafbeelding sociale media (Open Graph).png", note: "De afbeelding die verschijnt als vibin.be wordt gedeeld op WhatsApp, Facebook, LinkedIn of X." },
  { from: "brand/vibin-partner-overview.pdf", folder: "marketing_campagnes", name: "Partneroverzicht (3 paginas).pdf", note: "Het overzicht voor bedrijven die partner willen worden: wat VIBIN is, de samenwerkingsmodellen en wat we vragen." },
  // Contracten -> Templates (alleen wie contracten mag zien)
  { from: "documents/contracts/partner-agreement.md", folder: "contracten_templates", name: "Partnerovereenkomst.md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  { from: "documents/contracts/featured-listing-terms.md", folder: "contracten_templates", name: "Voorwaarden uitgelichte vermelding.md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  { from: "documents/contracts/freelancer-agreement.md", folder: "contracten_templates", name: "Freelanceovereenkomst.md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  { from: "documents/contracts/nda-mutual.md", folder: "contracten_templates", name: "Geheimhoudingsovereenkomst (wederzijds).md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  { from: "documents/contracts/data-processing-agreement.md", folder: "contracten_templates", name: "Verwerkersovereenkomst.md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  { from: "documents/contracts/photo-licence-agreement.md", folder: "contracten_templates", name: "Fotolicentieovereenkomst.md", note: "Sjabloon. Nog niet door een jurist nagekeken." },
  // Documentatie -> Beleid
  { from: "documents/policies/privacy-policy.md", folder: "documentatie_beleid", name: "Privacyverklaring.md", note: "" },
  { from: "documents/policies/cookie-policy.md", folder: "documentatie_beleid", name: "Cookiebeleid.md", note: "" },
  { from: "documents/policies/acceptable-use-and-community-rules.md", folder: "documentatie_beleid", name: "Gebruiksregels en community-regels.md", note: "" },
  { from: "documents/policies/content-removal-procedure.md", folder: "documentatie_beleid", name: "Procedure voor het verwijderen van inhoud.md", note: "" },
  { from: "documents/policies/data-retention-schedule.md", folder: "documentatie_beleid", name: "Bewaartermijnen.md", note: "" },
  { from: "documents/policies/data-breach-procedure.md", folder: "documentatie_beleid", name: "Procedure bij een datalek.md", note: "" },
  { from: "documents/policies/privacy-request-procedure.md", folder: "documentatie_beleid", name: "Procedure voor privacyverzoeken.md", note: "" },
  { from: "documents/policies/internal-security-rules.md", folder: "documentatie_beleid", name: "Interne beveiligingsregels.md", note: "" },
  // Documentatie -> Brieven
  { from: "documents/letters/partner-welcome.md", folder: "documentatie_brieven", name: "Welkom aan een nieuwe partner.md", note: "" },
  { from: "documents/letters/outreach-first-contact.md", folder: "documentatie_brieven", name: "Eerste contact met een bedrijf.md", note: "" },
  { from: "documents/letters/photo-permission-request.md", folder: "documentatie_brieven", name: "Toestemming voor foto's vragen.md", note: "" },
  { from: "documents/letters/listing-correction-confirmation.md", folder: "documentatie_brieven", name: "Bevestiging correctie vermelding.md", note: "" },
  { from: "documents/letters/listing-removal-confirmation.md", folder: "documentatie_brieven", name: "Bevestiging verwijdering vermelding.md", note: "" },
  { from: "documents/letters/complaint-response.md", folder: "documentatie_brieven", name: "Antwoord op een klacht.md", note: "" },
  { from: "documents/letters/account-suspension-notice.md", folder: "documentatie_brieven", name: "Bericht account geschorst.md", note: "" },
  { from: "documents/letters/gdpr-access-response.md", folder: "documentatie_brieven", name: "Antwoord op inzageverzoek (AVG).md", note: "" },
  { from: "documents/letters/gdpr-deletion-confirmation.md", folder: "documentatie_brieven", name: "Bevestiging verwijdering gegevens (AVG).md", note: "" },
  { from: "documents/letters/gdpr-request-extension-or-refusal.md", folder: "documentatie_brieven", name: "AVG-verzoek verlengen of weigeren.md", note: "" },
  { from: "documents/letters/data-breach-notification-to-users.md", folder: "documentatie_brieven", name: "Melding datalek aan gebruikers.md", note: "" },
  { from: "documents/letters/security-report-acknowledgement.md", folder: "documentatie_brieven", name: "Ontvangstbevestiging beveiligingsmelding.md", note: "" },
  // Documentatie -> Handleidingen / Technisch
  { from: "docs/professional-upgrade.md", folder: "documentatie_handleidingen", name: "Handleiding - alle onderdelen van de upgrade.md", note: "Wat er is gebouwd en hoe je het gebruikt." },
  { from: "docs/backups.md", folder: "documentatie_handleidingen", name: "Handleiding - back-ups.md", note: "Back-ups maken, controleren, downloaden en terugzetten." },
  { from: "docs/go-live-checklist.md", folder: "documentatie_handleidingen", name: "Checklist - live gaan.md", note: "" },
  { from: "docs/outreach.md", folder: "documentatie_handleidingen", name: "Handleiding - outreach.md", note: "" },
  { from: "docs/owner-swipe-manager.md", folder: "documentatie_handleidingen", name: "Handleiding - swipe-beheer.md", note: "" },
  { from: "docs/activity-quality.md", folder: "documentatie_handleidingen", name: "Handleiding - kwaliteit van activiteiten.md", note: "" },
  { from: "docs/security-audit-fase7.md", folder: "documentatie_technisch", name: "Beveiligingsrapport (fase 7).md", note: "Wat is aangevallen, wat is gevonden en opgelost, wat nog een mens moet beslissen." },
  { from: "docs/security-hardening.md", folder: "documentatie_technisch", name: "Beveiliging - wat is aangescherpt.md", note: "" },
  { from: "docs/developer-access.md", folder: "documentatie_technisch", name: "Ontwikkelaarstoegang en bestandsrechten.md", note: "" },
  { from: "docs/audit-pipeline.md", folder: "documentatie_technisch", name: "Kwaliteitscontrole van activiteiten (technisch).md", note: "" },
  // Intern -> Projectdocumenten
  { from: "documents/company-details.md", folder: "intern_projecten", name: "Bedrijfsgegevens.md", note: "" },
];

/** Where the build puts a starter file, and where the Worker reads it from (through its asset binding, never over the web). */
export const STARTER_DIR = "starter-files";
export const starterAssetPath = (from: string): string => `/${STARTER_DIR}/${from}`;
