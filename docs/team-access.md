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

## Wat doet mijn team? (Team en beveiliging → Teamactiviteit)

Alleen jij ziet deze pagina. Ze toont, **per persoon**, alles wat iemand in het beheer doet, in gewone zinnen met naam en tijd ("Dana paste de activiteit *Escape Room Gent* aan", "Eli downloadde het bestand *contract.pdf*").

- Bovenaan een kaartje per persoon (ook jijzelf): wanneer die laatst actief was, hoeveel acties deze week, en hoeveel pogingen **geweigerd** werden (iemand die ergens probeerde te komen waar hij niet mocht). Tik een kaartje aan om alleen die persoon te zien.
- Filters: *Alles*, *Kan teruggezet worden*, *Wijzigingen*, *Geopend of gedownload* en *Geweigerd*, plus een zoekveld. Oudere acties laad je met *Toon oudere*.
- **Zet terug:** bij een wijziging die veilig teruggedraaid kan worden staat een knop. Je ziet eerst wat er verandert (de waarde nu en de waarde die terugkomt). Teruggezet kunnen worden: een aangepaste of verborgen activiteit, een categorie, een bedrijfsaanvraag die als afgehandeld stond, een gearchiveerd bedrijf, de rechten van een teamlid, en in de bestandsopslag een hernoemde, verplaatste of in de prullenbak gezette map of bestand.
- **Er wordt niets overschreven.** Is hetzelfde ondertussen opnieuw aangepast (door iemand anders of door jou), dan weigert de knop met een duidelijke zin; zet dan eerst de latere wijziging terug. Wat definitief gewist is (leeggemaakte prullenbak) kan niet terug, en dat wordt zo gezegd.
- Wat je terugzet staat zelf ook in het logboek ("Zette een wijziging van Dana terug: …"), en één wijziging kan nooit twee keer teruggezet worden.
- De gewone **Audit log** (technisch, met codes) blijft bestaan voor wie het precies wil weten.

## Mijlpalen

Als een getal een mijlpaal haalt (bv. 100 mensen op de wachtlijst, 1.000 bezoeken, het eerste bedrijf), krijgt **iedereen die in het beheer werkt** (jij, beheerders en developers) één keer een klein feestje met confetti op Home. Wie er niet was, ziet het later onder *Behaalde mijlpalen*. Alleen het feit dat het gehaald is wordt gedeeld, **nooit het getal van vandaag**: de cijfers blijven van jou. Welke getallen meetellen en bij welke waarden staat in **Settings → Mijlpalen** (alleen jij); een lege lijst zet een mijlpaal uit. Wat al gehaald was toen je een lijst veranderde of toen de functie begon, krijgt geen feestje (het staat wel in de lijst).

## De taal van het beheer

Onderaan het menu staat een taalkeuze (English of Nederlands); de keuze wordt in je browser bewaard. Het beheer staat **standaard op English** en alle pagina's zijn in beide talen: menu, knoppen, uitleg, datums en getallen (datums volgen de gekozen taal). De Nederlandse meldingen die de server zelf stuurt (foutmeldingen, uitleg bij tabellen en bestanden) worden op het scherm naar het Engels vertaald als je English hebt gekozen. **Blijft Nederlands**: de uitgaande mails naar aanbieders en de contractsjablonen (die zijn bewust Nederlands), de namen van mappen die de server zelf aanmaakt (Bedrijven, Contracten, …) en wat mensen zelf typen. Een tekst toevoegen of aanpassen: in de code `t("English text")` en de Nederlandse tekst in `src/client/admin/i18n-nl/<Pagina>.ts`; een bericht van de server: de Nederlandse tekst en de Engelse in `src/client/admin/i18n-server-en.ts`. De tests `src/client/admin/i18n-nl/dictionaries.test.ts` en `tests/admin-language-ui.mjs` houden bij dat er niets ontbreekt. De app voor gebruikers, de beginpagina en alle mails zijn standaard Engels met Nederlands, Frans en Duits erbij.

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
- de veiligheids-back-ups worden gemaakt;
- de teamactiviteit en de "zet terug"-knop zijn van jou alleen, en een mijlpaal-feestje bevat geen cijfers (`tests/team-log.mjs`, `tests/milestones.mjs`).

Komt er een nieuw onderdeel in het beheer bij, dan faalt die test totdat iemand bewust beslist of het van jou alleen is of aan te vinken: zo glipt er niets per ongeluk bij een teamlid door.
