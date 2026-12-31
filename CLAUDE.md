# VIBIN — working agreement

## How to talk to the owner

No jargon, no long explanations. Short, plain, simple answers — the owner is not technical.
Only go into detail (technical terms, long breakdowns) when he explicitly asks for it. This
applies in every chat about this project.

## Standing deploy policy

**Automatic roll-out is ON (since 30 December 2026).** Every push to `main` that passes CI is rolled out by GitHub by itself: restore point noted, database
migrations applied, Worker + assets deployed, `/api/health` checked, about 12 minutes after the push. So **do not tell the owner to run `deploy.bat`**: push to
`main`, and say that it goes live by itself in about 12 minutes (the owner decided this; the several chats used to each say "run deploy.bat"). Only the newest
`main` is rolled out, and a roll-out that has started is never cancelled. `deploy.bat` stays as a manual fallback. How it works, how to pause (remove the secret
`CLOUDFLARE_API_TOKEN`) and how to go back: `docs/automatic-deploy.md`. Is something wrong with the roll-out? Run the "Roll-out check" workflow (GitHub -> Actions).
The numbered steps below are what the roll-out does; you no longer run steps 3 and 4 yourself, except to apply a *data* change (not a migration) to the live
database, which is never part of the roll-out and needs the owner's explicit approval.

The user wants every finished, verified change shipped automatically — do not ask for
permission to commit, push, or deploy on this project. After a change is typechecked,
built, and (where practical) tested:

1. `git add` the relevant files (never `.dev.vars` — it's gitignored on purpose) and commit
   with a real message describing what changed and why.
2. `git push origin main`.
3. `npm run deploy` (builds the client, deploys the Worker to production at vibin.be).
4. If the change touched the DB schema, apply the migration to `--remote` D1 *before*
   deploying code that depends on it (`npx wrangler d1 migrations apply vibin-db --remote`).

Do this as a normal part of finishing a task, not as a separate step that needs sign-off.
Still pause and flag anything genuinely destructive or irreversible beyond normal deploys
(e.g. dropping data, force-pushing over others' work) — this blanket authorization covers
ordinary ship-it commits/pushes/deploys, not those.

## Deploying from the cloud sandbox (what works and what does not)

- The Cloudflare access of this sandbox is a network secret on the owner's "Default" environment ("Cloudflare - Claude meekijken (Vibin)", a token with D1 Edit, Workers and KV rights; renewed 31 December 2026). Reading with it is fine; writing to the live database needs the owner's approval.
- `npx wrangler d1 migrations apply vibin-db --remote` **works** from the cloud sandbox (but CI now does this on every roll-out, so you normally do not need it): the Cloudflare token saved as a network secret
  on the environment is injected by the proxy (use dummy `CLOUDFLARE_API_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`,
  `CLOUDFLARE_ACCOUNT_ID` from `GET /accounts`, `CI=true`). It touches production data, so the auto-mode classifier asks the user to approve it.
  Note the D1 Time Travel bookmark first (`wrangler d1 time-travel info vibin-db`): that is the way back.
- `npm run deploy` / `wrangler deploy` **does not work** from the sandbox: the asset upload step authenticates with its own short-lived JWT, and the
  proxy replaces every `Authorization` header to api.cloudflare.com with the saved API token, so the upload answers 401. Do not try to work around the proxy.
- So the site goes live in one of two ways: **CI** (`.github/workflows/ci.yml`, job "Deploy to Cloudflare": switches on by itself once the secrets
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` exist in the GitHub environment `production`; it notes the restore point, applies the migrations,
  deploys and checks `/api/health`), or `deploy.bat` on the owner's computer.

## Two separate codebases

- **This repo (`mingo-1.2`)** is the website + backend: React/Vite client, Hono/Cloudflare
  Worker API, D1 database. This is what the policy above deploys — it's the entire live
  product at vibin.be.
- **`../vibin-mobile`** (sibling directory, `C:\Users\Kobej\code\vibin-mobile`) is a
  separate Expo/React Native project against the same backend. It does NOT auto-deploy the
  same way — native app releases go through EAS builds and App Store/Play Store review, a
  manual, multi-day process with no "just push it live" equivalent. If asked to build
  something "for the app" without qualification, confirm whether that means this web
  product or the native mobile project before assuming.

## Verify before shipping

"Deploy automatically" does not mean skip testing. Before the steps above: typecheck
(`npx tsc --noEmit -p tsconfig.json`), run the integration suite
(`BASE=http://127.0.0.1:8787 node tests/integration.mjs` against a local `wrangler dev`)
when the change touches backend behavior, and actually exercise UI changes in the browser.
Ship what's verified working, not what merely compiles.
