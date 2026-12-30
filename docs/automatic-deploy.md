# Automatisch live zetten

**Wat het doet.** Elke keer dat er iets nieuws in `main` komt (van welke chat ook) controleert GitHub eerst alles (typefouten, tests, bouwen). Slaagt dat, dan zet GitHub de database-wijzigingen en de nieuwe versie zelf live op vibin.be. Je hoeft `deploy.bat` dan niet meer te draaien. Het duurt zo'n 12 minuten na elke wijziging. De knop `deploy.bat` blijft bestaan voor als je het toch zelf wilt doen.

## Eenmalig aanzetten (± 5 minuten, alleen jij kunt dit)

### 1. Een sleutel maken bij Cloudflare

1. Ga naar dash.cloudflare.com, klik rechtsboven op je profiel → **My Profile** → **API Tokens** → **Create Token** → helemaal onderaan **Create Custom Token** → **Get started**.
2. Naam: `GitHub uitrol`.
3. Rechten, vier rijen (kies steeds **Account**): `Workers Scripts` · **Edit**, `D1` · **Edit**, `Workers KV Storage` · **Edit**, `Account Settings` · **Read**.
4. Bij *Account Resources* kies je jouw account. Verder niets aanpassen → **Continue to summary** → **Create Token**.
5. Kopieer de sleutel (je ziet hem maar één keer). Zet hem nergens anders neer dan in stap 2 hieronder: nooit in een chat, een mail of een bestand.

### 2. De sleutel in GitHub zetten

1. Ga naar github.com/kobejanssen26-wq/Vibin → **Settings** → **Environments** → open **production** (staat die er niet: **New environment**, naam `production`).
2. Bij *Deployment branches and tags* kies je **Selected branches and tags** en voeg je `main` toe. Zo kan alleen `main` de sleutel gebruiken.
3. Onder *Environment secrets* klik je twee keer op **Add environment secret**:
   - naam `CLOUDFLARE_API_TOKEN`, waarde: de sleutel uit stap 1;
   - naam `CLOUDFLARE_ACCOUNT_ID`, waarde: het *Account ID* van je Cloudflare-account (staat in de adresbalk na `dash.cloudflare.com/`, en op het overzicht van je account).

Controleren in 20 seconden: GitHub → **Actions** → **Roll-out check** (links in de lijst) → **Run workflow**. Die zegt per regel *yes* of *NO* (staan de twee geheimen er, accepteert Cloudflare de sleutel, kan hij bij Workers, de database en de opslag?) en wat er mist.

**Lukt het met de omgeving niet?** Dan werkt dit ook, en het is de makkelijkste plek: ga naar github.com/kobejanssen26-wq/Vibin/settings/secrets/actions, klik op **New repository secret** en maak dezelfde twee geheimen aan (dezelfde namen, dezelfde waarden). Let op: het moeten *secrets* zijn (niet *variables*) en ze moeten onder het tabblad *Actions* staan (niet *Dependabot* of *Codespaces*). Op die pagina zie je ook meteen of ze er staan: de namen staan er, de waarden blijven verborgen.

De eerstvolgende wijziging in `main` wordt dan vanzelf live gezet. Wil je dat meteen testen: GitHub → **Actions** → de nieuwste run → **Re-run all jobs**. (Een oudere run opnieuw starten zet niets live: alleen de nieuwste versie van `main` wordt ooit uitgerold.)

## Wat er bij elke wijziging gebeurt

1. Controleren (typefouten, tests, bouwen).
2. Het herstelpunt van de database noteren (zie hieronder).
3. Database-wijzigingen toepassen (alleen wat nog niet gedaan is).
4. De nieuwe versie live zetten.
5. Controleren dat vibin.be antwoordt.

Mislukt een stap, dan stopt het daar en blijft de oude versie live. GitHub mailt je bij een mislukte uitrol.

**Meerdere chats vlak na elkaar?** Een uitrol die bezig is wordt nooit afgebroken. Wat daarna binnenkomt wacht in de rij en alleen de nieuwste wacht, dus uiteindelijk staat de laatste wijziging live. (Op andere takken dan `main` wordt wél alleen de nieuwste controle afgemaakt.)

## Even stoppen of helemaal stoppen

- **Even stoppen:** verwijder in GitHub (Settings → Environments → production) het geheim `CLOUDFLARE_API_TOKEN`. De uitrol wordt dan overgeslagen, met een melding, en `deploy.bat` werkt weer zoals vroeger.
- **Voor altijd stoppen:** trek de sleutel ook in bij Cloudflare (My Profile → API Tokens → bij `GitHub uitrol` kiezen voor Delete).

## Terugdraaien als er iets misgaat

- **De website zelf:** Cloudflare → Workers & Pages → `vibin` → **Deployments** → bij de vorige versie op **Rollback** klikken.
- **De database:** in het logboek van de uitrol (GitHub → Actions → de run → stap *Note the database restore point*) staat een herstelpunt. Dat zet de **hele** database terug naar dat moment, dus alles wat daarna is binnengekomen (aanmeldingen!) gaat verloren. Vraag dus eerst Claude om mee te kijken.
