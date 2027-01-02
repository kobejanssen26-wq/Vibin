/**
 * Admin → Systeeminformatie: the facts about this installation that cannot be known from the source code alone
 * (which Cloudflare parts are connected, how big the database is, which tables and migrations exist, which optional
 * services have been set up).
 *
 * Owner only (an unlisted path in lib/admin-rbac.ts is owner-only by default). It returns YES/NO for every secret —
 * never a value, never a connection string. The only free-text values are the public, non-secret settings that are
 * part of wrangler.jsonc anyway (APP_URL, the GitHub repository name and review branch).
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

export interface ServiceInfo {
  key: string;
  name: string;
  /** What VIBIN uses it for, in one plain sentence. */
  purpose: string;
  state: "connected" | "not_set_up";
  /** Extra, non-secret detail (e.g. the repository name). */
  detail?: string;
}

/** What each table is for, in plain words (tables not listed are shown without a description). */
export const TABLE_NOTES: Record<string, string> = {
  // accounts and people
  users: "Accounts (e-mail, naam, rol). Wachtwoorden staan hier alleen als onleesbare hash.",
  profiles: "Profielgegevens van gebruikers (leeftijd, locatie, bio)",
  guest_tokens: "Persoonlijke links van gasten (alleen als onleesbare controlecode)",
  reviews: "Antwoorden op 'Hoe was het?'",
  outbox: "Meldingen per mail en push: wat klaarstaat en wat verstuurd is",
  web_push_subs: "Browsers die meldingen mogen krijgen",
  email_tokens: "Eenmalige koppelingen voor e-mailbevestiging en wachtwoord vergeten",
  notification_prefs: "Welke meldingen iemand wil ontvangen",
  push_tokens: "Telefoons die pushmeldingen mogen krijgen (mobiele app)",
  notifications: "Meldingen in de app",
  // groups and swiping
  groups: "Vriendengroepen",
  group_members: "Wie bij welke groep hoort",
  group_settings: "Filters en datum van een groep",
  group_invites: "Uitnodigingscodes",
  group_activity_pool: "De stapel kaarten die een groep te swipen krijgt",
  activity_votes: "Swipes (ja / nee / super) per groep",
  matches: "Activiteiten waar iedereen ja op zei",
  date_options: "Voorgestelde data voor een match",
  date_votes: "Stemmen op die data",
  plans: "Afgeronde plannen (activiteit + datum)",
  plan_roles: "Wie boekt en wie rijdt bij een plan",
  plan_visits: "Leden die bevestigden dat ze geweest zijn",
  plan_swap_votes: "Keuze voor een binnenactiviteit bij regen",
  deals: "Groepsdeals die een bedrijf heeft afgesproken (Admin → Deals & punten)",
  rewards: "Beloningen die je met punten kunt krijgen (Admin → Deals & punten)",
  redemptions: "Codes van deals en beloningen: wie, wanneer bevestigd, hoeveel mensen",
  venue_access: "Geheime links waarmee bedrijven codes bevestigen (alleen als onleesbare controlecode)",
  points_ledger: "Elk punt dat verdiend of uitgegeven is",
  messages: "Groepschat",
  // catalogue
  activities: "De catalogus van activiteiten",
  activity_categories: "Categorieën (Sport, Eten & drinken, …)",
  activity_images: "Extra foto's bij activiteiten",
  activity_audits: "Uitslag van de kwaliteitscontrole per activiteit (goedgekeurd, dubbel, gesloten, …)",
  activity_research: "Onderzoeksresultaat per activiteit, met bronnen en datum",
  activity_contact_links: "Welk contactadres bij welke activiteit hoort, en hoe zeker dat is",
  providers: "De bronnen waaruit activiteiten komen (2 stuks)",
  provider_contacts: "Contactgegevens van aanbieders (zakelijk)",
  provider_communications: "Vastgelegde contactmomenten met aanbieders",
  events: "Live events (concerten, markten, …)",
  event_sources: "Waar live events vandaan komen (agenda's)",
  owner_activity_decisions: "Jouw beslissing per activiteit in de Swipe Manager (behouden, prullenbak, later)",
  owner_decision_log: "Geschiedenis van die beslissingen",
  // outreach (benaderen van aanbieders)
  outreach_orgs: "Bedrijven (één per website) voor het benaderen van aanbieders",
  outreach_org_activities: "Welke activiteiten bij welk bedrijf horen",
  outreach_contacts: "Gevonden contactadressen van bedrijven, met bron",
  outreach_campaigns: "Mailcampagnes naar aanbieders",
  outreach_messages: "De concept- en verstuurde mails",
  outreach_message_activities: "Welke activiteiten in welke mail genoemd worden",
  outreach_suppressions: "Adressen die niet meer gemaild mogen worden",
  outreach_events: "Verloop van een mail (verzonden, geopend, teruggekomen)",
  // support and moderation
  reports: "Meldingen van gebruikers over een activiteit of persoon",
  user_blocks: "Wie wie geblokkeerd heeft in de groepschat (privé: de geblokkeerde weet het niet). Zonder namen of berichten, alleen de twee id's en de datum",
  group_expenses: "Kosten delen: wie wat voor de groep betaalde (bedragen in centen)",
  group_expense_shares: "Kosten delen: het deel van elke persoon in zo'n betaling",
  group_payments: "Kosten delen: wat iemand als terugbetaald aanduidde (het geld zelf gaat van bank tot bank)",
  payout_accounts: "Waarop iemand terugbetaald wil worden: naam en IBAN (versleuteld, niet zichtbaar in de admin)",
  plan_addons: "Dagje uit: plekken die een lid bij een plan heeft gezet",
  support_tickets: "Helpdesk-vragen",
  support_messages: "Berichten binnen een helpdesk-vraag",
  // admin, security and system
  two_step: "Tweestapsverificatie van gebruikers die ze aanzetten: de sleutel van hun authenticator-app (versleuteld, niet zichtbaar in de admin)",
  two_step_codes: "Reservecodes voor tweestapsverificatie (alleen als afdruk, niet leesbaar)",
  admin_sessions: "Ingelogde beheersessies",
  admin_totp: "Authenticator-gegevens van beheerders (versleuteld)",
  admin_recovery_codes: "Herstelcodes voor als je de authenticator kwijt bent (alleen als hash)",
  developer_access: "Wie welke beheerrechten heeft",
  developer_invites: "Uitnodigingen voor beheerders en developers",
  audit_log: "Logboek van belangrijke beheeracties",
  analytics_events: "Gebruiksstatistieken (anoniem getelde gebeurtenissen)",
  feature_flags: "Aan/uit-schakelaars voor functies",
  system_settings: "Instellingen (bijv. binnenkort-modus, bestandsrechten)",
  credentials: "De versleutelde kluis met gegevens van externe diensten",
  credential_access_log: "Wie wanneer iets uit de kluis heeft bekeken",
  d1_migrations: "Bijhouden welke database-updates al zijn uitgevoerd",
  // Back-ups
  backup_snapshots: "Elke back-up die VIBIN van zichzelf maakt: wanneer, welke soort, gelukt of niet (Admin → Back-ups)",
  backup_parts: "De versleutelde inhoud van die back-ups, in stukken (zonder de sleutel onleesbaar)",
  audit_undo: "Welke acties uit het logboek door de eigenaar zijn teruggedraaid",
  catalogue_cleanup_backup: "Kopie van activiteiten van vóór een grote opruiming van de catalogus, zodat die terug te zetten is",
  milestones: "Mijlpalen die VIBIN bereikt heeft (bv. 100 gebruikers)",
  milestone_seen: "Welke teamleden een mijlpaal al gezien hebben",
  // Bedrijven & Partners, contracten, financiën
  partner_companies: "Bedrijven waar VIBIN mee werkt: profiel, ondernemingsnummer, status (Admin → Bedrijven & Partners)",
  partner_contacts: "Contactpersonen van die bedrijven",
  contracts: "Contracten met bedrijven: soort, status, afspraken, start en einde",
  contract_versions: "Elke versie van een contract, onveranderlijk, met de volledige tekst en een vingerafdruk",
  contract_events: "De geschiedenis van een contract (gemaakt, nieuwe versie, elke statuswijziging, wie en waarom)",
  finance_entries: "Facturen, betalingen en creditnota's per bedrijf (alleen administratie: er wordt niets betaald of verstuurd)",
  // De publieke beginpagina
  signups: "Aanmeldingen vanaf de beginpagina: mensen die op de hoogte willen blijven van VIBIN en bedrijven die contact zochten (Admin → Aanmeldingen). Zonder account; alleen de eigenaar ziet dit",
  landing_daily: "Hoe vaak de beginpagina bezocht is, per dag en per advertentie. Alleen tellers: geen persoon, geen cookie",
  // Databasebeheer (Admin -> Databasebeheer)
  db_change_sets: "Elke aanpassing en Excel-import vanuit Databasebeheer (wie, wanneer, welk bestand, toegepast of ongedaan gemaakt)",
  db_changes: "Per rij de oude en nieuwe waarden van die wijzigingen, waarmee ongedaan maken kan",
  // documents (Admin -> Bestanden)
  doc_folders: "De mappen van de bestandsbeheerder (Admin → Bestanden), met wie ze mag openen",
  doc_files: "De bestanden in die mappen: naam, soort, grootte en vingerafdruk (de inhoud staat in doc_file_chunks)",
  doc_file_chunks: "De inhoud van de bestanden, in stukjes van max. 900 KB",
};

