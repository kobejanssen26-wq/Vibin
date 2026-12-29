# De beginpagina (het "binnenkort"-scherm)

Zolang de site in **binnenkort-modus** staat (Admin → Settings), ziet iedereen die op vibin.be komt deze pagina in plaats van de app.
Sinds december 2026 is dat geen kaal "coming soon"-scherm meer, maar een echte pagina om advertenties naartoe te sturen.

## Wat een bezoeker ziet

- **Bovenaan:** de belofte ("Eindelijk een plan waar iedereen zin in heeft"), een uitleg in twee zinnen en meteen het **e-mailveld** om je op de lijst te zetten.
  Op een telefoon staat dat veld zonder scrollen in beeld. Rechts (of eronder op een telefoon) een voorbeeld van hoe VIBIN eruitziet, getekend met HTML en CSS.
- **Zo werkt het** (drie stappen en de soorten activiteiten), **waarom groepen erbij blijven** (de drie sterke punten van VIBIN), **de eerste steden**.
- **Voor bedrijven en organisatoren:** een kort formulier (bedrijf, naam, e-mail, website, wat je aanbiedt). Zo kunnen bedrijven die je advertentie zien contact zoeken.
- **Veelgestelde vragen**, een tweede aanmeldveld onderaan, en een voettekst met privacy, voorwaarden en contact.
- De **toegangscode** voor je team zit onderaan in de voettekst ("Heb je een toegangscode?"): bezoekers merken er niets van.
- Heb je bij Settings een eigen bericht ingevuld voor de binnenkort-modus, dan staat dat in een balkje bovenaan. Het standaardbericht wordt niet getoond.

**Wat de computer doet:** het adres `/` geeft een gewone, werkende pagina (status 200), dus advertentieplatforms keuren hem goed en een gedeelde link krijgt
een voorbeeldafbeelding. Elk ander adres (bv. `/groups/abc`) toont dezelfde pagina met status 503 en "niet indexeren". De privacyverklaring (`/privacy`) en de voorwaarden
(`/terms`) blijven gewoon leesbaar, want het aanmeldveld verwijst ernaar.

> Na het aan- of uitzetten van de binnenkort-modus duurt het **hooguit 15 seconden** voor de pagina verschijnt of de echte app het overneemt.

> **Zelf bekijken:** ben je ingelogd als beheerder (Admin), dan zie je op vibin.be altijd de echte site, nooit deze pagina. Open vibin.be daarom in een **privévenster** (of een andere browser) om te zien wat bezoekers zien.

## Aanmelden: wat wordt bewaard

Per aanmelding (Admin → **Aanmeldingen**):

| Wat | Voorbeeld |
|---|---|
| E-mailadres (kleine letters) | `jan@gmail.com` |
| Wanneer | 29 dec. 2026, 13:53 |
| Via welke advertentie of link (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) | `instagram`, `lancering` |
| Van welke site de bezoeker kwam (alleen de naam, nooit het hele adres) | `l.instagram.com` |
| Welke versie van de melding naast het formulier stond | `landing-2026-12-v1` |

Niet bewaard: IP-adres, toestel, cookies. Het aanmeldformulier zet **geen** cookies.
Een bedrijf geeft daarnaast zelf op: bedrijfsnaam, naam, website en een bericht.

Regels van de aanmeldroute (`POST /api/waitlist`):

