import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { getCookie, setCookie } from "hono/cookie";
import type { Env, Vars } from "./env";
import { AppError, toResponse } from "./lib/errors";
import { runRetentionTick } from "./lib/retention";
import { trackNow } from "./lib/analytics";
import { redactRoute } from "./lib/redact";
import { getSetting, SETTINGS } from "./lib/system-settings";
import { PREVIEW_COOKIE, PREVIEW_PASS_DAYS, signPass, verifyCode, verifyPass } from "./lib/preview-access";
import { clientIp, rateLimit } from "./lib/ratelimit";
import { withSession, requireAuth } from "./middleware/auth";
import { guestGate } from "./middleware/guest";
import { guestRoutes, publicGuestRoutes } from "./routes/guest";
import { anonymizeStaleGuests } from "./lib/guests";
import { flushOutbox, takePending } from "./lib/outbox";
import { deadlineTick } from "./lib/deadline-run";
import { rememberLanguage } from "./middleware/language";
import notifyOptoutRoutes from "./routes/notify-optout";
import { withAdminSession, requireStaff, ccPermissionGate, traceChanges } from "./middleware/admin";
import { canonicalOrigin, noStoreByDefault, requestLimits, sameOriginWrites, securityHeaders } from "./middleware/web-hardening";
import { resolveAdminSession } from "./lib/admin-session";
import { ADMIN_SESSION_COOKIE, isStaffRole } from "@shared/constants";
import { eq } from "drizzle-orm";
import { users } from "./db/schema";
import { createDb } from "./db/client";
import { runDueSources } from "./events/sync";

import authRoutes from "./routes/auth";
import googleRoutes from "./routes/auth-google";
import { myPasskeyRoutes, publicPasskeyRoutes } from "./routes/passkeys";
import twoStepRoutes from "./routes/two-step";
import { sweepChallenges } from "./lib/challenges";
import { captchaSiteKey } from "./lib/captcha";
import adminAuthRoutes from "./routes/admin-auth";
import meRoutes from "./routes/me";
import groupRoutes from "./routes/groups";
import inviteRoutes from "./routes/invites";
import activityRoutes from "./routes/activities";
import voteRoutes from "./routes/votes";
import groupPeopleRoutes from "./routes/group-people";
import expenseRoutes from "./routes/expenses";
import dayOutRoutes from "./routes/dayout";
import dateRoutes from "./routes/dates";
import planRoutes from "./routes/plans";
import planExtraRoutes from "./routes/plan-extras";
import pointsRoutes from "./routes/points";
import dealRoutes from "./routes/deals";
import messageRoutes from "./routes/messages";
import reportRoutes from "./routes/reports";
import eventRoutes from "./routes/events";
import geoRoutes from "./routes/geo";
import categoryRoutes from "./routes/categories";
import liveEventRoutes from "./routes/live-events";
import supportRoutes from "./routes/support";
import adminRoutes from "./routes/admin";
import adminCcRoutes from "./routes/admin-cc";
import adminImportRoutes from "./routes/admin-import";
import adminEventRoutes from "./routes/admin-events";
import adminSupportRoutes from "./routes/admin-support";
import adminVaultRoutes from "./routes/admin-vault";
import adminQualityRoutes from "./routes/admin-quality";
import adminSwipeRoutes from "./routes/admin-swipe";
import adminTeamRoutes from "./routes/admin-team";
import adminSysinfoRoutes from "./routes/admin-sysinfo";
import adminDeveloperRoutes from "./routes/admin-developer";
import { registerRoutes } from "./lib/route-map";
import adminStorageRoutes from "./routes/admin-storage";
import adminDatabaseRoutes from "./routes/admin-database";
import adminPartnersRoutes from "./routes/admin-partners";
import adminContractsRoutes from "./routes/admin-contracts";
import adminFinanceRoutes from "./routes/admin-finance";
import adminBackupsRoutes from "./routes/admin-backups";
import { runBackupTick } from "./lib/backup";
import adminFilesRoutes from "./routes/admin-files";
import adminOutreachRoutes from "./routes/admin-outreach";
import adminOutreachMailRoutes from "./routes/admin-outreach-mail";
import outreachPublicRoutes from "./routes/outreach-public";
import signupOptoutRoutes from "./routes/signup-optout";
import signupAnswersRoutes from "./routes/signup-answers";
import { milestoneRoutes, milestoneRuleRoutes } from "./routes/admin-milestones";
import adminTeamLogRoutes from "./routes/admin-team-log";
import { runMilestoneTick } from "./lib/milestones";
import { runWelcomeTick } from "./lib/signup-mail";
import { runOutreachTick } from "./lib/outreach-send";
import mediaRoutes from "./routes/media";
import goRoutes from "./routes/go";
import contactRoutes from "./routes/contact";
import waitlistRoutes from "./routes/waitlist";
import venueRoutes from "./routes/venue";
import { runRainWarningTick } from "./lib/rain-warning";
import adminDealsRoutes from "./routes/admin-deals";
import adminGuestRoutes from "./routes/admin-guests";
import adminReviewRoutes from "./routes/admin-reviews";
import reviewRoutes from "./routes/reviews";
import { reviewTick } from "./lib/reviews";
import adminSignupsRoutes from "./routes/admin-signups";
import { DEFAULT_NOTICE, LANDING_JS, LANDING_JS_PATH, parseFlash, renderLanding } from "./lib/landing-page";
import { attributionFrom, isProbablyBot, recordLandingView, refHost, userSignupCount } from "./lib/signups";
import { copyFor, normLang } from "./lib/landing-i18n";

