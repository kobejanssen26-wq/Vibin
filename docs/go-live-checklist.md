# VIBIN — go-live checklist (stand 9 december 2026)

> **Deels verouderd.** De actuele stand (1 en 2 januari 2027) staat in `docs/all-in-one-check.md`: wat klaar is, wat alleen de eigenaar kan doen en wat kan wachten. Uitrollen gaat sinds 30 december 2026 vanzelf (`docs/automatic-deploy.md`), dus `deploy.bat` hieronder is alleen nog een noodoplossing.

Dit is de afvinklijst voor de livegang: wat gecontroleerd is, wat al gefixt is, wat nog bij jou ligt.
✅ = klaar · ⚠️ = jouw beslissing nodig · 🔧 = fix staat in de code, werkt na de volgende deploy (dubbelklik `deploy.bat`).

## 1. Catalogus: 1.014 actieve activiteiten

| | Stand |
|---|---|
| ✅ Onderzoek | Alle 2.563 onderzochte activiteiten hebben een gecontroleerd resultaat (bronnen + citaten). Van de 1.014 actieve: 385 goedgekeurd, 406 gecorrigeerd (adres/website/enz. uit bronnen), 192 "handmatig" (niet te bewijzen met openbare bronnen), 28 + 3 zie hieronder. |
| ✅ Websites | 835 sites live gecontroleerd: 735 in orde, 37 geblokkeerd door botbescherming (niet te controleren), 25 sturen door naar een ander domein (meestal herbranding, werkt), 38 onbereikbaar. **Gefixt in productie:** 3 verkeerde of gekaapte links verwijderd (o.a. een link die naar casino-spam leidde en een die naar een "domein te koop"-pagina ging), 3 verhuisde adressen bijgewerkt, 8 links naar domeinen die niet meer bestaan ontkoppeld. De rest is niet te verifiëren vanuit onze omgeving (server geeft fout of blokkeert ons). |
| ✅ Afbeeldingen | Alle 185 verschillende afbeeldings-URL's gecontroleerd, alle 153 eigen foto's bekeken. 2 kapotte foto's vervangen. 310 activiteiten kregen een passendere algemene foto (escape rooms, arcades, pretparken, waterparken, sportcentra, lasergames, paintball, schaatsbanen, dierentuinen, wijn, trampolineparken; vrij te gebruiken foto's van Wikimedia Commons met bronvermelding). |
| ✅ Beschrijvingen | 122 nieuwe beschrijvingen toegevoegd, elk gecontroleerd tegen de tekst van de eigen website van de activiteit. |
| ⚠️ Nog zonder beschrijving | 282 activiteiten (vooral plekjes zonder eigen website). De kaart toont dan geen tekst; dat is bewust (geen verzinsels). |
| ⚠️ Nog zonder eigen foto | 861 van de 1.014 tonen een algemene sfeerfoto van hun soort. De 131 eigen foto's van officiële websites hebben geen bronvermelding: dat zijn foto's van de organisaties zelf, zonder aparte toestemming. Veiligste weg: de outreach gebruiken om foto's en toestemming te vragen. |
| ⚠️ Gaten | 377 zonder straatadres (alleen kaartlocatie), 824 zonder openingsuren. De app werkt daarmee, maar datum-afspraken kunnen dan niet op openingsuren controleren. |

### ⚠️ Beslissing 1: 32 actieve activiteiten die het onderzoek afraadt of gesloten noemt

Jij hebt deze in de Swipe Manager bewaard, dus ze staan nog actief (jouw keuze wint van het onderzoek). Wil je ze verbergen? Dat kan in Admin → Catalogus-kwaliteit → Onderzoek.

