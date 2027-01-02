# Grote controle van heel VIBIN (1 januari 2027)

Dit is geen advies van een advocaat. Laat de teksten en de open punten nog door een jurist nakijken.

## Kort antwoord

**De site en de app werken. Maar je kunt nog niet echt live: er staan 4 dingen open die alleen jij kunt oplossen.**

1. Je bedrijfsgegevens staan nergens op de site (geen naam, adres of ondernemingsnummer). Dat móét volgens de Belgische wet.
2. De mailadressen (`hello@`, `privacy@`, `security@`, `contact@`) moeten echt bij jou aankomen.
3. De naam "Vibin" is nog niet gecontroleerd in het merkenregister.
4. Een jurist moet de privacy- en voorwaardentekst nakijken.

Verder heb ik een aantal fouten gevonden en **zelf hersteld** (zie hieronder), en een korte lijst **belangrijke dingen om toe te voegen**. Het grootste punt was **het Frans: dat was maar voor een klein deel vertaald. Op jouw verzoek is het nu helemaal vertaald** (zie hieronder).

## Wat ik heb nagekeken

| Onderdeel | Hoe |
|---|---|
| De echte site vibin.be | Alle pagina's, beveiligingsinstellingen, zoekmachine-bestanden, cookies, DNS en mail-instellingen bekeken (alleen lezen) |
| De hele site in een echte browser | 171 schermen: 19 schermen × 3 talen (EN/NL/FR) × 3 formaten (telefoon, tablet, laptop), met een toegankelijkheidscontrole (WCAG 2.2 AA), fouten in de console, kapotte plaatjes, titels, koppen en ontbrekende vertalingen. **Voor de reparaties: 126 van de 171 schermen met iets; na de reparaties: 0.** Het testscript blijft bewaard: `tests/site-audit-ui.mjs` (draai het met `node tests/site-audit-ui.mjs` na `npm run build`) |
| Regels en wetten | Belgische en Europese regels voor websites, privacy, cookies, online platforms (DSA), toegankelijkheid, minderjarigen en de regels van Apple en Google |
| Vergelijking met grote bedrijven | Meetup, Eventbrite, Bumble, Tinder, Hinge, Airbnb en Doodle: welke pagina's en links hebben zij onderaan hun site |
| De app voor op de telefoon | De code, de instellingen en de winkelteksten |
| Database van de echte site | Alleen gelezen: foto's van de 669 activiteiten |
| Testen | Alle automatische tests opnieuw gedraaid (zie onderaan) |

## Wat ik hersteld heb

Dit gaat vanzelf live, ongeveer 12 minuten nadat het naar GitHub is gestuurd.