type Ctx = { Bindings: Env; Variables: Vars };

const api = new Hono<Ctx>();

api.use("*", async (c, next) => {
  // The SPA and API are served from the same origin, so CORS is only really
  // exercised by the split dev setup (Vite :5173 → Worker). In production the
  // configured APP_URL is the only allowed origin.
  const allowed =
    c.env.APP_ENV === "development"
      ? [c.env.APP_URL, "http://localhost:5173", "http://127.0.0.1:5173"]
      : [c.env.APP_URL];
  return cors({
    origin: allowed,
    credentials: true,
    allowHeaders: [
      "content-type",
      "authorization",
      "x-vibin-csrf",
      "x-vibin-admin-csrf",
      "x-vibin-client",
      "x-vibin-lang",
    ],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 600,
  })(c, next);
});

// A write that another website caused is refused; then body size + content-type rules for every /api call (see middleware/web-hardening.ts).
api.use("*", sameOriginWrites);
api.use("*", requestLimits);
api.use("*", noStoreByDefault);
api.use("*", withSession);
// what a request queued for e-mail / web push goes out right after it has been answered
api.use("*", async (c, next) => {
  await next();
  if (takePending()) c.executionCtx.waitUntil(flushOutbox(c.env).catch((e) => console.error("outbox failed", e)));
});

// Liveness probe only — no environment details.
api.get("/health", (c) => c.json({ ok: true }));

/* Public status: lets the SPA render a maintenance screen before it hits a
   protected route. Never reveals anything sensitive. */
let maintCache: { at: number; on: boolean; msg: string; code: string | null } | null = null;
async function maintenanceState(env: Env) {
  if (maintCache && Date.now() - maintCache.at < 15_000) return maintCache;
  const [on, msg, code] = await Promise.all([
    getSetting(env, SETTINGS.maintenanceMode),
    getSetting(env, SETTINGS.maintenanceMessage),
    getSetting(env, SETTINGS.previewAccessCode),
  ]);
  maintCache = {
    at: Date.now(),
    on: on === "1",
    msg: msg ?? "",
    code: code || null,
  };
  return maintCache;
}