| Onderzoek zegt | Activiteit | Plaats | Soort |
|---|---|---|---|
| past niet | Aux Portes des Rêves | Jette | Board games |
| past niet | Baobab | Neder Over Heembeek | Board games |
| past niet | Bibliothèque communale d'Houdeng-Gœgnies | Houdeng-GœGnies | Arcade |
| past niet | Brouwerij Kerkom | Kerkom Bij Sint Truiden | Brewery |
| past niet | CGS Card games shop | Leuven | Board games |
| past niet | Carrière des Awirs | Awirs | Bouldering |
| past niet | Cethena | Orcq | Board games |
| past niet | Château de La Chapelle | Tavier | Castle |
| past niet | Château de Resteigne | Resteigne | Castle |
| past niet | Cine Paris | Bruxelles | Cinema |
| past niet | Ciné SHAPE | Maisieres | Cinema |
| past niet | Circus Casino | Aubange | Board games |
| past niet | Circus Casino Holsbeek | Holsbeek | Board games |
| past niet | EnjoyToday | Oudenaarde | Meeting and team-building venue |
| past niet | Fahrbar | Ottignies | Brewery |
| past niet | Family Game Center | Asquillies | Board games |
| past niet | Golden Palace | Athus | Board games |
| past niet | Golden Palace | Aubange | Board games |
| past niet | Jocari | LièGe | Board games |
| past niet | Kasteel ter Meiren | Meer | Castle |
| past niet | Le Grand Môme | Plombieres | Arcade |
| past niet | Madison | Athus | Board games |
| past niet | Madison Casino | Baelen | Board games |
| past niet | Nicky’s Escaperoom | Gorsem | Escape room |
| past niet | Quartier Papier | Zaventem | Events venue |
| past niet | Salle de Projection | Louveigne | Cinema |
| past niet | Sexy World | Sint Amandsberg | Cinema |
| past niet | t' Nieuwhuys | Hoegaarden | Brewery |
| gesloten | Club 3000 | Saint Gilles | Cinema |
| gesloten | Idiaal | Aarschot | Board games |
| gesloten | Super Gaby Games | Bruxelles | Board games |
| gesloten (eigen site, juli 2026) | Cabaret Mademoiselle | Bruxelles | Theatre |

Let op: dit zijn onder meer **casino's** (Circus Casino ×2, Golden Palace ×2, Madison ×2) en een **erotica-winkel** (Sexy World, 18+). Voor een app voor vriendengroepen wil je die waarschijnlijk niet tonen.

## 2. De hele site doorlopen (browser, computer + telefoon)

✅ Landing, inloggen, account maken (echte formulieren), groep maken, instellen, swipen met de echte catalogus, match met twee personen, datum- en planpagina, chat, profiel, help, privacy, voorwaarden, contact en de 404-pagina werken, zonder fouten in de console en zonder horizontaal scrollen op 360 px.

