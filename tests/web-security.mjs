/**
 * Whole-site security checks — end-to-end against a throw-away local D1 and `wrangler dev` in STAGING mode
 * (rate limits, one-time authenticator codes and production-style cookies are ON; nothing is sent anywhere).
 *
 *   npm run build && node tests/web-security.mjs        (repo root; no .dev.vars needed)
 *
 * Covers: security headers on every kind of response · JSON-only / size-capped requests · sign-in throttling that
 * a stranger can't use to lock the real owner out · password-guessing throttle on the account endpoints · invite
 * code guessing · suspended accounts lose every session at once · authenticator codes work once and a recovery
 * code can't be spent twice in parallel · staff can see and end only their own admin sessions · refused admin
 * requests are audited · the invitation link keeps its secret out of the URL path.
 *
 * Each simulated visitor has its own address (the `cf-connecting-ip` header, which Cloudflare sets in production),
 * so the per-IP limits of one test never bleed into another.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = Number(process.env.WS_PORT ?? 8806);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-websec-"));
const IS_WIN = process.platform === "win32";
const PW = "correct-horse-battery-1";

let pass = 0;
let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", name);
  } else {
    fail++;
    console.error("  ✗", name, extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 500)}` : "");
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wrangler(args) {
  return execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });
}
const rows = (command) => {
  const out = wrangler(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--json", "--command", command]);
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
};

/* ------------------------------- http client ------------------------------ */
let nextIp = 10;
class Client {
  constructor(ip) {
    this.jar = new Map();
    this.ip = ip ?? `198.51.100.${nextIp++}`;
  }
  /** `raw` replaces the JSON body (to send odd content types / sizes); any other extra entry is a request header. */
  async call(method, p, body, { raw, ...extraHeaders } = {}) {
    const headers = { connection: "close", "cf-connecting-ip": this.ip, ...extraHeaders };
    const hasBody = body !== undefined || raw !== undefined;
    if (hasBody && !("content-type" in headers)) headers["content-type"] = "application/json";
    if (headers["content-type"] === "") delete headers["content-type"]; // "" = send no content type at all
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") {
      const admin = p.startsWith("/api/admin/");
      const csrf = this.jar.get(admin ? "vibin_admin_csrf" : "vibin_csrf");
      if (csrf) headers[admin ? "x-vibin-admin-csrf" : "x-vibin-csrf"] = csrf;
    }
    const res = await fetch(BASE + p, {
      method,
      headers,
      body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const seg = line.split(";")[0];
      const i = seg.indexOf("=");
      this.jar.set(seg.slice(0, i), seg.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, data, text, headers: res.headers };
  }
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The 6-digit code for the current 30-second step, or for `stepOffset` steps later. */
function totp(secret, stepOffset = 0) {
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30) + stepOffset));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, "0");
}

let server;
function stop() {
  if (!server) return;
  try {
    if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
  } catch {
    /* gone */
  }
}

const signup = async (c, name) => {
  const r = await c.call("POST", "/api/auth/signup", { email: `${name}@test.local`, password: PW, displayName: name });
  if (r.status !== 201) throw new Error(`signup ${name} failed: ${r.status} ${r.text}`);
  return r.data.user;
};

