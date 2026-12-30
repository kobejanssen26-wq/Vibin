# Bewaartermijnen

> Status: **in gebruik** (laat een jurist meekijken) · Versie: 1.3 · Laatst bijgewerkt: 2026-12-30
>
> Regel: bewaar gegevens niet langer dan nodig. De kolom **Nu** zegt wat de techniek vandaag al afdwingt; de kolom **Voorstel** is
> wat we willen. Waar die verschillen is er nog werk (zie "Te doen" onderaan). Dezelfde termijnen staan in de privacyverklaring op de site
> (`src/client/pages/legal/`) en worden afgedwongen in `src/worker/lib/retention.ts`: pas altijd alle drie samen aan.

| Gegevens | Nu | Voorstel | Opmerking |
|---|---|---|---|
| Account, profiel, lidmaatschappen, stemmen, pushtokens | Tot het account wordt verwijderd; daarna meteen weg | Idem | Verwijderen in de app kan altijd (*Profiel & instellingen*) |
| Gast (stemmen zonder account): voornaam, e-mailadres, persoonlijke link | Naam en adres automatisch gewist 30 dagen na het laatste bezoek, of meteen via *Verwijder mijn gegevens*; de link wordt dan ongeldig. De stemmen blijven zonder naam. | Idem | Automatisch (`anonymizeStaleGuests`). Van de link staat alleen een onleesbare code (hash) in de database |
| Berichten in een groepschat | Blijven bestaan (anoniem) als de schrijver het account verwijdert; weg bij verwijderen van de groep | Idem | Zo blijven plannen van anderen leesbaar |
| Antwoorden op “Hoe was het?” (naam, duim, labels, één zin) | Tot het account wordt verwijderd; bij een gast wordt de zin gewist, de duim blijft zonder naam | Idem | Tellingen per activiteit vanaf vijf groepen, zonder namen |
| Logboek van e-mails en browsermeldingen over groepen (`outbox`) | Automatisch weg na 12 maanden | Idem | Automatisch |
| Adres voor browsermeldingen (`web_push_subs`) | Tot de melding wordt uitgezet, het account verwijderd of de gast gewist | Idem | Automatisch |
| Punten, “we zijn geweest”, wie reserveert/rijdt | Tot het account wordt verwijderd | Idem | Gaan mee bij verwijderen van het account |
| Codes voor deals en beloningen (met groepsnaam en aantal) | Ongebruikte automatisch weg na 24 maanden; gebruikte na 10 jaar (boekhouding). Bij verwijderen van het account verdwijnt de naam | Idem | Automatisch (`retention.ts`) |
| Inlogsessie (cookie) | Verloopt 14 dagen na het laatste bezoek | Idem | Automatisch |
| Link om e-mail te bevestigen | 24 uur geldig | Idem | Automatisch |
| Link om wachtwoord te herstellen | 1 uur geldig, één keer te gebruiken | Idem | Automatisch |
| Uitnodigingscode voor een groep | Geen vervaldatum | Optioneel 30 dagen of intrekken door de maker | De maker kan een groep verwijderen |
| Gebruiksstatistieken (`analytics_events`) | Automatisch weg na 25 maanden | Idem | Automatisch |
| Foutmeldingen (server en app) | Automatisch weg na 12 maanden | Idem | Automatisch |
| Auditlog van het beheerpaneel | Automatisch weg na 24 maanden | Idem | Nodig voor verantwoording; bevat geen wachtwoorden |
| Beheersessies van medewerkers | 12 uur; verlopen sessies worden opgeruimd | Idem | Automatisch |
| Supporttickets en berichten | Afgesloten: automatisch weg 24 maanden na de laatste wijziging | Idem | Automatisch |
| Zakelijke aanmeldingen (coming-soon-pagina) | Automatisch weg 24 maanden na de laatste opvolging | Idem | Automatisch |
| Wachtlijst | Tot iemand zich uitschrijft | Na de lancering-mail verwijderen | **Handmatig**, niet vergeten |
| Berichten van het contactformulier | Komen als e-mail binnen (niet in de database) | 12 maanden in de mailbox | Handmatig opruimen |
| Contactgegevens van aanbieders (outreach) | Zolang de organisatie in de lijst staat | 24 maanden na het laatste contact, behalve de niet-contacteren-lijst | Het adres op de niet-contacteren-lijst blijft bewaard zodat we het niet opnieuw mailen |
| Verzonden outreach-mails en afmeldingen | Blijven in het outreach-logboek | 24 maanden | Bewijs dat er toestemming/afmelding was |
| Serverlogs (Cloudflare) | Volgens de instellingen van Cloudflare (kort) | Zo kort mogelijk | Bevatten IP-adressen |
| Back-ups van de database | Elke dag automatisch, versleuteld; ouder dan 90 dagen wordt verwijderd (de nieuwste goede blijft) | Idem | Verwijderde accounts verdwijnen na die termijn ook uit back-ups. Downloads die je zelf bewaart: zelf opruimen |

## Te doen

- [x] Een geplande taak die oude statistieken, foutmeldingen, logboek, afgesloten supportvragen en zakelijke aanvragen verwijdert.
- [ ] Na de lancering de wachtlijst verwijderen.
- [ ] Beslissen of uitnodigingscodes een standaard vervaldatum krijgen.
- [ ] Oefenen met het terugzetten van een back-up (de back-ups zelf lopen automatisch, maar kijk in Admin → Back-ups of ze "ok" zijn).