Gevonden en gefixt in de code 🔧:
- Elke pagina had dezelfde titel → nu een eigen titel per scherm.
- Invoervelden zonder label (uitnodigingslink, chat, datum, tijd) → labels toegevoegd (toegankelijkheid).
- Te lichte kleine tekst (kleurcontrast) → donkerder gemaakt.
- Categorie-carrousel op de landingspagina niet met toetsenbord te bedienen → opgelost.
- Beveiligingsheaders (niemand mag VIBIN in een frame insluiten, dus ook het admin-paneel niet) → toegevoegd.
- Swipe-scherm: bij een klein deck met een locatiefilter (bijv. alleen spa's rond een klein dorp) bleef het na de laatste kaart eindeloos "meer laden…" tonen in plaats van het eindscherm. De server telde "nog meer kaarten" in een vierkant rond de straal in plaats van in de cirkel zelf. Nu klopt het (met test).

## 3. Techniek en veiligheid

| | Stand |
|---|---|
| ⚠️ **Cloudflare-plan** | Het gratis plan is te klein voor een echte lancering. De limiet van 1.000 schrijfacties per dag voor sessies (KV) is na ±200 inlogmomenten op; daarna kunnen mensen niet meer inloggen. Ook 100.000 verzoeken per dag (elke pagina-weergave telt ±10) en 5 miljoen database-leesacties per dag zijn snel op. **Neem vóór de lancering het betaalde Workers-plan (±$5/maand)** in het Cloudflare-dashboard. Dat kan alleen jij. |
| ✅ Instellingen | E-mailverzending, versleuteling, herstelcode en support-mail staan ingesteld. |
| ✅ Welkomstmail | Wie zich aanmeldt krijgt meteen een bedankmail met afmeldlink (ook de mensen die al op de lijst stonden, via de cron). Aan/uit en testmail: Admin → Aanmeldingen. Zie `docs/landing-page.md`. |
| 🔧 Rate limiter | Telt in het geheugen door als KV tijdelijk niet werkt (eerder liet hij dan alles door of blokkeerde hij het inloggen). Foute inlogpogingen tellen per IP, per e-mail + IP en per e-mail, zodat niemand een ander met een paar pogingen kan buitensluiten. |
| ✅ Rollen en File Manager | Server-side afgedwongen. Een onafhankelijke beveiligingscontrole vond 16 punten, waaronder één ernstige; die zijn allemaal nagekeken en opgelost in de code (zie punt 5). 269 API-controles, 41 browsercontroles en 254 unit-tests slagen, plus de bestaande login-, outreach-, swipe- en voorbeeldtoegang-suites (24 + 24 + 174 + 146 + 42). |
| ✅ Automatische controle (CI) | Stond al weken rood: het inladen van de testdata crashte voordat er één test draaide (nu in stukjes), en 4 oude controles hingen aan die testdata (opgelost). Sinds de laatste versie is hij **groen** (typecheck, lint, 254 unit-tests, build, login-/beveiligings-/integratietests) en draait hij ook de nieuwe beveiligingstests. De stap "Deploy to Cloudflare" zet de site alleen zelf live als de twee Cloudflare-sleutels (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) in GitHub staan (Settings → Environments → production); die staan er niet, dus die stap meldt nu netjes "overgeslagen" in plaats van rood te worden. `deploy.bat` blijft dus de manier om live te zetten. |
| ⚠️ Outreach | Staat op **LIVE**: 91 mails verstuurd, 40 mislukt, **26 goedgekeurde mails wachten** en 8 concepten. Controleer in Admin → Outreach dat dit zo bedoeld is. |
| ✅ "Binnenkort"-modus | Staat nog AAN. Alleen jij zet hem uit (Admin → Instellingen) op het moment dat je live gaat. Bezoekers zien een kleine Engelstalige "stay updated"-pagina in de donkere merkkleuren met een e-mailveld en een ingeklapt formulier voor bedrijven (adres contact@vibin.be), geschikt als bestemming van advertenties (zie `docs/landing-page.md`). |

## 4. Wat jij nog moet doen

1. **Live zetten van de nieuwste versie:** dubbelklik op `deploy.bat` in de map `mingo-1.2` (of draai `git pull`, `npm install`, `npm run deploy`). Dit zet alle fixes uit punt 2, 3, 5 en 6 live.
2. **Cloudflare instellen (±10 minuten, stappen in `docs/security-hardening.md` → "Cloudflare"):** Always Use HTTPS, de firewall-regels (WAF) en Bot Fight Mode aanzetten, een rate-limit-regel voor de inlogpagina's, DNSSEC.
3. **E-mail tegen vervalsing:** de DMARC-regel van `p=none` naar `p=quarantine` (in twee stappen, zie hetzelfde document) en zorgen dat `security@`, `privacy@`, `hello@` en `contact@vibin.be` naar een mailbox gaan die je leest.
4. Cloudflare betaald plan nemen (zie hierboven).
5. De 32 activiteiten uit beslissing 1 bekijken en verbergen wat niet past.
6. Outreach-wachtrij controleren.
7. **Documenten:** open Admin → Documents, vul de bedrijfsgegevens in (`company-details.md`) en laat de privacyverklaring en gebruiksvoorwaarden door een jurist nakijken. Bepaal wie de map mag zien (Users → account → Role & access → *Documents: view/edit*).
8. Optioneel: GitHub-token voor de File Manager (`npx wrangler secret put GITHUB_TOKEN`). De File Manager schrijft nooit rechtstreeks naar de live code, alleen naar een aparte tak `admin-edits`; jij leest de wijzigingen op GitHub, voegt ze samen en deployt zelf.
9. Het Cloudflare-token waarmee de onderzoeksresultaten naar de database zijn geschreven intrekken.
10. Een **back-up van de database** maken en bewaren (`npx wrangler d1 export vibin-db --remote --output backup.sql`) en dat vóór de lancering één keer oefenen.
11. Als alles klopt: "binnenkort"-modus uitzetten = live.

## 5. Onafhankelijke beveiligingscontrole (rollen, inloggen, File Manager)

Een tweede, onafhankelijke controleur heeft het inloggen, de rollen en rechten, de uitnodigingen en de File Manager
bekeken met de blik van een aanvaller. Alle 16 bevindingen zijn door mij zelf in de code nagelopen; ze klopten allemaal en
zijn opgelost, elk met een nieuwe test. Ze werken zodra je de nieuwste versie live zet (`deploy.bat`).

| Ernst | Gevonden | Opgelost |
|---|---|---|
| 🔴 Ernstig | Wie alleen het **wachtwoord** van een medewerker kende, kon een nieuwe authenticator koppelen en zo de tweede inlogstap omzeilen. | Een authenticator koppelen kan alleen zolang er nog geen bevestigde is; daarna weigert de server (409). Koppelen is nu een POST met CSRF-controle, geen gewone link meer. |
| 🔴 Hoog | De File Manager schreef rechtstreeks naar de live tak (`main`) en een developer mocht zelfs server-code aanpassen. | Opslaan gaat alleen naar de reviewtak `admin-edits` (de app weigert `main` hoe dan ook). Alle server-code, database-migraties en deploy-bestanden zijn alleen door de eigenaar te wijzigen. De server controleert zelf type, grootte en versie van het bestand. Geheime bestanden (`.envrc`, `*.p8`, `id_*`, …) zijn onzichtbaar. |
| 🟠 Midden | Het onderdeel Catalogus-kwaliteit (onderzoeksuitslagen en jouw beslissingen) stond open voor catalogus-medewerkers; een met `%` gecodeerd pad kon de rechtencontrole omzeilen. | Alleen de eigenaar. De rechtencontrole kijkt naar het gedecodeerde pad en weigert `%`-paden voor niet-eigenaars. |
| 🟠 Midden | Een uitnodiging bleef geldig als de uitnodiger zijn rechten verloor of werd verwijderd. | Een uitnodiging is alleen zoveel waard als de rechten die de uitnodiger **op dat moment** nog heeft; bij verwijderen worden zijn open uitnodigingen ingetrokken. |
| 🟠 Midden | Catalogus-medewerkers konden affiliate-/commissievelden zien en wijzigen en de "forceer"-schakelaars gebruiken. | Alleen de eigenaar (ook in export en detailscherm). |
| 🟠 Midden | De rate limiter viel weg als KV uitviel; één IP kon het inloggen van een ander account blokkeren. | Telt in geheugen door; inlogpogingen tellen per e-mail + IP. |
| 🟡 Laag | Accounts met een niet-bevestigd e-mailadres konden zonder waarschuwing medewerker worden; een beheerder kon collega's met méér rechten aanpassen en zag het adres van de eigenaar; wachtwoord wijzigen beëindigde de admin-sessies niet; admin-verzoeken accepteerden ook formulier-tekst (cross-site formulier); een `javascript:`-link was als website in te voeren; uitnodigingstokens kwamen in het foutenlog. | Allemaal opgelost: toevoegen alleen bij bevestigd e-mailadres (de eigenaar krijgt een waarschuwing), collega's met meer rechten zijn onaanraakbaar, de eigenaar is anoniem in de lijst, sessies eindigen bij wachtwoordwijziging, alleen JSON, alleen http(s)-links, tokens worden uit het log gehaald. |

**Daarna nog verbeterd (zie punt 6):** een eenmalige inlogcode werkt nu echt maar één keer, geweigerde pogingen worden gelogd en medewerkers
beheren hun eigen sessies. Wat nog openstaat: opnieuw je wachtwoord invoeren bij een rolwijziging (laag risico).

**Over de testsuite:** 4 oudere controles in `tests/integration.mjs` faalden op een kale testdatabase en ook op de
vorige versie (dus niet door deze wijzigingen): drie over datumplanning op de openingsuren van "Bowling Leuven" (de
testdatabase had geen uurroosters; die worden nu bij het opzetten ingevuld) en één over "Swipe opnieuw", die op een
toevallig deck van 118 kaarten rekende (nu een klein, vast deck). Bij het uitzoeken daarvan kwam de swipe-fout uit punt 2
aan het licht.

**Opgelost, los van de beveiliging – de onbetrouwbare Swipe-testsuite:** `tests/swipe.mjs` (niet in de automatische controle) was af en toe
rood, ook op de versie van vóór de beveiligingsrondes. De app zelf werkte; de fout zat in de test, van dezelfde soort als hierboven: het
swipe-deck van een groep wordt bewust door elkaar geschud (`ORDER BY RANDOM()` + shuffle) en de test nam "de eerste kaart" als slachtoffer.
Ongeveer één run op drie was dat s3, s4 of s8, activiteiten die verderop in dezelfde test nog onaangeroerd moesten zijn: dan faalden 6 tot 8
controles of crashte de run. De test gebruikt nu vaste, nergens anders gebruikte activiteiten (s9, s10, s11) en meldt een geweigerde
voorbereidingsstap meteen op die regel. Daarna 8 runs achter elkaar: telkens 146 van 146.

## 6. Tweede beveiligingsronde: de hele website

Na de vraag om "alles zo veilig mogelijk te maken" heb ik **de hele site** doorgelicht (niet alleen het beheerpaneel): de echte
website, alle gebruikersroutes, de database-aanroepen, de browser-kant, de bibliotheken, de DNS-instellingen en de bouwstraat.
Alles staat uitgewerkt in `docs/security-hardening.md`. Samengevat:

| Gevonden | Opgelost |
|---|---|
| 🔴 **Bekende kwetsbaarheden in de webserver-bibliotheek (Hono)** en de routering, deels in onderdelen die de rechtencontrole raken | Bijgewerkt naar de laatste veilige versies |
| 🔴 **Uitnodigingscodes van groepen waren te raden** (6 tekens, geen begrenzing): een vreemde met een gratis account kon in een groep komen | Codes van 8 tekens, begrensd per account en per IP |
| 🟠 **Wachtwoord raden via een gestolen sessie** kon onbeperkt (wachtwoord wijzigen/verwijderen) | 6 pogingen per 15 minuten; meldingen naar het adres van het account |
| 🟠 **Een geschorst account bleef gewoon werken** tot de sessie verliep | Alle sessies eindigen meteen bij schorsen |
| 🟠 Inloggen werd alleen per IP begrensd (aanvallen vanaf veel adressen); een sessielijst kon "vollopen" | Begrenzing ook per account; nieuwe, robuuste sessielijst |
| 🟠 De site liep ook via `http://`, `www.` en een `workers.dev`-adres (buiten de firewall) | Alles wordt doorgestuurd naar `https://vibin.be`; het extra adres gaat uit |
| 🟠 Geen echt inhoudsbeleid (CSP) op de pagina's; geen HSTS op alle pagina's; lettertype kwam van Google (IP-adressen van bezoekers) | Strikt beleid op elk antwoord; lettertype van VIBIN zelf |
| 🟠 Geen grootte- en type-limiet op verzoeken; formulier-aanvallen op de login mogelijk | Max. 64 KB (beheer 2 MB), alleen JSON |
| 🟡 De Street View-koppeling kon betaalde Google-aanroepen opstoken; evenementenbronnen konden willekeurige adressen laten ophalen | Cache + limieten; alleen publieke webadressen |
| 🟡 Links uit de database zonder controle van het type; avatar op label i.p.v. inhoud gecontroleerd | Alleen `http(s)`; bytes gecontroleerd |
| 🟡 Eenmalige codes herbruikbaar; herstelcode dubbel te gebruiken; uitnodigingslink met geheim in het pad | Eenmalig (en atomisch); geheim na de `#` |
| ℹ️ Geen geheimen in de code of de geschiedenis (gecontroleerd); geen SQL-injectie; geen onveilige HTML in de pagina | — |

**Buiten de code (alleen jij kunt dat):** DMARC staat op `p=none` (vervalste mails "van vibin.be" worden niet tegengehouden), DNSSEC staat
uit en de firewallregels van Cloudflare moeten nog aan (stappen in `docs/security-hardening.md`).

**Een eerlijk woord:** geen enkele website is onhackbaar. Wat nu klaarstaat is: weinig aanvalsoppervlak, meerdere lagen na elkaar,
alles wat verdacht is wordt begrensd of gelogd, en geen enkele fout kan alles tegelijk openzetten. 72 nieuwe beveiligingscontroles (`tests/web-security.mjs`),
47 extra beveiligingscontroles in `tests/developer-access.mjs` en 48 extra eenheidstests bewaken dit bij elke wijziging.

## 7. Documenten en rechten

Er is nu een map met brieven, overeenkomsten en beleidsteksten (`documents/`, 30 bestanden, Nederlands) en in het beheerpaneel een pagina
**Documents** (naast de File Manager). De eigenaar bepaalt per persoon wie die map mag zien of aanpassen; dat staat los van de rechten
voor de programmacode. Nieuwe documenten kunnen direct in het paneel worden gemaakt. Alles wat wordt aangepast komt op de review-tak,
nooit op de live code. Details: `docs/developer-access.md` en `documents/README.md`.

## 8. Wie mag welke bestanden (niveaus)

Elk bestand en elke map heeft een **niveau**: **1** = alleen de eigenaar, **2** = eigenaar + beheerders, **3** = eigenaar + beheerders + developers.
Inloggen, rechten, database, live zetten en het beheerpaneel zelf staan **vergrendeld** op niveau 1: geen beheerder of developer kan er ooit bij,
en dat kan ook niet worden losgezet. De rest past de eigenaar zelf aan op **Admin → File access** (overzicht, zoekveld, "test een pad", eigen regels,
alles terugzetten). Wijzigingen gelden direct en komen in het logboek (`files.access_changed`). Op deze pagina komt een lege lijst eigen regels: de
standaardinstellingen zijn al streng (alles wat nergens genoemd wordt is alleen voor de eigenaar). Dit werkt pas in productie na de volgende deploy.
