# De beginpagina (het "binnenkort"-scherm)

Zolang de site in **binnenkort-modus** staat (Admin → Settings), ziet iedereen die op vibin.be komt deze pagina in plaats van de app.

## Wat erop staat

Eén scherm in de donkere VIBIN-kleuren, in de stijl van de "blijf op de hoogte"-pagina's van andere sites: één boodschap, één actie. **De pagina is standaard in het Engels** (besluit van de eigenaar, december 2026). Onderaan kies je een andere taal: **Nederlands, Français of Deutsch** (`?lang=nl`, `?lang=fr`, `?lang=de`). De gekozen taal blijft bij het aanmelden bewaard, zodat ook de welkomstmail in die taal komt. Zonder keuze is de pagina Engels (ook voor wie een Nederlandse browser heeft: dat is het besluit van de eigenaar); een onbekende taal wordt Engels.
Bewust heel weinig tekst: VIBIN zit in een beginfase en kan nog van richting veranderen, dus de pagina legt **niet uit wat VIBIN is** en belooft niets over het product.

- Het logo staat bovenaan zoals in de merkbestanden (de lichte bol onderin de V). Bij het laden tekent het logo zich één keer en valt de bol in de V; daarna blijft het stil staan. Twee grote, vage V's (ook met hun bol onderin) drijven langzaam in de hoeken.
- De kop "VIBIN is still in the making." en één eerlijke zin: "We're turning an idea into a concept."
- Een e-mailveld met de knop **Keep me posted**. Na het aanmelden een bedankje met een vlaag confetti (niet voor wie minder beweging heeft ingesteld).
- Daaronder twee dingen, allebei optioneel en kort: **"Bring your friends"** (een deelknop: WhatsApp, delen of de link kopiëren, met de zin "Doing this soon with your group? Share it now so they can get in earlier too") en **twee korte vragen**: waar heb je met vrienden zin in (negen vakjes om aan te tikken) en welke activiteit wil je zeker in de app zien (één regel). Wie niet antwoordt, is niets kwijt. Dezelfde vragen staan ook als link in de welkomstmail.
- **Bewust niet:** een "je staat op plaats 4.211 in de rij"-nummer. Dat voelt als een wachtkamer en past niet bij een serieus merk (besluit van de eigenaar). Wel wordt elke aanmelding bewaard met datum **en** tijd, zodat je later precies ziet wie de eerste 50 waren (Aanmeldingen → *Eerste 50*).
- Onder één regel ("Are you a business or an organiser?") het **ingeklapte** formulier voor bedrijven (knop **Get in touch**), met het adres **contact@vibin.be**.
- De voettekst met privacy, voorwaarden, contact en de **toegangscode** voor je team ("Have an access code?"). Bezoekers merken die niet.
- Heb je bij Settings een eigen bericht ingevuld voor de binnenkort-modus, dan staat dat in een kader bovenaan. Het standaardbericht wordt niet getoond.

Het adres `/` geeft een gewone, werkende pagina (status 200): advertentieplatforms keuren dat goed en een gedeelde link krijgt een voorbeeldafbeelding. Elk ander adres (bv. `/groups/abc`) toont dezelfde pagina met status 503 en
"niet indexeren". De privacyverklaring (`/privacy`) en de voorwaarden (`/terms`) blijven leesbaar. Na het aan- of uitzetten van de binnenkort-modus duurt het hooguit 15 seconden voor de pagina verschijnt of de echte app het overneemt.

> **Zelf bekijken:** ben je ingelogd als beheerder (Admin), dan zie je op vibin.be altijd de echte site, nooit deze pagina. Open vibin.be daarom in een **privévenster** (of een andere browser).
>
> **Naar het beheer:** typ `vibin.be/admin` in de adresbalk. Er staat bewust geen linkje op de pagina.

**De tekst veranderen** kan alleen in de code (`src/worker/lib/landing-page.ts`): vraag het aan Claude. Voor een tijdelijk bericht (bv. "We zijn terug op 1 maart") gebruik je Admin → Settings.

**Het e-mailadres** staat op één plek in de code (`CONTACT_EMAIL` in `src/worker/lib/signups.ts`). Of mail naar dat adres aankomt, hangt af van je mailinstellingen (bv. Cloudflare Email Routing): een willekeurig woord vóór de @
werkt alleen met een "catch-all"; anders moet elk adres eerst bestaan. Stuur dus na een wijziging een testmail. Een bedrijf dat via het formulier schrijft, geeft jou een mail op `SUPPORT_EMAIL`, anders op `contact@vibin.be` (zodra e-mail op de site is ingesteld).

