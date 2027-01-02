# Voor de jurist: wat VIBIN is en wat we graag nagekeken hebben

Opgesteld op 2 januari 2027. Dit is een korte opdrachtbrief die de eigenaar kan doorsturen. Geen advies; de vragen staan er om een jurist gericht te laten kijken.

## Wat is VIBIN?

Een gratis website en app (vibin.be, in België, in het Engels, Nederlands en Frans). Een groep vrienden swipet samen door echte activiteiten (bowlen, escape rooms, musea, kajakken, …) en pas als **iedereen** ja zegt, is het een match. Daarna kiezen ze samen een datum en krijgen ze een plan met de boekingslink van de aanbieder. VIBIN verkoopt niets en neemt geen betalingen aan; geboekt wordt op de site van de aanbieder. Later komen er mogelijk "gesponsorde" plekken en deals van bedrijven.

Staat nu: de site draait in "binnenkort"-modus (alleen een wachtlijst en de juridische pagina's zijn open). De eigenaar is een natuurlijk persoon die nog geen ondernemingsnummer heeft.

## Wat moet nagekeken worden

1. **Privacyverklaring en voorwaarden** (4 talen, live op vibin.be/privacy en vibin.be/terms; bron: `src/client/pages/legal/`).
2. **Contracten en brieven** in `documents/contracts/` (partnercontract, voorwaarden voor uitgelichte plekken, verwerkersovereenkomst, fotolicentie, geheimhouding, freelancer), `documents/letters/` (antwoorden op privacyverzoeken, meldingen, datalek, toestemming voor foto's) en `documents/policies/` (bewaartermijnen, verwerkersregister, procedure voor het weghalen van inhoud, interne beveiliging).
3. De vragen hieronder.

## Vragen

1. **Rechtsvorm en gegevens op de site.** Welke vorm past voor de start (eenmanszaak of vennootschap)? Wat moet er precies op de site staan volgens art. XII.6 Wetboek van economisch recht, en wie is "verantwoordelijke" in de privacyverklaring zolang er nog geen onderneming is?
2. **Taalregels.** De app staat in het Engels, Nederlands en Frans en de lijst bevat plaatsen in heel België. Is dat genoeg volgens de taalregels voor informatie aan consumenten? (De beschrijvingen van de activiteiten zelf zijn voorlopig alleen Engels.)
3. **Gesponsorde plekken en rangschikking.** In de app staat al het label "gesponsord" bij betaalde deals, maar de voorwaarden zeggen niets over hoe activiteiten gekozen en getoond worden. Welke zin(nen) zijn nodig (Omnibus/eerlijke handelspraktijken, en P2B als bedrijven betalen)?
4. **Foto's van aanbieders.** Bijna alle foto's (ongeveer 97%) worden rechtstreeks getoond vanaf de website van de zaak zelf (niet gekopieerd, met bronvermelding). Is dat houdbaar, en is de toestemmingsbrief (`documents/letters/photo-permission-request.md`) goed? 21 foto's komen van Wikimedia Commons (licentie en bronvermelding staan erbij).
5. **Minderjarigen.** Toegelaten vanaf 13 (digitale meerderjarigheid in België). Is een vinkje "ik ben 13 of ouder" genoeg? Er is ook een filter: is de jongste in de groep onder de 16, dan geen bier of wijn; onder de 18 geen sterke drank.
6. **Bewijs van akkoord.** Bij aanmelden (en via een uitnodigingslink) wordt nu bewaard wanneer iemand akkoord ging en met welke versie van de tekst. Is dat genoeg? Wanneer moet een nieuwe versie opnieuw aanvaard worden?
7. **Meldingen en moderatie (DSA).** Er is een meldknop, een uitleg bij weggehaalde berichten (met bezwaarmogelijkheid) en sinds kort kunnen leden elkaar blokkeren (voorwaarden punt 4 en 5). Volstaat dit voor een klein platform (art. 11 tot 17 DSA; de uitzondering voor kleine platforms in art. 19)? Is `hello@vibin.be` als contactpunt goed?
8. **Verwerkers en buiten Europa.** Cloudflare (hosting, beveiliging, robotcontrole), Resend (e-mail), Expo (pushberichten), MET Norway (weer), Google (alleen bij "Doorgaan met Google") en Anthropic (alleen voor de AI-helper bij support). Staan de overeenkomsten en de uitleg over doorgifte goed in de tekst en in `documents/policies/processors-register.md`?
9. **Gasten zonder account.** Iemand kan via een link meedoen met alleen een voornaam. Naam en e-mail worden na 30 dagen gewist. Klopt de grondslag en de uitleg?
10. **Punten en beloningen.** Leden krijgen punten als ze echt gaan en kunnen die inwisselen bij bedrijven. Vallen die onder spaar- of promotieregels, en wat is nodig zodra er geld aan te pas komt (btw, facturen, voorwaarden)?
11. **Toegankelijkheid.** Er is een toegankelijkheidsverklaring (vibin.be/accessibility) die eerlijk zegt waar we voor gaan (WCAG 2.2 AA) en wat nog niet getest is. Klopt de formulering, en valt VIBIN als heel klein bedrijf onder de vrijstelling van de Europese toegankelijkheidswet?
12. **De naam.** Zie hieronder: vraag een merkengemachtigde om een echte zoektocht (Benelux, EU, wereld) vóór er reclame gemaakt wordt.

## De naam "Vibin": een eerste, oppervlakkige blik (geen zoektocht in de officiële registers)

De officiële registers (TMview, BOIP) kon ik niet doorzoeken vanuit deze omgeving, dus dit is maar een voorzichtige eerste indruk:

- In een gewone zoekopdracht vond ik **geen** Europees of Benelux-merk "VIBIN". Dat betekent niet dat er geen is.
- Wel: een **Amerikaanse** merkaanvraag "VIBIN" (woordmerk, ingediend op 16 mei 2025, klasse 42, [Justia](https://trademarks.justia.com/991/89/vibin-99189643.html)).
- Er bestaan **andere apps met de naam Vibin**: een app voor vrienden in Denemarken en een app om evenementen te vinden in Hongkong ([App Store](https://apps.apple.com/us/app/id6762117926)). Die laatste zit in een vergelijkbaar gebied (evenementen en sociaal).

## Wat de eigenaar nog moet aanleveren

Ondernemingsnummer (en btw-nummer), naam en adres van de onderneming, en de mailboxen `hello@`, `privacy@`, `security@` en `contact@vibin.be` die echt bij iemand aankomen.

## Meer achtergrond

`docs/all-in-one-check.md` (stand van zaken van 1 januari 2027, met bronnen) en `docs/compliance.md` (wat eerder al gedaan is).
