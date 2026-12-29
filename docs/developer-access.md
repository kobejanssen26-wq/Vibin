# Roles, developer access & the admin File Manager

> For the owner, in plain Dutch: what a team member can and cannot do, how to pause someone, and what is tested: see [`team-access.md`](team-access.md).

Additions to the Command Center (`/admin`): a **role per account** (user / admin / developer, next to the single
owner), a **Team / Developers** page, a **File Manager** that lets authorised people read and edit the project's
front-end source from the admin panel — into a **review branch**, never straight onto the live code — and a separate
**Documents** area for letters, contracts and policy texts (`documents/`), with its own permissions.

## Roles

| Role | What it is |
|---|---|
| **owner** | The single highest authority. Everything in the Command Center. Cannot be removed, demoted or managed by anyone. |
| **admin** ("beheerder") | A normal VIBIN account (`users.role = 'admin'`, permissions in `developer_access`) that can also sign in to `/admin` — but only to the areas it was given. Default: catalogue, support, live events; no code access. |
| **developer** | Same mechanism (`users.role = 'developer'`), different label and default: it may also *view* the project files. Editing code is opt-in. |
| **user** | Every other account. No admin access. |

Admin and developer are *labels plus a permission list*: what they can actually open is the ticked permissions below,
checked on the server for every request. The owner can give any role, or take it away again, per account.

### Giving an account a role (Users)

