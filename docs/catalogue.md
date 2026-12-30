# De catalogus: regels, opruiming en hoe je het terugdraait

Dit is de lijst met activiteiten die VIBIN laat swipen. In december 2026 is hij opgeruimd volgens de wensen van de eigenaar: **liever een kleinere lijst met goede activiteiten dan een grote met slechte.**

## De regels

1. **Een activiteit is iets wat een groep samen kan doen als uitstapje**: spelen, klimmen, racen, bezoeken, proeven, maken, ontspannen. Geen restaurant, café, bar, club, winkel, markt of feestzaal. Geen vereniging waar je lid van moet zijn (voetbalclub, roeiclub, modelvliegclub), geen gemeentelijke sporthal, geen fitness of schoonheidsverzorging, geen casino. Eten en drinken telt alleen als **beleving** (een rondleiding, proeverij of workshop). Restaurants en cafés komen later misschien terug als apart product ("Vibin food"); series en films swipen als "Vibin watch".
2. **Zonder foto van de plek zelf geen kaart.** De foto komt van de eigen website van de plek (of is gecontroleerd). Een stockfoto van "een bowlingbaan" telt niet. In de code staat dit op één plek: `src/worker/lib/visibility.ts`. Het beheer ziet alles, zodat je iets kunt herstellen in plaats van kwijt te raken.
3. **Genoeg informatie**: een website die werkt (en bij de plek hoort), een naam, een stad, en een echte Engelse beschrijving.
4. **Een categorie die klopt.** Negen categorieën (Sport, Avontuur, Games, Entertainment, Creatief, Eten en drinken-beleving, Ontspanning, Cultuur, Natuur) met ongeveer vijftig vaste soorten (Klimmen & bouldering, Escape rooms, Dierentuinen, …). Nachtleven, Leren en Overig zijn uitgezet (er zit niets meer in); ze blijven geldig voor oude stemmen en bewaarde filters. De lijst staat in `scripts/catalogue/taxonomy.py` en in de app (`src/shared/constants.ts`); de test `src/shared/constants.test.ts` zorgt dat ze hetzelfde zeggen. In het beheer kies je een soort uit die lijst, geen vrije tekst meer.
5. **Overal in België minstens 60 activiteiten binnen 90 km**, ook voor wie vlak bij de grens woont. Daarom staan er ook activiteiten net over de grens (Luxemburg, Frankrijk, Duitsland, Nederland).
6. **Leeftijd.** Elke soort activiteit heeft een voorzichtige minimumleeftijd (paintball 12+, laser game 6+, sauna 16+, brouwerij 16+, enz.) tenzij de plek zelf iets anders zegt. Bij "Wie komt er mee?" in de groepsinstellingen kiest een groep de jongste persoon (jonger dan 6, 6+, 12+, 16+, 18+); dan krijgt de groep alleen activiteiten waar die persoon aan mee kan doen. Geen keuze = geen filter.

## Wat er is gebeurd

| | Aantal |
|---|---|
| Zichtbaar vóór de opruiming | 1.014 |
| Zichtbaar erna | **669** (466 van de oude lijst + 203 nieuwe) |
| Verborgen | 548 |
| Waarvan buiten België (Frankrijk 33, Luxemburg 15, Duitsland 8, Nederland 5) | 61 |
| Kleinste aantal activiteiten binnen 90 km van een Belgische plaats | **64** (was 15, in de Gaume) |
| Activiteiten met een minimumleeftijd | 310 van 669 (de rest heeft geen minimum) |

Per categorie: Cultuur 157, Sport 113, Entertainment 112, Games 81, Avontuur 69, Natuur 52, Ontspanning 37, Eten en drinken (beleving) 32, Creatief 16.

**Waarom 548 verdwenen** (de belangrijkste redenen): 182 zonder foto van de plek zelf, 159 zonder website, 26 zonder iets om te boeken (geen rondleiding, proeverij of workshop), 24 geen activiteit (club, bar, markt, zaal, …), 23 winkels, 23 spelwinkels waar je niet kunt spelen, 21 clubs waar je lid van moet worden, 14 met een dode website, 14 restaurants, cafés of wijnhandels, 9 verenigingen, 8 casino's, 8 fitness of schoonheidszorg. Per activiteit staat de reden bij Beheer → Catalogus-kwaliteit.