- Hetzelfde e-mailadres twee keer geeft geen dubbele rij, en het antwoord is identiek: niemand kan zo nagaan wie er op de lijst staat.
- Een verborgen veld vangt robots: zij krijgen een "gelukt", maar er wordt niets bewaard.
- Vanaf één toestel mogen er **6 aanmeldpogingen per 10 minuten**; als er in één uur meer dan **1.500** aanmeldingen binnenkomen, wordt de rest geweigerd (dat zijn geen mensen).
- Wordt de lijst ooit vol met onzin (spam van robots), dan kan er een controle van Cloudflare (Turnstile) voor het formulier bij. Nu zorgen het verborgen veld en de limieten ervoor dat het zelden meer dan een nuisance wordt.
- Een bedrijf dat nog eens schrijft krijgt zijn nieuwe bericht **bij** het oude gezet en staat weer op "Nieuw"; er gaat niets verloren en er komt geen dubbele rij.
- Er wordt **geen** bevestigingsmail gestuurd. De tekst naast het formulier belooft alleen "we laten het je weten als VIBIN live gaat".
- Een bedrijf dat schrijft geeft jou wel een mail (naar `SUPPORT_EMAIL`, anders `EMAIL_FROM`, anders hello@vibin.be), zodra e-mail op de site is ingesteld. Anders zie je het in Admin → Aanmeldingen.
- Tekst die bezoekers typen wordt altijd schoongemaakt (onzichtbare tekens weg, lengte beperkt) voordat hij wordt bewaard, getoond of in een CSV-bestand gezet.
  In een CSV-bestand krijgt tekst die met `=`, `+`, `-` of `@` begint een apostrof ervoor, zodat Excel hem nooit als formule uitvoert.

## Wat jij ermee doet (Admin → Aanmeldingen)

- **Cijfers:** hoeveel mensen op de lijst staan (vandaag, deze week), hoeveel bedrijven er schreven, hoeveel bezoeken de pagina kreeg en welk deel zich aanmeldde.
- **Waar komen ze vandaan?** Per advertentie: bezoeken, aanmeldingen en het deel dat zich aanmeldt. Zo zie je welke advertentie werkt en welke geld kost zonder iets op te leveren.
- **Link voor je advertentie:** kies het platform en geef de campagne een naam. Je krijgt een link die je in je advertentie plakt, bv.
  `https://vibin.be/?utm_source=instagram&utm_medium=advertentie&utm_campaign=lancering`. Gebruik **voor elke advertentie een eigen campagnenaam**.
- **Wachtlijst en Bedrijven** als twee tabbladen, met zoeken. Bij een bedrijf kun je **"Zet in Bedrijven & Partners"** kiezen: er wordt een bedrijf (status *prospect*) aangemaakt met het
  bericht in de notities en een contactpersoon, en de aanvraag staat daarna op "Afgehandeld". Je kunt ook gewoon "Markeer als afgehandeld" kiezen of de aanvraag verwijderen.
- **Downloaden (CSV):** de wachtlijst of de bedrijven als bestand dat in Excel opent. Elke download staat in het logboek.
- **Alles wissen…** (per tabblad): wist de hele wachtlijst of alle aanvragen van bedrijven, nadat je het woord WISSEN hebt getypt. Handig na de lancering (de lijst hoeft niet langer bewaard te worden) of als de lijst vol onzin staat. Download eerst de CSV als je de lijst nog nodig hebt.
- **Verwijderen:** vraagt iemand om zijn of haar gegevens te wissen (privacy@vibin.be), verwijder dan de rij hier. Dat is definitief en komt in het logboek, zonder het e-mailadres.

Alleen de **eigenaar** ziet deze pagina en kan deze gegevens ophalen. Ook beheerders en developers met veel rechten komen er niet bij.

## Mailen naar de lijst

VIBIN verstuurt zelf **geen** mails naar de wachtlijst. Wil je de lijst mailen (bv. bij de lancering), download dan de CSV en gebruik daarvoor een mailprogramma
met een uitschrijflink (bv. Mailchimp, Brevo). Daarbij gelden de gewone regels: alleen mailen over wat er beloofd is (de lancering), elke mail met een uitschrijflink,
en wie zich uitschrijft of laat verwijderen, haal je ook bij je mailprogramma weg.

## Advertenties: wat wel en niet gemeten wordt

- Gemeten wordt met **tellers op de server**: per dag en per advertentie hoeveel mensen de pagina openden. Geen cookies, geen persoon.
  Robots, linkvoorbeelden (WhatsApp, Facebook) en controleprogramma's tellen niet mee. Je eigen bezoeken wel (je bent ook een mens): open de pagina dus niet tientallen keren via de link van je advertentie.
