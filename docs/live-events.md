# Live events

**Wat het doet.** Elke dag haalt VIBIN nieuwe evenementen op (van pop-up met activiteit tot grote show). Ze zitten tussen de gewone swipekaarten, met het label "Live event" en de datum. Er is geen apart onderdeel meer. Een match op een event kan alleen op de datum(s) van dat event. Is het voorbij, dan is de kaart weg en kan niemand ze nog swipen.

## Eenmalig aanzetten (alleen jij kunt dit)

Zonder sleutel komt er niets binnen. Twee bronnen:

| Bron | Wat | Waar je de sleutel vraagt | Naam van het geheim |
|---|---|---|---|
| UiTdatabank (publiq) | Vlaanderen en Brussel, ook het kleine aanbod | platform.publiq.be → nieuwe integratie "Search API" → toegang tot **productie** aanvragen | `UITDATABANK_CLIENT_ID` |
| Ticketmaster | grote concerten en shows, heel België | developer.ticketmaster.com → account → "Consumer Key" (gratis) | `TICKETMASTER_API_KEY` |

De sleutel zet je in Cloudflare: **Workers & Pages → vibin → Settings → Variables and Secrets → Add**, type **Secret**, met de naam uit de tabel. Binnen 30 minuten begint het ophalen; de eerste volledige lijst kan bijna een dag duren.

Nakijken: in het beheer onder **Events** staat per bron het resultaat van de laatste keer.

## Goed om te weten

- Ook hier geldt: geen eigen foto, geen kaart.
- UiTdatabank wordt 3 weken vooruit gelezen, Ticketmaster 9 weken. Wallonië komt enkel via Ticketmaster.
- Een event zelf toevoegen kan in het beheer; het staat meteen tussen de kaarten.
- Code: `src/worker/events/` (bronnen, `bulk.ts`, `mirror.ts`).