**Wat er bij kwam**: 203 nieuwe activiteiten, elk met een website die antwoordde, een foto van die website en een beschrijving die uit de eigen tekst van de plek is geschreven. Daarvan zijn 142 in België zelf (bekende musea, kastelen, spa's, karting, minigolf, binnenspeeltuinen, …) en 61 net over de grens. Veertien oude activiteiten die we zonder website hadden, kregen alsnog hun website en foto.

**Een foto telt alleen als hij van de plek is**: dezelfde foto op de pagina's van meerdere steden (een merkfoto van een keten) of een foto van een stockfotosite telt niet. Daardoor verloren 41 plekken hun foto en dus hun kaart (o.a. enkele BattleKart-, Pathé-, Jumplay- en Gamestate-vestigingen). Krijgen ze later een eigen foto, dan komen ze vanzelf terug.

Niets is gewist. Wat verdween, is **verborgen** (`active = 0`) met een regel in `activity_audits` die zegt waarom (zichtbaar in Beheer → Catalogus-kwaliteit), en van elke aangepaste rij staat een kopie in de tabel `catalogue_cleanup_backup`.

## Terugdraaien

- **Eén activiteit terug**: Beheer → Catalogus-kwaliteit → de regel "catalogue_cleanup_2026_12" → herstellen. Of Beheer → Activiteiten → bewerken en weer aanzetten.
- **Alles terug**: `npx wrangler d1 execute vibin-db --remote --file=scripts/catalogue/revert.sql` (eerst het D1 Time Travel-bookmark noteren: `npx wrangler d1 time-travel info vibin-db`). Het script zet elke rij terug zoals hij was, zet de nieuwe activiteiten uit en de oude categorielijst weer aan. Het is getest: `scripts/catalogue/verify-sql.py` past eerst de opruiming toe en dan `revert.sql` op een kopie en controleert dat alles weer precies gelijk is.

## Hoe het gemaakt is (en opnieuw kan)

Alles staat in `scripts/catalogue/`; de uitkomst in `data/catalogue/2026-12/`.

| Stap | Script | Wat het doet |
|---|---|---|
| 1 | `scripts/audit/export-working-db.py` | maakt een lokale kopie van wat nu in productie staat (alleen lezen) |
| 2 | `scripts/enrich/site-images.mjs`, `site-images-browser.mjs` | bezoekt de website van elke activiteit (netjes: robots.txt, één pagina, geen formulieren) en zoekt een echte foto van de plek en de eigen tekst; een foto moet groot genoeg zijn, de juiste vorm hebben en er als een foto uitzien |
| 3 | `plan.py` | beslist per activiteit met regels: blijft of gaat, en waarom (geen foto, geen website, geen activiteit, …) |
| 4 | `fetch-border.mjs`, `border-select.py` | haalt kandidaten uit OpenStreetMap rond België en kiest eerst wat de dunste plekken vult; ook activiteiten die we al hadden maar zonder website, waarvan OpenStreetMap de website nu kent ("rescues") |
| 5 | `border-vet.py`, `geocode.mjs`, `add-border.py` | controleert elke kandidaat (website antwoordt, pagina gaat over de plek, foto van de plek zelf, echte tekst), zoekt het adres op en voegt samen; beschrijvingen zijn met de hand geschreven uit wat de site zelf zegt |
| 6 | `overrides-2026-12.py` | de beslissingen met de hand (bv. een café dat toch in de lijst zat) |
| 7 | `build-sql.py` | maakt de SQL: `01_backup`, `02_hide`, `03_update`, `04_additions`, `05_categories` |
| 8 | `verify-sql.py` | past de SQL toe op een **kopie** en controleert: elke zichtbare activiteit heeft website, eigen foto en echte tekst; geen dubbele plekken; elke verborgen rij heeft een reden en een back-up; overal in België minstens 60 binnen 90 km; en dat `revert.sql` alles terugzet |
| 9 | `coverage.py` | laat de dunste plekken van België zien |

De SQL wordt toegepast met `npx wrangler d1 execute vibin-db --remote --file=data/catalogue/2026-12/sql/0N_….sql`, in volgorde, **na** migratie `0027` (die maakt `catalogue_cleanup_backup` aan; `deploy.bat` doet dat). Het raakt productiegegevens: vraag dus eerst, en noteer het bookmark.

**Stand van zaken (30 december 2026): toegepast.** De migraties tot en met `0027` en de opruiming zelf staan in de echte database. Nagekeken met alleen-lezen vragen: 1.014 rijen veilig in `catalogue_cleanup_backup`, 669 activiteiten actief en allemaal zichtbaar (310 met leeftijd), 203 nieuwe rijen erbij (3.713 → 3.916), en de categorieën precies zoals gepland (culture 157, sport 113, entertainment 112, gaming 81, adventure 69, nature 52, relaxation 37, food_drinks 32, creative 16). Herstelpunt vlak **voor** de opruiming: `0000255e-00000000-00005151-7a755fbab95bedafe3281b1da1253818`; direct **erna**: `0000255f-00000029-00005151-b0e00a9f39ddf3c11cfd864df9f15faf` (`npx wrangler d1 time-travel restore vibin-db --bookmark=…` zet de héle database terug naar dat moment; `scripts/catalogue/revert.sql` zet alleen de activiteiten terug en laat al het andere ongemoeid). De site staat nog in "binnenkort"-stand. Wat nog moet: `deploy.bat` op de computer van de eigenaar (zet de nieuwe code live en past ook de nieuwere migraties `0028` t/m `0030` van de andere chat toe).

## Daarna bijhouden

- Een nieuwe activiteit in het beheer (of via CSV-import) wordt pas getoond als hij een eigen foto heeft (`image_is_generic = 0`). De kwaliteitsregels van `activity-quality.ts` blijven gelden.
- Komt er een categorie of soort bij, pas dan `taxonomy.py` **en** `constants.ts` aan (de test faalt anders).
- Wil je de dekking opnieuw meten: `python3 -I scripts/catalogue/coverage.py <kopie.db> <plan.json> 90`.