**Users → open an account → Role & access** (owner only): pick *User*, *Admin (beheerder)* or *Developer*, adjust the
ticked permissions (pre-filled with the role's preset) and **Save role**. The account can then sign in at `/admin`
with its normal email + password; on first sign-in it links an authenticator app (same MFA as the owner). Changes to
role or permissions apply on the person's next click. Setting the role back to *User* removes the permission list and
the authenticator and ends all their admin sessions at once. The **Users** list has a role filter, the Team page
shows everyone who has a role, and an account with a role finds an "Open admin panel" link on its normal-site profile
page (Settings).

Rules (server-side): only the owner can set roles; the owner account can't be targeted and ownership can't be handed
out; a suspended or deleted account can't be given a role; **an account whose email address has not been verified can
be promoted only by the owner, after an explicit warning** (anyone could have signed up with someone else's address);
every change is audited (`user.role_changed`, including whether the email was verified).

Developers sign in with the same VIBIN email + password, then a one-time authenticator code (same MFA as the owner).
They use the normal site as any user would. A signed-in staff admin session also passes the "Binnenkort" maintenance
gate, so the team can review the site while it is closed to the public.

### Permissions (set per developer on **Team / Developers**)

| Key | Grants | Developer preset | Admin preset |
|---|---|---|---|
| `catalogue` | Activities, categories, images, rankings, CSV import, data-quality tools. **Not** the revenue terms (see below) and **not** the Catalogue-quality area | on | on |
| `support` | Help-desk tickets and user reports | on | on |
| `events` | Live events and ingestion sources | on | on |
| `files.read` | Browse and open files in the File Manager | on | **off** |
| `files.write` | Save changes to the front-end files (to the review branch). Implies `files.read` | **off** | **off** |
| `documents.read` | Open the **Documents** folder (letters, contracts, policy texts) — and nothing of the source code. **Not** implied by `files.read` | **off** | **off** |
| `documents.write` | Edit documents and add new ones in the Documents folder. Implies `documents.read`. **Not** implied by `files.write` | **off** | **off** |
| `team.manage` | Invite/remove *other* team members (see below). Only the owner can grant it | **off** | **off** |

**Everything not listed is owner-only** (users, groups, settings, credential vault, outreach, Swipe Manager,
Catalogue quality — the research verdicts and owner decisions —, analytics, providers, feature flags, audit log,
system, rank-explain). This is a default-deny gate in `src/worker/lib/admin-rbac.ts` — a new admin route is
owner-only until someone maps it to a permission. The check runs on the server for every `/api/admin/cc/*` request,
on the **decoded** path (a `%`-escaped path can't dodge it; for non-owners a path containing `%` is simply refused);
hiding a button is never the protection.

**Revenue fields are owner-only.** Affiliate/partner links, commission terms and monetisation fields of an activity can
only be set, seen or exported by the owner: for catalogue staff the server drops them from every create/edit/import
request and blanks them in the detail view and the CSV export. The owner's override switches (`?force=1`,
`?allowExcluded=1`, `?reverified=1` — they bypass the quality rules) only work for the owner. Website, booking and
ticket links must be `http(s)://` for everybody.

A team member with `team.manage` can invite/remove people **without** `team.manage` and grant a subset of their own
permissions. Further limits, all enforced on the server:

- They can never touch the owner, themselves, or another manager, never grant `team.manage`, and can't set roles
  (that stays with the owner under Users).
- They can only change or remove a member whose permissions are a **subset of their own** (a peer with more access is
  off limits), and they only see and withdraw **their own** invitations.
- They don't learn the owner's address or name: the Team list shows the owner anonymously, and refusals to invite or
  add the owner's address are neutral.
- Adding an *existing* VIBIN account by email only works for a **verified** address (otherwise: send an invitation).

### Inviting someone

1. **Team / Developers → Invite or add a developer**: email + permissions → **Create invitation**.
2. Copy the link and send it yourself. **Nothing is emailed by VIBIN.** The link is single-use, expires after 7 days
   and can be revoked while pending (the token is stored hashed).
3. The invitee opens it, sets a password (or confirms their existing VIBIN password) and links an authenticator app.
   Only then does the account get access. An invitation always creates a *developer*; change the role afterwards under
   Users. An invitation never changes someone who is already on the team (they are sent to the code step instead).

**An invitation is only as strong as the person who made it, at the moment it is used**: if the issuer is removed or
loses `team.manage` their open invitations stop working, and if they lose some other permission the new account gets
only what the issuer may still hand out. Removing someone also revokes the invitations they made.

An existing VIBIN user can also be added directly (by email, verified accounts only). **Remove access** turns the
account back into a normal user and ends its admin sessions and MFA; the VIBIN account itself is kept. Every change is
written to the audit log (`team.*`, `files.*`).

## Sign-in protection (what staff go through)

- Password step → one-time authenticator code (or recovery code). Until the code is accepted the session reaches
  nothing (`stage: "mfa"`).
- **An authenticator can only be set up while the account has none confirmed** (first sign-in after an invitation or a
  role change). With a confirmed authenticator the setup endpoints answer 409 — so knowing the password is never enough
  to replace the second factor. Starting the setup is a `POST` (no state change on a plain link/GET) and needs the admin
  CSRF header. To reset someone's authenticator the owner sets their role back to *User* and gives it again.
- Admin endpoints only accept JSON bodies (`Content-Type: application/json`); a cross-site HTML form can't submit one.
- **An authenticator code works once** (the matched 30-second step is recorded per account, atomically): a code that was seen
  over a shoulder or intercepted can't be replayed. A recovery code is spent with a single `UPDATE … WHERE used_at IS NULL`, so two
  parallel requests can't both succeed. (Local development skips the one-time rule so the test suites can sign in repeatedly.)
- Every staff member can see and end **their own** admin sessions (**Admin → My sessions**); nobody else's.
- Refused requests (a permission the person doesn't hold) are written to the audit log as `rbac.denied` (capped per account per hour).
- Brute force: sign-in attempts are limited per IP, per email + IP and per email; code attempts per session and per
  account. If the rate-limit store (KV) is unreachable the limiter keeps counting in memory instead of switching off.
- Changing or resetting a password, changing the email address or deleting the account ends **every** session,
  including the admin ones.
- The error log never stores secret URL parts (invitation tokens are redacted).

## File Manager

Cloudflare Workers have no filesystem, so the "project directory" is the **GitHub repository**: the File Manager
reads and writes it through the GitHub Contents API.

**Saves never go to the live branch.** The first save creates a separate **review branch** (`admin-edits`, branched
from the repository's default branch) and every save is a commit there. Nothing changes on the live site: for that the
owner opens the repository on GitHub (the File Manager shows a **Review & merge on GitHub** link), reads the changes,
merges `admin-edits` into `main`, and then deploys (`deploy.bat`). After a merge the branch can be deleted; the next
save recreates it from the new `main`. While `admin-edits` doesn't exist the File Manager shows the files of `main`.
The app refuses to write to the repository's default branch (and to `main`/`master`) whatever is configured.

### One-time setup (owner)

1. GitHub → Settings → Developer settings → **Fine-grained personal access token**: only this repository,
   permission **Contents: Read and write**, nothing else. Set an expiry.
2. Store it as a Worker **secret** named `GITHUB_TOKEN` — either in the Cloudflare dashboard (Workers & Pages → `vibin` →
   Settings → Variables and Secrets → Add → type **Secret** → Deploy; no command line needed) or with
   `npx wrangler secret put GITHUB_TOKEN`. Never in a file, never in the repo, never in a chat or e-mail.
3. `GITHUB_REPO` / `GITHUB_BRANCH` are plain vars in `wrangler.jsonc` (`kobejanssen26-wq/Vibin`, `admin-edits`). Until
   the secret exists the File Manager shows a "not configured" page with these steps.

Optional but recommended: also turn on branch protection for `main` on GitHub (require a pull request), so even a
leaked token can't write to it.

### Safety rules (server-side, `src/worker/lib/repo-files.ts`, `routes/admin-files.ts`)

- Only signed-in owner/developer sessions with MFA; `files.read` to view, `files.write` to save.
- Paths are normalised and validated: `..`, absolute paths, backslashes, `%`, control characters and over-long paths are
  rejected. Only paths inside the repository exist — there is no way to name anything else.
- **Never shown, read or written** (left out of folder listings; asking for one directly is refused with 403):
  `.env*` (also `.envrc`), `.dev.vars*`, `.git`, `node_modules`, `.wrangler`, `.claude`, key/certificate files
  (`*.pem`, `*.key`, `*.p8`, `*.ppk`, `id_*`, `*.tfvars`, …), `.npmrc`, `secrets*`, `credentials*`, service-account
  files, SQLite/DB files. Secrets also never live in the repository — they are Worker secrets.
- **Who may open or change which file** is decided per path by **access levels** (next section). The keys to the kingdom
  — server code, rights, migrations, deployment, the admin panel itself — are level 1: a beheerder or developer can't even
  open them. A denied attempt is audited as `files.read_denied` / `files.write_denied`, and a path outside someone's level
  is refused with 403 (never "not found"), so it can't be used to probe what exists.
- Saves update **existing text files only** (no create / delete / rename), need the file's current version (`sha`) and
  fail with a clear conflict message if someone else changed it meanwhile. The server re-checks that the file exists,
  is text and not too large (400 KB) before saving — whatever the browser claims. Saves are rate-limited (60 / 10 min),
  reads and listings too.
- The commit is authored as "VIBIN File Manager" (`noreply@vibin.be`); the message is the first line the editor typed
  (or "Update <path>") plus "Edited via the VIBIN admin File Manager (role, account <id>)" — no email address. The
  audit log (`files.write`) records the exact account, path, branch and commit.

### File access levels (who may open and change which file)

On top of the permissions above, **every file and folder has an access level**: the least-privileged role that may use it.

| Level | Who | What lives here (defaults) |
|---|---|---|
| **1** | only the owner | login, rights, database, deployment, the admin panel: `src/worker/`, `src/shared/`, `src/client/admin/`, `migrations/`, `seed/`, `scripts/`, `.github/`, `deploy.bat`, `wrangler.jsonc`, `package*.json`, `index.html`, `*.config.*`, `tsconfig*`, `.gitignore`/`.gitattributes`, `CLAUDE.md`, `SECURITY.md`, `public/_headers`, `_redirects`, `sw.js`, `.well-known/` (**locked**); plus, adjustable: `src/client/lib/` (how the app talks to the server), `main.tsx`, `App.tsx`, `documents/contracts/` |
| **2** | owner + beheerders | the app's texts (`i18n.tsx`, `Legal.tsx`), the password screens (`Login`, `Signup`, `ForgotPassword`, `ResetPassword`, `VerifyEmail`, `Profile`, `authLayout`), `public/`, `brand/`, `docs/`, `README.md`, `documents/` (policies, company details) |
| **3** | owner + beheerders + developers | the ordinary pages (`src/client/pages/`), components, `index.css`, `tests/`, `documents/letters/` |

- A person may use a path when their rank (owner 1, beheerder 2, developer 3) is at most its level. **Opening and changing have
  their own level** — e.g. beheerders may *read* `docs/security-hardening.md` but only the owner changes it — and you can't
  change what you can't open. The owner reaches everything except the secret files.
- Anything **no rule mentions is owner-only** (default-deny), like unknown admin API paths.
- **Both gates apply**: the person's own permission from Team (`files.*` / `documents.*`) *and* the file's level for their
  role. A developer with `documents.write` can add letters, not policies.
- The tree only shows folders that contain something the person may open (a developer sees `src → client → pages` but not
  `src/worker`); forbidden paths are refused before GitHub is asked anything.
- **Locked areas** (the level-1 list above marked *locked*) can never be lowered — not by the owner's own rules, not by a
  hand-edited setting: the engine always takes the strictest of the matching rule and every covering locked rule. This keeps
  the owner on top.
- **The owner adjusts the rest on Admin → File access** (owner only, in Dutch): an overview grouped by topic with a selector
  for "who may open" and "who may change" per row, a lock for the locked rows, *Aangepast* / *Terugzetten*, own rules for
  other folders or files (`map/` or `map/bestand.txt`, at most 200), a test box ("what may each role do with this path?"),
  search, reset to the defaults, and a "Zeker weten?" question before something that is owner-only gets opened up. A change
  applies to everyone at once and is audited as `files.access_changed` (what was added / removed). It is stored as JSON in
  `system_settings` under `file_access_rules` — no migration. An unreadable or unsafe stored value falls back to the strict
  defaults.
- API (owner only — a rule above the generic files rule in `lib/admin-rbac.ts`, re-checked in each handler):
  `GET` / `PUT /api/admin/cc/files/access`, `POST /api/admin/cc/files/access/check`.
- Code: `src/worker/lib/file-access.ts` (the table + the engine, unit-tested in `file-access.test.ts`), enforced in
  `routes/admin-files.ts`. Refusals are audited with `reason: file_level` and the level that was needed.

### Documents (letters, contracts, policy texts)

The repository folder **`documents/`** holds ready-to-use templates: `policies/` (privacy, terms, cookies, retention, breach and
request procedures, security rules, processors register), `contracts/` (partner, featured listing, photo licence, processing
agreement, NDA, freelancer) and `letters/` (outreach, GDPR replies, confirmations, complaints). Start with `documents/README.md`.

It is shown on its own page, **Admin → Documents**, and governed by **separate permissions** so the owner decides per person who sees
what:

| Person holds | Sees |
|---|---|
| nothing of the below | neither |
| `documents.read` | only `documents/` (read-only) — the rest of the repository is refused (403) and never even requested from GitHub |
| `documents.write` | `documents/` and may edit documents and **add new ones** (New document) |
| `files.read` / `files.write` | the project files **but not `documents/`** (not listed, not readable, not writable) |
| owner | everything |

The access levels above apply inside `documents/` too: `contracts/` is level 1 (owner only), `letters/` level 3, the rest level 2 —
so a developer with `documents.read` only sees the letters.

Rules, enforced on the server (`routes/admin-files.ts`, `lib/repo-files.ts`):

- The repository root listing shows each person only the entries they may open (a documents-only person sees just `documents`).
- New documents (`POST /files/create`) may only be created inside `documents/`, at most three levels deep, with a simple name
  ending in `.md`, `.txt` or `.html`; an existing path is never overwritten (409). Like every save, they land on the
  **review branch** (`admin-edits`), never on `main`.
- Refused attempts are audited (`files.write_denied` with the reason); creations as `files.create`.
- Never put passwords, keys or users' personal data in `documents/`: it lives in the Git repository.

### In the editor

**Project files** and **Documents** use the same layout as **Bestanden**: a folder tree on the left (folders only), the open
folder in the middle (breadcrumbs, a filter box, a list with type, size and who may change each file) and the details of the
selected file on the right (a sheet on a phone). **Openen** (or a double click) shows the file in the editor in place of the
list; **Terug naar de map** goes back. The editor is CodeMirror 6 with syntax highlighting (TypeScript/JavaScript/JSX, HTML, CSS,
JSON, Markdown, SQL; other text as plain), a status bar, **Ctrl/Cmd+S**, and unsaved-changes protection (browser unload, in-app
navigation, changing folder or file). A badge shows the review branch; after a save the editor says plainly that the change is
**not live yet**. On a phone the tree opens from the **Mappen** button.

## Tests

- `npx vitest run` — path rules, branch rules, the RBAC table, rate limiter, log redaction (`src/worker/lib/*.test.ts`).
- `node tests/developer-access.mjs` — end-to-end API suite against a throw-away local D1 with a mock GitHub
  (invites, MFA, permissions, privilege-escalation attempts, file read/write/conflict, review-branch behaviour, traversal
  and secret paths, the security-review regressions in section [J], the Documents permissions in [K] and the access levels in [L]: tiers per role, locked areas, the owner's own rules, live effect).
  `DA_LOG=<file>` keeps the worker's console.
- `node tests/web-security.mjs` — whole-site security checks against a staging-mode Worker (headers, request rules, throttles,
  suspended accounts, one-time codes, own sessions, audit of refusals); see `docs/security-hardening.md`.
- `node tests/developer-access-ui.mjs` — Playwright check of the screens (desktop + phone). Needs `npm run build`.

## Known limits

- Edits are commits on a review branch, not a live preview; merging and deploying stay manual steps.
- No creating/deleting/renaming files or folders, and no binary uploads, from the admin.
- Invitations are copy-the-link, not emailed. The link carries its secret **after the `#`** (`/admin/invite#<token>`), which a
  browser never sends to a server, and the page reads it through a POST body; the old `/admin/invite/<token>` path form still
  opens (for links already handed out) but new links no longer use it.
- One access token for the whole repository: protect it like any production credential (fine-grained, expiring,
  revoked when no longer needed).
- Role changes are not protected by a password re-entry ("step-up"); they are audited, owner-only and behind the second factor.
