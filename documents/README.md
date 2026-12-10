# Documenten van VIBIN

Alles wat je ooit als brief, overeenkomst of beleidstekst nodig hebt, op één plek. Alle teksten zijn **concepten of sjablonen**:
ze zijn geschreven om snel te kunnen starten, maar het is **geen juridisch advies**. Laat belangrijke documenten (zeker
contracten en de privacy- en gebruiksvoorwaarden) nakijken door een jurist vóór je ze gebruikt.

## Zo gebruik je deze map

1. Open **Admin → Documents** (in het menu onder "Files"). Wat je ziet hangt af van de rechten die de eigenaar je gaf.
2. Open een document, lees het, pas het aan en klik **Save**. Je wijziging komt op de aparte *review-tak* `admin-edits`
   (net als bij de code); de eigenaar kan ze op GitHub nakijken en samenvoegen. Zo gaat er nooit iets mis met de live site.
3. Een nieuw document maken? Klik **New document**, kies een map en een naam (bv. `brief-aan-de-gemeente.md`), eventueel
   vertrekkend van het document dat je open hebt staan (zo kopieer je een sjabloon).
4. Vul alle `[PLAATSHOUDERS]` in. De vaste bedrijfsgegevens staan één keer in [`company-details.md`](company-details.md).
5. Zet bovenaan elk document de **status** en de **datum** van de laatste wijziging.

## Wie ziet wat?

De eigenaar bepaalt per persoon wie deze map mag zien of aanpassen (Users → account → *Role & access*, of Team):

| Recht | Wat de persoon mag |
|---|---|
| **Documents: view** | de map `documents/` lezen — en niets van de programmacode |
| **Documents: edit** | documenten aanpassen en nieuwe toevoegen (nooit programmacode) |
| **Files: view / edit** | de programmacode van de site; geeft **geen** toegang tot deze map |

Daarbovenop geldt een **niveau per map** (Admin → *File access*, alleen de eigenaar past dat aan): `contracts/` is standaard alleen voor de eigenaar
(niveau 1), `policies/` en de losse bestanden zijn voor eigenaar en beheerders (niveau 2) en `letters/` ook voor developers (niveau 3).
Wie een document wil zien of aanpassen heeft dus het juiste recht **én** het juiste niveau nodig.

Contracten bevatten vaak commerciële afspraken: geef het recht alleen aan wie het echt nodig heeft.
**Zet nooit wachtwoorden, sleutels, IBAN-nummers van derden of persoonsgegevens van gebruikers in deze map.**
Ondertekende contracten met persoonsgegevens horen niet in GitHub maar in een afgeschermde map (bv. een beveiligde schijf).

## Inhoud

### Beleid en procedures — `policies/`

| Document | Waarvoor |
|---|---|
| [`privacy-policy.md`](policies/privacy-policy.md) | Volledige privacyverklaring (uitgebreider dan de korte tekst die nu in de app staat) |
| [`terms-of-use.md`](policies/terms-of-use.md) | Gebruiksvoorwaarden van de app |
| [`cookie-policy.md`](policies/cookie-policy.md) | Welke cookies VIBIN gebruikt en waarom |
| [`acceptable-use-and-community-rules.md`](policies/acceptable-use-and-community-rules.md) | Gedragsregels voor groepen en chat |
| [`data-retention-schedule.md`](policies/data-retention-schedule.md) | Hoe lang we welke gegevens bewaren |
| [`privacy-request-procedure.md`](policies/privacy-request-procedure.md) | Stappenplan voor verzoeken van gebruikers (inzage, verwijdering, …) |
| [`data-breach-procedure.md`](policies/data-breach-procedure.md) | Draaiboek bij een datalek (meldplicht binnen 72 uur) |
| [`content-removal-procedure.md`](policies/content-removal-procedure.md) | Verzoeken van organisaties om een activiteit te corrigeren of te verwijderen |
| [`internal-security-rules.md`](policies/internal-security-rules.md) | Interne beveiligingsafspraken voor iedereen met toegang |
| [`processors-register.md`](policies/processors-register.md) | Lijst van diensten die gegevens voor VIBIN verwerken |

### Overeenkomsten — `contracts/`

| Document | Waarvoor |
|---|---|
| [`partner-agreement.md`](contracts/partner-agreement.md) | Samenwerking met een aanbieder (vermelding, eventueel commissie) |
| [`featured-listing-terms.md`](contracts/featured-listing-terms.md) | Voorwaarden voor een betaalde, uitgelichte vermelding |
| [`photo-licence-agreement.md`](contracts/photo-licence-agreement.md) | Toestemming/licentie voor foto's en logo's |
| [`data-processing-agreement.md`](contracts/data-processing-agreement.md) | Verwerkersovereenkomst (art. 28 AVG) |
| [`nda-mutual.md`](contracts/nda-mutual.md) | Wederzijdse geheimhouding |
| [`freelancer-agreement.md`](contracts/freelancer-agreement.md) | Opdracht aan een freelancer (ontwikkelaar, ontwerper, schrijver) |

### Brieven en e-mails — `letters/`

| Document | Waarvoor |
|---|---|
| [`outreach-first-contact.md`](letters/outreach-first-contact.md) | Eerste kennismaking met een aanbieder |
| [`partner-welcome.md`](letters/partner-welcome.md) | Welkom aan een nieuwe partner |
| [`photo-permission-request.md`](letters/photo-permission-request.md) | Toestemming vragen om foto's te gebruiken |
| [`listing-correction-confirmation.md`](letters/listing-correction-confirmation.md) | Bevestiging dat gegevens zijn gecorrigeerd |
| [`listing-removal-confirmation.md`](letters/listing-removal-confirmation.md) | Bevestiging dat een activiteit is verwijderd |
| [`gdpr-access-response.md`](letters/gdpr-access-response.md) | Antwoord op een inzageverzoek |
| [`gdpr-deletion-confirmation.md`](letters/gdpr-deletion-confirmation.md) | Bevestiging van verwijdering van een account |
| [`gdpr-request-extension-or-refusal.md`](letters/gdpr-request-extension-or-refusal.md) | Termijn verlengen of een verzoek (deels) weigeren |
| [`account-suspension-notice.md`](letters/account-suspension-notice.md) | Mededeling bij het schorsen van een account |
| [`complaint-response.md`](letters/complaint-response.md) | Antwoord op een klacht |
| [`security-report-acknowledgement.md`](letters/security-report-acknowledgement.md) | Ontvangstbevestiging voor iemand die een beveiligingsprobleem meldt |
| [`data-breach-notification-to-users.md`](letters/data-breach-notification-to-users.md) | Bericht aan gebruikers bij een datalek |

## Wat ontbreekt nog vóór de echte lancering?

- [ ] Bedrijfsgegevens invullen in `company-details.md`.
- [ ] Privacyverklaring en gebruiksvoorwaarden door een jurist laten nakijken, daarna de korte teksten in de app
      (`src/client/pages/Legal.tsx`) vervangen door de definitieve versies.
- [ ] Beslissen of VIBIN een functionaris voor gegevensbescherming (DPO) nodig heeft (meestal niet bij deze omvang).
- [ ] Het verwerkingsregister (`policies/processors-register.md`) controleren: staan alle diensten erin die echt aan staan?
- [ ] De e-mailadressen `privacy@`, `security@`, `hello@` en `contact@vibin.be` laten doorsturen naar een mailbox die gelezen wordt.
