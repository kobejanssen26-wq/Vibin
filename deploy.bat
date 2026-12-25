@echo off
rem ---------------------------------------------------------------------------------------------
rem  Dubbelklik dit bestand om de nieuwste versie van VIBIN live te zetten (vibin.be).
rem  Je hebt Node.js nodig en je moet eenmalig ingelogd zijn bij Cloudflare (npx wrangler login).
rem ---------------------------------------------------------------------------------------------
cd /d "%~dp0"

echo.
echo === Stap 1 van 3: nieuwste code ophalen ===
git pull
if errorlevel 1 goto fout

echo.
echo === Stap 2 van 3: onderdelen installeren ===
call npm install
if errorlevel 1 goto fout

echo.
echo === Stap 3 van 3: database bijwerken en live zetten ===
rem  Eerst de database-updates (alleen wat nog niet gedaan is), daarna pas de nieuwe versie. Mislukt de database-update, dan blijft vibin.be gewoon op de oude versie staan.
set CI=true
call npx wrangler d1 migrations apply vibin-db --remote
if errorlevel 1 goto fout
call npm run deploy
if errorlevel 1 goto fout

echo.
echo KLAAR: de nieuwe versie staat live op vibin.be
pause
exit /b 0

:fout
echo.
echo ER GING IETS MIS (zie de melding hierboven). Maak een foto of kopieer de melding en stuur die naar Claude.
pause
exit /b 1
