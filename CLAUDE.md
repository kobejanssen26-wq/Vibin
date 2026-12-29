# VIBIN — working agreement

## How to talk to the owner

No jargon, no long explanations. Short, plain, simple answers — the owner is not technical.
Only go into detail (technical terms, long breakdowns) when he explicitly asks for it. This
applies in every chat about this project.

## Standing deploy policy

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

- `npx wrangler d1 migrations apply vibin-db --remote` **works** from the cloud sandbox: the Cloudflare token saved as a network secret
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
