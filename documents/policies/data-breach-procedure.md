# Draaiboek bij een datalek

> Status: **concept — oefen dit één keer** · Versie: 1.0-concept · Laatst bijgewerkt: 2026-12-09

Een **datalek** is elke inbreuk waardoor persoonsgegevens per ongeluk of onrechtmatig verloren gaan, gewijzigd worden, bekend worden
of toegankelijk zijn voor wie het niet mag (bv. gestolen wachtwoord van een medewerker, gelekte sleutel, verkeerde mail).

**Klok:** je moet een lek met risico voor de betrokkenen **binnen 72 uur** nadat je het ontdekte melden aan de
**Gegevensbeschermingsautoriteit (GBA)**. Is het risico **hoog**, dan moet je ook **de betrokkenen zelf** zonder onnodige vertraging
informeren.

## 1. Ontdekken en direct stoppen (eerste uur)

- Noteer **wanneer** en **hoe** je het ontdekte en wie het meldde.
- **Beperk de schade**:
  - Een sleutel of token lekt? **Trek hem meteen in en maak een nieuwe** (Cloudflare, GitHub, e-mailprovider, `wrangler secret put …`).
  - Een account van een medewerker is gekaapt? Beëindig de sessies (**Admin → My sessions**; de eigenaar kan een account schorsen of het
    wachtwoord laten resetten, waardoor alle sessies stoppen) en verwijder de toegang (**Admin → Team**).
  - Een gebruikersaccount is gekaapt? **Admin → Users** → schorsen: alle sessies eindigen meteen.
  - Een foute versie staat live? Zet de vorige versie terug (`git revert` en opnieuw live zetten).
- Bewaar bewijs (logs, schermafdrukken). Wis niets.

## 2. Beoordelen (binnen 24 uur)

Beantwoord:

1. Welke gegevens zijn betrokken (e-mailadressen, wachtwoord-hashes, berichten, locatie…)? Gevoelige gegevens?
2. Om hoeveel mensen gaat het (ongeveer)?
3. Is het lek afgesloten? Is er bewijs dat iemand de gegevens gebruikt heeft?
4. Is er **risico** voor de rechten en vrijheden van de mensen (identiteitsdiefstal, phishing, schade)? Is het **hoog risico**?

> Zijn de gegevens **versleuteld/gehasht** op een manier waardoor ze onbruikbaar zijn (bv. goed gehashte wachtwoorden zonder lekkage van
> andere gegevens)? Dan kan het risico laag zijn. Twijfel je: meld.

## 3. Melden aan de GBA (binnen 72 uur)

Meld via het meldingsformulier op www.gegevensbeschermingsautoriteit.be (zoek "datalek melden"). Houd klaar: wat gebeurde er, categorieën
en aantallen, mogelijke gevolgen, genomen en geplande maatregelen, contactpersoon (privacy@vibin.be). Heb je nog niet alles? Meld wat je
weet en vul later aan.

## 4. Betrokkenen informeren (bij hoog risico)

Gebruik `letters/data-breach-notification-to-users.md`. In heldere taal: wat gebeurde er, welke gegevens, wat doen wij, wat kan jij doen
(bv. wachtwoord wijzigen), wie kan je contacteren.

## 5. Herstellen en leren

- Los de oorzaak op. Pas procedures aan.
- Laat een **verwerker** (bv. hosting) die het lek veroorzaakte je onmiddellijk informeren (staat in de overeenkomst, zie
  `contracts/data-processing-agreement.md`).

## 6. Altijd vastleggen: register van datalekken

Ook lekken die je **niet** meldt, noteer je (art. 33.5 AVG).

| Datum ontdekt | Wat gebeurde er | Gegevens en aantallen | Risico | Gemeld aan GBA? (datum/waarom niet) | Betrokkenen ingelicht? | Maatregelen |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

## Contacten

| Wie | Contact |
|---|---|
| Eigenaar / verantwoordelijke | `[naam, telefoon]` |
| Hosting (Cloudflare) | dashboard.cloudflare.com → Support |
| GBA | www.gegevensbeschermingsautoriteit.be · contact@apd-gba.be |
| Politie (bij strafbare feiten) | `[lokale politiezone]` · www.police.be |
