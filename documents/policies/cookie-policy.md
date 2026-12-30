# Cookiebeleid van VIBIN

> Status: **concept** · Versie: 1.1-concept · Laatst bijgewerkt: 2026-12-30 · De geldige tekst staat op de site (`src/client/pages/legal/`)
>
> VIBIN gebruikt **alleen strikt noodzakelijke** cookies en lokale opslag: zonder deze kan je niet inloggen of niet veilig werken.
> Volgens de regels voor elektronische communicatie (ePrivacy) is voor strikt noodzakelijke cookies **geen toestemming** nodig, dus er
> is geen cookiebanner. **Voeg je ooit statistiek- of advertentiecookies van derden toe, dan moet dit document en de aanpak
> (toestemmingsbanner) eerst worden aangepast.**

## Wat staat er op je toestel?

| Naam | Waarvoor | Hoe lang | Soort |
|---|---|---|---|
| `vibin_session` | Houdt je ingelogd (anonieme sessiecode; geen gegevens over jou zelf) | Zolang je actief bent; 14 dagen na je laatste bezoek | Strikt noodzakelijk · HttpOnly · alleen via HTTPS |
| `vibin_csrf` | Beschermt je tegen misleidende verzoeken van andere websites | Zoals de sessie | Strikt noodzakelijk |
| `vibin_preview` | Laat iemand met de toegangscode de site zien terwijl die nog "binnenkort" staat | 30 dagen | Strikt noodzakelijk · alleen voor mensen met de code |
| `vibin_admin`, `vibin_admin_csrf` | Aanmelding van medewerkers in het beheerpaneel | 12 uur | Strikt noodzakelijk · alleen voor medewerkers |
| `vibin_zaak` | Houdt een partnerbedrijf aangemeld op de bedrijfspagina (geen account) | 180 dagen | Strikt noodzakelijk · HttpOnly · alleen voor partnerbedrijven |
| Taalvoorkeur (lokale opslag van je browser) | Onthoudt de gekozen taal | Tot je ze wist | Functioneel, blijft op je toestel |
| `vibin_save_asked_…` (lokale opslag) | Onthoudt dat we een gast al vroegen hoe die terugkomt | Tot je ze wist | Functioneel, blijft op je toestel |
| `vibin-maint-reload` (sessieopslag) | Eén keer herladen na onderhoud | Tot je het tabblad sluit | Functioneel, blijft op je toestel |
| Service worker en cache (lokale opslag) | Laat de app sneller laden en offline een scherm tonen | Wordt automatisch vernieuwd | Functioneel, blijft op je toestel |

## Wat we níet doen

- Geen advertentiecookies, geen volg-pixels van derden, geen "like"-knoppen die je volgen.
- Geen lettertypes of scripts van externe servers: alles wordt vanaf VIBIN zelf geladen.

## Cookies wissen of blokkeren

Dat kan in de instellingen van je browser. Als je de noodzakelijke cookies blokkeert, kan je niet inloggen.

## Vragen

privacy@vibin.be