/** A signed-in owner, admin or developer (admin session, MFA done) always sees the real site. */
async function hasStaffSession(c: Context<Ctx>): Promise<boolean> {
  if (!getCookie(c, ADMIN_SESSION_COOKIE)) return false;
  const session = await resolveAdminSession(c);
  if (!session?.mfaVerifiedAt) return false;
  const user = await createDb(c.env).query.users.findFirst({
    where: eq(users.id, session.userId),
    columns: { role: true, status: true },
  });
  return !!user && user.status === "active" && isStaffRole(user.role);
}

/** True when this browser may see past the coming-soon page: a staff session, or the preview code. */
async function hasPreviewPass(c: Context<Ctx>, m: { code: string | null }): Promise<boolean> {
  if (await hasStaffSession(c)) return true;
  if (!m.code) return false;
  return verifyPass(m.code, getCookie(c, PREVIEW_COOKIE));
}

api.get("/status", async (c) => {
  const m = await maintenanceState(c.env);
  // A browser holding a valid preview pass sees the real app, not the maintenance screen.
  const open = m.on && (await hasPreviewPass(c, m));
  return c.json({ maintenance: m.on && !open, message: m.msg, preview: open });
});

/* Preview access code: lets the owner (or anyone given the code) in while the site is in
   "binnenkort" mode. Accepts the coming-soon page's plain form post (303 back to "/") and
   JSON ({ code }) alike. Failures are generic and rate limited per IP. */
api.post("/access", async (c) => {
  const isForm = !(c.req.header("content-type") ?? "").includes("application/json");
  let code = "";
  let lang = normLang(undefined);
  try {
    if (isForm) {
      const body = await c.req.parseBody();
      code = typeof body.code === "string" ? body.code : "";
      lang = normLang(body.lang);
    } else {
      const body = (await c.req.json()) as { code?: unknown; lang?: unknown };
      code = typeof body.code === "string" ? body.code : "";
      lang = normLang(body.lang);
    }
  } catch {
    code = "";
  }
  const say = copyFor(lang);
  const langQ = lang === "en" ? "" : `lang=${lang}`;
  const back = (flag?: string) => c.redirect(flag ? `/?toegang=${flag}${langQ ? `&${langQ}` : ""}` : langQ ? `/?${langQ}` : "/", 303);
  try {
    await rateLimit(c.env, "preview-access", clientIp(c.req.raw), 8, 600);
  } catch {
    return isForm
      ? back("wacht")
      : c.json({ error: "rate_limited", message: say.codeWaitApi }, 429);
  }
  const m = await maintenanceState(c.env);
  if (!code || code.length > 128 || !(await verifyCode(m.code, code))) {
    return isForm
      ? back("fout")
      : c.json({ error: "invalid_code", message: say.codeWrongApi }, 401);
  }
  setCookie(c, PREVIEW_COOKIE, await signPass(m.code!), {
    httpOnly: true,
    secure: c.env.APP_ENV !== "development",
    sameSite: "Lax",
    path: "/",
    maxAge: PREVIEW_PASS_DAYS * 86400,
  });
  return isForm ? back() : c.json({ ok: true });
});

/* When maintenance mode is on, the whole normal-user API returns 503. The
   Owner Command Center (/admin/*), the liveness probe, this status route and the
   access-code route stay reachable so the owner can still work and turn it back
   off. A browser with a valid preview pass is let through like normal. */
api.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (
    path === "/api/health" ||
    path === "/api/status" ||
    path === "/api/access" ||
    path === "/api/waitlist" ||
    path === "/api/waitlist/answers" ||
    path.startsWith("/api/admin/") ||
    // companies confirm codes with their secret link, also while the site shows "coming soon"
    path.startsWith("/api/zaak/")
  ) {
    return next();
  }
  const m = await maintenanceState(c.env);
  if (m.on && !(await hasPreviewPass(c, m))) {
    return c.json(
      { error: "maintenance", message: m.msg || "VIBIN is briefly down for maintenance." },
      503,
    );
  }
  return next();
});

