# Is vibin.be aan? Een automatische controle

Twee keer per uur kijkt GitHub vanzelf of de site aan staat. Gaat er iets mis, dan krijg je een mail. Je hoeft niets te doen om het te laten werken.

## Wat wordt er gecontroleerd

1. Zegt de server "alles goed" (`vibin.be/api/health`)? Drie pogingen, met 20 seconden ertussen.
2. Laadt de startpagina (antwoord 200)?
3. Is het beveiligingscertificaat nog minstens 14 dagen geldig? (Cloudflare vernieuwt het normaal vanzelf.)

Er worden alleen openbare adressen bekeken. Er zijn geen wachtwoorden of geheimen voor nodig.

## Zo krijg je de mail

GitHub mailt bij een mislukte controle als dit aanstaat: GitHub → je profiel → **Settings** → **Notifications** → onder **Actions** kies **"Failed workflows only"** (en zet e-mail aan). Daarna mailt GitHub je zodra de controle rood wordt.

## Zelf kijken of het werkt

GitHub → **Actions** → **Site check** → **Run workflow**. Na een halve minuut staat er een groen vinkje.

## Stoppen

GitHub → **Actions** → **Site check** → de drie puntjes → **Disable workflow**.

Het bestand is `.github/workflows/site-check.yml`.
