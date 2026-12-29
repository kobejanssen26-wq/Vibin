# De beginpagina (het "binnenkort"-scherm)

Zolang de site in **binnenkort-modus** staat (Admin → Settings), ziet iedereen die op vibin.be komt deze pagina in plaats van de app.

## Wat erop staat

Bewust heel weinig. VIBIN zit in een beginfase en kan nog van richting veranderen, dus de pagina legt **niet uit wat VIBIN is** en belooft niets over het product.

- De kop "VIBIN is nog in de maak." en één eerlijke zin: "We zijn bezig om van een idee een concept te maken."
- Een e-mailveld met de knop **Blijf op de hoogte**.
- Een klein formulier voor bedrijven en organisatoren ("Ben je een bedrijf of organisator?").
- De voettekst met privacy, voorwaarden, contact, en onderaan de **toegangscode** voor je team ("Heb je een toegangscode?"). Bezoekers merken die niet.
- Heb je bij Settings een eigen bericht ingevuld voor de binnenkort-modus, dan staat dat in een kader bovenaan. Het standaardbericht wordt niet getoond.

Het adres `/` geeft een gewone, werkende pagina (status 200): advertentieplatforms keuren dat goed en een gedeelde link krijgt een voorbeeldafbeelding. Elk ander adres (bv. `/groups/abc`) toont dezelfde pagina met status 503 en
"niet indexeren". De privacyverklaring (`/privacy`) en de voorwaarden (`/terms`) blijven leesbaar. Na het aan- of uitzetten van de binnenkort-modus duurt het hooguit 15 seconden voor de pagina verschijnt of de echte app het overneemt.

> **Zelf bekijken:** ben je ingelogd als beheerder (Admin), dan zie je op vibin.be altijd de echte site, nooit deze pagina. Open vibin.be daarom in een **privévenster** (of een andere browser).

**De tekst veranderen** kan alleen in de code (`src/worker/lib/landing-page.ts`): vraag het aan Claude. Voor een tijdelijk bericht (bv. "We zijn terug op 1 maart") gebruik je Admin → Settings.

## Waarom hij er niet "AI-gemaakt" uitziet

