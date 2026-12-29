# Beveiligingsronde 29 december 2026 — "probeer de site echt te hacken"

Op jouw vraag: ik heb geprobeerd binnen te komen op elke manier die ik kon, **inclusief tegen de echte,
live site (vibin.be)** — dat is nieuw ten opzichte van de vorige ronde (Fase 7, 25 december), die bewust
alleen op een lokale wegwerp-kopie testte. Alles hieronder is niet-destructief: geen wachtwoorden geraden
op een bestaand account, geen data aangepast of verwijderd, geen enkele aanval die de site had kunnen
platleggen.

## In gewone taal

- **Niks opengebroken.** Geen manier gevonden om binnen te komen zonder in te loggen, om een ander account
  over te nemen, om bij andermans gegevens te komen, of om de database te laten doen wat ik wil.
- De live site staat nu zelf in **"binnenkort"-stand**: op twee plekken na (wachtlijst-pagina en
  beheerpaneel) antwoordt alles met een nette "we zijn nog niet open"-melding. Dat is zelf al een goede
  bescherming vóór de lancering — maar het betekent ook dat ik de rest van de app (swipen, groepen,
  plannen, …) niet live kon aanvallen. Daarvoor blijft het antwoord: de geautomatiseerde testset hieronder
  draait wél de volledige, actuele code (inclusief alle 12 commits sinds Fase 7: catalogus-opruiming,
  wachtlijst/landingspagina, team-log, mijlpalen, …) en liet die 83 aanvalscontroles allemaal slagen.
- Ik heb één ding gevonden dat **nog niet expliciet in de code stond**: de controle die voorkomt dat de
  server zelf een intern adres ophaalt (bv. via een evenementenlink die een beheerder intypt) kijkt naar het
  adres **zoals het geschreven is**, niet naar waar een domeinnaam uiteindelijk naartoe wijst. Een domeinnaam
  die een aanvaller zelf laat wijzen naar bv. `169.254.169.254` zou in theorie langs die tekst-controle
  kunnen glippen. In de praktijk kan een Cloudflare Worker zulke interne adressen sowieso niet bereiken (er
  is geen eigen netwerk aan gekoppeld in `wrangler.jsonc`), dus er is nergens om "naartoe te glippen" — vandaar
  laag risico, nu wel met een duidelijke uitleg in de code zodat het een bewuste keuze is en geen blinde
  vlek, mocht er later wél een eigen netwerk bijkomen.
- De rest zijn **bevestigingen**, geen nieuwe problemen: een paar dingen die al eerder als "moet de eigenaar
  zelf instellen" op je lijst stonden (DNSSEC, CAA, DMARC op "alleen kijken") staan inderdaad nog zo — dat
  wist je al, dit is enkel de controle dat het klopt wat de vorige ronde zei.

## Wat er dit keer bovenop Fase 7 is gedaan

