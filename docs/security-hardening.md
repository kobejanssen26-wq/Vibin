# Beveiliging van VIBIN: wat er is, wat de eigenaar nog moet aanzetten

> Eerlijk vooraf: **geen enkele website is "onhackbaar"**. Het doel is dat een aanvaller bijna overal tegen een muur loopt, dat
> één fout nooit alles openzet, dat misbruik opvalt, en dat je snel kan herstellen. Dit document beschrijft wat daarvoor in
> de code zit, hoe het getest wordt, en wat alleen de eigenaar zelf kan instellen (Cloudflare, DNS, GitHub).
> Technische details over rollen en de File Manager: `docs/developer-access.md`. Go-live-stand: `docs/go-live-checklist.md`.

## 1. Wat er in de code zit

### Elk verzoek (`src/worker/middleware/web-hardening.ts`)

| Maatregel | Wat het tegenhoudt |
|---|---|
| **Eén canoniek adres.** In productie worden `http://`, `www.` en elk ander hostnaam doorgestuurd naar `https://vibin.be` (301, bij POST 308). Het extra `*.workers.dev`-adres staat uit (`wrangler.jsonc`). | Onversleuteld verkeer; een tweede kopie van de site die de firewall-regels van Cloudflare zou omzeilen |
| **Strikt inhoudsbeleid (CSP)** op *elk* antwoord: scripts alleen van VIBIN zelf (geen inline script, geen `eval`), niemand mag de site in een frame tonen, geen plug-ins, formulieren posten alleen naar VIBIN. Het lettertype komt van VIBIN zelf (geen Google). | Ingespoten scripts (XSS), clickjacking, gegevens naar derden sturen |
| **HSTS** (1 jaar), `X-Content-Type-Options`, referrer-, permissions- en opener-beleid | Downgrade-aanvallen, MIME-sniffing, lekken via de referrer, toegang tot camera/microfoon |
| **Alleen JSON, en een maximale grootte** voor `/api` (64 KB gewone verzoeken, 2 MB beheer, grotere imports) | "Login-CSRF" met een formulier van een andere site; geheugenaanvallen met enorme verzoeken |

### Inloggen en sessies (gewone gebruikers)

- Wachtwoorden: PBKDF2-SHA-256 (±600.000 rondes), per-gebruiker salt, constante-tijdvergelijking; minimaal 10 tekens.
- Sessiecode in een `HttpOnly; Secure; SameSite=Lax` cookie; dubbele CSRF-token op elke wijziging.
- **Pogingen worden begrensd per IP, per account+IP en per account** (zie tabel). Een vreemde kan het account van iemand anders dus
  niet blokkeren: die persoon kan nog steeds inloggen vanaf een ander adres.
- Wachtwoord/e-mail wijzigen en account verwijderen vragen het huidige wachtwoord en delen **één teller** (6 pogingen per 15 min):
  een gestolen sessie kan het wachtwoord dus niet "raden".
- Wachtwoord wijzigen, herstellen of e-mail wijzigen **beëindigt alle andere sessies** (ook beheersessies) en stuurt een **melding naar
  het adres van het account** (bij een e-mailwijziging ook naar het *oude* adres).
- **Een geschorst account verliest meteen al zijn sessies** en kan niet meer inloggen.
- De sessielijst per gebruiker is niet meer te omzeilen (één sleutel per sessie, ververst bij gebruik, geen lijst die kan "vollopen").
- **Uitnodigingscodes voor groepen** zijn 8 tekens en nauwelijks te raden: 20 pogingen per 10 min per account en 60 per IP.

### Beheerpaneel (eigenaar, beheerders, ontwikkelaars)

- Wachtwoord **en** authenticator-app. Een authenticator kan alleen gekoppeld worden zolang er nog geen bevestigde is (een wachtwoord alleen
  vervangt nooit de tweede stap).
- **Eenmalige codes**: een code werkt maar één keer, ook niet binnen zijn 30 seconden (nepcode of meegekeken = geen risico). Een
  herstelcode kan niet twee keer tegelijk worden gebruikt.
- Rechten per persoon, **per pad op de server** afgedwongen; wat niet is toegekend is verboden (standaard: alleen eigenaar).
  Geweigerde pogingen komen in het auditlog (`rbac.denied`).
- Iedere medewerker ziet en beëindigt de **eigen** sessies (Admin → My sessions).
- Uitnodigingslinks bevatten het geheim **na de `#`**, dat nooit naar een server of logbestand gaat.
- File Manager: schrijft nooit naar de live code, alleen naar de review-tak; elk bestand heeft een **niveau** (1 = alleen de eigenaar, 2 = + beheerders, 3 = + developers): inloggen, rechten, database, uitrol en het beheerpaneel staan **vergrendeld** op niveau 1 en kunnen niemand anders openen; de eigenaar past de rest zelf aan op Admin → File access; documenten hebben eigen rechten.

