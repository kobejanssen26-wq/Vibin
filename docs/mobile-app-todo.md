# Later te doen in de mobiele app (vibin-mobile)

> **Achterhaald.** Deze lijst hoort bij de oude, zelfgebouwde app (tak `master` van vibin-mobile). De nieuwe app toont de website zelf en staat
> in de tak `claude/fervent-ramanujan-o32kh5` (zie `docs/all-in-one-check.md`); alles hieronder zit daarin vanzelf.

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
