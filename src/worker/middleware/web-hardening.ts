/**
 * Site-wide HTTP hardening, applied in src/worker/index.ts before any route:
 *
 *  - canonicalOrigin   production only: plain http:// and any other hostname (www., a leftover
 *                      *.workers.dev address) are redirected to the one canonical https origin
 *                      (APP_URL), so cookies, CORS, the WAF rules and the HSTS pin all see one site.
 *  - securityHeaders   CSP, HSTS, framing, referrer, permissions and cross-origin headers on EVERY
 *                      response the Worker sends (pages, API, maintenance and opt-out pages, static files).
 *  - requestLimits     `/api` bodies are size-capped and must be JSON (or the one form / upload the
 *                      route really takes: the access form, the avatar, the File Manager upload). A cross-site <form> can only send form-encoded, multipart or
 *                      text/plain bodies, so refusing those closes "login CSRF" and the like; the size cap
 *                      keeps one request from exhausting the Worker's memory.
 */
import type { MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { bodyLimit } from "hono/body-limit";
import type { Env, Vars } from "../env";

type Ctx = { Bindings: Env; Variables: Vars };

/* ------------------------------ body limits ------------------------------ */

const KB = 1024;
const MB = 1024 * KB;

/** Largest request body accepted, in bytes. Public/user API calls are small by nature; the admin
 *  panel sends some bigger JSON (File Manager saves, owner decisions); catalogue / outreach CSV imports
 *  travel inside one JSON string. */
/**
 * The admin writes whose body IS a file instead of JSON: the File Manager upload, the Excel import of Databasebeheer and the import of a back-up file. Each has its own
 * size ceiling (the route enforces the exact limit; this is the hard stop for the platform). Nothing else under /api/admin takes a non-JSON body.
 */
export const STORAGE_UPLOAD_PATH = "/api/admin/cc/storage/upload";
export const DATABASE_IMPORT_PATH = "/api/admin/cc/database/import";
export const BACKUP_IMPORT_PATH = "/api/admin/cc/backups/import";
const BINARY_UPLOADS: Record<string, number> = {
  [STORAGE_UPLOAD_PATH]: 10 * MB + 64 * KB, // the 10 MB file limit, plus a little slack
  [DATABASE_IMPORT_PATH]: 5 * MB + 64 * KB, // an Excel file may be 5 MB
  [BACKUP_IMPORT_PATH]: 60 * MB + 64 * KB, // a back-up file (the route itself refuses anything the site could not have made)
};
export const isBinaryUpload = (path: string): boolean => Object.prototype.hasOwnProperty.call(BINARY_UPLOADS, path);

export function maxBodyBytes(path: string): number {
  if (isBinaryUpload(path)) return BINARY_UPLOADS[path]!;
  if (/^\/api\/admin\/cc\/(import\/|activities\/import)/.test(path)) return 40 * MB; // catalogue CSV (route itself caps at 30M chars)
  if (/^\/api\/admin\/cc\/outreach\/.*import/.test(path)) return 3 * MB;
  if (path === "/api/me/avatar") return 6 * MB; // multipart image, route caps the file at 5 MB
  if (path.startsWith("/api/admin/")) return 2 * MB;
  return 64 * KB;
}

/** Content types a state-changing request may use, by route. JSON everywhere; the two exceptions are the
 *  coming-soon page's plain form posts (access code, sign-up) and the avatar upload. */
export function allowedContentTypes(path: string): RegExp {
  if (isBinaryUpload(path)) return /^application\/octet-stream\s*(;|$)/i;
  if (path === "/api/access" || path === "/api/waitlist" || path === "/api/waitlist/answers") return /^(application\/json|application\/x-www-form-urlencoded)\s*(;|$)/i;
  if (path === "/api/me/avatar") return /^multipart\/form-data\s*(;|$)/i;
  return /^application\/json\s*(;|$)/i;
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const requestLimits: MiddlewareHandler<Ctx> = async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (!BODY_METHODS.has(method)) return next();
  const path = new URL(c.req.url).pathname;

  // A declared length decides ("0" = nothing to check: the runtime may still hand us an empty stream). Without a
  // length (chunked / streamed bodies) a body is whatever the platform gives us as a stream.
  const declared = c.req.header("content-length");
  const hasBody =
    declared !== undefined
      ? declared !== "0"
      : c.req.raw.body !== null || c.req.header("transfer-encoding") !== undefined;
  if (hasBody && !allowedContentTypes(path).test(c.req.header("content-type") ?? "")) {
    return c.json(
      { error: "unsupported_media_type", message: "Expected a JSON body (content-type: application/json)." },
      415,
    );
  }
  return bodyLimit({
    maxSize: maxBodyBytes(path),
    onError: (ctx) => ctx.json({ error: "payload_too_large", message: "That request is too large." }, 413),
  })(c, next);
};

/* ------------------------------ same-origin writes ------------------------------ */

const WRITE_FREE = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedOrigins(env: Env): { exact: Set<string>; anyLocal: boolean } {
  const exact = new Set<string>();
  try {
    exact.add(new URL(env.APP_URL).origin);
  } catch {
    /* a misconfigured APP_URL must never take the site down */
  }
  return { exact, anyLocal: env.APP_ENV === "development" };
}

/**
 * A browser says where a request comes from: `Sec-Fetch-Site` (same-origin / same-site / cross-site / none) and, on every write, `Origin`.
 * A write that a page on ANOTHER website (or another subdomain of ours) caused is refused here, even if its cookies and token were somehow right —
 * a second wall behind the CSRF token. Apps and scripts that are not browsers send neither header (a web page cannot make them send a write),
 * so they are not affected. `Origin: null` (sandboxed pages, cross-origin redirects) is refused as well.
 */
export const sameOriginWrites: MiddlewareHandler<Ctx> = async (c, next) => {
  if (WRITE_FREE.has(c.req.method.toUpperCase())) return next();
  const refuse = () => c.json({ error: "forbidden", message: "This request came from another website, so it was refused." }, 403);
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") return refuse();
  const origin = c.req.header("origin");
  if (origin !== undefined) {
    let normalised: URL;
    try {
      normalised = new URL(origin);
    } catch {
      return refuse(); // includes the literal "null"
    }
    const allowed = allowedOrigins(c.env);
    const local = allowed.anyLocal && (normalised.hostname === "localhost" || normalised.hostname === "127.0.0.1") && (normalised.protocol === "http:" || normalised.protocol === "https:");
    if (!allowed.exact.has(normalised.origin) && !local) return refuse();
  }
  return next();
};

/**
 * API answers carry personal data and are never meant to be stored by a browser, a back/forward cache or a proxy:
 * unless a route chose its own caching (the offline geocoder, the Street View picture), they are `no-store`.
 */
export const noStoreByDefault: MiddlewareHandler<Ctx> = async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "no-store");
};