app.get("/sysinfo", async (c) => {
  const env = c.env;

  // ---- database: size, every table with its row count, the applied migrations
  const probe = await env.DB.prepare("SELECT 1").run();
  const names = (
    await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name",
    ).all<{ name: string }>()
  ).results
    .map((r) => r.name)
    // names come from the database itself, but they are put into SQL below: only plain identifiers get through
    .filter((n) => /^[A-Za-z0-9_]+$/.test(n));
  const counts = names.length ? await env.DB.batch<{ n: number }>(names.map((n) => env.DB.prepare(`SELECT COUNT(*) AS n FROM "${n}"`))) : [];
  const tables = names.map((name, i) => ({ name, rows: counts[i]?.results?.[0]?.n ?? 0, note: TABLE_NOTES[name] ?? null }));

  let migrations: { name: string; appliedAt: string | null }[] = [];
  try {
    migrations = (
      await env.DB.prepare("SELECT name, applied_at AS appliedAt FROM d1_migrations ORDER BY id").all<{ name: string; appliedAt: string | null }>()
    ).results;
  } catch {
    /* the bookkeeping table is named differently on some Wrangler versions: best effort */
  }

  const github = !!env.GITHUB_TOKEN && !!env.GITHUB_REPO;
  const services: ServiceInfo[] = [
    { key: "d1", name: "Cloudflare D1 (database)", purpose: "Bewaart alle gegevens van VIBIN.", state: "connected" },
    { key: "kv", name: "Cloudflare KV", purpose: "Tijdelijk geheugen voor ingelogde sessies en tellers die misbruik tegenhouden.", state: "connected" },
    { key: "assets", name: "Cloudflare Workers (website-bestanden)", purpose: "Levert de website zelf (pagina's, afbeeldingen, opmaak) uit.", state: "connected" },
    {
      key: "r2",
      name: "Cloudflare R2 (bestandsopslag)",
      purpose: "Profielfoto's. Zonder R2 tonen profielen initialen.",
      state: env.MEDIA ? "connected" : "not_set_up",
    },
    {
      key: "email",
      name: "Resend (e-mail)",
      purpose: "Verstuurt verificatie-, wachtwoord- en meldingsmails.",
      state: env.EMAIL_API_KEY ? "connected" : "not_set_up",
    },
    {
      key: "streetview",
      name: "Google Street View",
      purpose: "Echte foto's van locaties zonder eigen foto.",
      state: env.GOOGLE_MAPS_API_KEY ? "connected" : "not_set_up",
    },
    {
      key: "support_ai",
      name: "Anthropic (helpdesk-antwoord)",
      purpose: "Geeft een eerste antwoord op helpdesk-vragen; alleen de tekst van die vraag wordt gebruikt.",
      state: env.ANTHROPIC_API_KEY ? "connected" : "not_set_up",
    },
    {
      key: "github",
      name: "GitHub (File Manager voor de code)",
      purpose: "Laat de File Manager de code lezen en wijzigingen voorstellen op een aparte tak.",
      state: github ? "connected" : "not_set_up",
      detail: github ? `${env.GITHUB_REPO} · tak ${env.GITHUB_BRANCH ?? "admin-edits"}` : undefined,
    },
    {
      key: "encryption",
      name: "Versleutelingssleutel",
      purpose: "Versleutelt de kluis en de geheimen van de authenticator.",
      state: env.ENCRYPTION_KEY ? "connected" : "not_set_up",
    },
    {
      key: "recovery",
      name: "Noodherstel voor de eigenaar",
      purpose: "Laat jou weer binnen als je je authenticator kwijt bent.",
      state: env.OWNER_RECOVERY_SECRET ? "connected" : "not_set_up",
    },
    {
      key: "app_links",
      name: "Koppeling met de mobiele app",
      purpose: "Laat links uit de app rechtstreeks in de mobiele app openen.",
      state: env.APPLE_TEAM_ID && env.ANDROID_CERT_SHA256 ? "connected" : "not_set_up",
    },
  ];

  return c.json({
    app: { env: env.APP_ENV, appUrl: env.APP_URL, buildId: env.BUILD_ID ?? null, serverTime: Math.floor(Date.now() / 1000) },
    schedule: { cron: "*/30 * * * *", what: "Elke 30 minuten: live events ophalen en statussen bijwerken." },
    database: {
      engine: "Cloudflare D1 (SQLite)",
      name: "vibin-db",
      sizeBytes: typeof probe.meta?.size_after === "number" ? probe.meta.size_after : null,
      tables,
      migrations,
    },
    services,
  });
});

export default app;