api.route("/auth", authRoutes);
api.route("/auth/google", googleRoutes);
api.route("/auth/passkey", publicPasskeyRoutes);
api.route("/media", mediaRoutes);
// Public outbound-click redirect — no auth required (§3); withSession above
// already best-effort-populates userId when a session cookie is present.
api.route("/go", goRoutes);
// Public contact form — reachable without an account.
api.route("/contact", contactRoutes);
// Voting without an account: invite preview, joining with a first name, the personal link.
api.route("/public", publicGuestRoutes);
// Sign-ups from the public landing page (the "binnenkort" screen): open to everyone, also while the site is switched off.
api.route("/waitlist", waitlistRoutes);
api.route("/zaak", venueRoutes); // companies: check and confirm deal and reward codes (their own secret link, no account)

/* -------------------------- Owner Command Center ------------------------- *
 * Registered BEFORE the app's `requireAuth` catch-all so `/api/admin/auth/*`
 * can be reached without a normal `vibin_session`.
 *
 * `/api/admin/auth/*`  — pre-authorization: first-run setup, password step,
 *                        MFA step, deployment recovery, session management.
 * `/api/admin/cc/*`     — the command center data API. Requires a live,
 *                        MFA-verified admin session whose account still has
 *                        role='owner', re-checked independently on every
 *                        request. A normal `vibin_session` grants nothing here.
 * The two prefixes never overlap, so the owner gate can't leak onto the
 * pre-auth routes.                                                           */
const adminAuth = new Hono<Ctx>();
adminAuth.use("*", withAdminSession);
adminAuth.route("/", adminAuthRoutes);
api.route("/admin/auth", adminAuth);

const commandCenter = new Hono<Ctx>();
// Owner or developer; developers only reach the areas whose permission they hold (default: owner only).
commandCenter.use("*", withAdminSession, requireStaff(), ccPermissionGate(), traceChanges());
commandCenter.route("/", adminCcRoutes); // dashboards, analytics, browsers, CRM
commandCenter.route("/", adminRoutes); // catalogue + moderation actions
commandCenter.route("/", adminImportRoutes); // CSV template/preview/confirm
commandCenter.route("/", adminEventRoutes); // live events + ingestion sources
commandCenter.route("/", adminSupportRoutes); // help-desk tickets
commandCenter.route("/vault", adminVaultRoutes); // encrypted credential vault
commandCenter.route("/", adminQualityRoutes); // catalogue quality audit
commandCenter.route("/", adminSwipeRoutes); // owner swipe manager: keep / delete / later
commandCenter.route("/outreach", adminOutreachRoutes); // provider outreach: orgs, contacts, settings
commandCenter.route("/outreach", adminOutreachMailRoutes); // drafts, approval, send, campaigns
commandCenter.route("/", adminSysinfoRoutes); // Systeeminformatie: what is connected, database size/tables (owner only)
commandCenter.route("/backups", adminBackupsRoutes); // back-ups: make, check, download, import, restore (owner only: not in the permission table)
commandCenter.route("/finance", adminFinanceRoutes); // financial administration per company: invoices, payments, credit notes (finance.read / finance.write)
commandCenter.route("/contracts", adminContractsRoutes); // contract creator: versions, PDF/Word, status flow (contracts.read / contracts.write, owner approves)
commandCenter.route("/partners", adminPartnersRoutes); // companies & contact persons (partners.read / partners.write)
commandCenter.route("/deals", adminDealsRoutes); // group deals, rewards, company confirm links and point amounts (partners.*)
commandCenter.route("/", adminReviewRoutes); // "How was it?": answers, hide a sentence, CSV (owner only)
commandCenter.route("/", adminGuestRoutes); // guests + where people come from: numbers and CSV export (owner only)
commandCenter.route("/signups", adminSignupsRoutes); // sign-ups from the landing page: people on the list + companies that wrote in (owner only)
commandCenter.route("/database", adminDatabaseRoutes); // Databasebeheer: browse, edit allowed columns, Excel export/import with undo (owner only: unlisted path)
commandCenter.route("/developer", adminDeveloperRoutes); // Developer overview: whole database (read-only), files and routes (owner only: unlisted path)
commandCenter.route("/storage", adminStorageRoutes); // VIBIN File Manager: private documents per area / company (storage.read)
commandCenter.route("/team", adminTeamRoutes); // developers: invite, permissions, remove (team.manage)
commandCenter.route("/team-log", adminTeamLogRoutes); // what is my team doing: the audit trail per person + "put this back" (owner only: not in the permission map)
commandCenter.route("/milestones", milestoneRoutes); // the celebrations: every person who works in the admin (permission kind "staff")
commandCenter.route("/milestone-rules", milestoneRuleRoutes); // the numbers and the rules behind them (owner only: not in the permission map)
commandCenter.route("/files", adminFilesRoutes); // File Manager on the GitHub repository (files.read / files.write)
api.route("/admin/cc", commandCenter);