- Er zit **geen** Facebook-pixel of Google-tag in de pagina. De privacyverklaring zegt dat VIBIN geen advertentietrackers van derden gebruikt, en met zo'n pixel hoort er een
  cookiebanner bij. Wil je dat later toch (bv. om advertenties automatisch te optimaliseren op aanmeldingen), dan is dat een aparte stap: eerst de privacyverklaring aanpassen en een toestemmingsbanner toevoegen.
- Iedereen kan zelf tags in een adres verzinnen (`?utm_campaign=…`). Per dag worden daarom hooguit **200 verschillende advertenties** apart bijgehouden; de rest telt samen als "(overig)".
- "Aanmeldingen per bezoek" kan ontbreken (een streepje) als er meer aanmeldingen dan bezoeken zijn, bv. bij de allereerste dag nadat de teller is aangezet.

## Wat als de aanmeldtabel er nog niet is?

De pagina zelf werkt altijd. De aanmeldingen komen in twee nieuwe tabellen (`signups`, `landing_daily`, migratie `0022_signups.sql`). `deploy.bat` voert die migratie automatisch uit vóór hij de site online zet.
Staat de nieuwe versie online zonder dat de migratie is uitgevoerd, dan zegt het formulier vriendelijk dat er iets misging, en Admin → Aanmeldingen zegt dat de tabel nog ontbreekt.

## Als je live gaat

Zet je de binnenkort-modus uit (Admin → Settings), dan neemt de echte app het over. De lijst blijft bewaard (Admin → Aanmeldingen) zolang jij hem niet verwijdert, en de aanmeldroute blijft werken.
Bewaar de lijst niet langer dan nodig: na de lancering en het versturen van je bericht wis je de wachtlijst met **Alles wissen…**. De privacyverklaring belooft dat adressen bewaard worden tot je laat weten dat VIBIN open is, of tot iemand vraagt ze te verwijderen.

## Cloudflare-limieten (belangrijk bij veel advertenties)

Het gratis Cloudflare-plan staat 100.000 verzoeken per dag toe. Eén bezoek aan de beginpagina kost ongeveer 3 tot 5 verzoeken (pagina, script, pictogrammen), dus ruim **20.000 bezoekers per dag** passen erin.
Verwacht je meer, neem dan het betaalde plan van Cloudflare (ongeveer 5 dollar per maand).

## Voor ontwikkelaars

| Wat | Waar |
|---|---|
| De pagina (HTML, CSS en het kleine script) | `src/worker/lib/landing-page.ts` (alle tekst staat daar; hij is Nederlands) |
| Aanmelden: opschonen, bewaren, cijfers, CSV | `src/worker/lib/signups.ts` |
| De openbare aanmeldroute | `src/worker/routes/waitlist.ts` (`POST /api/waitlist`: JSON van het script, of een gewoon formulier zonder JavaScript) |
| De beheerroute (alleen eigenaar) | `src/worker/routes/admin-signups.ts` (`/api/admin/cc/signups`) |
| De beheerpagina | `src/client/admin/pages/Signups.tsx` |
| Waarom `/` status 200 geeft en de rest 503 | `landingResponse` en `app.all("*")` in `src/worker/index.ts` |
| Tabellen | `src/worker/db/schema.ts` (`signups`, `landing_daily`), `migrations/0022_signups.sql` |

Het script (`LANDING_JS`) staat in een eigen bestand op `/landing-<vingerafdruk>.js`, want de beveiligingsregels van de site (`script-src 'self'`) staan geen inline script toe.
De vingerafdruk verandert mee met de inhoud, dus niemand houdt een oud script vast. De pagina laadt niets van andere sites (alleen de deellink naar WhatsApp).

**Tests:** `src/worker/lib/signups.test.ts` en `landing-page.test.ts` (opschonen, escaping, geen inline script), `tests/landing-api.mjs` (de hele keten met aanvalspogingen, rechten, export, tellers) en
`tests/landing-ui.mjs` (browser: computer en telefoon vanaf 320 px, zonder JavaScript, toetsenbord, bedrijfsformulier, de beheerpagina).
