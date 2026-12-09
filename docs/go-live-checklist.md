# VIBIN — go-live checklist (stand 9 december 2026)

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

## 3. Techniek en veiligheid

| | Stand |
|---|---|
| ⚠️ **Cloudflare-plan** | Het gratis plan is te klein voor een echte lancering. De limiet van 1.000 schrijfacties per dag voor sessies (KV) is na ±200 inlogmomenten op; daarna kunnen mensen niet meer inloggen. Ook 100.000 verzoeken per dag (elke pagina-weergave telt ±10) en 5 miljoen database-leesacties per dag zijn snel op. **Neem vóór de lancering het betaalde Workers-plan (±$5/maand)** in het Cloudflare-dashboard. Dat kan alleen jij. |
| ✅ Instellingen | E-mailverzending, versleuteling, herstelcode en support-mail staan ingesteld. |
| 🔧 Rate limiter | Valt niet meer uit als KV tijdelijk niet werkt (hij laat dan het verzoek door in plaats van inloggen te blokkeren). |
| ✅ Rollen en File Manager | Server-side afgedwongen; 170 API-tests, 40 browsertests en 243 unit-tests slagen. Een onafhankelijke code-review is gevraagd (zie onderaan voor de uitkomst). |
| ⚠️ Outreach | Staat op **LIVE**: 91 mails verstuurd, 40 mislukt, **26 goedgekeurde mails wachten** en 8 concepten. Controleer in Admin → Outreach dat dit zo bedoeld is. |
| ✅ "Binnenkort"-modus | Staat nog AAN. Alleen jij zet hem uit (Admin → Instellingen) op het moment dat je live gaat. |

## 4. Wat jij nog moet doen

1. **Live zetten van de nieuwste versie:** dubbelklik op `deploy.bat` in de map `mingo-1.2` (of draai `git pull`, `npm install`, `npm run deploy`). Dit zet de fixes uit punt 2 en 3 live.
2. Cloudflare betaald plan nemen (zie hierboven).
3. De 32 activiteiten uit beslissing 1 bekijken en verbergen wat niet past.
4. Outreach-wachtrij controleren.
5. Optioneel: GitHub-token voor de File Manager (`npx wrangler secret put GITHUB_TOKEN`).
6. Het Cloudflare-token waarmee de onderzoeksresultaten naar de database zijn geschreven intrekken.
7. Als alles klopt: "binnenkort"-modus uitzetten = live.