// Everything below requires a normal user session.
const authed = new Hono<Ctx>();
authed.use("*", requireAuth);
authed.use("*", guestGate); // guests: only what middleware/guest.ts lists
authed.use("*", rememberLanguage);
authed.route("/guest", guestRoutes);
authed.route("/", reviewRoutes); // /groups/:id/reviews, /plans/:id/review, /activities/:id/rating
authed.route("/invites", inviteRoutes);
authed.route("/me", meRoutes);
authed.route("/me/passkeys", myPasskeyRoutes);
authed.route("/me/two-step", twoStepRoutes);
authed.route("/groups", groupRoutes);
authed.route("/groups", voteRoutes);
authed.route("/groups", groupPeopleRoutes); // everyone's own wishes, distances and profiles
authed.route("/groups", expenseRoutes); // splitting costs
authed.route("/", dayOutRoutes); // /plans/:planId/dayout
authed.route("/groups", dateRoutes);
authed.route("/groups", messageRoutes);
authed.route("/", planRoutes); // /groups/:id/matches, /groups/:id/plans, /plans/:id
authed.route("/", planExtraRoutes); // on the plan page: deal, "we went", who books and drives, weather (/plans/:id/...)
authed.route("/points", pointsRoutes);
authed.route("/deals", dealRoutes);
authed.route("/activities", activityRoutes);
authed.route("/reports", reportRoutes);
authed.route("/events", eventRoutes);
authed.route("/live-events", liveEventRoutes);
authed.route("/geo", geoRoutes);
authed.route("/categories", categoryRoutes);
authed.route("/support", supportRoutes);
api.route("/", authed);

api.onError((err, c) => {
  // Record genuine server faults (unhandled exceptions / explicit 5xx) for the
  // Command Center error centre. Never store the request body, headers or any
  // secret — just where it happened and a truncated message.
  const status = err instanceof AppError ? err.status : 500;
  if (status >= 500) {
    const p = trackNow(c.env, "server_error", {
      userId: c.get("userId"),
      props: {
        route: redactRoute(new URL(c.req.url).pathname),
        method: c.req.method,
        status,
        message: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        env: c.env.APP_ENV,
      },
    });
    const ctx = c.executionCtx as
      | { waitUntil?: (p: Promise<unknown>) => void }
      | undefined;
    if (ctx?.waitUntil) ctx.waitUntil(p);
    else void p;
  }
  return toResponse(err, c);
});
api.notFound((c) => c.json({ error: "not_found", message: "Unknown endpoint." }, 404));

/* ------------------------------------------------------------------ */

const app = new Hono<Ctx>();
// One canonical https origin, and the same security headers on every response (pages, API, static files).
app.use("*", canonicalOrigin);
app.use("*", securityHeaders);
app.route("/api", api);
// Public opt-out page for outreach mail (HMAC-signed link, no session).
app.route("/answers", signupAnswersRoutes); // "two quick questions" link of the welcome mail
app.route("/optout/n", notifyOptoutRoutes); // "stop these e-mails" link of a notification mail
app.route("/optout/s", signupOptoutRoutes); // "remove me" link of the sign-up welcome mail (a two-segment path, so it never meets /optout/:token below)
app.route("/optout", outreachPublicRoutes);

