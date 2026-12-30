# Register van verwerkers en diensten

> Status: **controleren** · Versie: 1.1-concept · Laatst bijgewerkt: 2026-12-30
>
> Elke dienst die persoonsgegevens voor VIBIN verwerkt. Controleer bij elke nieuwe dienst: is er een verwerkersovereenkomst
> (meestal standaard in hun voorwaarden), waar worden gegevens verwerkt, en staat de dienst in de privacyverklaring?

| Dienst | Waarvoor | Welke gegevens | Waar | Actief? | Overeenkomst |
|---|---|---|---|---|---|
| **Cloudflare, Inc.** | Hosting van site en API (Workers), database (D1), opslag voor sessies (KV), DNS, beveiliging, e-mail doorsturen | Alles wat in de app staat; IP-adressen van bezoekers | Wereldwijd netwerk; VS | Ja | Cloudflare Data Processing Addendum (online aanvaarden) |
| **Resend** | Versturen van e-mails (account, wachtwoord herstellen, persoonlijke link voor gasten, meldingen over je groepen, outreach) | E-mailadres van de ontvanger, inhoud van de mail | VS (via AWS) | Ja, als `EMAIL_API_KEY` is ingesteld | Resend DPA |
| **Anthropic PBC** | Supportassistent die ticketvragen beantwoordt | Alleen de tekst die de gebruiker in het ticket typt | VS | Alleen als de supportassistent aan staat | Anthropic DPA |
| **Expo (650 Industries, Inc.)** | Pushmeldingen in de mobiele app | Pushtoken van het toestel, tekst van de melding | VS | Alleen met de mobiele app | Expo DPA |
| **Browsermeldingen** (Google, Mozilla, Apple, Microsoft) | De pushdienst van de browser brengt een melding naar het toestel | Het adres dat de browser voor die melding geeft, en de melding zelf (versleuteld) | Wereldwijd; VS | Alleen bij wie meldingen aanzet | Geen verwerkers van VIBIN: de gebruiker koos die browser. Staat in de privacyverklaring |
| **Google LLC** | Straatbeelden (Street View Static API) voor foto's van locaties | Coördinaten van **activiteiten** (geen persoonsgegevens van gebruikers) | VS | Alleen als `GOOGLE_MAPS_API_KEY` is ingesteld | Google Cloud DPA |
| **GitHub, Inc.** | Opslag van de programmacode en documenten; de File Manager | Geen gebruikersgegevens (zet die nooit in de repository) | VS | Ja | GitHub DPA |
| **Wikimedia Commons** | Afbeeldingen die rechtstreeks door de browser worden geladen | IP-adres van de bezoeker bij het laden | VS/EU | Ja (foto's met bronvermelding) | n.v.t. (de bezoeker laadt zelf) |
| **Unsplash** | Algemene sfeerfoto's, rechtstreeks door de browser geladen | IP-adres van de bezoeker | VS | Ja | n.v.t. |
| **MET Norway** (weerdienst) | Weersverwachting bij een plan | Alleen de coördinaten van de activiteit (geen persoonsgegevens) | Noorwegen (EER) | Ja | Vrije gebruiksvoorwaarden; bronvermelding (CC BY 4.0) |
| **Partnerbedrijven** (deals en beloningen) | Controleren van een code | Naam van de groep en aantal personen; bij een beloning de voornaam | België | Alleen als er deals of beloningen zijn | Eigen verantwoordelijke; bepaling in het contract |
| **Websites van aanbieders** (en hun fotodiensten) | Foto van de plek, rechtstreeks door de browser geladen, met bronvermelding | IP-adres van de bezoeker | verschillend | Ja (zie privacyverklaring) | n.v.t. |
| **Domeinregistrar / DNS** | Domeinnaam vibin.be | Gegevens van de domeinhouder | `[registrar]` | Ja | Voorwaarden van de registrar |

## Wat we níet gebruiken

Geen advertentienetwerken, geen Google Analytics of Meta Pixel, geen externe lettertypes (alles wordt vanaf VIBIN zelf geladen).

## Bij een nieuwe dienst

1. Is het echt nodig? Kan het zonder persoonsgegevens?
2. Verwerkersovereenkomst afsluiten/aanvaarden en hier noteren.
3. Privacyverklaring en dit register bijwerken **vóór** de dienst gebruikt wordt.
4. Past een doorgifte buiten de EER? Controleer de waarborgen (EU-US Data Privacy Framework of standaardcontractbepalingen).