/* ----------------------------- canonical origin ---------------------------- */

function visitorScheme(header: string | undefined): string | null {
  if (!header) return null;
  try {
    const v = JSON.parse(header) as { scheme?: unknown };
    return typeof v.scheme === "string" ? v.scheme : null;
  } catch {
    return null;
  }
}

export const canonicalOrigin: MiddlewareHandler<Ctx> = async (c, next) => {
  if (c.env.APP_ENV !== "production") return next();
  let canonical: URL;
  try {
    canonical = new URL(c.env.APP_URL);
  } catch {
    return next(); // a misconfigured APP_URL must never take the site down
  }
  const url = new URL(c.req.url);
  const insecure = url.protocol === "http:" || visitorScheme(c.req.header("cf-visitor")) === "http";
  if (!insecure && url.host === canonical.host) return next();
  const target = new URL(url.pathname + url.search, canonical.origin).toString();
  // 308 keeps the method of a POST; a plain 301 would turn it into a GET.
  return c.redirect(target, c.req.method === "GET" || c.req.method === "HEAD" ? 301 : 308);
};

/* ------------------------------ security headers --------------------------- */

/** Cloudflare's robot check (Turnstile) is the one outside script and frame we allow (lib/captcha.ts). */
const ROBOT_CHECK = "https://challenges.cloudflare.com";

/**
 * The page policy. Scripts only from our own origin and the robot check (no inline script, no eval) — that is what stops an
 * injected `<script>` or inline handler from running even if some text were ever rendered unescaped.
 * Styles allow inline (React `style` attributes, the first-paint shell); the typeface is bundled, so no outside style
 * or font source is needed. Images may come
 * from any https site (activity photos); everything else is same-origin only; nobody may frame us.
 */
export const CONTENT_SECURITY_POLICY = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", ROBOT_CHECK],
  frameSrc: ["'self'", ROBOT_CHECK],
  styleSrc: ["'self'", "'unsafe-inline'"],
  fontSrc: ["'self'", "data:"],
  imgSrc: ["'self'", "data:", "blob:", "https:"],
  connectSrc: ["'self'"],
  manifestSrc: ["'self'"],
  workerSrc: ["'self'"],
  mediaSrc: ["'self'"],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  objectSrc: ["'none'"],
} as const;

export const securityHeaders: MiddlewareHandler<Ctx> = async (c, next) => {
  const production = c.env.APP_ENV === "production";
  const csp: Record<string, (string | ((...a: never[]) => string))[]> = { ...CONTENT_SECURITY_POLICY } as never;
  if (production) csp.upgradeInsecureRequests = [];
  return secureHeaders({
    contentSecurityPolicy: csp as never,
    strictTransportSecurity: production ? "max-age=31536000; includeSubDomains" : false,
    xFrameOptions: "DENY",
    referrerPolicy: "strict-origin-when-cross-origin",
    crossOriginOpenerPolicy: "same-origin",
    // Static files (og.png, icons) are fetched by other sites' crawlers and link previews: no CORP header there.
    crossOriginResourcePolicy: false,
    crossOriginEmbedderPolicy: false,
    xPermittedCrossDomainPolicies: "none",
    // Keep a header a route chose for itself (the opt-out page sends the stricter `no-referrer`); everything the
    // route didn't set is filled in. Static files already carry the same set from public/_headers.
    permissionsPolicy: {
      camera: [],
      microphone: [],
      payment: [],
      usb: [],
      accelerometer: [],
      gyroscope: [],
      magnetometer: [],
      geolocation: ["self"],
    },
    overwrite: false,
  })(c, next);
};