### Gegevens en misbruik

- Alle databasevragen gebruiken parameters (nagelopen: geen SQL-injectie); invoer wordt overal gevalideerd.
- Links in de app zijn alleen `http(s)`, op de server **en** in de pagina (`safeHref`); de "ga naar website"-redirect nodigt nooit
  uit tot andere schema's of vrij gekozen adressen.
- De server haalt alleen **publieke webadressen** op (geen `localhost`, geen intranet, geen cloud-metadata-adressen, geen vreemde poorten):
  `src/worker/lib/url-safety.ts`, gebruikt voor evenementenbronnen en het zoeken van contactgegevens.
- Betaalde of externe aanroepen zijn begrensd: Street View (cache + per-IP-limiet + 12 batches/uur voor beheerders), evenementenbronnen (20 per uur).
- Avatar-uploads worden op hun **echte bytes** gecontroleerd, niet op wat de browser zegt.
- Foutenlogs bevatten geen geheimen (uitnodigingstokens worden eruit gehaald).

### Bibliotheken en bouwstraat

- Productie-bibliotheken met bekende kwetsbaarheden zijn bijgewerkt (Hono 4.13.24, React Router 7.18.7).
  **Nog open:** `zod` 3.x (geheugenverbruik bij gigantische lijsten). Er is geen veilige 3.x-versie; een sprong naar 4 is groot. Omdat
  **verzoeken nu maximaal 64 KB** zijn is dit probleem in de praktijk niet uit te buiten.
- Dependabot stelt maandelijks **één gebundelde** update voor (alleen kleine versies; grote versiesprongen worden bewust niet automatisch
  voorgesteld) en **beveiligingsupdates** komen apart binnen zodra je ze aanzet (zie hieronder). De CI-controle (typecheck, lint, tests,
  build, beveiligingstests) moet groen zijn voor je iets samenvoegt.
- De CI-job heeft alleen leesrechten op de repository; de deploy-stap werkt pas met de Cloudflare-sleutels in GitHub.
- Geen geheimen in de repository of de geschiedenis (gecontroleerd op sleutels, tokens, privésleutels).

## 2. Limieten (rate limits) in één overzicht

Tellers staan in KV (venster in minuten tussen haakjes); "lokaal" = per serverinstantie, zonder KV.

| Waar | Limiet |
|---|---|
| Inloggen | 10 / IP (10) · 6 / account+IP (10) · 40 / account (10) |
| Aanmelden | 5 / IP (10) |
| Wachtwoord vergeten | 5 / IP (15) · 3 / e-mailadres (60) · reset 15 / IP (15) |
| Wachtwoord-, e-mail-, verwijder-check (ingelogd) | 6 / gebruiker (15), gedeeld |
| Uitnodigingscode groep | 20 / gebruiker (10) · 60 / IP (10) |
| Chat 30/min · groepen 20/u · meldingen 20/u · supporttickets 10/u · supportberichten 30/u · contactformulier 5/u/IP · avatar 10/u | |
| Beheer: inloggen | 12 / IP · 8 / account+IP · 60 / account (10) |
| Beheer: code-stap | 10 / IP+account (5) · 40 / account (15) |
| Klik-redirect 120/min/IP · Street View 60/min/IP · catalogus-API 120/10 min/gebruiker (lokaal) | |
| File Manager schrijven 60/10 min · lezen 120/10 min (lokaal) | |

## 3. Wat alleen de eigenaar kan instellen

Dit zijn instellingen **buiten de code**. Elke stap is klein; samen maken ze het verschil.

### Cloudflare (dashboard.cloudflare.com → vibin.be)

1. **SSL/TLS → Edge Certificates**: *Always Use HTTPS* aan, *Minimum TLS Version* = 1.2, *Automatic HTTPS Rewrites* aan. (De code stuurt http al
   door; dit vangt het ook vóór de Worker op.)
2. **Security → WAF → Managed rules**: de Cloudflare Managed Ruleset aan zetten (en OWASP Core Ruleset op "Medium").
3. **Security → Bots → Bot Fight Mode** aan.
4. **Security → WAF → Rate limiting rules**: een regel voor `/api/auth/*` en `/api/admin/auth/*` (bv. 20 verzoeken per minuut per IP → blokkeren
   10 minuten). Dit werkt als tweede laag náást de limieten in de code.
