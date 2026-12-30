# Later te doen in de mobiele app (vibin-mobile)

De website en server kunnen dit al; de app is nog niet aangepast.

- **Gasten:** badge "Gast", voortgang "7/30", "telt nog niet mee" in de ledenlijst (`members[].isGuest/swiped/counts/done/tone`).
- **Organisator:** label Gastlink / Website / App (`joinedVia`, `lastVia`), "We zijn met N" (`PUT /groups/:id/expected`), link intrekken (`POST /groups/:id/invite/renew`).
- **Ronde en deadline:** kaarten per persoon, deadline, "meeste stemmen wint", nog een ronde, WhatsApp-herinnering (`PUT /groups/:id/round`, `POST /groups/:id/round/more`).
- **Bijna! / finale:** blok op de groepspagina (`GET /groups/:id/near`), "Toch oké" = gewone ja-stem.
- **Hoe was het?:** vraag de dag na het plan (`GET /groups/:id/reviews`, `POST /plans/:id/review`), score bij een activiteit (`GET /activities/:id/rating`).
- **Meldingen:** nieuwe soorten `deadline_reminder`, `finale`, `how_was_it` (tikken moet de juiste pagina openen) en de schakelaars `n_match`, `n_near`, `n_deadline`, `n_plan`, `n_after`, `mail_all`.
- **Herkomst:** de app moet bij elk verzoek `X-Vibin-Client: mobile` blijven sturen en liefst ook `X-Vibin-Lang` (nl/en).
- **Uitnodigingslinks:** `/join/:code` en `/terug` (persoonlijke link van een gast) bij de deep links nakijken.
