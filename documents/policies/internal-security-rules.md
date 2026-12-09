# Interne beveiligingsafspraken

> Status: **concept** · Versie: 1.0-concept · Laatst bijgewerkt: 2026-12-09
>
> Voor iedereen die toegang heeft tot het beheerpaneel, de code, Cloudflare, GitHub of de mailbox van VIBIN: eigenaar, beheerders,
> ontwikkelaars, freelancers.

## De vijf belangrijkste regels

1. **Elk account heeft een uniek, lang wachtwoord** (liefst via een wachtwoordmanager) en **tweestapsverificatie** (authenticator-app
   of hardwaresleutel) — voor het beheerpaneel, Cloudflare, GitHub en e-mail. Geen SMS als enige tweede stap.
2. **Nooit delen van accounts.** Elke persoon krijgt een eigen toegang (Team → uitnodigen). Verlaat iemand het team? Verwijder de toegang **dezelfde dag**.
3. **Geen geheimen in code, e-mail, chat of dit documentenmapje.** Sleutels staan als *secret* in Cloudflare (`wrangler secret put`) of
   in de wachtwoordmanager. Per ongeluk gepost? Draai de sleutel **meteen** om (zie het datalekdraaiboek).
4. **Minimale rechten.** Geef iemand alleen de rechten die echt nodig zijn (catalogus, support, bestanden, documenten). Controleer
   **elk kwartaal** in **Admin → Team** wie wat mag en ruim op.
5. **Meld meteen** wat vreemd lijkt (phishingmail, verloren laptop, onverwachte inlog). Liever 10 keer te veel dan 1 keer te laat. Mail
   security@vibin.be of bel de eigenaar.

## Toestellen

- Schijfversleuteling aan (BitLocker, FileVault), schermvergrendeling na enkele minuten, besturingssysteem en browser up-to-date.
- Geen werk op een gedeelde of openbare computer. Altijd uitloggen als je klaar bent.
- Verlies of diefstal van een toestel: meld het direct; de eigenaar beëindigt sessies en draait sleutels om indien nodig.

## Code en uitrol

- Wijzigingen via de **review-tak** (`admin-edits`) of een pull request; de eigenaar bekijkt ze vóór ze live gaan.
- De automatische controle (CI) moet **groen** zijn. Rode tests worden niet genegeerd of uitgeschakeld.
- Bibliotheken worden bijgehouden: Dependabot stelt maandelijks een gebundelde update voor en meldt beveiligingsupdates; die laatste
  behandelen we **binnen een week**.
- Database-migraties worden eerst op de echte database toegepast, dan pas de code die ze gebruikt.

## Wat de site zelf al beschermt (ter info)

Tweestapsverificatie voor medewerkers, eenmalige codes, rechten per persoon, begrensde inlogpogingen, geblokkeerde cross-site verzoeken,
strikte inhoudsbeleid (CSP), versleutelde kluis voor sleutels, een auditlog van beheeracties. Zie `docs/developer-access.md` en
`docs/go-live-checklist.md` in de projectmap.

## Periodieke routine

| Wanneer | Wat |
|---|---|
| Wekelijks | Beveiligingsmeldingen van Dependabot bekijken; foutmeldingen in het beheerpaneel nalopen |
| Maandelijks | Toegang in Cloudflare/GitHub controleren; back-up van de database testen |
| Per kwartaal | Teamrechten nalopen; ongebruikte API-sleutels intrekken |
| Jaarlijks | Sleutels omdraaien (e-mailprovider, GitHub-token, ENCRYPTION_KEY met plan!); dit document herlezen; datalekoefening |