5. **DNS → Settings → DNSSEC** aan en de getoonde DS-gegevens bij je domeinregistrar invullen.
6. **DNS**: voeg een **CAA**-record toe (optioneel) en maak de **DMARC**-regel strenger (zie hieronder).
7. **Email → Email Routing**: zorg dat `security@`, `privacy@`, `hello@`, `contact@vibin.be` naar een mailbox gaan die gelezen wordt.
8. **Workers → vibin → Settings → Domains & Routes**: controleer dat alleen `vibin.be` staat (het `workers.dev`-adres verdwijnt bij
   de volgende uitrol vanzelf).
9. **Profiel → API Tokens**: het token dat voor de database-update werd gebruikt **intrekken**.
10. **Account → Members**: zet bij elk account **tweestapsverificatie** aan (liefst een hardwaresleutel).

### E-mail tegen vervalsing (DNS-records)

Nu staat DMARC op `p=none` (alleen kijken). Maak het in twee stappen strenger, zodat niemand mails kan versturen die "van vibin.be" lijken:

1. Eerst: `_dmarc.vibin.be` TXT → `v=DMARC1; p=none; rua=mailto:dmarc@vibin.be; adkim=r; aspf=r` en 2 weken de rapporten lezen (gebruik een adres dat je echt leest; `dmarc@vibin.be` moet dan ook doorgestuurd worden).
2. Dan: `v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@vibin.be` en later `p=reject`.

(Verzenden loopt via Resend met DKIM op `resend._domainkey.vibin.be` en SPF op `send.vibin.be`: dat is al ingesteld en klopt.)

### GitHub (github.com/kobejanssen26-wq/Vibin)

- **Tweestapsverificatie** op je eigen GitHub-account.
- *Settings → Code security*: **Dependabot alerts** en **Dependabot security updates** aan; **Secret scanning** aan als het beschikbaar is.
- *Settings → Branches*: een **branch protection**-regel op `main` (alleen via pull request, CI moet groen zijn) zodra je met meer mensen werkt.
- Het **GitHub-token voor de File Manager**: alleen deze repository, alleen *Contents: read & write*, met een vervaldatum.
- *Settings → Environments → production*: zet `CLOUDFLARE_API_TOKEN` en `CLOUDFLARE_ACCOUNT_ID` pas als je wil dat GitHub zelf live zet.

## 4. Hoe het getest wordt

| Test | Wat het bewijst |
|---|---|
| `npx vitest run` | Koppen/CSP, doorverwijzingen, groottelimieten, content-type, afbeeldingscontrole, adressen die niet opgehaald mogen worden, rechtenregels, pad-regels |
| `node tests/web-security.mjs` | Draait een echte Worker in *staging*-modus: koppen op elk soort antwoord, begrensde logins (en dat de eigenaar niet buitengesloten kan worden), wachtwoord-teller, uitnodigingscodes, geschorste accounts, eenmalige codes, herstelcode-race, eigen sessies, auditlog, link zonder geheim in het pad |
| `node tests/developer-access.mjs` | Rollen, uitnodigingen, authenticator-regels, File Manager (review-tak), Documenten-rechten, bestandsniveaus (eigenaar / beheerder / developer) |
| `node tests/admin-auth.mjs`, `admin-security.mjs`, `integration.mjs`, `outreach.mjs`, `swipe.mjs`, `preview-access.mjs` | Bestaande suites blijven slagen |
| `node tests/developer-access-ui.mjs` | De schermen in een echte browser (ook: geen CSP-fouten in de console) |
| CI op GitHub | Alles hierboven (behalve de browsertest) bij elke wijziging |

## 5. Wat bewust nog niet is gedaan

| Punt | Waarom nog niet | Risico |
|---|---|---|
| Wachtwoord opnieuw invoeren vóór gevoelige acties van de eigenaar ("step-up") | Vraagt een nieuw scherm; de eigenaar is al beschermd met tweestapsverificatie, eenmalige codes en korte sessies (12 u) | Laag |
| `__Host-` voorvoegsel op cookies | Zou alle bestaande sessies ongeldig maken; beschermt tegen cookie-injectie vanaf een andere subdomein | Laag |
| Controle van gelekte wachtwoorden (Have I Been Pwned) | Extra externe aanroep per aanmelding | Laag |
| `zod` 4 | Grote codewijziging; probleem al ingeperkt door de groottelimiet | Laag |
| Vaste back-uproutine van de database | Alleen te doen met de accounttoegang van de eigenaar (`wrangler d1 export`) | Middel: doe dit vóór de lancering |
| Automatisch opruimen van oude statistiek- en foutgegevens | Zie `documents/policies/data-retention-schedule.md` | Privacy, geen hack |