| Stap | Hoe | Resultaat |
|---|---|---|
| De volledige geautomatiseerde aanvalsset opnieuw, tegen de **huidige** code | `node tests/security-probes.mjs` (lokale wegwerp-kopie, 345 routes) | **83/83 geslaagd** — ook de 12 commits van na Fase 7 (wachtlijst, catalogus, mijlpalen, teamlog, nieuw adminmenu) zijn hiermee voor het eerst door de aanvalsset gehaald |
| **Live, tegen vibin.be zelf** — headers | `curl` op de homepage, een API-route en een OPTIONS-preflight | Alle beveiligingsheaders (CSP, HSTS, X-Frame-Options, COOP, Permissions-Policy, nosniff, …) staan live exact zoals de code ze instelt |
| Live — bestanden die nooit uitgedeeld mogen worden | `.env`, `.dev.vars`, `wrangler.jsonc`, `package.json`, `src/worker/env.ts`, `dist/.vite/manifest.json` opgevraagd | Elke URL geeft **de normale app-pagina terug** (SPA-fallback), geen enkele keer de echte bestandsinhoud. Geen lek. |
| Live — CORS | Preflight én een "gewone" aanvraag met `Origin: https://evil.example` naar het admin-sysinfo-endpoint en de inlogroute | Geen `Access-Control-Allow-Origin` voor dat adres: een vreemde website kan niets lezen, met of zonder cookies |
| Live — wachtlijst-formulier | `<script>`-tag en een SQL-achtige tekst (`' OR 1=1--`) als naam/e-mail gestuurd | Nette `400`-weigering, geen serverfout, geen teken dat er iets werd uitgevoerd of ongefilterd opgeslagen |
| Live — inloggen beheerpaneel | 3 foute pogingen met verzonnen adres | Steeds gewoon `401`, geen verschil te zien tussen "bestaat niet" en "bestaat wel met fout wachtwoord", geen stacktrace |
| Live — "binnenkort"-afscherming | Alle normale app-routes (`/api/auth/signup`, `/api/activities`, mediabestanden, klik-doorverwijzing) | Antwoorden allemaal met de bewuste `503 maintenance`-melding — de site heeft zichzelf al dichtgezet tot de lancering |
| Live — DNS-hygiëne (alleen lezen, raakt de site niet) | DNSSEC (DNSKEY), CAA- en DMARC-records opgevraagd bij Cloudflare's eigen DNS | DNSSEC: nog uit. CAA: nog geen record. DMARC: nog `p=none` (alleen monitoren). **Bevestigt** wat `docs/security-hardening.md` al als eigenaars-actie op de lijst had staan — geen nieuw punt. |
| Handmatige code-review (expert-niveau, niet geautomatiseerd) | Sessies (app én beheer), rate-limiting, TOTP, wachtwoord-hashing, herstelcodes, CSRF/Origin-controle, rechten-systeem (RBAC), bestandsrechten-niveaus, AES-256-GCM-versleuteling van geheimen/back-ups, de SSRF-afscherming, en de volledige Databasebeheer-module (tabel/kolom-namen komen nooit van de bezoeker, altijd van een vaste lijst in de code) | Geen van deze onderdelen liet iets toe dat niet de bedoeling was. Eén documentatie-verbetering gedaan (zie hieronder) — geen gedrag veranderd. |

## De ene bevinding, en wat ermee gedaan is

| # | Ernst | Wat | Waar | Status |
|---|---|---|---|---|
| L-01 | laag (alleen in theorie uit te buiten) | De SSRF-afscherming (`isPublicHttpUrl`) keurt een IP-adres dat rechtstreeks in de link staat terecht af als het privé is, maar kijkt niet waar een **domeinnaam** via DNS naartoe wijst op het moment zelf dat de server de link ophaalt ("DNS-rebinding"). Een Worker heeft geen eigen netwerk gekoppeld, dus er is niets om zo'n domeinnaam naartoe te laten wijzen dat ook echt bereikbaar zou zijn — maar de aanname stond nergens met zoveel woorden. | `src/worker/lib/url-safety.ts` | **Vastgelegd in een code-commentaar** (geen gedragswijziging — een echte oplossing zou de server zelf DNS laten opzoeken, wat in de Workers-omgeving niet zonder dezelfde soort race kan, en voegt dus geen echte bescherming toe tegen een netwerk dat toch al onbereikbaar is). Als er ooit een VPC/Tunnel-koppeling bijkomt, moet dit opnieuw bekeken worden — dat staat er nu letterlijk bij. |

## Wat dit niet bewijst (zelfde beperking als Fase 7, nu kleiner)

- De "binnenkort"-stand beschermde de meeste live app-routes tegen een echte aanval vandaag; die routes zijn
  wel grondig getest, maar dan via de identieke code op een lokale kopie, niet in productie zelf. Zodra de
  site live gaat (uit de binnenkort-stand), is een nieuwe, korte live-controle van dezelfde soort (headers,
  CORS, een paar onschuldige aanvragen) het overwegen waard.
- Cloudflare-dashboardinstellingen die alleen jij kan zetten (WAF-regels, Bot Fight Mode, rate-limit-regels
  vóór de Worker) kan ik nog steeds niet zien of testen — die stonden en staan op jouw lijst in
  `docs/security-hardening.md`.
- Dit vervangt geen onafhankelijke, professionele pentest vóór een publieke lancering (dat stond al als
  aanbeveling in Fase 7 en blijft overeind).

## Zelf opnieuw laten lopen

Zelfde als Fase 7: `npm run build` eenmaal, dan `node tests/security-probes.mjs`. De live-controles hierboven
waren losse, met de hand gekozen `curl`-aanroepen tegen vibin.be (headers, CORS, bestandspaden, formulieren) —
die horen niet standaard herhaald te worden met een script tegen de echte site, om te voorkomen dat zoiets
per ongeluk als een echte aanval aanvoelt voor Cloudflare of voor jou.
