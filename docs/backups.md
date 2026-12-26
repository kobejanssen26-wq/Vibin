# Back-ups van VIBIN — in gewone taal

Alles hieronder is gebouwd, getest en verwacht niets van buitenaf, behalve **één ding dat jij moet doen**: de `ENCRYPTION_KEY` bewaren (zie "Het allerbelangrijkste").

## Wat je ziet: Admin → Systeem → **Back-ups**

- Bovenaan een kaartje met de stand van zaken: groen = er is een recente, gecontroleerde back-up; oranje = de laatste is ouder dan 36 uur of er is er nog geen; rood = er is een fout (met de foutmelding erbij) of er ontbreekt een sleutel.
- **Nu een back-up maken**: dat kost een paar seconden. De back-up wordt meteen teruggelezen en gecontroleerd: "gelukt" betekent dus "ik heb hem teruggelezen en hij klopt".
- **Elke dag automatisch** (aan/uit-vinkje): de dagelijkse controle van de server maakt er zelf één als de laatste ouder is dan een dag. Oude worden opgeruimd: de laatste 7 dagen blijven, plus één per week voor de 4 weken daarvoor. Handmatige (10), herstelpunten (5) en geïmporteerde (5) hebben hun eigen aantal. De allernieuwste geslaagde back-up wordt nooit opgeruimd.
- Per back-up: **Controleren** (alles opnieuw openen en vergelijken), **Downloaden** (één bestand `.vibinbackup`), **Terugzetten…**, **Verwijderen** (niet de enige geslaagde).
- **Back-up uit een bestand toevoegen…**: voor als je de site opnieuw moet opbouwen (zie "Als alles weg is").
- **Bewaarde bestanden controleren**: leest elk bestand uit de bestandsbeheerder opnieuw en vergelijkt het met de vingerafdruk van bij het uploaden.

## Wat zit er in een back-up, en wat niet

| Wel | Niet |
|---|---|
| alle tabellen van de database: gebruikers, profielen, groepen, matches, activiteiten, bedrijven, contactpersonen, contracten (alle versies), facturen en betalingen, de **lijst** van bestanden (naam, map, grootte, vingerafdruk), instellingen, uitnodigingen, outreach, ondersteuning, de authenticator-gegevens en herstelcodes van de beheerders (versleuteld) | **de inhoud van de bestanden zelf** (de bytes van een PDF). Die zijn te groot om in een rij-kopie te steken. Je ziet dat ze ontbreken met "Bewaarde bestanden controleren". Bewaar belangrijke contracten ook zelf. |
| de logboeken (audit log e.d.) **om te lezen** | lopende aanmeldingen (sessies) en eenmalige links: die terugzetten zou oude aanmeldingen weer laten werken |
| een inhoudsopgave met aantallen en vingerafdrukken, de lijst van toegepaste migraties en de **namen** (nooit de waarden) van de ingestelde geheimen | de back-ups zelf |

Alles wat erin zit is **versleuteld** (AES-256-GCM met je `ENCRYPTION_KEY`), per stuk gebonden aan zijn tabel en volgnummer. Een gedownload bestand is zonder die sleutel waardeloos voor wie het vindt — en voor jou ook.

## Het allerbelangrijkste

> **Bewaar de `ENCRYPTION_KEY` op een tweede plek, buiten Cloudflare** (bijvoorbeeld in je wachtwoordmanager). Zonder die sleutel kan geen enkele back-up geopend worden, en ook de kluis met inloggegevens in het beheerpaneel niet. De sleutel staat in Cloudflare als geheim (`npx wrangler secret put ENCRYPTION_KEY`) en nergens anders.

## Terugzetten — veilig, in drie stappen

1. **Bekijken.** Je kiest "Terugzetten…" bij een back-up. Het systeem zet de back-up *naast* de echte gegevens (in tijdelijke tabellen) en toont per tabel hoeveel er **toegevoegd (+)**, **gewijzigd (~)** en **verwijderd (−)** zou worden. Er verandert niets aan de echte gegevens.
2. **Herstelpunt.** Wil je doorgaan, dan typ je het woord **HERSTEL**. Het systeem maakt dan eerst automatisch een back-up van *nu* (het herstelpunt). Zonder zo'n herstelpunt van het afgelopen uur weigert de server het terugzetten, ook als iemand de knop omzeilt.
3. **Terugzetten.** Alles gebeurt in **één transactie**: eerst worden rijen verwijderd die niet in de back-up staan (kinderen vóór ouders), dan worden de rijen uit de back-up geschreven (zelfde sleutel = overschreven). Faalt er iets, dan is er **niets** veranderd. Je eigen aanmelding blijft gewoon werken.

Wil je terug? Kies bij "Terugzetten…" het herstelpunt: dat zet de situatie van vóór je terugzetten terug.

**Wat een terugzetten nooit doet:** de logboeken terugdraaien (`audit_log`, `credential_access_log`, `db_change_sets`, `db_changes`): geschiedenis wordt niet herschreven. Een tabel verwijderen of de database vervangen.

Als de database sinds de back-up is aangepast (nieuwe migraties), zie je een waarschuwing: nieuwe kolommen krijgen hun standaardwaarde, verdwenen kolommen worden overgeslagen. Kan een tabel niet netjes terug (bijvoorbeeld omdat de sleutelkolommen veranderd zijn), dan wordt die tabel overgeslagen en staat dat in het overzicht.

