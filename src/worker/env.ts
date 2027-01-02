/** Cloudflare bindings + secrets available to the Worker at runtime. */
export interface Env {
  // --- bindings (wrangler.jsonc) ---
  DB: D1Database;
  KV: KVNamespace;
  /** Optional — only bound when R2 is enabled on the account. */
  MEDIA?: R2Bucket;
  ASSETS: Fetcher;
  /** Which version of the Worker this is and when it was put live (Admin → Developer → What is live). */
  CF_VERSION_METADATA?: { id: string; tag: string; timestamp: string };

  // --- vars ---
  APP_ENV: "development" | "staging" | "production";
  APP_URL: string;
  /** Optional deploy marker (git sha / CI build number) shown in the Command
   *  Center version panel. Falls back to "dev" when unset. */
  BUILD_ID?: string;
  /** The commit that is live, passed by the roll-out (scripts/deploy.mjs and ci.yml). */
  DEPLOY_SHA?: string;
  /**
   * How many days of inactivity before a user session expires (sliding
   * window — every authenticated request within the window extends it).
   * Parse with a fallback: `Number(env.SESSION_INACTIVITY_DAYS) || 90`.
   * Optional — defaults to 90 when unset.
   */
  SESSION_INACTIVITY_DAYS?: string;

  // --- secrets (wrangler secret put / .dev.vars) ---
  /** Reserved for signed tokens (not yet used — sessions are opaque + KV-backed). */
  AUTH_SECRET?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  /**
   * Owner Command Center — application-level encryption key for the credential
   * vault and TOTP secrets. Base64 of 32 random bytes. MUST be set in
   * production (`wrangler secret put ENCRYPTION_KEY`); never committed, never
   * sent to the frontend, never logged.
   */
  ENCRYPTION_KEY?: string;
  /** iOS app Team ID + Android signing-cert SHA-256, for the deep-link
   *  association files at /.well-known/*. Placeholders are served until set. */
  APPLE_TEAM_ID?: string;
  ANDROID_CERT_SHA256?: string;
  /**
   * Owner Command Center — break-glass recovery. A high-entropy string held
   * only in deployment secrets. Presenting it (server-side, rate-limited,
   * audited) authorises a one-shot owner password reset + TOTP clear. It is
   * NOT a login and grants no session on its own.
   */
  OWNER_RECOVERY_SECRET?: string;
  /** Live events (see src/worker/events/sources): publiq UiTdatabank Search API client id and Ticketmaster Discovery API key. */
  UITDATABANK_CLIENT_ID?: string;
  TICKETMASTER_API_KEY?: string;
  /**
   * Image backfill (§27/§28) — server-side only key for the Street View
   * Static API, used to fill in a real per-venue photo for activities that
   * currently only have a generic category fallback. Never sent to the
   * client: /media/streetview/:id fetches with this key and streams the
   * image bytes back, so the key itself never appears in any URL a browser
   * sees. Optional — the backfill route and admin action both no-op cleanly
   * (404 / clear error) when this isn't set.
   */
  GOOGLE_MAPS_API_KEY?: string;
  /**
   * Help desk (§34-37) — first-line AI answers for support tickets. Optional:
   * without it, every ticket just goes straight to a human (still fully
   * functional, see lib/support-ai.ts). Never used for anything except
   * answering support questions from the fixed product-knowledge prompt.
   */
  ANTHROPIC_API_KEY?: string;
  /** Where a new support ticket's escalation email is sent. Falls back to
   *  EMAIL_FROM when unset — set this to the real inbox someone reads. */
  SUPPORT_EMAIL?: string;
  /**
   * Admin File Manager — Cloudflare Workers have no filesystem, so the "project directory" is the
   * GitHub repository. `GITHUB_TOKEN` is a fine-grained personal access token limited to this one
   * repository with "Contents: read & write" (`wrangler secret put GITHUB_TOKEN`). It never leaves
   * the server. `GITHUB_REPO` ("owner/name") and `GITHUB_BRANCH` (the review branch, default "admin-edits" — never the live branch) are plain vars in wrangler.jsonc;
   * `GITHUB_API_BASE` only exists so the integration tests can point at a local mock.
   */
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GITHUB_API_BASE?: string;
  /** Weather (lib/weather.ts): only set by the tests, to point at a local mock instead of MET Norway. */
  WEATHER_API_BASE?: string;
  /**
   * Document store (File Manager): ceiling for all stored documents together, in MB. Documents live in the same
   * database as the app, so this keeps them from filling it. Optional — defaults to 300.
   */
  DOCS_MAX_TOTAL_MB?: string;
  /** Back-ups: the largest snapshot (sealed size) the Worker will make, in MB. Optional — defaults to 150. */
  BACKUP_MAX_MB?: string;
  /**
   * Robot check (Cloudflare Turnstile). The check is ON only when BOTH keys are set; with one or none, forms work as before.
   * The site key is public (it is in the page); the secret key is a Worker secret. See docs/inloggen-en-robotcontrole.md.
   */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** "Continue with Google": the button appears only when both are set (OAuth client of type "Web application"). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Development only (ignored elsewhere): the test suites point these at local mocks. */
  TURNSTILE_VERIFY_URL?: string;
  GOOGLE_TOKEN_URL?: string;
  EMAIL_API_URL?: string;
  /** Development / staging only: "fail" makes the outreach mock provider return an error
   *  (used by the integration tests). Ignored in production. */
  OUTREACH_MOCK_PROVIDER?: string;
  /** Development only: "1" sends queued messages at night too (the test suite may run then). Ignored elsewhere. */
  OUTBOX_ANY_HOUR?: string;
}

/** Hono context variables set by middleware. */
export interface Vars {
  userId: string | null;
  sessionId: string | null;
  /** The signed-in user is a guest (invite link, first name only). */
  isGuest: boolean;
  /** Set by the Owner Command Center admin-session middleware. */
  adminUserId: string | null;
  adminSessionId: string | null;
  /** Set by requireStaff()/requireOwner(): which kind of staff account this admin session is. */
  adminRole: "owner" | "admin" | "developer" | null;
  /** Permissions held by the admin account (the owner holds all of them). */
  adminPerms: string[];
  /** Set by audit(): this request has already written its own line in the audit trail. */
  audited?: boolean;
}
