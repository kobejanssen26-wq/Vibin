# Security policy

## Reporting a vulnerability

Email **security@vibin.be** (or contact@vibin.be) with:

- what you found and where (URL / endpoint / file),
- steps to reproduce,
- the impact you think it has.

Please do **not** open a public issue for anything exploitable. We'll acknowledge
within a few days and keep you updated while it's being fixed.

## Scope

In scope: the VIBIN web app and its API (`vibin.be`), the
Owner Command Center (`/admin`), authentication, session and CSRF handling,
authorization / IDOR, the activity data pipeline.

Out of scope: third-party providers linked from activity pages, findings that
require a compromised device or physical access, volumetric DoS, missing
best-practice headers with no demonstrated impact, and social engineering.

## What's already in place

- Passwords: PBKDF2-SHA-256 (chained rounds), per-user salt, constant-time verify, minimum 10 characters.
- Sessions: opaque KV-backed id in an `HttpOnly; Secure; SameSite=Lax` cookie; one index key per session so a password
  reset, an e-mail change, an account deletion or a suspension ends every session at once.
- CSRF: double-submit token on every non-GET request; `/api` accepts JSON bodies only (no cross-site form posts) and caps
  their size.
- Page policy: strict Content-Security-Policy (own scripts only), HSTS, no framing, referrer/permissions/opener policies on every
  response; one canonical https origin; fonts and scripts are served by VIBIN itself.
- Owner Command Center: separate DB-backed session, TOTP (RFC 6238) with one-time codes + atomically spent recovery codes,
  default-deny permissions per person enforced on the server, audit log (including refused attempts), per-person session
  management, invitation links that keep their secret after the `#`.
- File Manager: edits only ever go to a review branch, never to the live code; every file has an access level (1 = owner only, 2 = + beheerders, 3 = + developers) and the keys to the kingdom (server code, rights, database, deployment, the admin panel) are locked at level 1; secrets are invisible.
- Credential vault: AES-256-GCM, key server-side only, password re-auth to reveal, every access logged.
- Rate limiting on sign-in (per IP, per account+IP and per account), password-checking endpoints, resets, invite codes, chat,
  group creation, contact and support forms, paid/remote calls.
- Input validation with zod on every request body; parameterised queries only; links must be `http(s)`; the server only fetches
  public web addresses.
- Dependencies: audited (`npm audit`), Dependabot proposes one grouped minor/patch update a month (security updates separately), CI
  runs with least privilege.

Details, the full list of limits and the owner's checklist (Cloudflare, DNS, GitHub): `docs/security-hardening.md`.

## Do not commit secrets

`.dev.vars`, `.env*` (except the `.example` files) and `seed/seed.sql` are
git-ignored. Real keys go to `wrangler secret put` and GitHub Actions secrets,
never into a file. The values inline in `.github/workflows/ci.yml` are
throwaway CI-only test values.