| Wat was er mis | Wat is nu anders |
|---|---|
| Op 9 pagina's (start, inloggen, aanmelden, wachtwoord vergeten, privacy, voorwaarden, contact, "niet gevonden", uitnodigingslink) kon een schermlezer niet naar het hoofdgedeelte springen | Elke pagina heeft nu een hoofdgedeelte |
| Het swipe-scherm had voor een schermlezer geen kop | Toegevoegd (onzichtbaar, alleen voor schermlezers) |
| Drie knoppen zeiden iets anders dan er stond ("Opnieuw beginnen", "Filters wijzigen", de taalknoppen EN/NL). Wie met spraak bedient ("klik EN") kwam er niet doorheen | De gesproken naam begint nu met de zichtbare tekst |
| Bij "alle activiteiten" zagen de categorieën er uitgeschakeld uit, maar met het toetsenbord kon je ze nog aanpassen. Een schermlezer hoorde ook niet welke gekozen waren | Echt uitgeschakeld, en "gekozen / niet gekozen" wordt nu voorgelezen |
| Lichte tekst op het groene label "gepland" op het dashboard | Donkerder gemaakt |
| Duitse privacy- en voorwaardenpagina: de pagina zei dat de taal Engels was | Klopt nu (Duits) |
| De pagina "bestaat niet" had dezelfde titel als de startpagina, en elk scherm gaf aan zoekmachines hetzelfde adres (de startpagina) | Elke pagina heeft nu zijn eigen titel en adres |
| **Er werd nergens bewaard dat iemand "ik ben 13 of ouder en ga akkoord" had aangevinkt** | Nu wordt bewaard wanneer, en met welke versie van de tekst (bij aanmelden én bij starten via een uitnodigingslink). Dit staat ook in "download mijn gegevens". Als een klacht of vraag komt, kun je het bewijzen |
| **Frans was maar voor 44 van de 868 teksten vertaald**; de rest kwam in het Engels | Nu alle schermteksten in het Frans (868), plus de foutmeldingen van de server (102), de meldingsmails, de gastlink-mail en de pagina "geen mails meer". Ook de taalknoppen op de uitnodigingspagina hebben nu Frans. De mails voor bevestigen, wachtwoord en e-mailwijziging waren voor iedereen alleen Engels; ze volgen nu de taal van de bezoeker (Engels, Nederlands of Frans) |
| **Je kon iemand in de groepschat niet blokkeren** (alleen melden; Apple en Google vragen dit bij apps met chat) | Toegevoegd, op jouw verzoek: onder elk bericht staat naast "Melden" nu "Blokkeren" (met een vraag vooraf), ook in de ledenlijst, en onder Profiel & instellingen staat de lijst "Geblokkeerde mensen" met "Deblokkeren". Wie je blokkeert: je ziet zijn of haar berichten en "Hoe was het"-zinnen niet meer en krijgt geen meldingen meer over die persoon. De geblokkeerde weet het niet, blijft in de groep en telt gewoon mee voor matches (de organisator kan iemand nog steeds uit de groep halen). In Engels, Nederlands en Frans. Eén zin in de voorwaarden (punt 5) en één regel in de privacytekst (bewaartermijnen) vertellen dit, in 4 talen; laat de jurist ze meelezen |
| **Drie foto's in de echte lijst werkten niet** (Cinéma Vendôme, Verts de Terre, Kajaks Korenlei) | Gedaan op 1 januari 2027, met jouw goedkeuring. Kajaks Korenlei had een tijdelijke Instagram-link: nu de eigen foto van hun website. De websites van Cinéma Vendôme en Verts de Terre hebben geen werkende https (kapot certificaat), dus hun foto kan niet getoond worden en de foto van het bioscoopbedrijf was bovendien een reclamebanner: die twee activiteiten zijn verborgen tot er een bruikbare foto is (te vinden onder Admin → Data quality). Nu hebben 667 activiteiten een eigen foto. Terugzetpunt van de database vóór de wijziging: `00002679-00000002-00005153-735c4fe1779063d92ffef0028a78486b`. Vijf foto's staan nog op `http://`, maar die werken (de browser gebruikt vanzelf https) |
| **Er was geen toegankelijkheidsverklaring** (Eventbrite, Tinder, Hinge en Bumble hebben er wel een) | Nieuwe pagina vibin.be/accessibility in 4 talen, met een link onderaan de site. Bewust eerlijk: we mikken op WCAG 2.2 niveau AA, de automatische controle vond op de belangrijkste schermen niets, maar het is nog niet getest door mensen met een beperking, en de beschrijvingen van activiteiten zijn voorlopig Engels. Mensen kunnen een probleem melden via hello@vibin.be |
| **Niemand zou het merken als de site omviel** | Nieuw: GitHub kijkt nu twee keer per uur of vibin.be aan staat (server, startpagina en certificaat) en mailt je als dat mislukt. Uitleg en hoe je de mail aanzet: `docs/site-check.md` |
| De versie van de voorwaarden die bewaard wordt bij een akkoord (`2026-12-30`) klopte niet meer met de datum op de juridische pagina's (1 januari 2027) | Gelijkgezet, met een test die ze voortaan samen houdt |
| Oude notities zeiden dat je `deploy.bat` moet gebruiken | Bijgewerkt: uitrollen gaat vanzelf |
| `security.txt` (het bestand waar onderzoekers lezen hoe ze een lek melden) verliep op 1 juni 2027 en was handmatig | Wordt nu bij elke uitrol automatisch vernieuwd (10 maanden vooruit), je hoeft er niet meer aan te denken |