/* ---- Deep-link association files for the iOS / Android apps ----------
 * Served from the Worker so the content-type is guaranteed `application/json`
 * (iOS rejects the AASA file otherwise). The Apple Team ID and the Android
 * signing-cert SHA-256 come from the app's store accounts — set them via the
 * env vars below (wrangler secret / vars) once known. */
app.get("/.well-known/apple-app-site-association", (c) => {
  const appId = `${c.env.APPLE_TEAM_ID ?? "TEAMID"}.be.vibin.app`;
  return c.json({
    applinks: {
      apps: [],
      details: [
        { appID: appId, paths: ["/join/*", "/terug", "/reset-password", "/verify-email", "/plans/*"] },
      ],
    },
    webcredentials: { apps: [appId] },
  });
});
app.get("/.well-known/assetlinks.json", (c) => {
  const sha = c.env.ANDROID_CERT_SHA256 ?? "AA:BB:CC:DD:...";
  return c.json([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: "be.vibin.app",
        sha256_cert_fingerprints: [sha],
      },
    },
  ]);
});

// Static SPA — assets binding handles hashing, caching and the SPA fallback
// (not_found_handling: single-page-application in wrangler.jsonc).
/* ---- "Binnenkort" gate -------------------------------------------------
 * While maintenance mode is ON (Command Center → Settings) every page navigation shows the public landing page
 * (src/worker/lib/landing-page.ts) instead of the app: at "/" with status 200, so an advertisement or a shared link lands on a working
 * page; at any other address with status 503 (and "noindex"), because there is nothing else to see there yet. Only the admin area, its
 * static assets, the opt-out links, the .well-known files and the two legal pages stay reachable (the sign-up form points to the privacy
 * statement, so it has to open). The API is already answering 503 to everyone but admins (see the maintenance middleware). */
// "/zaak" is the page a business checks codes on (opened from a secret link); it works while the site is closed.
const COMING_SOON_ALLOW = /^\/(admin(\/|$)|assets\/|\.well-known\/|optout\/|answers\/|icons?\/|favicon|manifest|robots\.txt|apple-touch|(privacy|terms|accessibility|zaak)\/?$)/;

/** Today's landing page, as a response. Counts the visit for its advertisement (visits of robots and link previews excluded). */
async function landingResponse(c: Context<Ctx>, status: 200 | 503): Promise<Response> {
  const url = new URL(c.req.url);
  const m = await maintenanceState(c.env);
  let origin = url.origin;
  let ownHost = url.hostname;
  try {
    const app = new URL(c.env.APP_URL);
    origin = app.origin;
    ownHost = app.hostname;
  } catch {
    /* a missing APP_URL: fall back to the address of this request */
  }
  const q = url.searchParams;
  const attribution = attributionFrom((k) => q.get(k));
  const referrer = refHost(c.req.header("referer"), ownHost);
  const home = status === 200;
  const html = renderLanding({
    captcha: captchaSiteKey(c.env),
    origin,
    lang: normLang(q.get("lang")),
    notice: m.msg && m.msg.trim() !== DEFAULT_NOTICE ? m.msg : "",
    gate: q.get("toegang"),
    flash: parseFlash((k) => q.get(k)),
    attribution,
    referrer,
    count: home ? await userSignupCount(c.env) : null,
    indexable: home,
    year: new Date().getUTCFullYear(),
    jsPath: LANDING_JS_PATH,
  });
  if (home && c.req.method === "GET" && !isProbablyBot(c.req.header("user-agent"))) {
    const job = recordLandingView(c.env, attribution.source || referrer, attribution.campaign);
    try {
      c.executionCtx.waitUntil(job);
    } catch {
      void job;
    }
  }
  return c.html(html, status, {
    "cache-control": "no-store, no-transform",
    "x-content-type-options": "nosniff",
    ...(status === 503 ? { "retry-after": "3600" } : {}),
  });
}