async function main() {
  console.log("• migrating throw-away local D1 …");
  wrangler(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
  console.log("• starting wrangler dev (staging mode) on", BASE);
  const vars = [`APP_ENV:staging`, `APP_URL:${BASE}`, "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="].flatMap((v) => ["--var", v]);
  const logFd = process.env.WS_LOG ? fs.openSync(process.env.WS_LOG, "a") : null;
  server = spawn(IS_WIN ? "npx.cmd" : "npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", STATE, ...vars], {
    stdio: logFd === null ? "ignore" : ["ignore", logFd, logFd],
    shell: IS_WIN,
    detached: !IS_WIN,
  });
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - t0 > 120_000) throw new Error("wrangler dev did not start");
    await sleep(700);
  }

  /* ---------------------------- [A] security headers ---------------------------- */
  console.log("\n[A] security headers on every kind of response");
  const anon = new Client();
  let r_;
  const wants = (name, res) => {
    const h = res.headers;
    const csp = h.get("content-security-policy") ?? "";
    ok(`${name}: only our own scripts may run (CSP), no inline/eval`, /script-src 'self' https:\/\/challenges\.cloudflare\.com(;|$)/.test(csp) && !/script-src[^;]*unsafe/.test(csp), csp);
    ok(`${name}: nobody may frame it, no plugins, form posts stay on-site`, csp.includes("frame-ancestors 'none'") && h.get("x-frame-options") === "DENY" && csp.includes("object-src 'none'") && csp.includes("form-action 'self'"));
    ok(`${name}: nosniff, referrer and permissions policy, opener isolation`, h.get("x-content-type-options") === "nosniff" && ["strict-origin-when-cross-origin", "no-referrer"].includes(h.get("referrer-policy")) && (h.get("permissions-policy") ?? "").includes("camera=()") && h.get("cross-origin-opener-policy") === "same-origin");
  };
  for (const [name, p] of [["API", "/api/health"], ["unknown API route (404)", "/api/nope"], ["home page (static HTML)", "/"], ["admin page", "/admin"], ["static file", "/robots.txt"], ["opt-out page", "/optout/not-a-real-token"]]) {
    wants(name, await anon.call("GET", p));
  }
  r_ = await anon.call("GET", "/api/status");
  ok("API answers are never cached (no-store)", (r_.headers.get("cache-control") ?? "").includes("no-store"), r_.headers.get("cache-control"));
  const home = await anon.call("GET", "/");
  ok("a page tells Cloudflare to leave it alone (no injected scripts; the page policy would only block them)", /no-transform/.test(home.headers.get("cache-control") ?? ""), home.headers.get("cache-control"));
  const scripts = [...home.text.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
  ok("the app's HTML has no inline script (so the strict CSP can't break it)", scripts.length > 0 && scripts.every((a) => /\bsrc=/.test(a)) && !/\son[a-z]+\s*=/.test(home.text), scripts);

  /* ------------------------ [B] JSON-only, size-capped requests ----------------------- */
  console.log("\n[B] request rules");
  const body = JSON.stringify({ email: "nobody@test.local", password: "wrong-password-1" });
  let r = await anon.call("POST", "/api/auth/login", undefined, { raw: body, "content-type": "text/plain" });
  ok("a text/plain body (what a cross-site <form> can send) is refused (415)", r.status === 415, r);
  r = await anon.call("POST", "/api/auth/login", undefined, { raw: "email=a%40b.c&password=x", "content-type": "application/x-www-form-urlencoded" });
  ok("a form-encoded login is refused (415)", r.status === 415, r);
  r = await anon.call("POST", "/api/auth/login", undefined, { raw: body, "content-type": "" });
  ok("a body that is not labelled JSON is refused (415)", r.status === 415, r.status);
  r = await anon.call("POST", "/api/auth/login", undefined, { raw: body, "content-type": "application/json; charset=utf-8" });
  ok("normal JSON still reaches the handler (401 wrong password)", r.status === 401, r);
  r = await anon.call("POST", "/api/auth/login", undefined, { raw: JSON.stringify({ email: "x@y.z", password: "a".repeat(100_000) }) });
  ok("a 100 KB request body is refused (413)", r.status === 413, r.status);
  r = await anon.call("POST", "/api/access", undefined, { raw: "code=nope", "content-type": "application/x-www-form-urlencoded" });
  ok("the coming-soon page's plain form post still works (303 back)", r.status === 303, r.status);
  r = await anon.call("POST", "/api/auth/logout", {});
  ok("a body-less / small POST still works", r.status === 200, r.status);
  r = await anon.call("GET", "/api/media/streetview/some-activity");
  ok("the Street View proxy is off (404) when no key is configured", r.status === 404, r.status);

  /* ------------------ [C] sign-in throttle that can't lock the owner out ------------------ */
  console.log("\n[C] sign-in throttling");
  const dIp = new Client();
  const dUser = await signup(dIp, "dora");
  const attacker = new Client("203.0.113.50");
  const wrong = (c, email = "dora@test.local") => c.call("POST", "/api/auth/login", { email, password: "not-the-password-1" });
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await wrong(attacker)).status);
  ok("six wrong guesses at one account from one address get 401, the 7th is stopped (429)", codes.slice(0, 6).every((s) => s === 401) && codes[6] === 429, codes);
  r = await attacker.call("POST", "/api/auth/login", { email: "dora@test.local", password: PW });
  ok("…even with the right password (that address is locked out of that account for a while)", r.status === 429, r.status);
  r = await wrong(attacker, "someone-else@test.local");
  ok("a different account from the same address is still just a 401, not a lock-out", r.status === 401, r.status);
  const doraElsewhere = new Client("203.0.113.77");
  r = await doraElsewhere.call("POST", "/api/auth/login", { email: "dora@test.local", password: PW });
  ok("the real owner of the account signs in fine from another address — the attacker can't lock them out", r.status === 200 && r.data.user?.id === dUser.id, r.status);
  void dIp;

  /* ----------------------- [D] password guessing through a stolen session ---------------------- */
  console.log("\n[D] password-checking endpoints are throttled");
  const bob = new Client();
  const bobUser = await signup(bob, "bob");
  const pw = [];
  for (let i = 0; i < 7; i++) pw.push((await bob.call("PATCH", "/api/me/password", { currentPassword: `wrong-guess-${i}-xx`, newPassword: "a-new-password-123" })).status);
  ok("six wrong 'current password' guesses get 400, the 7th is stopped (429)", pw.slice(0, 6).every((s) => s === 400) && pw[6] === 429, pw);
  r = await bob.call("POST", "/api/me/delete", { password: PW });
  ok("deleting the account shares that limit — the right password is refused too while it holds (429)", r.status === 429, r.status);
  r = await bob.call("PATCH", "/api/me/email", { newEmail: "bob2@test.local", currentPassword: PW });
  ok("…and so does changing the email address (429)", r.status === 429, r.status);
  r = await bob.call("GET", "/api/me");
  ok("the account itself is untouched", r.status === 200 && r.data.user.id === bobUser.id, r.status);

  /* ------------------------------ [E] invite code guessing ------------------------------- */
  console.log("\n[E] invite codes");
  const creator = new Client();
  await signup(creator, "carla");
  r = await creator.call("POST", "/api/groups", { name: "Secret Crew" });
  const group = r.data.group;
  ok("new groups get 8-character invite codes", typeof group?.inviteCode === "string" && group.inviteCode.length === 8, group?.inviteCode);
  const joiner = new Client();
  await signup(joiner, "joris");
  r = await joiner.call("GET", `/api/invites/${group.inviteCode}`);
  ok("a real code still previews", r.status === 200 && r.data.invite.groupName === "Secret Crew", r.status);
  r = await joiner.call("POST", `/api/invites/${group.inviteCode}/join`, {});
  ok("…and joins", r.status === 200 && r.data.group?.id === group.id, r.status);
  const guesses = [];
  for (let i = 0; i < 30 && guesses[guesses.length - 1] !== 429; i++) {
    guesses.push((await joiner.call("GET", `/api/invites/${"ABCDEFGH".split("").sort(() => 0.5 - Math.random()).join("")}`)).status);
  }
  ok("wrong codes get 404 for a while, then the account is stopped (429) well before it could scan anything", guesses.at(-1) === 429 && guesses.length <= 21 && guesses.slice(0, -1).every((s) => s === 404), guesses);
  r = await joiner.call("GET", `/api/invites/${group.inviteCode}`);
  ok("while stopped, even the correct code is refused (429)", r.status === 429, r.status);

  /* --------------- owner account for the admin checks below --------------- */
  console.log("\n[F] owner + suspended accounts");
  const owner = new Client();
  r = await owner.call("POST", "/api/admin/auth/setup/begin", { email: "owner@test.local", password: PW });
  const secret = r.data.secret;
  const enrolCode = totp(secret);
  r = await owner.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: enrolCode });
  const recovery = r.data.recoveryCodes ?? [];
  ok("owner setup + authenticator", r.status === 200 && recovery.length >= 2, r.status);

  const victim = new Client();
  const victimUser = await signup(victim, "vera");
  const victim2 = new Client();
  r = await victim2.call("POST", "/api/auth/login", { email: "vera@test.local", password: PW });
  ok("the account is signed in on two devices", (await victim.call("GET", "/api/me")).status === 200 && (await victim2.call("GET", "/api/me")).status === 200 && r.status === 200);
  r = await owner.call("POST", `/api/admin/cc/users/${victimUser.id}/status`, { status: "suspended", reason: "test" });
  ok("owner suspends the account", r.status === 200, r);
  ok("BOTH existing sessions stop working at once (401)", (await victim.call("GET", "/api/me")).status === 401 && (await victim2.call("GET", "/api/me")).status === 401);
  r = await new Client().call("POST", "/api/auth/login", { email: "vera@test.local", password: PW });
  ok("signing in again is refused while suspended (401)", r.status === 401, r.status);
  r = await owner.call("POST", `/api/admin/cc/users/${victimUser.id}/status`, { status: "active" });
  r = await new Client().call("POST", "/api/auth/login", { email: "vera@test.local", password: PW });
  ok("after reactivation signing in works again", r.status === 200, r.status);

  /* --------------------- [G] authenticator codes work only once --------------------- */
  console.log("\n[G] one-time authenticator codes");
  const o2 = new Client();
  r = await o2.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  ok("password step → code step", r.status === 200 && r.data.next === "totp", r.data);
  r = await o2.call("POST", "/api/admin/auth/mfa", { code: enrolCode });
  ok("the code that was already used (at enrolment) is refused (401)", r.status === 401 && /already used/i.test(r.data?.message ?? ""), r);
  const nextCode = totp(secret, 1);
  r = await o2.call("POST", "/api/admin/auth/mfa", { code: nextCode });
  ok("the next code is accepted", r.status === 200, r);
  const o3 = new Client();
  await o3.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  r = await o3.call("POST", "/api/admin/auth/mfa", { code: nextCode });
  ok("…but only once: replaying it from another session is refused (401)", r.status === 401 && /already used/i.test(r.data?.message ?? ""), r);
  const audited = rows("SELECT count(*) AS n FROM audit_log WHERE action = 'admin.mfa_replay'")[0].n;
  ok("replays are audited", Number(audited) >= 2, audited);

  /* ------------------ [H] a recovery code can't be spent twice at once ------------------ */
  console.log("\n[H] recovery codes");
  const r1 = new Client();
  const r2 = new Client();
  await r1.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  await r2.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  const results = await Promise.all([r1, r2].map((c) => c.call("POST", "/api/admin/auth/mfa", { code: recovery[0] })));
  const statuses = results.map((x) => x.status).sort();
  ok("the same recovery code used in two requests at the same moment: exactly one wins", statuses[0] === 200 && statuses[1] === 401, statuses);
  const r3 = new Client();
  await r3.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  r = await r3.call("POST", "/api/admin/auth/mfa", { code: recovery[0] });
  ok("and it stays spent afterwards (401)", r.status === 401, r.status);

  /* -------------------- [I] staff: own sessions, audited refusals, invite link -------------------- */
  console.log("\n[I] staff accounts");
  r = await owner.call("POST", "/api/admin/cc/team/invite", { email: "stef@test.local", permissions: ["catalogue"] });
  const link = r.data?.link ?? "";
  ok("the invitation link keeps its secret after the # (never sent to a server)", /\/admin\/invite#[\w-]{64}$/.test(link), link);
  const token = link.split("#").pop();
  const staff = new Client();
  r = await staff.call("POST", "/api/admin/auth/invite/peek", { token });
  ok("the page reads the invitation through a POST body", r.status === 200 && r.data.email === "stef@test.local", r);
  r = await staff.call("GET", `/api/admin/auth/invite/${token}`);
  ok("…the old token-in-the-path form no longer answers (nothing about the invitation is returned)", [401, 404, 405].includes(r.status) && !r.data?.email, r);
  r = await staff.call("POST", "/api/admin/auth/invite/accept", { token, password: PW, displayName: "Stef" });
  r = await staff.call("POST", "/api/admin/auth/mfa/enroll");
  const staffSecret = r.data.secret;
  r = await staff.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(staffSecret) });
  ok("staff member is set up", r.status === 200, r.status);

  r = await staff.call("GET", "/api/admin/auth/sessions");
  ok("staff can list their own admin sessions (only theirs)", r.status === 200 && r.data.sessions.length >= 1 && r.data.sessions.some((s) => s.current), r);
  r = await owner.call("GET", "/api/admin/auth/sessions");
  const ownerSessionId = r.data.sessions.find((s) => s.current)?.id;
  r = await staff.call("POST", "/api/admin/auth/sessions/revoke", { id: ownerSessionId });
  ok("…but can't end anybody else's (404)", r.status === 404, r);
  ok("the owner's session is untouched", (await owner.call("GET", "/api/admin/auth/session")).data?.stage === "ready");

  r = await staff.call("GET", "/api/admin/cc/users");
  ok("staff asking for an owner-only area is refused (403)", r.status === 403, r.status);
  await staff.call("GET", "/api/admin/cc/vault/credentials");
  const denied = rows("SELECT meta FROM audit_log WHERE action = 'rbac.denied' ORDER BY created_at DESC LIMIT 5");
  ok("the refusal is in the audit log, with the path", denied.length >= 1 && denied.some((d) => /users/.test(d.meta)), denied);

  /* --------------- [J] a password change ends the other devices (session index) --------------- */
  console.log("\n[J] sessions after a password change");
  const dev1 = new Client();
  await signup(dev1, "anna");
  const dev2 = new Client();
  r = await dev2.call("POST", "/api/auth/login", { email: "anna@test.local", password: PW });
  ok("two devices are signed in", (await dev1.call("GET", "/api/me")).status === 200 && (await dev2.call("GET", "/api/me")).status === 200);
  r = await dev1.call("PATCH", "/api/me/password", { currentPassword: PW, newPassword: "a-brand-new-password-9" });
  ok("device 1 changes the password", r.status === 200, r);
  ok("device 2 is signed out at once, device 1 stays", (await dev2.call("GET", "/api/me")).status === 401 && (await dev1.call("GET", "/api/me")).status === 200);

  /* ------------- [J2] two-step verification of an ordinary account: codes work once ------------- */
  console.log("\n[J2] two-step verification codes");
  const two = new Client();
  await signup(two, "tess");
  wrangler(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--command", "UPDATE users SET email_verified_at = unixepoch() WHERE email_normalized = 'tess@test.local'"]);
  r = await two.call("POST", "/api/me/two-step/setup", { password: PW });
  const userSecret = r.data?.secret;
  const firstCode = totp(userSecret);
  r = await two.call("POST", "/api/me/two-step/enable", { code: firstCode });
  ok("two-step verification switched on", r.status === 200 && r.data.codes.length === 10, r.data);
  const device = new Client();
  r = await device.call("POST", "/api/auth/login", { email: "tess@test.local", password: PW });
  const ticket = r.data?.ticket;
  r = await device.call("POST", "/api/auth/two-step", { ticket, code: firstCode });
  ok("the code used to switch it on does not sign anyone in (400)", r.status === 400, r);
  const userNext = totp(userSecret, 1);
  r = await device.call("POST", "/api/auth/two-step", { ticket, code: userNext });
  ok("the next code does", r.status === 200 && !!r.data.user, r.data);
  const thief = new Client();
  r = await thief.call("POST", "/api/auth/login", { email: "tess@test.local", password: PW });
  r = await thief.call("POST", "/api/auth/two-step", { ticket: r.data?.ticket, code: userNext });
  ok("…but only once: a copied code is refused (400)", r.status === 400, r);
  const guesses2 = [];
  for (let i = 0; i < 12 && guesses2.at(-1) !== 429; i++) {
    const g = new Client();
    const t = await g.call("POST", "/api/auth/login", { email: "tess@test.local", password: PW });
    guesses2.push(t.status === 200 ? (await g.call("POST", "/api/auth/two-step", { ticket: t.data.ticket, code: "aaaa-bbbb-cccc" })).status : t.status);
  }
  ok("guessing at one account's second step is stopped (429), also with new tickets and addresses", guesses2.at(-1) === 429, guesses2);

  /* ------------------------------ [K] click redirect flood ------------------------------ */
  console.log("\n[K] outbound-click endpoint");
  const flood = new Client();
  let tooMany = 0;
  for (let i = 0; i < 130; i++) if ((await flood.call("GET", "/api/go/activity/none")).status === 429) tooMany++;
  ok("one address can't hammer the click-tracking endpoint (429 after ~120/min)", tooMany > 0, tooMany);
  r = await new Client().call("GET", "/api/go/activity/none");
  ok("another address is not affected", r.status === 404, r.status);

  /* ----------------- [L] maintenance page carries the same headers ----------------- */
  console.log("\n[L] coming-soon page");
  r = await owner.call("PUT", "/api/admin/cc/settings", { key: "maintenance_mode", value: "1" });
  // The Worker remembers the maintenance switch for up to 15 s; wait for it to notice.
  let gate = await new Client().call("GET", "/some-page");
  for (let i = 0; i < 25 && gate.status !== 503; i++) {
    await sleep(1000);
    gate = await new Client().call("GET", "/some-page");
  }
  ok("the coming-soon page is up for visitors (503)", gate.status === 503, gate.status);
  wants("coming-soon page", gate);
  await owner.call("PUT", "/api/admin/cc/settings", { key: "maintenance_mode", value: "0" });
}

main()
  .catch((e) => {
    fail++;
    console.error("\nTEST CRASHED:", e);
  })
  .finally(() => {
    stop();
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  });
