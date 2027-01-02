# Inloggen en robotcontrole

## Hoe klanten nu kunnen inloggen

| Manier | Werkt het al? | Wat is ervoor nodig |
| --- | --- | --- |
| E-mailadres + wachtwoord | ja | niets |
| Code per e-mail (geen wachtwoord) | ja | niets (de mailservice staat al aan) |
| Face ID, vingerafdruk of toestelcode | ja, in de browser | niets. Eerst eenmalig aanzetten: Profiel → *Face ID of vingerafdruk* |
| Doorgaan met Google | ja (aan sinds januari 2027) | zie hieronder |
| Telefoonnummer (sms) | nee | een betaalde sms-dienst, zie hieronder |
| Apple | nee | een Apple-ontwikkelaarsaccount (99 dollar per jaar) |

Zolang de "binnenkort"-pagina aanstaat, zien gewone bezoekers het inlogscherm niet. Jij ziet het met je toegangscode.

In de telefoon-app zie je de knoppen Google en Face ID niet: in het venster van de app werken die niet. De code per e-mail werkt er wel.

Wie al een account had, houdt dat: inloggen met een code op hetzelfde e-mailadres komt in hetzelfde account uit. Met Google ook, als het een Gmail- of Google Workspace-adres is; bij andere adressen vraagt de site om een code of het wachtwoord.

**Veiligheid bij een niet-bevestigd e-mailadres.** Meldt iemand zich via code of Google aan bij een account waarvan het e-mailadres nooit bevestigd is, dan wordt het oude wachtwoord uitgeschakeld (iemand anders kon dat adres gebruikt hebben). De eigenaar van het adres krijgt daar een mail over en kiest eventueel een nieuw wachtwoord via "Wachtwoord vergeten". Accounts van jou en je medewerkers worden zo nooit aangepast.

## Tweestapsverificatie (keuze van de gebruiker)

Wie wil, zet in zijn profiel **Tweestapsverificatie** aan. Bij het inloggen vraagt VIBIN dan ook 6 cijfers uit een gratis authenticator-app (Google Authenticator, Microsoft Authenticator). Wie het niet aanzet, merkt er niets van.

- Het geldt na het wachtwoord, na de code per e-mail en na Google. Face ID of vingerafdruk vraagt niets extra: dat zijn al twee stappen.
- Aanzetten kan alleen met een bevestigd e-mailadres, en vraagt eerst het wachtwoord (of een code per mail).
- Bij het aanzetten krijgt de gebruiker 10 **reservecodes** voor als de gsm kwijt is. Elke code werkt één keer.
- Een wachtwoord resetten zet het **niet** uit.
- **Iemand is zijn gsm én reservecodes kwijt?** Ga in het beheer naar **Gebruikers** → de persoon → **Tweestapsverificatie uitzetten**. Alleen jij (de eigenaar) kan dat, met je wachtwoord, en de persoon krijgt er een mail over. Doe het pas als je zeker weet dat die het zelf vraagt, bijvoorbeeld omdat de vraag van het e-mailadres van het account komt en iets klopt dat alleen die persoon weet.

Dit staat los van de code die jij voor het beheerpaneel gebruikt.

## De robotcontrole

Dit is Cloudflare Turnstile (gratis). Meestal zie je niets; alleen bij twijfel verschijnt er een vinkje. De controle staat op: aanmelden, inloggen, wachtwoord vergeten, code aanvragen, contactformulier, meedoen als gast en de wachtpagina. Het admin-deel heeft zijn eigen beveiliging.

De controle staat **aan** sinds januari 2027. Ze werkt zodra beide sleutels er zijn; zonder sleutels is ze uit (dan werkt alles zoals vroeger).

**Zo zijn de sleutels gemaakt (en zo doe je het opnieuw, ± 3 minuten):**