app.all("*", async (c) => {
  const url = new URL(c.req.url);
  // The landing page's small script (a file of its own because the page policy allows no inline script). Any older fingerprint gets today's script.
  if (/^\/landing-[0-9a-f]{8}\.js$/.test(url.pathname) && (c.req.method === "GET" || c.req.method === "HEAD")) {
    return new Response(LANDING_JS, {
      headers: {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": url.pathname === LANDING_JS_PATH ? "public, max-age=31536000, immutable" : "no-cache",
        "x-content-type-options": "nosniff",
      },
    });
  }
  const isPageNav =
    (c.req.method === "GET" || c.req.method === "HEAD") &&
    !COMING_SOON_ALLOW.test(url.pathname) &&
    !/\.[a-z0-9]{2,5}$/i.test(url.pathname);
  if (isPageNav) {
    const m = await maintenanceState(c.env);
    if (m.on && !(await hasPreviewPass(c, m))) return landingResponse(c, url.pathname === "/" ? 200 : 503);
  }
  // The "startbestanden" live in the build only so the owner's import can read them through the asset binding: they are never served to the web.
  let decoded = url.pathname;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    /* an undecodable path is not a path to a starter file either */
  }
  if (/(^|[/\\])starter-files([/\\]|$)/i.test(decoded) || /starter-files/i.test(url.pathname)) return c.json({ error: "not_found", message: "Not found." }, 404);
  // A copy, because a response coming back from another fetch has immutable headers.
  const asset = await c.env.ASSETS.fetch(c.req.raw);
  const res = new Response(asset.body, asset);
  // Cloudflare adds a script of its own (Web Analytics, switched on in its dashboard) to every page it passes on. The page policy allows no foreign scripts,
  // so all that script did was put an error in the browser console on every page. "no-transform" tells Cloudflare to leave a page exactly as it is.
  if ((res.headers.get("content-type") ?? "").toLowerCase().startsWith("text/html")) res.headers.set("cache-control", `${res.headers.get("cache-control") ?? "no-cache"}, no-transform`);
  return res;
});

/* ---- For Admin → Developer: which file serves which route ---- *
 * Only used to show it; a module missing here still shows up, without a file name. */
const moduleRoutes = (access: "public" | "signed-in" | "admin", modules: Record<string, { routes: { method: string; path: string; handler: unknown }[] }>) =>
  Object.entries(modules).map(([name, m]) => ({ file: `src/worker/routes/${name}.ts`, app: m, access }));
registerRoutes(
  app,
  [
    ...moduleRoutes("public", {
      auth: authRoutes, "auth-google": googleRoutes, media: mediaRoutes, go: goRoutes, contact: contactRoutes, waitlist: waitlistRoutes, venue: venueRoutes, "admin-auth": adminAuthRoutes,
      "signup-answers": signupAnswersRoutes, "notify-optout": notifyOptoutRoutes, "signup-optout": signupOptoutRoutes, "outreach-public": outreachPublicRoutes,
    }),
    ...moduleRoutes("signed-in", {
      reviews: reviewRoutes, invites: inviteRoutes, me: meRoutes, groups: groupRoutes, votes: voteRoutes, dates: dateRoutes, messages: messageRoutes, plans: planRoutes,
      "plan-extras": planExtraRoutes, points: pointsRoutes, deals: dealRoutes, activities: activityRoutes, reports: reportRoutes, events: eventRoutes,
      "live-events": liveEventRoutes, "two-step": twoStepRoutes, geo: geoRoutes, categories: categoryRoutes, support: supportRoutes, "group-people": groupPeopleRoutes, expenses: expenseRoutes, dayout: dayOutRoutes,
    }),
    // two routers live in passkeys.ts and in guest.ts: the public one and the signed-in one
    { file: "src/worker/routes/passkeys.ts", app: publicPasskeyRoutes, access: "public" },
    { file: "src/worker/routes/passkeys.ts", app: myPasskeyRoutes, access: "signed-in" },
    { file: "src/worker/routes/guest.ts", app: publicGuestRoutes, access: "public" },
    { file: "src/worker/routes/guest.ts", app: guestRoutes, access: "signed-in" },
    ...moduleRoutes("admin", {
      "admin-cc": adminCcRoutes, admin: adminRoutes, "admin-import": adminImportRoutes, "admin-events": adminEventRoutes, "admin-support": adminSupportRoutes,
      "admin-vault": adminVaultRoutes, "admin-quality": adminQualityRoutes, "admin-swipe": adminSwipeRoutes, "admin-outreach": adminOutreachRoutes,
      "admin-outreach-mail": adminOutreachMailRoutes, "admin-sysinfo": adminSysinfoRoutes, "admin-developer": adminDeveloperRoutes, "admin-backups": adminBackupsRoutes,
      "admin-finance": adminFinanceRoutes, "admin-contracts": adminContractsRoutes, "admin-partners": adminPartnersRoutes, "admin-deals": adminDealsRoutes,
      "admin-reviews": adminReviewRoutes, "admin-guests": adminGuestRoutes, "admin-signups": adminSignupsRoutes, "admin-database": adminDatabaseRoutes,
      "admin-storage": adminStorageRoutes, "admin-team": adminTeamRoutes, "admin-team-log": adminTeamLogRoutes, "admin-files": adminFilesRoutes,
    }),
    { file: "src/worker/routes/admin-milestones.ts", app: milestoneRoutes, access: "admin" },
    { file: "src/worker/routes/admin-milestones.ts", app: milestoneRuleRoutes, access: "admin" },
  ],
  ["/api/health", "/api/status", "/api/access", "/.well-known/apple-app-site-association", "/.well-known/assetlinks.json"],
);

