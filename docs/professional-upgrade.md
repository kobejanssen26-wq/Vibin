# VIBIN — professionele upgrade (december 2026)

Dit document is het werkdossier van de grote upgrade: wat VIBIN al had, wat ontbrak, welke keuzes gemaakt zijn en
waarom, en de stand per fase. Het wordt bijgewerkt bij elke fase.

## 1. Analyse: wat bestaat er al?

| Onderdeel | Wat het werkelijk is (uit de code) |
|---|---|
| Website (voorkant) | React 18 + TypeScript + Vite 6 + Tailwind 3 + React Router 7. Eén app die op elk scherm werkt. |
| Beheerpaneel | Zelfde app, onder `/admin/*`; aparte inlog (wachtwoord + authenticator), eigen sessie en CSRF-beveiliging. |
| Backend | Eén Cloudflare Worker met Hono 4 (`src/worker`), validatie met Zod, database-toegang met Drizzle. |
| Database | **Cloudflare D1** (dat is SQLite, géén Microsoft SQL Server), binding `DB`, database `vibin-db`, 18 migraties, 52 tabellen. |
| Tijdelijke gegevens | Cloudflare KV (`KV`): sessies, begrenzing van pogingen. |
| Hosting | Cloudflare Workers (code + de gebouwde website als "assets"), domein `vibin.be`. Elke 30 minuten draait een geplande taak (live events). |
| Bestanden | Geen eigen bestandsopslag. Optioneel R2 (`MEDIA`) voor foto's, niet ingeschakeld. De File Manager in het paneel bewerkt de **code** via GitHub. |
| E-mail | Resend (alleen als `EMAIL_API_KEY` is ingesteld). |
| Andere diensten | Google Street View (foto's, optioneel), Anthropic (eerste antwoord in de helpdesk, optioneel), GitHub (File Manager). |
| Bedrijven | Er is geen bedrijfsdossier. Wel `outreach_orgs` (één rij per website-domein, met contactadressen) en `providers` (alleen de 2 gegevensbronnen). |
| Contracten | 6 contractsjablonen als tekstbestanden in `documents/contracts/` (Markdown, laten nakijken door een jurist). Geen generator. |
| Excel | Alleen CSV-import van activiteiten. Geen XLSX. |
| Back-ups | Geen eigen back-up in de app. Wel Cloudflare "Time Travel" (herstel tot 7/30 dagen terug, afhankelijk van het plan). |

### Wat ontbreekt voor jouw doel

Een centrale plek met: uitleg over hoe alles werkt, databasebeheer en Excel, een echte bestandsbeheerder voor
documenten (per bedrijf), bedrijfsdossiers met contracten en betalingen, en een back-upsysteem dat gecontroleerd wordt.

### Belangrijkste keuzes

* **Geen nieuw systeem ernaast.** Alles komt in dezelfde Worker, dezelfde database en hetzelfde beheerpaneel. Nieuwe tabellen komen
  er alleen bij (nooit weggehaald of gewijzigd), via migraties die bestaande gegevens ongemoeid laten.
* **Documenten staan in de database (D1), niet in GitHub en (nog) niet in R2.** Een Git-repository is geen veilige plek voor contracten
  en facturen (elke wijziging blijft voor altijd bewaard en is breed leesbaar). R2 vereist een extra account-stap en een
  extra instelling voordat de site uitgerold kan worden. D1 werkt meteen, valt automatisch onder dezelfde back-up en dezelfde
  toegangscontrole, en past bij contracten, facturen, logo's en Excel-bestanden tot 10 MB per bestand. De bestandslaag is zo gebouwd
  dat R2 of Google Drive later kunnen worden toegevoegd zonder de rest te herschrijven.
* **Google Drive en Microsoft OneDrive/Excel Online** vragen een toestemming van jou (OAuth) en eigen sleutels. Dat kan ik niet zelf regelen;
  het onderzoek staat in sectie 4 en op de pagina *Systeeminformatie → Integraties*.

## 2. Fase 1 — audit van de hele website

Methode: echte Chromium-browser (Playwright), 18 schermformaten voor de gewone site (kleine tot grote telefoons, staand en liggend,
tablets, laptops, desktop, 4K en ultrabreed) en 8 formaten voor het beheerpaneel, 496 metingen: scrollbalk opzij, elementen buiten beeld,
fouten in de console, mislukte aanvragen, lege pagina's, kleine tikdoelen, kleine tekst, kapotte afbeeldingen. Daarnaast handmatig:
schermafbeeldingen bekeken en alle popups, swipe-gebaren, toetsenbord en focus getest.

### Gevonden en opgelost

| # | Probleem | Oorzaak | Oplossing |
|---|---|---|---|
| 1 | **"Meer info" opent op een verkeerde plek; het kruisje is niet bereikbaar** (je meldde dit) | De pagina wordt ingeschoven met een animatie (`animate-float-up`) die na afloop een `transform` bleef behouden. Een element met een `transform` is voor alle `position: fixed`-kinderen de "bovenliggende ruimte". Elke popup lag dus niet op het scherm maar op de **hele pagina** (op een telefoon van 700 px hoog liep hij 100 px onder het scherm uit; de pagina erachter was vergrendeld, dus je kon niet bij de knoppen). | Animaties behouden hun laatste stap niet meer (`backwards` i.p.v. `both`) **én** alle popups worden nu rechtstreeks in `<body>` getekend (`Overlay`), dus geen enkele ouder kan ze nog verschuiven. |
| 2 | Het kruisje scrolde mee met de inhoud | Het stond in de scrollende inhoud | Het kruisje staat vast in de hoek van de popup, de inhoud scrolt eronder. |
| 3 | Pagina achter de popup scrolde mee / sprong naar boven | Alleen `overflow: hidden` op `<body>` | Slot dat de scrollpositie onthoudt en na sluiten exact terugzet (werkt ook op iPhone). |
| 4 | Popup hoger dan het zichtbare scherm op telefoons | `92vh` telt de adresbalk niet mee | `dvh`-eenheden met terugval. |
| 5 | Geen toetsenbordbeheer in popups | — | Focus gaat in de popup, blijft erin (Tab), gaat terug naar waar je was; Escape sluit alleen de bovenste popup; tikken ernaast sluit (zonder dat de tik door de popup heen op iets eronder valt). |
| 6 | Match-viering kon vastlopen op een liggende telefoon (knop buiten beeld, niet scrollbaar) | `overflow-hidden` + gecentreerd | Scrolt nu veilig vanaf de bovenkant. |
| 7 | Vaste knoppenbalk (groepsinstellingen) en zijpanelen in het beheerpaneel hadden hetzelfde "verschoven" probleem | Zelfde oorzaak als 1 | Opgelost door de animatiefout. |
| 8 | Swipe-knoppen (pass / like) onder de vouw op telefoons ≤ 700 px hoog | Kaart had een vaste verhouding van de breedte | Kaart + knoppen passen nu altijd in één scherm (container-eenheden); liggend: knoppen naast de kaart. |
| 9 | Lange titel liep over het categorielabel; tekst van de kaart *achter* de bovenste kaart stak eronder uit | — | Titel max. 2 regels; achtergrondkaart toont geen tekst. |
| 10 | Kapotte afbeelding toonde een icoon met alt-tekst (detailscherm, plan, datumstem, viering, avatars, startpagina) | Alleen de swipekaart had een terugval | `SafeImage`: valt terug op een kleurvlak of initialen. |
| 11 | Beheerpaneel: filterbalken liepen buiten het scherm op telefoons (gebruikers, activiteiten, events, outreach, kwaliteit, support, audit, groepen, data-kwaliteit) | Rechterdeel van de paginakop had `shrink-0` | Mag nu naar de volgende regel; trechter-rijen passen op 360 px. |
| 12 | Te kleine tikdoelen (< 32 px): terug-links, "wachtwoord vergeten", FAQ-rijen, rapporteer-knop, lid-knoppen, taalknop, menu van het beheerpaneel | — | Minimaal 40–44 px tikvlak. |

### Test die dit bewaakt

`node tests/responsive-ui.mjs` (na `npm run build`): start een eigen server, doorloopt 11 schermformaten (320 px smalle telefoon tot 2560 px monitor,
staand en liggend) en controleert 179 dingen: popup precies op het scherm, kruisje bereikbaar, pagina erachter vergrendeld en na sluiten terug op
dezelfde plek, Escape / tik ernaast / kruisje, toetsenbordfocus, swipe-kaart + knoppen in beeld, viering doorgaan-knop bereikbaar,
dialogen binnen beeld, geen zijwaartse scrollbalk op 13 pagina's.

### Niet gevonden / geen probleem

Geen horizontale scrollbalk op de gewone site op geen enkel van de 18 formaten; geen fouten in de console; geen mislukte aanvragen;
geen lege pagina's.

### Bekend en bewust zo

* Foto's van activiteiten staan op de websites van de aanbieders en worden daarvandaan geladen (zo is de gegevensset opgebouwd).
  Dat kan trager zijn of mislukken; er is nu overal een nette terugval. Voor privacy (het IP-adres van de bezoeker gaat naar die sites) en
  snelheid is een eigen kopie (R2) op termijn beter.
* De startpagina toont als voorbeeld een foto van de website van het Museum of Illusions.

## 3. Status per fase

| Fase | Onderdeel | Stand |
|---|---|---|
| 1 | Website-audit, scrollproblemen, responsive | **klaar** (zie boven) |
| 2 | Systeeminformatie | **klaar**: Admin → Systeeminformatie (6 tabbladen: overzicht, schema, techniek, database, integraties, veelgestelde vragen). Echte gegevens: versies uit `package.json`, tabellen/grootte/migraties/koppelingen live uit de omgeving, nooit een geheim. Eigenaar-only. Test: `tests/upgrade-ui.mjs` + `tests/upgrade-api.mjs`. |
| 3 | Databasebeheer + Excel | **klaar (zie §6)**: Admin → Databasebeheer (alleen eigenaar). 15 tabellen bladeren/zoeken/filteren/sorteren, veilig aanpassen (per kolom gecontroleerd), Excel-export, Excel-import met voorafgaande controle, conflictmelding, bevestiging en ongedaan maken, geschiedenis. Automatisch synchroniseren: onderzocht, niet gebouwd. |
| 4 | File Manager voor documenten | **klaar (zie §5)**: Admin → Bestanden. Privé in D1 (stukjes ≤ 900 KB, max. 10 MB/bestand, totaalgrens instelbaar), mappen per toegangsgebied, prullenbak, zoeken/filteren/sorteren, lijst + tegels, uploaden met wachtrij + slepen, bedrijfsdossiers (server-kant klaar; de bedrijfsmodule uit fase 5 maakt ze aan). |
| 5 | Bedrijven & Partners, contractgenerator | **klaar (zie §7)**: Admin → Bedrijven & Partners, Contract Creator (4 soorten, PDF + Word, versies, goedkeuring door de eigenaar). De tekst is *niet* juridisch gecontroleerd. |
| 6 | Betalingen (administratief) | **klaar (zie §8)**: facturen, betalingen, creditnota's per bedrijf, berekend openstaand/achterstallig. Alleen administratie; boekhoudkoppeling onderzocht, niet gebouwd. |
| 7 | Securityaudit | **klaar (zie §9)**: `docs/security-audit-fase7.md`: 9 bevindingen gevonden en opgelost, geen kritieke of hoge; 10 punten voor een mens. |
| 8 | Navigatie | **klaar (zie §10)**: de beheermenu's staan nu in zes delen: Dashboard / Activiteiten / Bedrijven / Bestanden / Database / Systeem. |
| 9 | Back-ups en logboeken | **klaar (zie §11)**: `docs/backups.md`. Versleutelde back-ups (dagelijks + handmatig), controle, download, import, veilig terugzetten met herstelpunt, bestandencontrole, begrijpelijk logboek. |

(De tabel wordt bijgewerkt zodra een fase af is.)

## 4. Fase 2 — Systeeminformatie

* **Waar**: Admin → *Systeeminformatie* (alleen de eigenaar).
* **Draait VIBIN op Microsoft SQL Server?** Nee: Cloudflare D1 (SQLite). Bewijs in het project: `wrangler.jsonc` (`d1_databases`), `src/worker/db/client.ts`
  (`drizzle-orm/d1`), `drizzle.config.ts` (`dialect: "sqlite"`). SSMS kan daar niet mee verbinden (geen servernaam/poort/SQL-login). Alternatieven staan op de pagina
  (dit paneel, het Cloudflare-dashboard, of een kopie via `wrangler d1 export` in *DB Browser for SQLite*).
* **Back-up/herstel** (gecontroleerd in de Cloudflare-documentatie): D1 *Time Travel* staat altijd aan, herstel tot elke minuut van de laatste 7 dagen (gratis) of 30 dagen
  (betaald); `wrangler d1 time-travel info|restore`; het herstelcommando geeft het vorige herstelpunt terug zodat een herstel ongedaan gemaakt kan worden.
* **D1-limieten die de ontwerpkeuzes bepalen** (zelfde bron): 2 MB per rij/blob, 100 KB per SQL-opdracht, max. 100 gebonden waarden per query, 50 bytes per `LIKE`-patroon
  (daarom zoeken we met `instr()`), 500 MB (gratis) / 10 GB (betaald) per database.

## 5. Fase 4 — VIBIN File Manager (Admin → Bestanden)

**Onderzoek en keuze.** Een "scherm in een scherm" (de oude File Manager is een code-editor op de GitHub-repo) is ongeschikt voor vertrouwelijke bedrijfsdocumenten:
GitHub bewaart elke versie voor altijd en is breed leesbaar; Cloudflare R2 vraagt een extra account-stap en een bucket die al bestaat vóór `wrangler deploy` slaagt;
Google Drive vraagt een eigen Google Cloud-project, OAuth-toestemming en een refresh-token dat na 7 dagen verloopt zolang de app in "testing" staat (zie het tabblad
Integraties in Systeeminformatie). Gekozen: **de bestanden in de bestaande D1-database** (`doc_folders`, `doc_files`, `doc_file_chunks`, migratie 0018), achter dezelfde
login en hetzelfde logboek als de rest, met dezelfde Time Travel-back-ups. Een `FileStore`-scheiding (alle opslag zit in `lib/doc-db.ts`) maakt R2 of Drive later mogelijk
zonder de rest te herschrijven.

**Beperkingen die daaruit volgen** (en die de gebruiker te zien krijgt): D1 mag 2 MB per rij → bestanden worden in stukjes van 900 KB bewaard; 10 MB per bestand;
totaal standaard 300 MB (`DOCS_MAX_TOTAL_MB`), want dezelfde database bevat de hele app (gratis plan: 500 MB).

**Rechten.** Vier toegangsgebieden per map — *algemeen*, *bedrijf*, *contracten*, *financieel* — plus *alleen eigenaar*. Een map is alleen zichtbaar als je (1) `storage.read` hebt,
(2) de leesrechten van het gebied (`partners.read`, `contracts.read`, `finance.read`) hebt en (3) dat ook geldt voor elke map erboven. Wat je niet mag zien bestaat niet voor je (404, niet 403).
Schrijven vraagt `storage.write` + het schrijfrecht van het gebied. Verplaatsen kan alleen binnen één gebied (anders zou een contract ineens voor iedereen zichtbaar zijn); alleen de eigenaar kan
over gebieden heen verplaatsen. Definitief wissen en de prullenbak leegmaken: alleen de eigenaar.

**Bedrijfsdossiers.** `Bedrijven/<naam>/{Contracten, Facturen, Betalingen, Contactgegevens, Afbeeldingen}`; elke map en elk bestand daarin draagt het `company_id`. Een bestand van bedrijf A kan nooit naar
een map van bedrijf B of buiten het dossier worden verplaatst. De map `Bedrijven` zelf accepteert geen losse mappen of bestanden. De server-functie `ensureCompanyDossier()` maakt ze aan; de bedrijfsmodule (fase 5) roept die aan.

**Uploads — wat er gecontroleerd wordt** (`lib/doc-store.ts`, 28 unit-tests): naam opschonen (pad-tekens, controle- en richtingstekens, Windows-gereserveerde namen, lengte); alleen een vaste lijst
bestandstypen (geen programma's/scripts/webpagina's, ook niet achter een dubbele extensie); **inhoudscontrole** (magic bytes: een .exe met de naam .pdf wordt geweigerd; docx/xlsx moeten een echt Office-pakket zijn);
niet leeg; ≤ 10 MB; totaalgrens; de bestandsnaam kan na upload niet van type veranderen. De upload is een ruwe `PUT` (geen base64, geen multipart) en blijft achter sessie + CSRF-header; het is de enige admin-write die geen JSON is.

**Downloaden.** Altijd via een geautoriseerde, gelogde aanvraag (geen openbare URL), met het type uit onze eigen lijst (niet wat de uploader beweerde), `nosniff`, `CSP default-src 'none'`
(+ `sandbox` behalve voor PDF), `Cross-Origin-Resource-Policy: same-origin`. Alleen PDF, afbeeldingen en platte tekst mogen in de browser getoond worden; al het andere is een download.
Bij elke download wordt de SHA-256 opnieuw berekend: een beschadigd bestand wordt niet uitgeleverd (HTTP 500 `file_damaged`).

**Getest** (alleen wat echt gedraaid is): `src/worker/lib/doc-store.test.ts` (unit), `tests/upgrade-api.mjs` sectie B (HTTP, throw-away D1), `tests/upgrade-ui.mjs` sectie 2 (Chromium, computer + telefoon + een gebruiker met minder rechten).

## 6. Fase 3 — Databasebeheer en Excel (Admin → Databasebeheer)

**Wat het is — en niet is.** Geen "voer eender welke SQL uit": een lijst van 15 vaste tabellen (`lib/db-admin.ts`), waarvan alleen de kolommen die daar als *aanpasbaar* staan kunnen veranderen (activiteiten, categorieën,
bedrijven-om-te-benaderen, notities bij contactadressen). Wachtwoorden/sessies/kluis/tokens/chat/bestandsinhoud staan niet in de lijst en zijn dus nergens te zien of te vragen (unit-test bewaakt dat). Er kan niets toegevoegd of
verwijderd worden; een Excel-import werkt alleen bestaande rijen bij (gevonden via `id`). Alleen de eigenaar (de paden staan niet in de RBAC-tabel → standaard "alleen eigenaar").

**Veiligheid van de waarden.** Elke waarde — uit het scherm of een Excel-cel — gaat door dezelfde `parseValue`: type, lengte, bereik, toegestane waarden (enum), alleen http(s)-webadressen, geen besturingstekens, ja/nee, decimale komma.
Regels over meerdere kolommen (min ≤ max deelnemers) gelden op de rij zoals ze ná de wijziging zou zijn. Tabel- en kolomnamen in een query komen altijd uit de lijst (gecontroleerd tegen de echte tabelstructuur), nooit uit het verzoek;
alle waarden zijn gebonden parameters. Zoeken gebruikt `instr()`, geen `LIKE` (dus `%` en `_` zijn geen jokertekens, en de 50-bytes-grens van D1 geldt niet).

**Excel.** Eigen, kleine lezer/schrijver (`lib/xlsx.ts`) op `fflate`, in plaats van een grote spreadsheetbibliotheek: tekst wordt altijd als expliciete tekstcel geschreven (nooit een formule, dus `=1+1` blijft tekst); bij het lezen worden formules
nooit uitgerekend, DOCTYPE/ENTITY-bestanden geweigerd, het uitpakken is begrensd tijdens het streamen (zip-bom met een leugenachtige grootte wordt toch gestopt), en er gelden grenzen voor rijen (10.000), kolommen (80) en celgrootte.
Onafhankelijk gecontroleerd tegen `openpyxl`: wat wij schrijven leest openpyxl (kopregel, vorige/bevroren rij, filter, keuzelijsten), en wat openpyxl schrijft lezen wij (gedeelde tekst, getallen, booleans, lege cellen).

**Import in twee stappen.** (1) `PUT /database/import`: lezen, vergelijken, een *controle* bewaren (status `previewed`, niets gewijzigd) en tonen: aantal aan te passen / ongewijzigd / conflict / niet bruikbaar, met per rij de reden in gewone taal,
waarschuwingen (alleen-lezen kolom aangepast, onbekende kolommen, veel waarden leeggemaakt, ontbrekende `_rev`). (2) Bevestigen: eerst wordt gecontroleerd dat de gegevens sinds de controle niet veranderd zijn; alle rijen worden met een
*guard* (`WHERE kolom IS oude_waarde`) bijgewerkt; weigert één rij, dan wordt alles teruggedraaid. Een rij met één ongeldige waarde wordt helemaal niet gebruikt. Hetzelfde bestand (SHA-256) kan niet twee keer toegepast worden.
Een controle vervalt na 1 uur. **Conflicten**: elke geëxporteerde rij draagt een controlegetal (`_rev`, hash van de aanpasbare kolommen); is de rij in VIBIN veranderd sinds de export, dan wordt ze gemeld en nooit overschreven.

**Ongedaan maken.** Elke aanpassing en import bewaart per rij de oude en nieuwe waarde (`db_changes`). Ongedaan maken zet de oude waarden terug, maar alleen als geen van die waarden sindsdien opnieuw is aangepast (kolomsgewijs); anders gebeurt er niets en komt er een melding.
Het logboek (`audit_log`) krijgt alleen tabel, kolommen en aantallen — niet de waarden zelf.

**Gemeten** (lokale `wrangler dev`, tabel van 6.100 activiteiten × 34 kolommen): export 0,6 s (677 KB), import-controle 0,9 s, toepassen van 300 rijen 0,09 s, ongedaan maken 0,08 s. Dat is *lokale* tijd; Cloudflare telt CPU-tijd per aanvraag.
Op het gratis Workers-plan (10 ms CPU) zou dit niet lukken; op het betaalde plan (30 s) wel. Het inloggen met 600.000 PBKDF2-rondes vraagt dat plan eigenlijk al, dus we gaan ervan uit dat dat is wat jullie hebben — dit is **niet** gecontroleerd.

**Automatisch synchroniseren (onderzocht, niet gebouwd).** Handmatig exporteren/importeren is de betrouwbare basis, omdat de eigenaar steeds eerst ziet wat er verandert. Een lokaal Excel-bestand kan een online server niet zelf volgen.
Microsoft Graph (OneDrive/SharePoint-Excel, periodiek "veranderd?" vragen via de bestaande cron) en de Google Sheets-API (`modifiedTime`) kunnen later dezelfde controle-/conflict-/ongedaan-logica gebruiken. Vereist eigen accounts en toestemming
(Entra-app-registratie resp. Google Cloud-project en OAuth) en is dus iets wat de eigenaar zelf moet aanmaken.

**Getest** (alleen wat echt gedraaid is): `db-admin.test.ts` (28) + `xlsx.test.ts` (19, incl. openpyxl-kruiscontrole), `tests/upgrade-api.mjs` sectie C (HTTP, wegwerp-D1; o.a. SQL in zoekopdracht/sorteerkolom/kolomnaam, conflicten, verouderde controle,
dezelfde import twee keer, zip-bom, bestand zonder id, CSRF, personeel zonder toegang, audit zonder waarden), `tests/upgrade-ui.mjs` sectie 3 (Chromium, computer + telefoon: zoeken/filteren/sorteren, aanpassen met foutmelding, ongedaan maken, export-download,
import-wizard, geschiedenis, alleen-lezen tabel, personeel ziet niets).

## 7. Fase 5 — Bedrijven & Partners en de Contract Creator

**Bedrijven.** `partner_companies` + `partner_contacts` (migratie 0020). Profiel: naam, officiële naam, ondernemingsnummer (Belgische controlecijfers, 97-proef, gecontroleerd bij opslaan zodat een tikfout niet op een contract belandt), btw (BE + hetzelfde nummer),
adres, website, e-mail, telefoon, aantal locaties, status (prospect / in gesprek / actief / gepauzeerd / beëindigd), interne notities. Hergebruik van bestaande gegevens: een bedrijf kan overgenomen worden uit `outreach_orgs` (naam, website,
tot drie e-mailadressen als contactpersoon). Dubbelen: zelfde ondernemingsnummer = geweigerd, zelfde website-domein = waarschuwing die bevestigd kan worden. Nooit verwijderen, alleen archiveren (niet met een lopend contract).
Bij het aanmaken ontstaat meteen het dossier `Bedrijven/<naam>/{Contracten, Facturen, Betalingen, Contactgegevens, Afbeeldingen}`; een nieuwe naam hernoemt de map mee.

**Sjablonen = data, geen verzonnen juridische tekst.** `lib/contract-templates.ts` is de tekst van `documents/contracts/partner-agreement.md` en `featured-listing-terms.md` met `{{variabelen}}` en nesting-veilige `{{#if}}`-blokken
(`{{bedrijfsnaam}}`, `{{ondernemingsnummer}}`, `{{adres}}`, `{{contactpersoon}}`, `{{commissietype}}`, `{{commissiepercentage}}`, `{{startdatum}}`, `{{looptijd}}` …). Vier soorten: commissie, vaste vergoeding (uitgelichte vermelding), affiliate, andere.
Drie keuzes gaan buiten het oorspronkelijke sjabloon (foto's/teksten alleen na toestemming of helemaal niet; vermelding in de app ja/nee; "overige afspraken") en worden daarom *expliciet als juridisch na te kijken gemarkeerd*. Een ontbrekende variabele blokkeert het
aanmaken; de gegevens van VIBIN zelf (juridische naam, zetel, ondernemingsnummer, wie tekent, rechtbank) worden eenmalig door de eigenaar ingevuld en nooit geraden. Elke waarde wordt als gewone tekst afgedrukt (een bedrijfsnaam als `{{#if x}}` of `<script>` blijft tekst).

**Uitvoer.** PDF met `pdf-lib` (A4, koppen, vet, opsommingen, handtekeningblok, bijlage-tabel, paginanummering, CONCEPT-watermerk zolang het geen goedgekeurd contract is; tekens buiten WinAnsi worden `?` in plaats van de PDF te laten mislukken; te lange woorden worden afgekapt)
en Word met een eigen minimale `.docx`-schrijver op `fflate`. Onafhankelijk gecontroleerd met `pdftotext`, `pypdf` (titel, auteur, paginatekst) en `python-docx` (stijlen, opsommingen, tabellen, vetgedrukte runs, voettekst, A4).

**Versies, status en goedkeuring.** Elke opgeslagen toestand is een onveranderlijke versie met de volledige tekst en SHA-256; de PDF/Word van elke versie staat in het dossier. Stroom: concept → ter goedkeuring → *verstuurd* (alleen de **eigenaar** keurt goed en moet erkennen dat de tekst nog niet juridisch is nagekeken)
→ getekend (met datum, niet in de toekomst) → actief (pas vanaf de startdatum) → beëindigd (met reden); verlopen wordt berekend uit de einddatum. Bij goedkeuring worden de bestanden opnieuw gemaakt zonder watermerk (`… (definitief)`), maar alleen als de tekst nog klopt met de huidige bedrijfsgegevens.
Een nieuwe versie maakt een eerder vastgelegde juridische controle ongeldig. De volledige geschiedenis (wie, wanneer, waarom) is zichtbaar; audit-log zonder bedragen of tekst.

**Rechten.** `partners.*`, `contracts.*`, `finance.*` (elk lezen/schrijven). Een contract maken vraagt `contracts.write` én `partners.read`. Contractbestanden zijn downloadbaar met alleen `contracts.read` (de app zelf schrijft naar het dossier, niet de persoon).

**Wat dit niet is.** Geen juridisch advies, geen e-mail/e-handtekening (het contract wordt niet automatisch verstuurd: de eigenaar stuurt het zelf door; elektronisch ondertekenen via een dienst als Adobe Sign/Dropbox Sign/itsme is onderzocht, vraagt een eigen account en is niet gebouwd).

## 8. Fase 6 — Financiële administratie

`finance_entries`: factuur, betaling, creditnota; bedragen in hele centen, alleen EUR. **Openstaand/achterstallig wordt berekend** uit de betalingen en creditnota's die naar een factuur verwijzen (nooit ingetypt) en kan niet negatief worden; een betaling groter dan wat openstaat wordt geweigerd (met het openstaande bedrag).
Een boeking wordt nooit verwijderd en haar bedrag/datum nooit aangepast: een fout wordt *geannuleerd met reden* en opnieuw ingevoerd, zodat de geschiedenis compleet blijft. Een factuur met betalingen kan niet geannuleerd worden. Dubbel factuurnummer = geweigerd.
De vervaldatum volgt standaard de betalingstermijn uit het contract. Bij het bedrijf staan de afspraken uit het lopende contract naast de cijfers. Een factuurdocument uit de map Facturen/Betalingen van *dat* bedrijf kan aan een boeking gekoppeld worden.
Overzichtspagina met totalen, achterstallige facturen en openstaand per bedrijf. **Boekhoudkoppeling** (Yuki, Exact Online, Billit, Odoo, Peppol): onderzocht, niet gebouwd — vraagt een eigen account/API-sleutel en een keuze over welk systeem de bron van waarheid is.

**Getest:** `partners.test.ts` (10), `contract-templates.test.ts` (32), `finance.test.ts` (11), `tests/upgrade-api.mjs` secties D, E, F (425 checks in totaal), `tests/upgrade-ui.mjs` sectie 4 (Chromium, computer + telefoon: bedrijf toevoegen met tikfout, contactpersoon, dossier, wizard, VIBIN-gegevens, goedkeuring,
downloads, nieuwe versie, facturen/betalingen/annuleren, overzicht, minder-rechten-gebruikers).

## 9. Fase 7 — Beveiligingsronde

Volledig rapport: `docs/security-audit-fase7.md`. Kort: alle 308 routes automatisch aangevallen op een lokale kopie (zonder inlog, met te weinig rechten, met vijandige invoer, met gevaarlijke bestanden en zip-bommen); 8 kleine problemen gevonden en opgelost (page/offset-fouten, lange zoektekst, `__proto__`-opzoekingen, herkomstcontrole van schrijfverzoeken, SVG met scripts, redirects bij het ophalen van feeds, CSV-formules met tab, ongebruikt ontwikkelpakket) en achteraf nog één echte zwakte gevonden doordat de test eerst de verkeerde route raakte (de zip-bom werd pas ná het volledig uitpakken geweigerd; nu in kleine stukjes en dus snel en met beperkt geheugen). Het aanvalsprogramma (`tests/security-probes.mjs`) staat in het project.

## 10. Fase 8 — Overzichtelijker menu

Het beheermenu is gegroepeerd in zes delen, met de bestaande pagina's eronder (niets verwijderd, niets hernoemd):
Dashboard (Dashboard, Reports, Support, Analytics, Funnel) · Activiteiten (Activities, Swipe Manager, Live events, Providers, Categories, Catalogus-kwaliteit, Data quality) · Bedrijven (Bedrijven & Partners, Contracten, Financiën, Outreach) · Bestanden (Bestanden, Documents, Project files, File access) · Database (Databasebeheer, Users, Groups) · Systeem (Back-ups, Systeeminformatie, System health, Errors, Feature flags, Team, Audit log, My sessions, Credential vault, Settings). Wat iemand niet mag zien, staat niet in het menu (per recht, ongewijzigd).

## 11. Fase 9 — Back-ups en logboek

Zie `docs/backups.md` (voor de eigenaar) en `src/worker/lib/backup.ts` (techniek). Samengevat:
- **Wat:** versleutelde kopie (AES-256-GCM, `ENCRYPTION_KEY`) van alle tabellen behalve aanmeldingen, eenmalige links, de bytes van bestanden en de back-ups zelf; per back-up een inhoudsopgave met aantallen en vingerafdrukken (geen gegevens, geen geheimen).
- **Wanneer:** dagelijks automatisch (bestaande cron van 30 minuten kijkt of er één nodig is; uit te zetten), handmatig, en als automatisch herstelpunt vóór elk terugzetten. Bewaartermijnen: 7 dagelijkse + 4 wekelijkse, 10 handmatige, 5 herstelpunten, 5 geïmporteerde; de nieuwste goede nooit.
- **Gecontroleerd:** elke back-up wordt direct teruggelezen (ontsleutelen, vingerafdruk, rijen tellen). Knop "Controleren" doet dat opnieuw; "Bewaarde bestanden controleren" hasht elk bestand opnieuw.
- **Terugzetten:** voorbeeld (toegevoegd / gewijzigd / verwijderd per tabel) → woord HERSTEL → automatisch herstelpunt → één transactie, of niets. Logboeken worden nooit teruggezet.
- **Ramp-route:** gedownload bestand + dezelfde sleutel op een lege kopie → importeren → terugzetten → inloggen met het oude wachtwoord en de oude authenticator. Echt doorlopen in `tests/backup-api.mjs` (93 controles).
- **Logboek:** de audit log toont nu bij elke bekende actie een uitleg in gewoon Nederlands; alle back-upacties staan erin, de automatische als "systeem".
- **Zichtbaarheid:** een gele balk op elke beheerpagina (alleen voor de eigenaar) als er geen recente back-up is, de laatste mislukte, of de sleutel ontbreekt; het scherm "Back-ups" toont laatste geslaagde back-up en laatste fout.
- **Synchronisatielogboek:** er is nog geen externe koppeling die synchroniseert (Google Drive/Sheets, OneDrive, boekhouding: onderzocht, niet gebouwd; ze vragen een eigen account en toestemming). De geschiedenis van Excel-import/export staat in Databasebeheer → Geschiedenis; zodra een koppeling bestaat, hoort die zijn runs in dezelfde audit log te schrijven.
- **Niet getest:** Cloudflare D1 Time Travel (vraagt een echt Cloudflare-account); het gedrag bij een heel grote database op de echte D1 (limieten van het betaalde plan: ±1.000 vragen en 30 s rekentijd per verzoek); en het automatisch draaien op de echte cron (lokaal getest met `--test-scheduled`).

## 12. Eenvoudige gebruiksaanwijzing (geen code of SQL nodig)

**Live zetten:** dubbelklik `deploy.bat`. Dat past ook de nieuwe database-onderdelen (migraties 0018–0021) toe en zet de nieuwe versie online. Wacht tot het zwarte venster "klaar" zegt; stuur me anders een foto ervan.

**Dagelijks gebruik (Admin):**
- *Dashboard* — wat aandacht vraagt (meldingen, support) en de cijfers.
- *Activiteiten* — de catalogus: activiteiten, swipe-beheer, evenementen, aanbieders, categorieën, kwaliteit.
- *Bedrijven* — **Bedrijven & Partners** (bedrijf toevoegen → contactpersonen → **Nieuw contract**), **Contracten** (alle contracten, status, PDF/Word), **Financiën** (wat openstaat), **Outreach**.
- *Bestanden* — **Bestanden** (mappen, uploaden, bedrijfsdossiers), **Documents**, **Project files (code)**, **File access** (wie wat mag).
- *Database* — **Databasebeheer** (tabel bekijken, aanpassen, Excel eruit en erin, ongedaan maken), **Users**, **Groups**.
- *Systeem* — **Back-ups**, **Systeeminformatie** (uitleg + veelgestelde vragen), **System health**, **Errors**, **Audit log** (alles wat er gedaan is, in gewoon Nederlands), **Credential vault**, **Settings**.

**Eenmalig, door jou:** (1) Admin → Contracten → *Gegevens van VIBIN* invullen (naam, adres, ondernemingsnummer, wie tekent, rechtbank); (2) de **ENCRYPTION_KEY** op een tweede plek bewaren; (3) een eerste **back-up maken** en één keer **downloaden**; (4) `GITHUB_TOKEN` alleen in Cloudflare als geheim zetten (de knop "Secret" bij de Worker), nooit ergens anders.

**Het wekelijkse ritueel van twee minuten:** Admin → Back-ups: staat het kaartje op groen? Download de nieuwste back-up naar je eigen schijf.

## 13. Tests die je zelf kunt laten lopen

| Opdracht | Wat het controleert |
|---|---|
| `npm run typecheck` · `npm run lint` · `npm test` | types, stijl, ±520 eenheidstests |
| `node tests/upgrade-api.mjs` | Systeeminformatie, bestandsbeheer, Databasebeheer, bedrijven, contracten, financiën (425) |
| `node tests/backup-api.mjs` | back-ups: maken, controleren, downloaden, terugzetten, ramp-route op een lege kopie (93) |
| `node tests/security-probes.mjs` | de aanval op alle 308 routes (zie `docs/security-audit-fase7.md`) |
| `node tests/upgrade-ui.mjs` · `developer-access-ui.mjs` · `responsive-ui.mjs` | echte browser (Chromium), computer en telefoon |
| `node tests/developer-access.mjs` · `web-security.mjs` | rechten per rol, web-beveiliging |

## 14. Automatisch online zetten aanzetten (twee knoppen in GitHub)

De bouwstraat (`.github/workflows/ci.yml`) zet de site zelf online zodra de tests slagen **en** er twee geheimen in GitHub staan. Hij doet dan, in deze volgorde: terugkeerpunt van de database in het logboek zetten → databasemigraties toepassen → Worker en bestanden online zetten → controleren dat `https://vibin.be/api/health` antwoordt. Zonder de geheimen slaat hij de stap over en zegt dat netjes (zoals nu).

1. Cloudflare → *My Profile* → *API Tokens* → *Create Token* → sjabloon **Edit Cloudflare Workers** → daaraan toevoegen: *Account → D1 → Edit*. Kopieer het token (je ziet het maar één keer).
2. GitHub → de repository → *Settings* → *Environments* → **production** → *Add environment secret*:
   - `CLOUDFLARE_API_TOKEN` = het token van stap 1
   - `CLOUDFLARE_ACCOUNT_ID` = het account-ID van Cloudflare (staat in de adresbalk van het Cloudflare-dashboard, of rechts op de overzichtspagina van je account)
3. Klaar. De eerstvolgende wijziging op `main` wordt vanzelf online gezet. Een mislukte test of migratie zet niets online.

Plak het token alleen daar, nooit in een chat. Het `GITHUB_TOKEN` voor het bestandsbeheer is iets anders en blijft een geheim in Cloudflare.

## 15. Project files en Documents in de indeling van Bestanden, en de startbestanden

**Zelfde indeling.** *Project files (code)* en *Documents* (de bestanden uit GitHub) hebben nu dezelfde indeling als *Bestanden*: links de mappenboom (alleen mappen), in het midden de open map met broodkruimels, zoekveld en lijst (soort, grootte, wie mag het aanpassen), rechts de details van het gekozen bestand (op een telefoon een venster). *Openen* (of dubbelklikken) toont het bestand in de editor op dezelfde plek; *Terug naar de map* komt terug. Rechten, beveiliging en het opslaan op de reviewtak zijn ongewijzigd. *File access* is bewust niet aangepast.

**Startbestanden.** In *Bestanden* ziet alleen de eigenaar bovenaan een kader "Startbestanden: N bestanden staan klaar" met één knop. Die zet ~60 bestanden die VIBIN al had in de juiste map:
- **Marketing → Logo's**: alle logo's (merkteken, woordmerk, app-icoon; licht en donker; SVG en PNG in meerdere formaten), de favicon en de app-iconen, en de merkgids met de kleuren.
- **Marketing → Social media**: de afbeelding die verschijnt als vibin.be wordt gedeeld (Open Graph).
- **Marketing → Campagnes**: het partneroverzicht als PDF (3 pagina's, gemaakt van `brand/vibin-partner-overview.html`).
- **Contracten → Templates**: de zes contractsjablonen (alleen zichtbaar voor wie contracten mag zien; nog niet door een jurist nagekeken).
- **Documentatie → Beleid** (nieuw): privacyverklaring, cookiebeleid, procedures, bewaartermijnen, interne beveiligingsregels. **Documentatie → Brieven** (nieuw): de twaalf briefsjablonen. **Handleidingen** en **Technisch**: de handleidingen en rapporten uit `docs/`. **Intern → Projectdocumenten**: de bedrijfsgegevens.

Hoe het werkt: de bestanden reizen mee in de build (`dist/starter-files/`, een map die de Worker nooit aan het publiek geeft — getest in alle schrijfwijzen), en gaan bij de klik door dezelfde controles als een gewone upload (type, inhoud, SVG zonder scripts, grootte, ruimte, vingerafdruk), in groepjes van 10. Wat er al staat wordt nooit overschreven; opnieuw klikken voegt niets dubbel toe. De lijst staat in `src/worker/lib/starter-files.ts`. Test: `tests/starter-files-api.mjs`.

**De social-media-video.** Er is in dit project, in de git-geschiedenis en op de machine waar ik werk **geen video** gevonden (geen mp4, mov, webm of gif), dus die kon ik niet toevoegen. Het bestandsbeheer neemt nu wel video's aan (**mp4, mov en webm**, als download, nooit afgespeeld in de pagina; de inhoud wordt gecontroleerd op de eerste bytes) zodat je de video zelf kunt uploaden bij *Marketing → Social media*. Let op: de grens is **10 MB per bestand**; een korte clip van 15–20 seconden in 720p past meestal. Is de video groter, dan kan die grens verhoogd worden.

## 16. De beginpagina voor advertenties (binnenkort-scherm)

Het scherm dat bezoekers zien zolang de site in binnenkort-modus staat, is een **Engelstalige** "stay updated"-pagina in de donkere VIBIN-kleuren: een logo dat zich eenmaal tekent (de bol valt in de V), "VIBIN is still in the making",
één eerlijke zin, een **e-mailveld om op de hoogte te blijven** (met confetti na het aanmelden) en onder één regel een ingeklapt formulier voor bedrijven (adres contact@vibin.be).
Bewust zonder uitleg over wat VIBIN is (de richting kan nog veranderen) en zonder de kenmerken waaraan je een "AI-gemaakte" site herkent (verlopen, kaartjes, verzonnen productplaatje, stockzinnen, eindeloos dansende logo's).
Het adres `/` geeft status 200 (advertentieplatforms keuren dat goed); andere adressen blijven 503. Privacyverklaring en voorwaarden blijven leesbaar.
De aanmeldingen staan in **Admin → Aanmeldingen** (alleen de eigenaar): cijfers, per advertentie het aantal bezoeken en aanmeldingen, een **linkmaker** voor je advertenties, CSV-download, "Zet in Bedrijven & Partners" bij een bedrijf,
en alles wissen na de lancering. Er worden geen cookies gezet en geen IP-adressen bewaard. Alles staat uitgelegd in `docs/landing-page.md`.
Nieuwe tabellen: `signups` en `landing_daily` (migratie `0022_signups.sql`, alleen toevoegingen; `deploy.bat` voert die zelf uit). Tests: `tests/landing-api.mjs` en `tests/landing-ui.mjs`.

## 17. Beheerpaneel: Home, een kort menu met tabbladen, en teamleden (december 2026)

- **Home** (`/admin`): grote knoppen per onderdeel, met een zin over wat erin zit en de pagina's als kleine labels. Boven de knoppen (alleen voor de eigenaar): vier getallen (wachtlijst, bedrijven om te bekijken, gebruikers, laatste back-up) en "Dit heeft aandacht nodig". Een teamlid ziet alleen de knoppen van wat hij mag.
- **Kort menu**: Home en elf onderdelen in drie groepen (Werk · Mensen · Cijfers en systeem), niet meer dertig pagina's. De pagina's van een onderdeel staan als **tabbladen** bovenaan (Activiteiten: Activities, Categories, Swipe Manager, Data quality, Catalogus-kwaliteit; Bedrijven: Bedrijven & Partners, Contracten, Financiën, Outreach; enzovoort). Alle pagina's hebben hun eigen adres behouden; er is niets weggehaald. Het oude Dashboard is nu het eerste tabblad van **Cijfers** (`/admin/dashboard`). Het menu staat in één bestand: `src/client/admin/nav.ts`.
- **Aanmeldingen** toont eerst de lijst met mensen, daaronder de welkomstmail en de cijfers.
- **Team en beveiliging**: wat alleen de eigenaar kan, **Pauzeer / Hervat** per teamlid, een veiligheids-back-up voordat iemand toegang krijgt of een lijst wordt gewist. Zie `docs/team-access.md`.
- Tests: `tests/admin-home-ui.mjs` (Home, menu, tabbladen, telefoon, Team-pagina, Aanmeldingen) en `tests/team-security.mjs`.

