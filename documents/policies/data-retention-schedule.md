# Bewaartermijnen

> Status: **voorstel** · Versie: 1.0-concept · Laatst bijgewerkt: 2026-12-09
>
> Regel: bewaar gegevens niet langer dan nodig. De kolom **Nu** zegt wat de techniek vandaag al afdwingt; de kolom **Voorstel** is
> wat we willen. Waar die verschillen is er nog werk (zie "Te doen" onderaan).

| Gegevens | Nu | Voorstel | Opmerking |
|---|---|---|---|
| Account, profiel, lidmaatschappen, stemmen, pushtokens | Tot het account wordt verwijderd; daarna meteen weg | Idem | Verwijderen in de app kan altijd (*Profiel & instellingen*) |
| Berichten in een groepschat | Blijven bestaan (anoniem) als de schrijver het account verwijdert; weg bij verwijderen van de groep | Idem | Zo blijven plannen van anderen leesbaar |
| Inlogsessie (cookie) | Verloopt 14 dagen na het laatste bezoek | Idem | Automatisch |
| Link om e-mail te bevestigen | 24 uur geldig | Idem | Automatisch |
| Link om wachtwoord te herstellen | 1 uur geldig, één keer te gebruiken | Idem | Automatisch |
| Uitnodigingscode voor een groep | Geen vervaldatum | Optioneel 30 dagen of intrekken door de maker | De maker kan een groep verwijderen |
| Gebruiksstatistieken (`analytics_events`) | **Geen automatische opschoning** | 25 maanden, daarna verwijderen of anonimiseren | Te doen |
| Foutmeldingen (server en app) | Geen automatische opschoning | 12 maanden | Te doen |
| Auditlog van het beheerpaneel | Geen automatische opschoning | 24 maanden | Nodig voor verantwoording; bevat geen wachtwoorden |
| Beheersessies van medewerkers | 12 uur; verlopen sessies worden opgeruimd | Idem | Automatisch |
| Supporttickets en berichten | Geen automatische opschoning | 24 maanden na afsluiten | Te doen |
| Berichten van het contactformulier | Komen als e-mail binnen (niet in de database) | 12 maanden in de mailbox | Handmatig opruimen |
| Contactgegevens van aanbieders (outreach) | Zolang de organisatie in de lijst staat | 24 maanden na het laatste contact, behalve de niet-contacteren-lijst | Het adres op de niet-contacteren-lijst blijft bewaard zodat we het niet opnieuw mailen |
| Verzonden outreach-mails en afmeldingen | Blijven in het outreach-logboek | 24 maanden | Bewijs dat er toestemming/afmelding was |
| Serverlogs (Cloudflare) | Volgens de instellingen van Cloudflare (kort) | Zo kort mogelijk | Bevatten IP-adressen |
| Back-ups van de database (exports) | Alleen als je er maakt | Maximaal 30 dagen bewaren, versleuteld | Verwijderde accounts verdwijnen na die termijn ook uit back-ups |

## Te doen

- [ ] Een geplande taak die `analytics_events` en foutmeldingen ouder dan de termijn verwijdert.
- [ ] Beslissen over automatisch sluiten en verwijderen van oude supporttickets.
- [ ] Beslissen of uitnodigingscodes een standaard vervaldatum krijgen.
- [ ] Een vaste routine voor back-ups van de database (en een oefening om ze terug te zetten).