export default {
  fetch: app.fetch,
  /**
   * Cron (every 30 min, see wrangler.jsonc `triggers.crons`): pull any enabled
   * event source that is due and roll event statuses forward. A no-op while no
   * event source is enabled.
   */
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(
      runOutreachTick(env).catch((e) => {
        console.error("outreach tick failed", e);
      }),
    );
    // expired login codes and other half-finished sign-ins
    ctx.waitUntil(
      sweepChallenges(createDb(env)).catch((e) => {
        console.error("sign-in sweep failed", e);
      }),
    );
    // one automatic back-up a day (the 30-minute cron only checks whether one is due)
    ctx.waitUntil(
      runBackupTick(env).catch((e) => {
        console.error("backup tick failed", e);
      }),
    );
    // the welcome mail for everyone who has not had it yet (people who signed up before it existed, a provider that was down)
    ctx.waitUntil(
      runWelcomeTick(env).catch((e) => {
        console.error("welcome mail tick failed", e);
      }),
    );
    // the storage periods the privacy statement promises
    ctx.waitUntil(
      runRetentionTick(env).catch((e) => {
        console.error("retention tick failed", e);
      }),
    );
    // the evening before an outdoor plan with rain in the forecast: one message to the group
    ctx.waitUntil(
      runRainWarningTick(env).catch((e) => {
        console.error("rain warning tick failed", e);
      }),
    );
    // deadline reminders and finals, then everything waiting to be sent (also what the night held back)
    ctx.waitUntil(
      deadlineTick(createDb(env), env)
        .then(() => reviewTick(createDb(env)))
        .then(() => flushOutbox(env))
        .catch((e) => {
          console.error("deadline / outbox tick failed", e);
        }),
    );
    // guests nobody has seen for 30 days lose their name and address (their votes stay)
    ctx.waitUntil(
      anonymizeStaleGuests(createDb(env), env).catch((e) => {
        console.error("guest clean-up failed", e);
      }),
    );
    // milestones reached since the last look (100 sign-ups, 1,000 visits, ...): written down once, celebrated in the admin
    ctx.waitUntil(
      runMilestoneTick(env).catch((e) => {
        console.error("milestone tick failed", e);
      }),
    );
    ctx.waitUntil(
      runDueSources(createDb(env), env).catch((e) => {
        void trackNow(env, "server_error", {
          props: { route: "cron:events", message: String(e).slice(0, 200) },
        });
      }),
    );
  },
} satisfies ExportedHandler<Env>;
