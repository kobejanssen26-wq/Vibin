# Teamleden, wat ze mogen en hoe je dat veilig houdt

Voor het moment dat je mensen in je team uitnodigt. Geschreven voor de eigenaar, in gewone taal. De techniek staat in `docs/developer-access.md` en `docs/security-hardening.md`.

## In één alinea

Jij bent de **eigenaar**: jij kunt alles. Een teamlid is een **beheerder** of een **developer**: allebei krijgen alleen wat jij bij hen aanvinkt (Team en beveiliging → Team). Alles wat niet aangevinkt kan worden, is er **nooit** voor een teamlid, ook niet als ze beheerder zijn en alles hebben aangevinkt. Dat wordt door de **server** gecontroleerd bij elk verzoek, niet door verborgen knoppen: wie een adres intypt of de site "te slim af" probeert te zijn, krijgt een nee.

## Wat alleen jij kunt (nooit voor een teamlid)

Aanmeldingen en de welkomstmail · Swipe Manager · Catalogus-kwaliteit · Providers · Outreach · File access · Gebruikers en groepen · Audit log (het logboek) · Credential vault (de sleutels) · Cijfers (Dashboard, Analytics, Funnel) · Back-ups · Databasebeheer · System health, Errors, Feature flags, Systeeminformatie · Settings · de code van de server en van de beheerschermen · alle sleutels en wachtwoorden van de site.

Op de pagina **Team en beveiliging → Team** staat dezelfde lijst (hij wordt uit het menu zelf gemaakt, dus hij loopt nooit achter).

## Wat je wél kunt aanvinken, per persoon

Catalogus (activiteiten, categorieën, datakwaliteit) · Support en meldingen · Live events · Projectbestanden bekijken of aanpassen · Documenten bekijken of aanpassen · Bestanden (privé opslag) · Bedrijven · Contracten · Financiën · "Team beheren" (anderen uitnodigen, nooit met meer rechten dan ze zelf hebben, en nooit met "Team beheren").

Wat een teamlid met een vinkje daar precies mag zien, ziet er voor jou ook zo uit: kijk met hun ogen via het menu van hun eigen account, of vraag het mij. Mijn tip: begin met weinig, je kunt altijd meer aanvinken.

## Als je iemand niet meer vertrouwt

1. **Pauzeer** (Team en beveiliging → Team → *Pauzeer*): de persoon wordt **meteen overal uitgelogd** en kan niet meer inloggen, tot jij op *Hervat* drukt. Hun instellingen blijven bewaard.
2. **Verwijder** (*Remove*): ze verliezen hun beheerrechten, hun authenticator wordt gewist, hun uitnodigingen werken niet meer en hun sessies worden beëindigd. Ze houden hun gewone VIBIN-account.
3. Kijk in de **Audit log** wat ze gedaan hebben: elke actie in het beheer staat erin, en ook elke keer dat iemand ergens probeerde te komen waar hij niet mocht (beperkt tot een aantal per uur per persoon, zodat niemand het logboek kan volspammen).

## Wat er automatisch gebeurt

- **Elke dag een back-up** (versleuteld, 7 dagen bewaard plus een per week). Staat er geen verse, dan zie je bovenaan elke pagina een gele balk.
- **Een veiligheids-back-up voordat iemand toegang krijgt** (uitnodiging geaccepteerd, bestaand account toegevoegd of rol gegeven), tenzij er al een van de laatste zes uur is.
- **Een veiligheids-back-up voordat een hele lijst gewist wordt** (Aanmeldingen → Alles wissen). Lukt de back-up niet, dan wordt er **niets gewist**.
- Je ziet de laatste back-up ook op Home. Terugzetten: Gegevens en back-ups → Back-ups.
- Beheerders en developers loggen in met wachtwoord **én** een code uit een authenticator-app. Een sessie duurt 12 uur.

## Wat er getest wordt

`tests/team-security.mjs` zet de allersterkste teamlid die er kan zijn (beheerder, alle vinkjes aan, ook "Team beheren") tegen **elke** beheerroute van de site (ruim 240) en tegen de sleutels van de site:

- elke route die alleen van jou is, antwoordt dat teamlid met *geen toegang*; ook een developer met één vinkje, en iemand die niet is ingelogd;
- geen enkel antwoord bevat een sleutel (Google Maps, herstelcode, versleutelingssleutel), jouw authenticator-geheim, jouw wachtwoord-hash of jouw e-mailadres;
- een teamlid kan zichzelf of een ander niet meer rechten geven dan hij zelf heeft, kan jou niet wijzigen, verwijderen of pauzeren en kan zichzelf niet eigenaar maken;
- een gepauzeerd of verwijderd teamlid is meteen buiten;
- de veiligheids-back-ups worden gemaakt.

Komt er een nieuw onderdeel in het beheer bij, dan faalt die test totdat iemand bewust beslist of het van jou alleen is of aan te vinken: zo glipt er niets per ongeluk bij een teamlid door.
