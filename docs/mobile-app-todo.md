# Later te doen in de mobiele app (vibin-mobile)

De app (hoofdtak `master` van vibin-mobile, sinds 1 januari 2027) toont de website zelf; bijna alles zit er dus vanzelf in.

## Nieuwe app: nodig vóór de lancering (robotcontrole)

De website heeft nu een robotcontrole (Cloudflare Turnstile) in een ingebed kadertje. In de huidige app stuurt `onShouldStartLoadWithRequest`
(`App.tsx`) zo'n kadertje op iPhone naar de browser, waardoor inloggen en aanmelden in de app niet zouden werken. Bovenaan die functie moet:

```ts
// kaders binnen onze eigen pagina (de robotcontrole) laden gewoon; alleen hele pagina's gaan de app uit
if (req.isTopFrame === false) return true;
```

Android meldt ingebedde kaders niet, dus daar verandert niets. Google- en Face ID-knoppen zijn in de app bewust verborgen (`inApp()`).

---

## Oude lijst (achterhaald)

> **Achterhaald.** Deze lijst hoort bij de oude, zelfgebouwde app (tak `master`); alles hieronder zit in de nieuwe app vanzelf.

De website en server kunnen dit al; de app is nog niet aangepast.

- **Gasten:** badge "Gast", voortgang "7/30", "telt nog niet mee" in de ledenlijst (`members[].isGuest/swiped/counts/done/tone`).
- **Organisator:** label Gastlink / Website / App (`joinedVia`, `lastVia`), "We zijn met N" (`PUT /groups/:id/expected`), link intrekken (`POST /groups/:id/invite/renew`).
- **Ronde en deadline:** kaarten per persoon, deadline, "meeste stemmen wint", nog een ronde, WhatsApp-herinnering (`PUT /groups/:id/round`, `POST /groups/:id/round/more`).
- **Bijna! / finale:** blok op de groepspagina (`GET /groups/:id/near`), "Toch oké" = gewone ja-stem.
- **Hoe was het?:** vraag de dag na het plan (`GET /groups/:id/reviews`, `POST /plans/:id/review`), score bij een activiteit (`GET /activities/:id/rating`).
- **Deals:** label op de swipekaart (`GET /deals/active`), de deal en de code van de groep op de planpagina (`GET /plans/:id/extras`, `POST /plans/:id/deals/:dealId/code`).
- **Punten:** eigen scherm met saldo, niveau, beloningen en codes (`GET /points`, `POST /points/rewards/:id/redeem`, `POST /points/codes/:id/cancel`).
- **Weer en wie doet wat:** weer op de plan- en datumpagina (`GET /plans/:id/weather`, `GET /groups/:id/date-weather`), binnen-alternatief (`PUT /plans/:id/swap-choice`), boeken en rijden (`PUT|DELETE /plans/:id/roles/book|drive|ride`, `PUT /plans/:id/booked`).
- **Meldingen:** nieuwe soorten `deadline_reminder`, `finale`, `how_was_it` (tikken moet de juiste pagina openen) en de schakelaars `n_match`, `n_near`, `n_deadline`, `n_plan`, `n_after`, `mail_all`.
- **Herkomst:** de app moet bij elk verzoek `X-Vibin-Client: mobile` blijven sturen en liefst ook `X-Vibin-Lang` (nl/en).
- **Uitnodigingslinks:** `/join/:code` en `/terug` (persoonlijke link van een gast) bij de deep links nakijken.