## Wat jij moet doen (belangrijkste eerst)

1. **Bedrijfsgegevens invullen.** Vraag een ondernemingsnummer aan (ondernemingsloket). Vul daarna naam, adres, ondernemingsnummer en btw-nummer in `src/shared/company.ts` en `documents/company-details.md`. Dan staan ze vanzelf onderaan de site en in de mails. Dit is verplicht (Wetboek van economisch recht, art. XII.6) en de privacyverklaring moet zeggen wie verantwoordelijk is. De wachtlijst verzamelt nu al e-mailadressen, dus dit is al nodig. Zeg maar wanneer je de gegevens hebt, dan vul ik ze in.
2. **Mailadressen laten werken.** Stuur zelf een testmail naar `hello@`, `privacy@`, `security@` en `contact@vibin.be` en kijk of hij aankomt. Dat kan ik niet van hieruit testen. Op een privacyvraag moet je binnen een maand antwoorden.
3. **Merknaam "Vibin".** Zoek op [boip.int](https://www.boip.int) (Benelux) en [tmdn.org/tmview](https://www.tmdn.org/tmview) (Europa), of laat een merkengemachtigde het doen. Is de naam vrij, registreer hem dan vóór je reclame maakt. Ik kon die registers zelf niet doorzoeken. Een gewone zoekopdracht vond geen Europees of Benelux-merk, wel een Amerikaanse aanvraag "VIBIN" (mei 2025) en twee andere apps met die naam (Denemarken, Hongkong). Details: `docs/voor-de-jurist.md`.
4. **Jurist.** Stuur `docs/voor-de-jurist.md` door: een korte opdracht met de documenten en 12 gerichte vragen. Laat privacy, voorwaarden en de contracten voor partners nakijken. Vraag de jurist ook om één zin toe te voegen over hoe activiteiten worden gekozen en dat betaalde plekken het label "gesponsord" krijgen (dat label staat al in de app, maar niet in de voorwaarden).
5. **In Cloudflare** (ik kan daar alleen lezen, niet schrijven). Dit heb ik bekeken en dit moet je zetten:
   - **Minimale TLS-versie staat op 1.0.** Zet die op **1.2** (SSL/TLS → Edge Certificates → Minimum TLS Version). Oude versies zijn onveilig.
   - **"Always Use HTTPS" staat uit.** Zet aan (SSL/TLS → Edge Certificates). De site stuurt zelf al door naar https, dit is een extra slot.
   - **Web Analytics staat op automatisch plaatsen** en gaf op elke pagina een foutmelding (onze eigen beveiliging blokkeert dat script, dus het meet ook niets). **Opgelost aan onze kant en op de echte site gecontroleerd (2 januari 2027):** de pagina's zeggen nu tegen Cloudflare dat het er van af moet blijven, en de foutmelding is weg. Je hoeft niets te doen; wil je het toch netjes, zet dan in Cloudflare (Web Analytics → je site) de automatische setup uit.
   - DMARC staat op `p=none` zonder rapportadres, dus het doet niets. Voeg een rapportadres toe (`rua=`), kijk na twee weken of alle eigen mail slaagt, en zet het dan op `p=quarantine`. (Met onze sleutel kan ik de DNS-gegevens niet lezen.)
   - Zet **DNSSEC** aan (DNS → Settings). Voeg zo nodig een CAA-record toe.
   - De rest van `docs/security-hardening.md` (WAF, Bot Fight).
   - Het Cloudflare-abonnement is **Free**; voor de start is dat te klein (zie `docs/go-live-checklist.md`).
6. **Vóór je de app in de winkels zet:** vul na de eerste build `APPLE_TEAM_ID` en `ANDROID_CERT_SHA256` in (nu staan op vibin.be/.well-known nog voorbeeldwaarden, daardoor openen links niet in de app).
7. **Foto's.** Nu komen **648 van de 669 foto's (97%) rechtstreeks van de sites van de zaken zelf**. In de oudere notitie stond "ongeveer 130", maar de lijst is sindsdien groter geworden. Ze worden niet gekopieerd en de bron staat erbij, wat Europese rechters meestal toelaten, maar het is een grijs gebied. Vraag toestemming (brief: `documents/letters/photo-permission-request.md`, bv. in de mail die je toch naar de zaken stuurt) en haal een foto meteen weg als iemand erom vraagt. De 21 foto's van Wikimedia hebben de vereiste bronvermelding al.
8. **Laat een Franstalige de Franse teksten nalezen** (de schermen en de mails). Ik heb ze zorgvuldig vertaald, maar ik ben geen moedertaalspreker. Aanspreekvorm is "vous", zoals in de Franse juridische teksten. Schrijf fouten gewoon op; dan pas ik ze aan.

## Wat ik voorstel toe te voegen (alleen belangrijke dingen)

1. **Later:** de foto's zelf bewaren (nu ziet elke bezoeker een foto rechtstreeks van de site van de zaak; dat staat wel in de privacyverklaring, maar kan kapotgaan als een zaak zijn site verandert).

## Wat kan wachten

- Een verklaring over cookies: niet nodig, er zijn geen cookies voor reclame of meting. Alleen wat strikt nodig is (inloggen, taal).
- Een EU-platform voor online geschillen: bestaat niet meer sinds 20 juli 2025. In de voorwaarden staat terecht de Belgische Consumentenombudsdienst.
- Apple/Google-account voor de app: pas als je de app echt wilt insturen.
- Het gedeelte "Partners/adverteren": pas met de eerste betaalde plek.
- De beveiligingsmelding over `zod` in `npm audit` (een bibliotheek): de melding wordt door anderen betwist, ze raakt hooguit één verzoek tegelijk, en omhoog gaan naar versie 4 is een grote ingreep. Laten staan.

## De telefoon-app

- De **echte app** (toont vibin.be) stond in een andere tak van de app-repo, terwijl de hoofdtak (`master`) nog de oude, zelfgebouwde app had. Op jouw verzoek is de hoofdtak nu bijgewerkt naar de echte app (gewoon vooruitgezet: er is niets overschreven, de oude app blijft in de geschiedenis). De winkelteksten zijn meteen bijgewerkt (verwijder-adres en de uitleg over melden en blokkeren voor de keurders).
- Goed: de app vraagt alleen toestemming voor meldingen, geen camera/locatie/advertentie-ID. Alleen `https://vibin.be` opent binnen de app; andere links gaan naar de browser. Berichten van de website worden alleen geaccepteerd van vibin.be. Verwijderen van je account kan in de app (het is de website).
- **Risico Apple:** Apple wijst apps af die "maar een website in een kader" zijn (regel 4.2). Met meldingen, delen, bestanden bewaren en de terug-knop is de kans beter, maar niet zeker. Google Play is soepeler. Begin met Android. Voor de chat vraagt Apple (regel 1.2) melden, blokkeren, regels en contactgegevens: dat staat nu allemaal in de app (blokkeren is toegevoegd).
- De app-link-bestanden (`assetlinks.json` en `apple-app-site-association`) bevatten nog voorbeeldwaarden; zie punt 6 hierboven.
- Google Play wil bij het insturen: schermafbeeldingen en een testaccount (dat maak jij aan). Het webadres om je account te laten verwijderen is gedaan: `https://vibin.be/privacy#rechten` (een openbare pagina, ook zonder inloggen; in de winkelteksten stond eerst `vibin.be/settings`, dat vraagt inloggen).
- De winkelteksten zeggen "Gratis, zonder reclame". Dat klopt nu. Zodra er betaalde of gesponsorde plekken zijn, moet je die zin aanpassen, anders is het misleidend.

## Wat al goed is

- Sterke beveiligingsinstellingen op de site, geen cookies voor reclame of meting, https overal.
- Privacy en voorwaarden zijn uitgebreid en in 4 talen; een 13+-vink, meldknop en uitleg bij verwijderde berichten (DSA), uitleg over AI, automatische bewaartermijnen, gegevens downloaden en account verwijderen.
- Mails hebben een uitschrijflink met één klik; SPF en DKIM staan goed.
- Na de reparaties vindt de browsertest op alle 171 schermen niets meer; alleen foto's die op andermans sites staan kunnen mislukken (dat zie je in de test als "notitie").
- Betaalde plekken krijgen het label "gesponsord" in de app.

## Gebruikte bronnen

- Belgische website-regels: [FOD Economie, richtlijn e-commerce](https://economie.fgov.be/sites/default/files/Files/Entreprises/guidelines-obligations-information-dans-le-cadre-du-e-commerce.pdf), [VLAIO](https://www.vlaio.be/nl/nieuws/website-facebookpagina-van-je-bedrijf-deze-gegevens-zijn-verplicht)
- Europese wet online platforms: [DSA, artikel 19](https://www.springlex.eu/en/packages/dsa/dsa-regulation/article-19/)
- Einde van het EU-geschillenplatform: [verordening 2024/3228](https://eur-lex.europa.eu/eli/reg/2024/3228)
- Apple: [accountverwijdering (5.1.1)](https://developer.apple.com/support/offering-account-deletion-in-your-app) en [App Review-regels](https://developer.apple.com/app-store/review/guidelines/)
- Google Play: [accountverwijdering](https://support.google.com/googleplay/android-developer/answer/13327111)
- Toegankelijkheid: [Europese toegankelijkheidswet, kleine bedrijven](https://www.taylorwessing.com/en/interface/2025/accessibility/key-eu-accessibility-act-exemptions-and-the-challenges-they-pose)

## Testen die ik na de reparaties gedraaid heb

| Test | Uitkomst |
|---|---|
| Type-controle (3 onderdelen) en regelcontrole | Geen fouten |
| Kleine losse tests (709) | Alles goed |
| Gasten-test (67, inclusief de nieuwe controle op het bewaren van "13+ en akkoord") | Alles goed |
| Hoofdtest (integration), rondes-test (36) en "hoe was het"-test (13) | Alles goed |
| Browsertest hele site, 3 talen × 3 formaten (171 schermen) | 0 bevindingen |
| Browsertest alleen Frans, na het vertalen (57 schermen, met schermafbeeldingen bekeken) | 0 bevindingen; de langere Franse teksten passen op de telefoon |
| Nieuwe tests: elke Engelse tekst heeft een Franse, dezelfde plaatsvervangers, Franse foutmeldingen, prijzen, tijden en mails | Alles goed (740 kleine tests in totaal) |
| Blokkeren: servertest `tests/blocking.mjs` (40 controles: blokkeren, verbergen, meldingen, ledenlijst, "Hoe was het", download, gasten, account verwijderen, grenzen) en browsertest `tests/blocking-ui.mjs` (72 controles, 3 talen, telefoon en laptop, met toegankelijkheidscontrole) | Alles goed |
| Beveiligingstest van de website (`tests/web-security.mjs`, 73 controles, nu ook dat Cloudflare onze pagina's met rust laat) | Alles goed |
| Bouwen van de site | Goed; `security.txt` krijgt een nieuwe verloopdatum |

De database krijgt bij het uitrollen automatisch twee nieuwe lege kolommen (`terms_accepted_at`, `terms_version`, migratie 0033) en een nieuwe lege tabel voor het blokkeren (`user_blocks`, migratie 0034). Bestaande gegevens veranderen niet.