1. Ga naar [dash.cloudflare.com](https://dash.cloudflare.com), zoek **Turnstile** (links in het menu of via de zoekbalk) → **Add widget**.
2. Naam `VIBIN`, domein `vibin.be`, modus **Managed** → **Create**. Je ziet een **Site Key** en een **Secret Key**.
3. **Workers & Pages** → **vibin** → **Settings** → **Variables and Secrets** → **Add** → type **Secret**:
   naam `TURNSTILE_SITE_KEY` met de Site Key, en nog eens naam `TURNSTILE_SECRET_KEY` met de Secret Key → **Deploy**.
   Let op: in dat venster is **Key** de naam en **Value** de code.

Zet de Secret Key nooit in een chat of bestand.

**Uitzetten** (bij problemen): verwijder één van de twee op die pagina.

Geen antwoord van Cloudflare zelf, of een verkeerde geheime sleutel? Dan laat de site het verzoek door (en noteert het in de logboeken): een instelfoutje mag niemand buitensluiten. De limieten op aantal pogingen blijven altijd werken.

## Google

Staat **aan** sinds januari 2027 en is getest. Zo is het ingesteld (en zo doe je het opnieuw, ± 10 minuten):

1. Ga naar [console.cloud.google.com](https://console.cloud.google.com) en maak een project, naam `VIBIN`.
2. Open **Google Auth Platform** (heet soms "OAuth consent screen"): app-naam `VIBIN`, jouw support-adres, publiek **External**. Bij *Branding*: website `https://vibin.be`, privacy `https://vibin.be/privacy`, voorwaarden `https://vibin.be/terms`. **Upload geen logo**: dan wil Google eerst alles nakijken, en dat is voor inloggen niet nodig.
3. Zet bij *Audience* de app op **In production** ("Publish app").
4. **Clients** → **Create client** → type **Web application**. Bij *Authorized redirect URIs* vul je exact in: `https://vibin.be/api/auth/google/callback`
5. Je krijgt een **Client ID** en **Client secret**. Zet ze zelf bij Cloudflare: **Workers & Pages** → **vibin** → **Settings** → **Variables and Secrets** → **Add** → type **Secret**, namen `GOOGLE_CLIENT_ID` en `GOOGLE_CLIENT_SECRET` → **Deploy**.
   Vink bij **allebei** **Secret** aan (**Key** is de naam, **Value** de code). Anders is de instelling na de volgende update weg.

Zet die sleutels nooit in een chat, mail of bestand. Daarna staat de knop "Doorgaan met Google" er vanzelf. Is een geheim toch uitgelekt: maak bij **Clients** een nieuw ("Add secret"), zet het bij Cloudflare, en zet het oude uit en verwijder het.

## Telefoonnummer (sms)

Niet gebouwd: elke sms kost geld, en er is een account bij een sms-dienst nodig (bijvoorbeeld Twilio Verify). Bij Twilio kost een sms naar België $0,11 ([prijslijst](https://www.twilio.com/en-us/sms/pricing/be), november 2026) plus $0,05 per geslaagde controle ([Verify](https://www.twilio.com/en-us/verify/pricing), december 2026): samen ongeveer 16 dollarcent per keer dat iemand zo inlogt. Controleer de actuele prijs vóór je beslist. Let ook op misbruik: robots laten graag sms'en versturen naar dure nummers; de robotcontrole helpt daartegen. Wil je het toch: maak het account aan en zeg het in een chat.

## Apple

"Doorgaan met Apple" vraagt een Apple Developer-account (99 dollar per jaar). Dat heb je ook nodig om de app in de App Store te zetten. Doe je dat, dan kan Apple erbij.

## Voor ontwikkelaars

- `src/worker/lib/captcha.ts`, `routes/auth.ts`, `routes/auth-google.ts`, `routes/passkeys.ts`, `lib/accounts.ts`; scherm: `src/client/lib/sign-in.tsx`.
- Nieuwe tabellen: `auth_challenges` (tijdelijk, niet in de back-up), `user_identities`, `passkeys`, `two_step`, `two_step_codes`.
- Tweestapsverificatie: `lib/two-step.ts`, `routes/two-step.ts`, `signInOneFactor` in `lib/accounts.ts`; elke nieuwe manier van inloggen die maar één ding bewijst, gaat daarlangs. Test: `node tests/two-step.mjs`.
- Test: `node tests/login-options.mjs` (met nagebouwde mail-, Turnstile- en Google-diensten). Alleen in `APP_ENV=development` kunnen `TURNSTILE_VERIFY_URL`, `GOOGLE_TOKEN_URL` en `EMAIL_API_URL` naar die nabootsingen wijzen.