## Waarom hij zo is

**Eerste onderzoek (wat doet een site "AI-gemaakt" lijken?)** [21st.dev](https://21st.dev/blog/website-not-look-ai-generated), [925 Studios](https://www.925studios.co/blog/ai-slop-design-tells),
[Dynatrace style guide](https://styleguide.dynatrace.com/docs/best-practices/remove-ai-writing-patterns-from-content) en [Kosta Canatselis](https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c)
noemen steeds dezelfde kenmerken: paars-blauwe verlopen en gloed, drie gelijke afgeronde kaartjes met pictogrammen, een verzonnen productplaatje, een kop die bij elk bedrijf zou passen ("Eindelijk een ... waar ..."),
dure woorden, opsommingen van drie, gedachtestreepjes, een algemene knop ("Aan de slag") en de standaardopbouw kop, drie voordelen, stappen, oproep.

**Wat de eigenaar daarover zei:** het "AI-gemaakte" zat vooral in de **inhoud**: te veel uitleg, te veel een echte website. De kleuren en de beweging mochten blijven. Een tweede versie zonder kleur, beweging en
karakter (een witte pagina) was te saai. De huidige pagina houdt daarom de donkere merkkleuren en wat leven, en blijft **kort**.

**Tweede onderzoek (hoe zien andere "blijf op de hoogte"-pagina's eruit?)** Galerijen van [HubSpot](https://blog.hubspot.com/website/coming-soon-page) en [HTMLBurger](https://htmlburger.com/blog/coming-soon-pages-examples/) (16 voorbeelden bekeken)
plus de lessen van [SeedProd](https://www.seedprod.com/perfect-coming-soon-page) en [Elementor](https://elementor.com/blog/best-coming-soon-page-examples/): één boodschap en één actie, één e-mailveld,
een opvallende knop, een donkere achtergrond met één felle kleur, iets dat beweegt, en vaak grappige, eerlijke tekst ("Release date: probably in 2023"). Daar is de pagina op gebouwd.

Wat de pagina daarom **niet** heeft: uitleg over wat VIBIN is, kaartjes met pictogrammen, een verzonnen telefoonplaatje, verlopen of gloed, stockzinnen en dure woorden, opsommingen van drie, gedachtestreepjes, een algemene knop.
De knoppen zeggen wat ze doen ("Keep me posted", "Get in touch"). `src/worker/lib/landing-page.test.ts` bewaakt dat: de test faalt zodra zulke dingen terugkomen.

## Aanmelden: wat wordt bewaard

Per aanmelding (Admin → **Aanmeldingen**):

| Wat | Voorbeeld |
|---|---|
| E-mailadres (kleine letters) | `jan@gmail.com` |
| Wanneer | 29 dec. 2026, 13:53 |
| Via welke advertentie of link (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) | `instagram`, `lancering` |
| Van welke site de bezoeker kwam (alleen de naam, nooit het hele adres) | `l.instagram.com` |
| Welke versie van de melding naast het formulier stond | `landing-2026-12-v2` |
| De taal van de pagina (en dus van de welkomstmail) | `nl` |
| Optioneel: de vakjes die iemand aantikte en de activiteit die diegene wil zien | `sport, escape rooms` · "klimmen in een bos" |

Niet bewaard: IP-adres, toestel, cookies. Het formulier zet **geen** cookies. Een bedrijf geeft daarnaast zelf op: bedrijfsnaam, naam, website en een bericht.
Verander je de tekst naast het formulier, verhoog dan `CONSENT_VERSION` in `src/worker/lib/signups.ts`.

Regels van de aanmeldroute (`POST /api/waitlist`):

- Hetzelfde e-mailadres twee keer geeft geen dubbele rij, en het antwoord is identiek: niemand kan zo nagaan wie er op de lijst staat.
- Een verborgen veld vangt robots: zij krijgen een "gelukt", maar er wordt niets bewaard.
- Vanaf één toestel mogen er **6 pogingen per 10 minuten**; komen er in één uur meer dan **1.500** aanmeldingen binnen, dan wordt de rest geweigerd (dat zijn geen mensen).
- Een bedrijf dat nog eens schrijft krijgt zijn nieuwe bericht **bij** het oude gezet en staat weer op "Nieuw".
- Er wordt **geen** bevestigingsmail gestuurd. Een bedrijf dat schrijft geeft jou wel een mail (naar `SUPPORT_EMAIL`, anders contact@vibin.be), zodra e-mail op de site is ingesteld.
- Tekst die bezoekers typen wordt altijd schoongemaakt (onzichtbare tekens weg, lengte beperkt). In een CSV-bestand krijgt tekst die met `=`, `+`, `-` of `@` begint een apostrof ervoor, zodat Excel hem nooit als formule uitvoert.
- Wordt de lijst ooit vol met onzin (spam), dan kan er een controle van Cloudflare (Turnstile) voor het formulier bij.

## Wat jij ermee doet (Admin → Aanmeldingen)

Alleen de **eigenaar** ziet deze pagina.

- **Cijfers:** hoeveel mensen op de lijst staan, hoeveel bedrijven schreven, hoeveel bezoeken de pagina kreeg en welk deel zich aanmeldde. Per advertentie: bezoeken, aanmeldingen en het deel dat zich aanmeldt.
- **Link voor je advertentie:** kies het platform en geef de campagne een naam. Je krijgt een link zoals `https://vibin.be/?utm_source=instagram&utm_medium=advertentie&utm_campaign=lancering`. Gebruik **voor elke advertentie een eigen campagnenaam**.
- **Wat ze willen:** een overzicht van de aangetikte vakjes (met staafjes), de gewenste activiteiten (woordelijk, nieuwste eerst) en de talen. Alleen van wie antwoordde en nog op de lijst staat.
- **Volgorde en nummer:** de lijst heeft een kolom **Nr.** (de plaats in de rij, 1 = de eerste die zich aanmeldde) en de datum **met tijd tot op de seconde**. Kies *Oudste eerst*, of de knop **Eerste 50** voor de eerste uitnodigingsgolf op één pagina. De CSV is op dezelfde manier genummerd en gesorteerd.
- **Wachtlijst en Bedrijven** als twee tabbladen, met zoeken. Bij een bedrijf kun je **"Zet in Bedrijven & Partners"** kiezen (status *prospect*, bericht in de notities, contactpersoon erbij), "Markeer als afgehandeld" of verwijderen.
- **Downloaden (CSV)** voor Excel, **Verwijderen** per persoon, en **Alles wissen…** per tabblad (typ het woord WISSEN). Alles staat in het logboek, nooit met e-mailadressen.

De lijst mail je zelf (bv. bij de lancering) met een mailprogramma met uitschrijflink, bv. Mailchimp of Brevo. VIBIN stuurt zelf geen mails naar de lijst.
Bewaar de lijst niet langer dan nodig: na de lancering en je bericht wis je hem met **Alles wissen…**.

## De welkomstmail

Iedereen die zich op de wachtlijst zet, krijgt meteen een mail in **de taal van de pagina** (Engels, Nederlands, Frans of Duits; onderwerp bv. **You're on the VIBIN list**), met onderaan de links "deel met vrienden" en "beantwoord twee korte vragen" (de laatste link werkt alleen voor die ene persoon en kan niets anders openen): een bedankje, de zin dat de aanmelder **een week eerder binnen mag dan de rest** (de "early bird"), en onderaan een link om het adres weer te laten verwijderen.
De tekst staat in `src/worker/lib/signup-mail.ts` (de zin over de week eerder is één regel bovenaan: `EARLY_ACCESS_LINE`). In Admin → Aanmeldingen zie je de tekst ook onder "Bekijk de tekst van de mail".

- **Eén mail per persoon, nooit twee.** Aanmelden op hetzelfde adres nog eens doet niets. Bedrijven krijgen geen welkomstmail.
- **Ook wie al op de lijst stond**, krijgt hem: de cron (elke 30 minuten) mailt iedereen die hem nog niet had, 12 per keer, oudste eerst. Of klik op **Verstuur wachtende mails nu**. Mislukt het versturen, dan probeert de cron het tot vijf keer; daarna houdt hij op, en jij kunt het met dezelfde knop nog eens laten proberen.
- **Aan en uit:** de knop "Zet uit" bij Welkomstmail stopt alles (ook wat wacht). Met **Stuur een testmail naar mezelf** zie je precies wat mensen krijgen: dat gaat alleen naar het adres van je eigen account, nooit naar een ingetypt adres.
- **Afmelden:** de link in de mail (`/optout/s/…`) vraagt eerst een klik (mailprogramma's openen links om ze te controleren) en haalt het adres dan van de lijst. De regel blijft staan als "niet mailen": opnieuw aanmelden brengt niemand terug (zo kan niemand een ander weer toevoegen). Wil iemand er echt weer bij: verwijder de regel bij Aanmeldingen, dan kan hij zich opnieuw aanmelden. Afgemelden staan niet in de CSV en tellen niet mee voor "N mensen staan op de lijst".
- **Nepadressen** (`@example.com`, `.test`, …) worden overgeslagen, zodat je afzender niet wordt afgestraft voor mails die toch niet aankomen.
- **Nodig op de site:** `EMAIL_API_KEY` (staat er), `ENCRYPTION_KEY` (ondertekent de afmeldlink) en `APP_URL`. Ontbreekt de sleutel, dan staat er bij Aanmeldingen waarom niets verstuurd wordt, en gaat alles vanzelf de deur uit zodra hij er is. Op een testversie gaat er nooit echt iets de deur uit.
- Database: migratie `0023_signup_welcome.sql` (alleen kolommen erbij; `deploy.bat` voert hem uit).
- Tests: `tests/welcome-mail.mjs` (47 controles) en `src/worker/lib/signup-mail.test.ts`.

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

Het gratis Cloudflare-plan staat 100.000 verzoeken per dag toe. Eén eerste bezoek aan de pagina kost ongeveer 4 verzoeken (pagina, script, lettertype, pictogram), dus ongeveer **25.000 nieuwe bezoekers per dag** passen erin.
Verwacht je meer, neem dan het betaalde plan (ongeveer 5 dollar per maand).

## Voor ontwikkelaars

| Wat | Waar |
|---|---|
| De pagina (HTML, CSS en het kleine script) | `src/worker/lib/landing-page.ts` |
| Alle teksten in vier talen (pagina, mail, afmeldpagina, vragenpagina) | `src/worker/lib/landing-i18n.ts` |
| De vragenpagina (`/answers/<link>`) en de afmeldpagina | `src/worker/routes/signup-answers.ts`, `signup-optout.ts`, `signup-pages.ts` |
| Aanmelden: opschonen, bewaren, cijfers, CSV | `src/worker/lib/signups.ts` |
| De openbare aanmeldroute | `src/worker/routes/waitlist.ts` (`POST /api/waitlist`: JSON van het script, of een gewoon formulier zonder JavaScript) |
| De beheerroute (alleen eigenaar) | `src/worker/routes/admin-signups.ts` (`/api/admin/cc/signups`) |
| De beheerpagina | `src/client/admin/pages/Signups.tsx` |
| Waarom `/` status 200 geeft en de rest 503 | `landingResponse` en `app.all("*")` in `src/worker/index.ts` |
| Tabellen | `src/worker/db/schema.ts` (`signups`, `landing_daily`), `migrations/0022_signups.sql`, `0024_signup_language_answers.sql` (taal, antwoorden) |

**Waarom een bezoeker met een app-sessie toch kan aanmelden:** de app vraagt bij elke schrijfactie van een ingelogde gebruiker een CSRF-token (`withSession` in `src/worker/middleware/auth.ts`). Wie ook de app open heeft (of de eigenaar die test) kreeg daarom op de aanmeldpagina "Invalid or missing CSRF token". `/api/waitlist` en `/api/access` gebruiken de sessie niet en slaan die controle nu over (de same-origin-regel en de limieten blijven gelden). `tests/landing-api.mjs` [3b] test dat met een echte app-sessie.

Het script (`LANDING_JS`) staat in een eigen bestand op `/landing-<vingerafdruk>.js`, want de beveiligingsregels van de site (`script-src 'self'`) staan geen inline script toe. De pagina laadt niets van andere sites.

**Een taal erbij?** Voeg hem toe in `landing-i18n.ts` (`LANGS`, daarna `COPY`, `MAIL` en `PAGES`): de test `landing-i18n.test.ts` controleert dat in elke taal elke tekst bestaat.

**Tests:** `src/worker/lib/signups.test.ts` en `landing-page.test.ts` (opschonen, escaping, kleine pagina, geen "AI-kenmerken"), `tests/landing-api.mjs` (de hele keten met aanvalspogingen, rechten, export, tellers) en
`tests/landing-ui.mjs` (browser: computer en telefoon vanaf 320 px, zonder JavaScript, toetsenbord, bedrijfsformulier, de beheerpagina).