Onderzoek (december 2026, o.a. [21st.dev](https://21st.dev/blog/website-not-look-ai-generated), [925 Studios](https://www.925studios.co/blog/ai-slop-design-tells),
[Dynatrace style guide](https://styleguide.dynatrace.com/docs/best-practices/remove-ai-writing-patterns-from-content), [Kosta Canatselis](https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c))
noemt steeds dezelfde kenmerken. Ze komen uit de standaardkeuzes van AI-hulpmiddelen en sjablonen:

- **Ontwerp:** paars-blauwe verlopen en gloed, drie gelijke afgeronde kaartjes met pictogrammetjes, overal hetzelfde standaardlettertype, alles even afgerond en even groot, een verzonnen
  productplaatje, overal dezelfde fade-in, en de standaardopbouw kop, drie voordelen, stappen, oproep.
- **Tekst:** een kop die bij elk bedrijf zou passen ("Eindelijk een ... waar ..."), dure woorden, opsommingen van drie, gedachtestreepjes, beloftes zonder bewijs, een algemene knop ("Aan de slag").

De pagina heeft daarom: één smalle kolom links uitgelijnd, platte kleuren (alleen de merkkleuren), geen verloop, schaduw, gloed, kaartjes, pictogrammen of beweging, geen telefoonplaatje,
een kop die alleen over VIBIN kan gaan, knoppen die zeggen wat ze doen ("Blijf op de hoogte", "Neem contact met me op"), en geen beloftes die niet kloppen als VIBIN verandert.
`src/worker/lib/landing-page.test.ts` bewaakt dat: de test faalt zodra zulke dingen terugkomen.

## Aanmelden: wat wordt bewaard

Per aanmelding (Admin → **Aanmeldingen**):

| Wat | Voorbeeld |
|---|---|
| E-mailadres (kleine letters) | `jan@gmail.com` |
| Wanneer | 29 dec. 2026, 13:53 |
| Via welke advertentie of link (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) | `instagram`, `lancering` |
| Van welke site de bezoeker kwam (alleen de naam, nooit het hele adres) | `l.instagram.com` |
| Welke versie van de melding naast het formulier stond | `landing-2026-12-v2` |

Niet bewaard: IP-adres, toestel, cookies. Het formulier zet **geen** cookies. Een bedrijf geeft daarnaast zelf op: bedrijfsnaam, naam, website en een bericht.
Verander je de tekst naast het formulier, verhoog dan `CONSENT_VERSION` in `src/worker/lib/signups.ts`.

Regels van de aanmeldroute (`POST /api/waitlist`):

- Hetzelfde e-mailadres twee keer geeft geen dubbele rij, en het antwoord is identiek: niemand kan zo nagaan wie er op de lijst staat.
- Een verborgen veld vangt robots: zij krijgen een "gelukt", maar er wordt niets bewaard.
- Vanaf één toestel mogen er **6 pogingen per 10 minuten**; komen er in één uur meer dan **1.500** aanmeldingen binnen, dan wordt de rest geweigerd (dat zijn geen mensen).
- Een bedrijf dat nog eens schrijft krijgt zijn nieuwe bericht **bij** het oude gezet en staat weer op "Nieuw".
- Er wordt **geen** bevestigingsmail gestuurd. Een bedrijf dat schrijft geeft jou wel een mail (naar `SUPPORT_EMAIL`, anders `EMAIL_FROM`, anders hello@vibin.be), zodra e-mail op de site is ingesteld.
- Tekst die bezoekers typen wordt altijd schoongemaakt (onzichtbare tekens weg, lengte beperkt). In een CSV-bestand krijgt tekst die met `=`, `+`, `-` of `@` begint een apostrof ervoor, zodat Excel hem nooit als formule uitvoert.
- Wordt de lijst ooit vol met onzin (spam), dan kan er een controle van Cloudflare (Turnstile) voor het formulier bij.

## Wat jij ermee doet (Admin → Aanmeldingen)

Alleen de **eigenaar** ziet deze pagina.

- **Cijfers:** hoeveel mensen op de lijst staan, hoeveel bedrijven schreven, hoeveel bezoeken de pagina kreeg en welk deel zich aanmeldde. Per advertentie: bezoeken, aanmeldingen en het deel dat zich aanmeldt.
- **Link voor je advertentie:** kies het platform en geef de campagne een naam. Je krijgt een link zoals `https://vibin.be/?utm_source=instagram&utm_medium=advertentie&utm_campaign=lancering`. Gebruik **voor elke advertentie een eigen campagnenaam**.
- **Wachtlijst en Bedrijven** als twee tabbladen, met zoeken. Bij een bedrijf kun je **"Zet in Bedrijven & Partners"** kiezen (status *prospect*, bericht in de notities, contactpersoon erbij), "Markeer als afgehandeld" of verwijderen.
- **Downloaden (CSV)** voor Excel, **Verwijderen** per persoon, en **Alles wissen…** per tabblad (typ het woord WISSEN). Alles staat in het logboek, nooit met e-mailadressen.

De lijst mail je zelf (bv. bij de lancering) met een mailprogramma met uitschrijflink, bv. Mailchimp of Brevo. VIBIN stuurt zelf geen mails naar de lijst.
Bewaar de lijst niet langer dan nodig: na de lancering en je bericht wis je hem met **Alles wissen…**.

## Advertenties: wat wel en niet gemeten wordt

- Gemeten wordt met **tellers op de server**: per dag en per advertentie hoeveel mensen de pagina openden. Geen cookies, geen persoon. Robots, linkvoorbeelden (WhatsApp, Facebook) en controleprogramma's tellen niet mee.
  Je eigen bezoeken wel: open de pagina dus niet tientallen keren via de link van je advertentie.
- Er zit **geen** Facebook-pixel of Google-tag in de pagina. De privacyverklaring zegt dat VIBIN geen advertentietrackers van derden gebruikt, en met zo'n pixel hoort er een cookiebanner bij.
- Iedereen kan zelf tags in een adres verzinnen (`?utm_campaign=...`). Per dag worden daarom hooguit **200 verschillende advertenties** apart bijgehouden; de rest telt samen als "(overig)".
- Cloudflare probeert soms een eigen meetscript in de pagina te zetten. De beveiligingsregels van de site blokkeren dat (dat was altijd al zo).

## Als de aanmeldtabel er nog niet is

De pagina zelf werkt altijd. De aanmeldingen komen in twee tabellen (`signups`, `landing_daily`, migratie `0022_signups.sql`); `deploy.bat` voert die migratie uit vóór hij de site online zet.

## Als je live gaat

Zet je de binnenkort-modus uit (Admin → Settings), dan neemt de echte app het over. De lijst blijft bewaard zolang jij hem niet wist, en de aanmeldroute blijft werken.

## Cloudflare-limieten (belangrijk bij veel advertenties)

Het gratis Cloudflare-plan staat 100.000 verzoeken per dag toe. Eén bezoek aan de pagina kost ongeveer 3 verzoeken (pagina, script, pictogram), dus ruim **30.000 bezoekers per dag** passen erin.
Verwacht je meer, neem dan het betaalde plan (ongeveer 5 dollar per maand).

## Voor ontwikkelaars

| Wat | Waar |
|---|---|
| De pagina (HTML, CSS en het kleine script) | `src/worker/lib/landing-page.ts` |
| Aanmelden: opschonen, bewaren, cijfers, CSV | `src/worker/lib/signups.ts` |
| De openbare aanmeldroute | `src/worker/routes/waitlist.ts` (`POST /api/waitlist`: JSON van het script, of een gewoon formulier zonder JavaScript) |
| De beheerroute (alleen eigenaar) | `src/worker/routes/admin-signups.ts` (`/api/admin/cc/signups`) |
| De beheerpagina | `src/client/admin/pages/Signups.tsx` |
| Waarom `/` status 200 geeft en de rest 503 | `landingResponse` en `app.all("*")` in `src/worker/index.ts` |
| Tabellen | `src/worker/db/schema.ts` (`signups`, `landing_daily`), `migrations/0022_signups.sql` |

Het script (`LANDING_JS`) staat in een eigen bestand op `/landing-<vingerafdruk>.js`, want de beveiligingsregels van de site (`script-src 'self'`) staan geen inline script toe. De pagina laadt niets van andere sites.

**Tests:** `src/worker/lib/signups.test.ts` en `landing-page.test.ts` (opschonen, escaping, kleine pagina, geen "AI-kenmerken"), `tests/landing-api.mjs` (de hele keten met aanvalspogingen, rechten, export, tellers) en
`tests/landing-ui.mjs` (browser: computer en telefoon vanaf 320 px, zonder JavaScript, toetsenbord, bedrijfsformulier, de beheerpagina).