## Als alles weg is (de ramp-route)

Voorwaarden: je hebt **een gedownload `.vibinbackup`-bestand** en **dezelfde `ENCRYPTION_KEY`**.

1. Maak een nieuwe Cloudflare-database, zet in `wrangler.jsonc` de nieuwe `database_id`, en laat `deploy.bat` lopen (dat past ook alle migraties toe).
2. Zet de geheimen opnieuw, **met dezelfde `ENCRYPTION_KEY`** (`npx wrangler secret put …`).
3. Open `/admin`: de eerste keer maak je een tijdelijke eigenaar aan.
4. Admin → Back-ups → **Back-up uit een bestand toevoegen…** → kies het bestand. Het wordt geopend met de sleutel, elk stuk gecontroleerd en toegevoegd.
5. **Terugzetten…** → typ HERSTEL. De tijdelijke eigenaar verdwijnt; de oorspronkelijke eigenaar is terug, met het **oorspronkelijke wachtwoord en de oorspronkelijke authenticator-app**.
6. De inhoud van de bestanden ontbreekt dan nog (zie hierboven): zet ze terug uit je eigen kopieën.

Dit hele traject (lege kopie van de site → bestand importeren → terugzetten → opnieuw inloggen met het oude wachtwoord en de oude authenticator-code) wordt door `tests/backup-api.mjs` echt doorlopen, met drie draaiende kopieën van de site.

## Cloudflare's eigen vangnet: D1 Time Travel

Naast deze back-ups kan Cloudflare de database terugzetten naar **elk moment van de afgelopen 30 dagen** (betaald plan; 7 dagen bij het gratis plan). Dat is een commando op je computer, geen knop in VIBIN:

```
npx wrangler d1 time-travel info vibin-db
npx wrangler d1 time-travel restore vibin-db --timestamp=2026-12-24T09:30:00Z
```

Dit is een functie van Cloudflare; ik heb het commando niet kunnen uitproberen (daar is een echt Cloudflare-account voor nodig). Het is het enige middel dat ook de **inhoud van de bestanden** terugbrengt.

## Eerlijke grenzen

- Een back-up staat standaard **in dezelfde database** als de gegevens. Dat beschermt tegen per-ongeluk-gewist en tegen een foute import, **niet** tegen het verlies van de hele database. Daarvoor is **downloaden en buiten VIBIN bewaren** nodig (of Time Travel).
- Een back-up is geen momentopname van één seconde: de tabellen worden na elkaar gelezen. Pas je tijdens het maken iets aan, dan kan een kind net niet meer bij zijn ouder zitten. Het terugzetten controleert dat en weigert dan, in plaats van half te werken.
- Het maken en terugzetten kost rekentijd van de server. Het is getest met een kleine database; bij een zeer grote database (honderdduizenden rijen) loopt Cloudflare tegen zijn grenzen aan (maximaal ongeveer 1.000 databasevragen en 30 seconden rekentijd per verzoek op het betaalde plan; het gratis plan geeft slechts 10 milliseconden en is daarvoor te weinig). De grens `BACKUP_MAX_MB` (standaard 150 MB) zorgt dat een te grote back-up netjes mislukt met een duidelijke melding in plaats van de server te belasten.
- Het bestand is maximaal 60 MB bij downloaden en importeren.
- De cron-controle (elke 30 minuten) bestaat al; de automatische back-up is daar een extra stap in. Zonder `ENCRYPTION_KEY` wordt er **geen** (onversleutelde) back-up gemaakt: het scherm zegt dat in rood.

## Wat er in het logboek komt

Elke actie staat in de audit log (Admin → Systeem → Audit log, nu met uitleg in gewoon Nederlands): back-up gemaakt (handmatig/automatisch/mislukt), gecontroleerd, gedownload, geïmporteerd, terugzetten bekeken, teruggezet (met de aantallen, nooit met gegevens), verwijderd, instelling veranderd, bestanden gecontroleerd. De automatische back-up staat er als "systeem". In de logboeken staan nooit sleutels, wachtwoorden of inhoud.

## Technisch (voor wie het wil nalezen)

- Code: `src/worker/lib/backup.ts` (maken, controleren, bestand, bewaartermijnen, terugzetten), `src/worker/routes/admin-backups.ts` (alleen eigenaar), migratie `0021_backups.sql` (`backup_snapshots`, `backup_parts`), `crypto-box.ts` (`sealBytes`/`openBytes`).
- Een stuk = ±400 KB JSON-regels → gzip → AES-GCM met als "extra gegevens" `vibin-backup:<uid>:<tabel>:<nummer>`, zodat een stuk niet ongemerkt naar een andere tabel kan verhuizen.
- Het bestand is een **opgeslagen** zip (niet gecomprimeerd): het inlezen weigert elke gecomprimeerde ingang, dus een back-upbestand kan geen zip-bom zijn.
- Terugzetten laadt de rijen met `json_each` in tijdelijke tabellen `_restore_<tabel>` (één vraag per stuk), vergelijkt met `EXCEPT` en `NOT EXISTS`, en past toe met `PRAGMA defer_foreign_keys` in één `batch` (= één transactie).
- Tests: `src/worker/lib/backup.test.ts` (bewaartermijnen, volgorde, manifest), `crypto-box.test.ts`, en `tests/backup-api.mjs` (zie bovenaan dat bestand voor de 14 onderdelen).
