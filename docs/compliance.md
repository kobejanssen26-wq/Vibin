# Mag VIBIN live? Controle van 29 en 30 december 2026

Dit is geen advies van een advocaat. Laat de teksten en de open punten nog door een jurist nakijken.

> Nieuwere, bredere controle (site, app, wetten, vergelijking met grote bedrijven): `docs/all-in-one-check.md`. Vragen voor de jurist: `docs/voor-de-jurist.md`.

## Kort antwoord

**Wat in de code kon, is gedaan. Maar ga nog niet live:** regel eerst punt 1 en 2, en kijk punt 3 na.

## Wat jij moet doen vóór je live gaat

1. **Ondernemingsnummer aanvragen** (ondernemingsloket; daarvoor moet je 18 zijn). Vul daarna je naam, adres,
   ondernemingsnummer en btw-nummer in `src/shared/company.ts` en in `documents/company-details.md`.
   De Belgische wet verplicht dit op de site.
2. **E-mailadressen laten werken:** `hello@`, `privacy@`, `security@` en `contact@vibin.be` moeten aankomen in een
   mailbox die je leest. Op een privacyvraag moet je binnen een maand antwoorden.
3. **De naam "Vibin" (grootste kans op gedwongen stoppen).** Er bestaan al meerdere apps met die naam voor
   uitstapjes en ontmoetingen. Ik vond geen geregistreerd merk, maar kon de officiële registers niet
   doorzoeken. Kijk zelf even op [boip.int](https://www.boip.int) (Benelux) en
   [tmdn.org/tmview](https://www.tmdn.org/tmview) (Europa). Is de naam vrij, registreer hem dan vóór je veel
   reclame maakt (enkele honderden euro's).
4. **Foto's van aanbieders.** Ongeveer 650 foto's (97% van de lijst, gemeten op 1 januari 2027) worden rechtstreeks van de websites van de zaken getoond. Ze
   worden niet gekopieerd en er staat nu "Photo: naam-van-de-site" bij. Europese rechters laten dat meestal toe,
   maar het is een grijs gebied en geen toestemming. Vraag ze liefst toestemming
   (brief: `documents/letters/photo-permission-request.md`) en haal een foto meteen weg als iemand erom vraagt.
5. **Teksten laten nakijken** door een jurist: vibin.be/privacy en vibin.be/terms (4 talen).

## Daarna

- **Online zetten:** gaat vanzelf. Elke wijziging die op `main` komt en de controles haalt, staat ongeveer 12 minuten later live
  (ook de database-updates). `deploy.bat` is alleen nog een noodoplossing. Zie `docs/automatic-deploy.md`.
- **Vóór de eerste deal:** laat het bedrijf het partnercontract tekenen uit Admin (versie 1.1: geen alcohol, tabak of
  gokken, en wat het bedrijf van een klant ziet). Oudere concepten zeggen dat VIBIN niets deelt; dat klopt niet meer.
- De verwerkersovereenkomsten (DPA) van Cloudflare en Resend bewaren (online te vinden, gratis).
- In Cloudflare: e-mailbeveiliging (DMARC) en de extra bescherming aanzetten, zie `docs/security-hardening.md`.
- Na de lanceermail de wachtlijst verwijderen (dat beloof je in de privacyverklaring).
- Regelmatig kijken in Admin → Reports (meldingen snel afhandelen) en Admin → Back-ups (staat alles op "ok"?).
- Ga je geld vragen (partners, betaalde plekken)? Laat eerst btw, facturen en voorwaarden nakijken.
- De mobiele app (die vibin.be laat zien) is op 1 januari 2027 nagekeken, zie `docs/all-in-one-check.md`. Ze gebruikt de
  website zelf, dus de "13 of ouder"-vink en het bewaren van het akkoord zitten er al in.

## Wat er nu is opgelost

| Onderwerp | Wat er veranderd is |
|---|---|
| Privacy en voorwaarden | Volledig herschreven, in Nederlands, Engels, Frans en Duits |
| Leeftijd | Bij inschrijven: vinkje "13 of ouder" en akkoord met de voorwaarden |
| Wie zit erachter | Plaats voor je bedrijfsgegevens op de site en in de mails |
| Meldingen (EU-wet DSA) | Knop bij chatberichten; melder en schrijver krijgen bericht met reden en bezwaarmogelijkheid |
| AI (EU-wet AI Act) | De assistent zegt duidelijk dat het AI is |
| Bewaartermijnen | Oude gegevens en back-ups worden nu echt automatisch verwijderd |
| Gegevens downloaden | De download bevat nu veel meer (meldingen, supportvragen, aanmeldingen, enz.) |
| Reclamemails aan bedrijven | Zichtbare uitschrijflink onderaan (verplicht) |
| Bronvermeldingen | Fotografen, aanbiedersites en OpenStreetMap worden genoemd |
| Startpagina | Voorbeeldkaarten noemen geen echte zaken meer, tonen niemand, en de belofte over prijzen is eerlijker |
| Gokken en 18+ | Casino's, wedkantoren en erotiekzaken worden nooit aan leden getoond |
| Alcohol | Is de jongste in de groep onder de 16: geen bier of wijn. Onder de 18: geen sterke drank |
| Stemmen zonder account | Gasten bevestigen dat ze 13 of ouder zijn, kunnen hun gegevens downloaden en wissen; na 30 dagen worden naam en e-mail gewist. Staat in de privacyverklaring |
| Toegankelijkheid | De automatische controle (WCAG 2.2 AA) vindt geen fouten meer op de belangrijkste schermen |
| Meldingen per mail en in de browser | In de privacyverklaring; logboek 12 maanden bewaard; mee in downloaden en wissen |
| “Hoe was het?” | Meldknop bij zinnetjes van anderen; bij verbergen krijgt de schrijver de reden; eerlijke uitleg van de telling |
| Deals, punten en weer | Geen alcohol, tabak of gokken (leden kunnen 13 zijn); privacy, voorwaarden en cookie bijgewerkt; bron van het weer vermeld; codes worden niet eeuwig bewaard; contract klopt |

## Voor de techneut

- Op productie staan de database-updates t/m `0030` (30 december, 10:50). `0031` (deals, punten, weer) volgt met
  `deploy.bat` of CI, die de updates vóór het live zetten uitvoeren; nooit alleen `npm run deploy`.
- `zod` heeft een bekende kwetsbaarheid die pas in versie 4 is opgelost. Risico laag door de limieten op de
  grootte van een verzoek. Upgraden is een aparte klus.
- Sommige back-ups blijven op "running" staan (ook vóór deze wijzigingen).
- Geen cookiebanner nodig: alleen noodzakelijke cookies, geen trackers.
