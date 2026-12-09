/**
 * Developer accounts (RBAC) + admin File Manager — end-to-end on a throw-away local D1, `wrangler dev`
 * and a mock GitHub API.
 *
 *   node tests/developer-access.mjs          (repo root; no .dev.vars needed, vars are passed on the command line)
 *
 * Covers: invite link -> account + authenticator -> developer session · what a developer can and can't
 * reach (default deny, owner-only areas, per-permission areas) · the owner can never be changed or
 * downgraded and nobody edits their own access · a delegated manager can only hand out what they hold ·
 * removing access kills the session at once · File Manager: listing/reading/saving through GitHub,
 * protected & sensitive files, traversal attempts, stale-version conflicts, owner-only files, edits only
 * ever land on the review branch (never main) · maintenance (coming-soon) bypass for signed-in staff ·
 * [J] security hardening: the password alone can't replace an authenticator (MFA bypass), JSON-only admin
 * bodies, %-encoded paths can't dodge the permission gate, owner-only quality area + revenue fields,
 * invitations follow their issuer's authority, peers with more access can't be removed, File Manager
 * server-side checks, password change ends admin sessions.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createMockGitHub } from "./helpers/mock-github.mjs";

const PORT = Number(process.env.PORT ?? 8799);
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 9931);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-devaccess-"));
const IS_WIN = process.platform === "win32";

let pass = 0;
let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", name);
  } else {
    fail++;
    console.error("  ✗", name, extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 600)}` : "");
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wrangler(args) {
  return execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });
}
const sql = (command) => wrangler(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--json", "--command", command]);
const rows = (command) => {
  const out = sql(command);
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
};

const { mock, repo, branches, calls, commits, refCreations, setFile, setDefaultBranch } = createMockGitHub();

/* ----------------------------- http / sessions ---------------------------- */
class Client {
  constructor() {
    this.jar = new Map();
  }
  async call(method, p, body, extra = {}) {
    const headers = { connection: "close", "content-type": "application/json", ...extra };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET" && this.jar.get("vibin_admin_csrf")) headers["x-vibin-admin-csrf"] = this.jar.get("vibin_admin_csrf");
    const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
    return { status: res.status, data, text };
  }
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function totp(secret) {
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, "0");
}

let server;
function stop() {
  try {
    mock.close();
  } catch {
    /* closed */
  }
  if (!server) return;
  try {
    if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
  } catch {
    /* gone */
  }
}

const CC = "/api/admin/cc";
const PW = "correct-horse-battery-1";

/** Accept an invitation as a brand-new person and finish authenticator enrolment. */
async function joinViaInvite(owner, email, permissions, displayName) {
  const inv = await owner.call("POST", `${CC}/team/invite`, permissions ? { email, permissions } : { email });
  const token = inv.data?.link?.split("#").pop();
  const dev = new Client();
  const acc = await dev.call("POST", "/api/admin/auth/invite/accept", { token, password: PW, displayName });
  const enr = await dev.call("POST", "/api/admin/auth/mfa/enroll");
  const conf = await dev.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(enr.data.secret) });
  return { dev, inv, token, acc, enr, conf, secret: enr.data.secret };
}

async function main() {
  console.log("• migrating throw-away local D1 …");
  wrangler(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
  await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

  console.log("• starting wrangler dev on", BASE);
  const vars = [
    "APP_ENV:development",
    `APP_URL:${BASE}`,
    "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA=",
    "GITHUB_TOKEN:test-token",
    "GITHUB_REPO:acme/vibin",
    "GITHUB_BRANCH:admin-edits",
    `GITHUB_API_BASE:http://127.0.0.1:${MOCK_PORT}`,
  ].flatMap((v) => ["--var", v]);
  // DA_LOG=<file> keeps the worker's console output (handy when a request unexpectedly 500s)
  const logFd = process.env.DA_LOG ? fs.openSync(process.env.DA_LOG, "a") : null;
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

  /* ------------------------------ owner setup ------------------------------ */
  console.log("\n[A] owner");
  const owner = new Client();
  let r = await owner.call("POST", "/api/admin/auth/setup/begin", { email: "owner@test.local", password: PW });
  r = await owner.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(r.data.secret) });
  ok("owner setup + authenticator", r.status === 200);
  r = await owner.call("GET", "/api/admin/auth/session");
  const ownerId = r.data.user?.id;
  ok("owner session is ready, role owner, permissions *", r.data.stage === "ready" && r.data.user.role === "owner" && r.data.user.permissions?.[0] === "*");
  r = await owner.call("GET", `${CC}/team`);
  ok("owner sees the team (only themselves so far)", r.status === 200 && r.data.members.length === 1 && r.data.members[0].role === "owner" && r.data.members[0].manageable === false);

  /* -------------------------------- invite -------------------------------- */
  console.log("\n[B] invitation → developer account");
  r = await owner.call("POST", `${CC}/team/invite`, { email: "owner@test.local" });
  ok("can't invite the owner's own address", r.status === 400);
  r = await owner.call("POST", `${CC}/team/invite`, { email: "dev.a@test.local", permissions: ["catalogue", "files.read", "nonsense"] });
  ok("invite creates a link (no email sent)", r.status === 200 && /\/admin\/invite#[\w-]{64}$/.test(r.data.link ?? ""));
  const tokenA = r.data.link.split("#").pop();
  const anon = new Client();
  r = await anon.call("POST", "/api/admin/auth/invite/peek", { token: tokenA });
  ok("invite peek: email + no existing account + unknown permission dropped", r.status === 200 && r.data.email === "dev.a@test.local" && r.data.accountExists === false && JSON.stringify(r.data.permissions) === '["catalogue","files.read"]', r.data);
  r = await anon.call("POST", "/api/admin/auth/invite/peek", { token: "a".repeat(64) });
  ok("unknown invite token is rejected", r.status === 401);
  r = await anon.call("POST", "/api/admin/auth/invite/accept", { token: tokenA, password: "short" });
  ok("weak password is refused", r.status === 400);

  const devA = new Client();
  r = await devA.call("POST", "/api/admin/auth/invite/accept", { token: tokenA, password: PW, displayName: "Dev A" });
  ok("accepting creates the account and starts a pending admin session", r.status === 200 && r.data.next === "enroll");
  r = await devA.call("GET", "/api/admin/auth/session");
  ok("developer session: stage enroll, role developer", r.data.stage === "enroll" && r.data.user.role === "developer");
  const devAId = r.data.user.id;
  r = await devA.call("GET", `${CC}/files/config`);
  ok("no access before the authenticator step (403)", r.status === 403);
  r = await devA.call("POST", "/api/admin/auth/mfa/enroll");
  const secretA = r.data.secret;
  r = await devA.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(secretA) });
  ok("developer completes authenticator enrolment", r.status === 200 && Array.isArray(r.data.recoveryCodes));
  r = await devA.call("GET", "/api/admin/auth/session");
  ok("developer session is ready with the invited permissions", r.data.stage === "ready" && JSON.stringify(r.data.user.permissions) === '["catalogue","files.read"]', r.data);
  r = await anon.call("POST", "/api/admin/auth/invite/accept", { token: tokenA, password: PW });
  ok("an invitation link works only once", r.status === 401);

  /* -------------------------- what a developer reaches -------------------- */
  console.log("\n[C] developer reach (catalogue + files.read)");
  for (const [p, label] of [
    ["/activities?pageSize=1", "activities (catalogue)"],
    ["/categories", "categories (catalogue)"],
  ]) {
    r = await devA.call("GET", CC + p);
    ok(`allowed: ${label}`, r.status === 200, r.status);
  }
  for (const p of ["/overview", "/users", "/groups", "/settings", "/vault", "/outreach/orgs", "/swipe/queue", "/flags", "/audit", "/system", "/providers", "/stats", "/support/tickets", "/events", "/team", "/quality/shared-emails", "/anything-new"]) {
    r = await devA.call("GET", CC + p);
    ok(`denied (403): ${p}`, r.status === 403, r.status);
  }
  r = await devA.call("POST", `${CC}/users/${ownerId}/status`, { status: "suspended" });
  ok("a developer can't suspend the owner (403)", r.status === 403);
  const ownerSessions = await owner.call("GET", "/api/admin/auth/sessions");
  const ownerSessionIdForCheck = ownerSessions.data.sessions.find((x) => x.current).id;
  r = await devA.call("GET", "/api/admin/auth/sessions");
  ok("a developer sees only their OWN admin sessions (never the owner's)", r.status === 200 && r.data.sessions.length >= 1 && r.data.sessions.every((x) => x.mfaVerifiedAt !== undefined) && !r.data.sessions.some((x) => x.id === ownerSessionIdForCheck), r.data);
  r = await devA.call("POST", "/api/admin/auth/sessions/revoke", { id: ownerSessionIdForCheck });
  ok("…and can't end the owner's session (404)", r.status === 404, r.status);
  ok("…which keeps working", (await owner.call("GET", "/api/admin/auth/session")).data?.stage === "ready");
  r = await devA.call("PUT", `${CC}/settings`, { maintenance_mode: "0" });
  ok("settings are closed to developers", r.status === 403);

  r = await new Client().call("GET", `${CC}/files/list`);
  ok("File Manager needs a session (401)", r.status === 401);
  const normal = new Client();
  r = await normal.call("POST", "/api/auth/signup", { email: "plain@test.local", password: PW, displayName: "Plain User" });
  ok("normal user signup works", r.status === 201);
  r = await normal.call("GET", `${CC}/files/list`);
  ok("a normal user session is not an admin (401)", r.status === 401);

  /* ------------------------------ File Manager ----------------------------- */
  console.log("\n[D] File Manager (developer with files.read)");
  r = await devA.call("GET", `${CC}/files/config`);
  ok("config: configured, repo + REVIEW branch shown (not main), token never shown, read-only", r.status === 200 && r.data.configured && r.data.repo === "acme/vibin" && r.data.branch === "admin-edits" && r.data.problem === null && r.data.canWrite === false && !r.text.includes("test-token"), r.data);
  r = await devA.call("GET", `${CC}/files/list`);
  ok("before the first save the review branch doesn't exist: files are shown from main (read-only view)", r.data?.branchExists === false && r.data?.viewing === "main" && r.data?.branch === "admin-edits", r.data);
  const names = (r.data?.entries ?? []).map((e) => e.name);
  ok("root listing shows folders first and hides .env / .dev.vars", r.status === 200 && names.includes("README.md") && names.includes("src") && !names.includes(".env") && !names.includes(".dev.vars") && r.data.entries[0].type === "dir", names);
  r = await devA.call("GET", `${CC}/files/list?path=config`);
  ok("sensitive file (*.pem) hidden inside a folder", r.status === 200 && r.data.entries.length === 0, r.data);
  r = await devA.call("GET", `${CC}/files/list?path=src/worker`);
  ok("navigate into a folder", r.status === 200 && r.data.entries.some((e) => e.name === "lib" && e.type === "dir") && r.data.entries.some((e) => e.name === "index.ts" && e.ownerOnly === true));
  r = await devA.call("GET", `${CC}/files/read?path=README.md`);
  ok("read a text file: content + sha, not editable without files.write", r.status === 200 && r.data.kind === "text" && r.data.content.includes("hello") && /^[0-9a-f]{40}$/.test(r.data.sha) && r.data.canEdit === false, r.data);
  r = await devA.call("GET", `${CC}/files/read?path=public/logo.png`);
  ok("binary files are not shown", r.status === 200 && r.data.kind === "binary" && r.data.content === null);
  r = await devA.call("GET", `${CC}/files/read?path=big/huge.txt`);
  ok("oversized files are not opened in the editor", r.status === 200 && r.data.kind === "too_large");
  r = await devA.call("GET", `${CC}/files/read?path=does/not/exist.ts`);
  ok("missing file → 404", r.status === 404);
  for (const bad of [".env", ".dev.vars", "config/server.pem", ".git/config", "node_modules/x/y.js", "src/../.env", "../etc/passwd", "..%2f..%2fetc%2fpasswd", "%2e%2e/x", "src//x", "/etc/passwd", "src\\worker\\index.ts", ".env%00.txt"]) {
    r = await devA.call("GET", `${CC}/files/read?path=${encodeURIComponent(bad)}`);
    ok(`blocked read: ${JSON.stringify(bad)}`, r.status === 400 || r.status === 403, r.status);
  }
  r = await devA.call("GET", `${CC}/files/read?path=${bad2()}`);
  ok("blocked read: raw percent-encoded traversal", r.status === 400 || r.status === 403 || r.status === 404, r.status);
  ok("the mock GitHub was never asked for a secret or an outside path", !calls.some((c) => /\.env|dev\.vars|\.pem|passwd|\.git\/|node_modules/.test(c)), calls.filter((c) => /\.env|dev\.vars|\.pem|passwd|\.git\/|node_modules/.test(c)));
  r = await devA.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "hacked", sha: "0".repeat(40) });
  ok("saving without files.write is refused (403)", r.status === 403);

  /* ------------------------------ permissions ------------------------------ */
  console.log("\n[E] owner changes permissions");
  r = await owner.call("PATCH", `${CC}/team/developers/${devAId}`, { permissions: ["catalogue", "files.write"] });
  ok("owner grants files.write (read is implied)", r.status === 200 && JSON.stringify(r.data.permissions) === '["catalogue","files.read","files.write"]', r.data);
  r = await devA.call("GET", `${CC}/files/read?path=docs/guide.md`);
  ok("new permission applies immediately, file is editable", r.data.canEdit === true);
  const guideSha = r.data.sha;
  r = await devA.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "# Guide\nedited by a developer ✓\n", sha: guideSha, message: "Improve guide" });
  ok("save succeeds and returns the new sha + commit", r.status === 200 && r.data.ok && r.data.sha && r.data.commit?.sha, r.data);
  ok("a commit reached the REVIEW branch, created from main on the first save", commits.length === 1 && commits[0].path === "docs/guide.md" && commits[0].branch === "admin-edits" && commits[0].message.startsWith("Improve guide") && /developer/.test(commits[0].message) && refCreations.length === 1 && refCreations[0].name === "admin-edits" && refCreations[0].from === "main", { commits, refCreations });
  ok("the saved content is stored as UTF-8 on the review branch", branches.get("admin-edits").get("docs/guide.md").content.toString("utf8") === "# Guide\nedited by a developer ✓\n");
  ok("main is untouched: nothing goes live without the owner merging the review branch", repo.get("docs/guide.md").content.toString("utf8") === "# Guide\n");
  ok("commits are authored by the File Manager identity, with no e-mail address in the message", commits[0].author?.name === "VIBIN File Manager" && commits[0].committer?.name === "VIBIN File Manager" && !/@/.test(commits[0].message), commits[0]);
  r = await devA.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "second", sha: guideSha });
  ok("a stale version can't overwrite newer work (409)", r.status === 409);
  r = await devA.call("GET", `${CC}/files/read?path=docs/guide.md`);
  const fresh = r.data.sha;
  r = await devA.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "second", sha: fresh });
  ok("with the fresh version the save works", r.status === 200);
  for (const p of ["src/worker/index.ts", "src/worker/lib/admin-rbac.ts", "src/worker/lib/other.ts", "src/shared/constants.ts", "deploy.bat", "vite.config.ts", ".gitignore"]) {
    const rd = await devA.call("GET", `${CC}/files/read?path=${p}`);
    ok(`owner-only file is shown read-only to developers: ${p}`, rd.data.ownerOnly === true && rd.data.canEdit === false);
    r = await devA.call("PUT", `${CC}/files/write`, { path: p, content: "// pwned\n", sha: rd.data.sha });
    ok(`developer can't change protected file: ${p}`, r.status === 403);
  }
  for (const p of [".env", ".dev.vars", "../x", "new/file.ts"]) {
    r = await devA.call("PUT", `${CC}/files/write`, { path: p, content: "x", sha: "a".repeat(40) });
    ok(`developer can't write ${JSON.stringify(p)}`, r.status === 400 || r.status === 403 || r.status === 404, r.status);
  }
  r = await devA.call("PUT", `${CC}/files/write`, { path: "README.md", content: "y".repeat(401_000), sha: "a".repeat(40) });
  ok("oversized save is refused", r.status === 400);
  r = await devA.call("PUT", `${CC}/files/write`, { path: "README.md", content: "z" });
  ok("a save without a file version is refused", r.status === 400);
  r = await new Client().call("PUT", `${CC}/files/write`, { path: "README.md", content: "z", sha: "a".repeat(40) });
  ok("saving without a session is refused", r.status === 401);
  // CSRF: a signed-in developer without the admin CSRF header cannot write.
  {
    const cookie = [...devA.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${BASE}${CC}/files/write`, { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ path: "README.md", content: "csrf", sha: repo.get("README.md").sha }) });
    ok("a save without the admin CSRF token is refused (403)", res.status === 403);
  }
  const rdOwner = await owner.call("GET", `${CC}/files/read?path=src/worker/index.ts`);
  ok("the owner may edit protected files", rdOwner.data.canEdit === true);
  r = await owner.call("PUT", `${CC}/files/write`, { path: "src/worker/index.ts", content: "// owner edit\n", sha: rdOwner.data.sha });
  ok("owner saves a protected file", r.status === 200 && commits.at(-1).path === "src/worker/index.ts");
  r = await owner.call("GET", `${CC}/audit?action=files.write`);
  ok("saves are in the audit log", r.status === 200 && JSON.stringify(r.data).includes("files.write"), r.status);

  /* ----------------------- team management and escalation ------------------ */
  console.log("\n[F] owner protection + privilege escalation attempts");
  r = await devA.call("POST", `${CC}/team/invite`, { email: "x@test.local" });
  ok("developer without team.manage can't invite (403)", r.status === 403);
  r = await devA.call("PATCH", `${CC}/team/developers/${devAId}`, { permissions: ["team.manage", "files.write", "catalogue", "support", "events"] });
  ok("developer can't promote themselves (403)", r.status === 403);
  r = await devA.call("PATCH", `${CC}/team/developers/${ownerId}`, { permissions: [] });
  ok("developer can't touch the owner (403)", r.status === 403);

  r = await owner.call("PATCH", `${CC}/team/developers/${devAId}`, { permissions: ["catalogue", "files.write", "team.manage"] });
  ok("owner explicitly authorises dev A to manage developers", r.status === 200);
  r = await devA.call("GET", `${CC}/team`);
  ok("delegated manager sees the team; owner row is never manageable", r.status === 200 && r.data.members.find((m) => m.role === "owner").manageable === false && r.data.assignable.includes("catalogue") && !r.data.assignable.includes("team.manage") && !r.data.assignable.includes("support"), r.data);
  for (const [method, body] of [["PATCH", { permissions: ["catalogue"] }], ["DELETE", undefined]]) {
    r = await devA.call(method, `${CC}/team/developers/${ownerId}`, body);
    ok(`manager can't ${method === "DELETE" ? "remove" : "edit"} the owner (403)`, r.status === 403);
  }
  r = await devA.call("DELETE", `${CC}/team/developers/${devAId}`);
  ok("nobody removes their own access (403)", r.status === 403);
  r = await devA.call("PATCH", `${CC}/team/developers/${devAId}`, { permissions: ["catalogue"] });
  ok("nobody edits their own permissions (403)", r.status === 403);
  r = await devA.call("POST", `${CC}/team/invite`, { email: "dev.b@test.local", permissions: ["team.manage"] });
  ok("manager can't hand out team.manage (403)", r.status === 403);
  r = await devA.call("POST", `${CC}/team/invite`, { email: "dev.b@test.local", permissions: ["support"] });
  ok("manager can't hand out permissions they don't hold (403)", r.status === 403);
  r = await devA.call("POST", `${CC}/team/invite`, { email: "owner@test.local", permissions: ["catalogue"] });
  ok("manager can't invite the owner's address (400)", r.status === 400);

  // an existing normal account is added directly
  r = await devA.call("POST", `${CC}/team/developers`, { email: "nobody@test.local", permissions: ["catalogue"] });
  ok("adding an address without an account → 404", r.status === 404);
  r = await devA.call("POST", `${CC}/team/developers`, { email: "plain@test.local", permissions: ["catalogue"] });
  ok("an account whose e-mail was never verified can't be added by name (same 404 as 'no such account')", r.status === 404 && /verified/.test(r.data?.message ?? ""), r.data);
  sql("UPDATE users SET email_verified_at = strftime('%s','now') WHERE email_normalized = 'plain@test.local';");
  r = await devA.call("POST", `${CC}/team/developers`, { email: "plain@test.local", permissions: ["catalogue"] });
  ok("manager adds a verified existing account as developer (subset of own permissions)", r.status === 200, r.data);
  const plainId = r.data.id;
  r = await devA.call("PATCH", `${CC}/team/developers/${plainId}`, { permissions: ["catalogue", "files.write"] });
  ok("manager may grant a permission they hold", r.status === 200);
  r = await devA.call("PATCH", `${CC}/team/developers/${plainId}`, { permissions: ["support"] });
  ok("manager can't grant what they don't hold (403)", r.status === 403);
  r = await devA.call("PATCH", `${CC}/team/developers/${plainId}`, { permissions: ["team.manage"] });
  ok("manager can't promote a peer to manager (403)", r.status === 403);
  r = await owner.call("PATCH", `${CC}/team/developers/${plainId}`, { permissions: ["catalogue", "team.manage"] });
  ok("owner can make someone a manager", r.status === 200);
  r = await devA.call("DELETE", `${CC}/team/developers/${plainId}`);
  ok("a manager can't remove another manager (403)", r.status === 403);
  r = await devA.call("PATCH", `${CC}/team/developers/${plainId}`, { permissions: [] });
  ok("a manager can't edit another manager (403)", r.status === 403);

  // existing account invited via link: must prove the password
  r = await owner.call("POST", `${CC}/team/invite`, { email: "carol@test.local" });
  const carolSignup = await new Client().call("POST", "/api/auth/signup", { email: "carol@test.local", password: PW, displayName: "Carol" });
  const carolTok = r.data.link.split("#").pop();
  r = await anon.call("POST", "/api/admin/auth/invite/peek", { token: carolTok });
  ok("invite for an existing account says so", r.data?.accountExists === true, r.data);
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: carolTok, password: "not-her-password-1" });
  ok("existing account needs its real password", r.status === 401 && carolSignup.status === 201);
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: carolTok, password: PW });
  ok("…and then becomes a developer", r.status === 200);
  r = await owner.call("GET", `${CC}/team`);
  ok("owner's list: owner + 3 developers, one pending list entry cleared", r.data.members.filter((m) => m.role === "developer").length === 3 && r.data.invites.length === 0, r.data.members.map((m) => m.email));

  // revoked invitation
  r = await owner.call("POST", `${CC}/team/invite`, { email: "late@test.local" });
  const lateTok = r.data.link.split("#").pop();
  const lateId = r.data.id;
  r = await owner.call("DELETE", `${CC}/team/invites/${lateId}`);
  ok("owner revokes an invitation", r.status === 200);
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: lateTok, password: PW });
  ok("a revoked invitation can't be used", r.status === 401);

  /* ---------------------------- maintenance bypass -------------------------- */
  console.log("\n[G] coming-soon mode");
  sql("INSERT INTO system_settings (key, value) VALUES ('maintenance_mode', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value;");
  await sleep(16_000); // the worker caches maintenance settings for 15 s
  r = await anon.call("GET", "/api/status");
  ok("public visitors see the coming-soon state", r.data?.maintenance === true);
  r = await devA.call("GET", "/api/status");
  ok("a signed-in developer (admin session + MFA) sees the real site", r.data?.maintenance === false && r.data?.preview === true, r.data);
  r = await owner.call("GET", "/api/status");
  ok("so does the owner", r.data?.maintenance === false);
  const pending = new Client();
  await pending.call("POST", "/api/admin/auth/login", { email: "dev.a@test.local", password: PW });
  r = await pending.call("GET", "/api/status");
  ok("password step alone (no MFA) is not enough", r.data?.maintenance === true, r.data);

  /* ------------------------------ remove access ---------------------------- */
  console.log("\n[H] removing a developer");
  r = await owner.call("DELETE", `${CC}/team/developers/${devAId}`);
  ok("owner removes developer access", r.status === 200);
  r = await devA.call("GET", `${CC}/files/config`);
  ok("their existing admin session stops working at once", r.status === 403 || r.status === 401, r.status);
  r = await devA.call("GET", "/api/status");
  ok("…and the maintenance bypass is gone", r.data?.maintenance === true);
  r = await new Client().call("POST", "/api/admin/auth/login", { email: "dev.a@test.local", password: PW });
  ok("admin sign-in is refused for them now", r.status === 401);
  sql("INSERT INTO system_settings (key, value) VALUES ('maintenance_mode', '0') ON CONFLICT(key) DO UPDATE SET value = excluded.value;");
  await sleep(16_000);
  r = await new Client().call("POST", "/api/auth/login", { email: "dev.a@test.local", password: PW });
  ok("their normal VIBIN account still works", r.status === 200, r.status);
  const u = rows("SELECT email, role FROM users ORDER BY email");
  ok("owner row unchanged; removed developer is a plain user again", u.find((x) => x.email === "owner@test.local")?.role === "owner" && u.find((x) => x.email === "dev.a@test.local")?.role === "user", u);
  ok("exactly one owner exists", u.filter((x) => x.role === "owner").length === 1);
  r = await owner.call("GET", `${CC}/audit?action=team.permissions_changed`);
  ok("team changes are audited", r.status === 200 && JSON.stringify(r.data).includes("team.permissions_changed"));

  /* ---------------------- roles per user (Users → Role) -------------------- */
  console.log("\n[I] roles per user (Users → Role)");
  // The account of "dev A" is a plain user again after [H]; the owner hands out roles to it.
  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "superuser" });
  ok("an unknown role is rejected (400)", r.status === 400, r.status);
  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "owner" });
  ok("ownership can't be handed out (400)", r.status === 400, r.status);
  r = await owner.call("PUT", `${CC}/users/${ownerId}/role`, { role: "user" });
  ok("the owner account can't be changed (403)", r.status === 403, r.status);
  r = await owner.call("PUT", `${CC}/users/does-not-exist/role`, { role: "admin" });
  ok("an unknown user → 404", r.status === 404, r.status);
  r = await normal.call("PUT", `${CC}/users/${devAId}/role`, { role: "admin" });
  ok("a normal (non-admin) session can't set roles (401)", r.status === 401, r.status);

  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "admin" });
  ok("owner makes a normal account an Admin (beheerder) with the preset permissions", r.status === 200 && r.data.role === "admin" && r.data.permissions.join() === "catalogue,support,events", r.data);
  r = await owner.call("GET", `${CC}/users/${devAId}`);
  ok("user detail shows the role and what they may open", r.data?.user?.role === "admin" && r.data?.staff?.permissions?.includes("support"), r.data?.staff);
  r = await owner.call("GET", `${CC}/users?role=staff&pageSize=50`);
  ok("role filter 'staff' = owner + admins + developers", r.data.rows.some((x) => x.id === ownerId) && r.data.rows.some((x) => x.id === devAId) && r.data.rows.every((x) => x.role !== "user"), r.data.rows.map((x) => x.role));
  r = await owner.call("GET", `${CC}/users?role=developer&pageSize=50`);
  ok("role filter 'developer' leaves the new admin out", !r.data.rows.some((x) => x.id === devAId));
  r = await owner.call("GET", `${CC}/users?role=admin&pageSize=50`);
  ok("role filter 'admin' finds them", r.data.rows.some((x) => x.id === devAId));

  const adm = new Client();
  r = await adm.call("POST", "/api/admin/auth/login", { email: "dev.a@test.local", password: PW });
  ok("the new admin signs in to /admin with their normal password and must enrol an authenticator", r.status === 200 && r.data.next === "enroll", r.data);
  const enrAdm = await adm.call("POST", "/api/admin/auth/mfa/enroll");
  r = await adm.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(enrAdm.data.secret) });
  ok("authenticator enrolled", r.status === 200, r.status);
  r = await adm.call("GET", "/api/admin/auth/session");
  ok("session: ready, role admin, preset permissions", r.data?.stage === "ready" && r.data.user.role === "admin" && r.data.user.permissions.join() === "catalogue,support,events", r.data);
  for (const p of ["/activities?pageSize=1", "/categories"]) {
    r = await adm.call("GET", CC + p);
    ok(`admin may open ${p.split("?")[0]}`, r.status === 200, r.status);
  }
  for (const p of ["/support/tickets", "/events"]) {
    r = await adm.call("GET", CC + p);
    ok(`admin passes the gate for ${p}`, r.status !== 401 && r.status !== 403, r.status);
  }
  for (const p of ["/users", "/groups", "/settings", "/vault", "/files/config", "/team", "/audit", "/overview"]) {
    r = await adm.call("GET", CC + p);
    ok(`admin is refused ${p} (403)`, r.status === 403, r.status);
  }
  r = await adm.call("PUT", `${CC}/users/${devAId}/role`, { role: "developer" });
  ok("an admin can't change roles — not even their own (403)", r.status === 403, r.status);
  r = await adm.call("PUT", `${CC}/users/${plainId}/role`, { role: "admin" });
  ok("…nor anyone else's (403)", r.status === 403, r.status);

  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "developer", permissions: ["catalogue", "files.write", "bogus"] });
  ok("owner switches them to Developer with custom permissions (unknown keys dropped, files.write implies files.read)", r.status === 200 && r.data.role === "developer" && r.data.permissions.join() === "catalogue,files.read,files.write", r.data);
  r = await adm.call("GET", `${CC}/files/config`);
  ok("their open session follows at once: the File Manager opens", r.status === 200 && r.data.canWrite === true, r.data);
  r = await adm.call("GET", `${CC}/support/tickets`);
  ok("…and support is closed again (403)", r.status === 403, r.status);
  r = await adm.call("GET", "/api/admin/auth/session");
  ok("the session now reports role developer", r.data?.user?.role === "developer", r.data?.user);

  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "admin" });
  ok("changing only the role label keeps their permissions", r.status === 200 && r.data.permissions.join() === "catalogue,files.read,files.write", r.data);
  r = await owner.call("GET", `${CC}/team`);
  const m = r.data.members.find((x) => x.id === devAId);
  ok("the Team page lists them as Admin and the owner can manage them", m?.role === "admin" && m.manageable === true, m);

  // a delegated manager still can't hand out roles, but can add an existing account by role
  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "admin", permissions: ["catalogue", "team.manage"] });
  ok("owner lets this admin manage the team", r.status === 200 && r.data.permissions.join() === "catalogue,team.manage", r.data);
  r = await adm.call("PUT", `${CC}/users/${plainId}/role`, { role: "user" });
  ok("an admin who manages the team still can't set roles (403)", r.status === 403, r.status);
  const norole = new Client();
  r = await norole.call("POST", "/api/auth/signup", { email: "norole@test.local", password: PW, displayName: "No Role" });
  ok("another normal account signs up", r.status === 201, r.status);
  sql("UPDATE users SET email_verified_at = strftime('%s','now') WHERE email_normalized = 'norole@test.local';");
  r = await adm.call("POST", `${CC}/team/developers`, { email: "norole@test.local", role: "admin", permissions: ["catalogue"] });
  ok("the manager adds that (verified) account to the team as Admin (within their own permissions)", r.status === 200, r.data);
  ok("…stored as role admin", rows("SELECT role FROM users WHERE email_normalized = 'norole@test.local'")[0]?.role === "admin");
  r = await adm.call("POST", `${CC}/team/developers`, { email: "norole@test.local", role: "developer", permissions: ["catalogue"] });
  ok("adding someone who is already on the team is a conflict (409)", r.status === 409, r.status);

  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "user" });
  ok("owner takes the role away", r.status === 200 && r.data.role === "user", r.data);
  r = await adm.call("GET", `${CC}/activities?pageSize=1`);
  ok("their admin session ends at once", r.status === 401 || r.status === 403, r.status);
  r = await new Client().call("POST", "/api/admin/auth/login", { email: "dev.a@test.local", password: PW });
  ok("admin sign-in is refused again (401)", r.status === 401, r.status);
  const left = rows(`SELECT (SELECT count(*) FROM developer_access WHERE user_id = '${devAId}') AS acc, (SELECT count(*) FROM admin_totp WHERE user_id = '${devAId}') AS totp, (SELECT role FROM users WHERE id = '${devAId}') AS role`)[0];
  ok("access row and authenticator are gone; a plain user again", left.acc === 0 && left.totp === 0 && left.role === "user", left);
  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "user" });
  ok("setting 'user' on a plain user is a harmless no-op", r.status === 200 && r.data.role === "user", r.data);
  r = await owner.call("POST", `${CC}/users/${devAId}/status`, { status: "suspended", reason: "role test" });
  r = await owner.call("PUT", `${CC}/users/${devAId}/role`, { role: "admin" });
  ok("a suspended account can't be given a role (409)", r.status === 409, r.status);
  await owner.call("POST", `${CC}/users/${devAId}/status`, { status: "active" });

  r = await owner.call("GET", `${CC}/audit?action=user.role_changed`);
  ok("role changes are audited (from → to)", r.status === 200 && JSON.stringify(r.data).includes("user.role_changed") && JSON.stringify(r.data).includes("developer"), r.data && JSON.stringify(r.data).slice(0, 300));
  const roles = rows("SELECT email, role FROM users ORDER BY email");
  ok("exactly one owner exists after all role changes", roles.filter((x) => x.role === "owner").length === 1 && roles.find((x) => x.role === "owner").email === "owner@test.local", roles);

  /* ------------------------------ security hardening ------------------------ */
  console.log("\n[J] security hardening (independent review findings)");
  const noCsrf = async (client, method, p, body) => {
    const cookie = [...client.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + p, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  // J1 — the password alone must never replace a confirmed authenticator (it used to: full MFA bypass)
  const sec = await joinViaInvite(owner, "sec@test.local", ["catalogue"], "Sec");
  ok("a staff member enrols an authenticator the normal way", sec.acc.status === 200 && sec.conf.status === 200);
  const attacker = new Client();
  r = await attacker.call("POST", "/api/admin/auth/login", { email: "sec@test.local", password: PW });
  ok("password step alone → the code step (next: totp)", r.status === 200 && r.data.next === "totp", r.data);
  r = await attacker.call("POST", "/api/admin/auth/mfa/enroll");
  ok("…enrolling a NEW authenticator with only the password is refused (409)", r.status === 409 && !r.data?.secret, r);
  r = await attacker.call("GET", "/api/admin/auth/mfa/enroll");
  ok("the old state-changing GET enrolment route is gone (no secret comes back)", [401, 404, 405].includes(r.status) && !r.data?.secret, r);
  r = await attacker.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: "000000" });
  ok("…and so is confirming an enrolment on an account that already has one (409)", r.status === 409, r);
  r = await attacker.call("GET", "/api/admin/auth/session");
  ok("the password-only session stays at the code step", r.data?.stage === "mfa", r.data);
  r = await attacker.call("GET", `${CC}/activities?pageSize=1`);
  ok("…and reaches nothing in the admin API (403)", r.status === 403, r.status);
  r = await attacker.call("POST", "/api/admin/auth/mfa", { code: totp(sec.secret) });
  ok("the real authenticator still works afterwards", r.status === 200, r);
  const ownerAgain = new Client();
  r = await ownerAgain.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  ok("owner: password step → code step", r.status === 200 && r.data.next === "totp", r.data);
  r = await ownerAgain.call("POST", "/api/admin/auth/mfa/enroll");
  ok("owner: can't be re-enrolled with the password alone either (409)", r.status === 409, r);
  // enrolment start needs the admin CSRF token (it is POST now)
  const csrfInv = await owner.call("POST", `${CC}/team/invite`, { email: "csrf@test.local", permissions: ["catalogue"] });
  const pend = new Client();
  await pend.call("POST", "/api/admin/auth/invite/accept", { token: csrfInv.data.link.split("#").pop(), password: PW });
  r = await noCsrf(pend, "POST", "/api/admin/auth/mfa/enroll");
  ok("starting enrolment without the admin CSRF token is refused (403)", r.status === 403, r);
  r = await pend.call("POST", "/api/admin/auth/mfa/enroll");
  ok("…with it, a first-time enrolment works", r.status === 200 && !!r.data.secret, r);
  // an existing staff member who accepts an invitation is sent to the code step, not to enrolment
  r = await owner.call("POST", `${CC}/team/invite`, { email: "sec@test.local" });
  ok("inviting someone who is already on the team is a conflict (409)", r.status === 409, r.status);

  // J2 — admin endpoints only take JSON (no cross-site form tricks on login / invite-accept)
  console.log("  – JSON-only bodies");
  const rawPost = (p, headers, body) => fetch(BASE + p, { method: "POST", headers, body });
  let res = await rawPost("/api/admin/auth/login", { "content-type": "text/plain" }, JSON.stringify({ email: "owner@test.local", password: PW }));
  ok("a text/plain body (the <form enctype=text/plain> trick) is refused (415)", res.status === 415, res.status);
  res = await rawPost("/api/admin/auth/login", { "content-type": "application/x-www-form-urlencoded" }, "email=owner%40test.local&password=x");
  ok("a form-encoded body is refused (415)", res.status === 415, res.status);
  res = await rawPost("/api/admin/auth/login", { "content-type": "application/json; charset=utf-8" }, JSON.stringify({ email: "owner@test.local", password: "wrong-password-1" }));
  ok("a normal JSON body (with a charset) still reaches the handler (401 wrong password)", res.status === 401, res.status);
  res = await fetch(BASE + "/api/admin/auth/logout", { method: "POST" });
  ok("a bodiless POST still works", res.status === 200, res.status);

  // J3 — owner-only quality area; %-escapes can't dodge the permission gate
  console.log("  – permission gate");
  for (const [m, pth] of [
    ["GET", "/quality/summary"],
    ["GET", "/quality/list"],
    ["GET", "/quality/research/list"],
    ["GET", "/quality/activity/x/research"],
    ["POST", "/quality/activity/x"],
    ["POST", "/quality/restore-rule"],
    ["GET", "/quality/shared-emails"],
    ["GET", "/quality/%73hared-emails"],
    ["POST", "/quality/%6Cink/a/b"],
    ["GET", "/%71uality/summary"],
    ["GET", "/quality%2Fshared-emails"],
    ["GET", "/rank-explain?groupId=x"],
  ]) {
    r = await sec.dev.call(m, CC + pth, m === "GET" ? undefined : {});
    ok(`catalogue-only staff is refused ${m} ${pth}`, r.status === 400 || r.status === 403 || r.status === 404, r.status);
  }
  r = await owner.call("GET", `${CC}/quality/summary`);
  ok("the owner still reaches the quality area", r.status === 200, r.status);

  // J4 — revenue fields and the owner's override flags
  console.log("  – revenue fields + owner overrides");
  // the throw-away database has no seed data: the activity's category must exist (foreign key)
  sql("INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('creative', 'Creative', 'c', 1, 1)");
  const catId = "creative";
  const payload = { title: "Hardening Test Escape Room", description: "A test activity.", categoryId: catId, locationLabel: "Gent", priceBand: "10_25", websiteUrl: "https://example.com/a" };
  r = await sec.dev.call("POST", `${CC}/activities?force=1&allowExcluded=1`, { ...payload, monetizationType: "affiliate", affiliateUrl: "https://tracker.example/?ref=me", affiliatePartnerId: "me", commissionType: "percentage", commissionRate: 50 });
  ok("catalogue staff create an activity", r.status === 201 && !!r.data?.id, r);
  const actId = r.data.id;
  // `wrangler d1 execute --json` renders SQL NULL as the string "null"
  const isNull = (v) => v === null || v === undefined || v === "null" || v === "";
  const revenue = () => rows(`SELECT monetization_type AS m, affiliate_url AS u, affiliate_partner_id AS p, commission_type AS ct, commission_rate AS cr, title FROM activities WHERE id = '${actId}'`)[0];
  let row = revenue();
  ok("revenue fields in the request were dropped (defaults kept)", (row.m === "none" || isNull(row.m)) && isNull(row.u) && isNull(row.p) && (row.ct === "none" || isNull(row.ct)) && isNull(row.cr), row);
  r = await sec.dev.call("PUT", `${CC}/activities/${actId}`, { title: "Hardening Test Escape Room 2", affiliateUrl: "https://tracker.example/?ref=me", monetizationType: "affiliate", commissionRate: 90 });
  row = revenue();
  ok("an edit that includes revenue fields still saves the rest…", r.status === 200 && row.title === "Hardening Test Escape Room 2", { status: r.status, row });
  ok("…but never the revenue fields", isNull(row.u) && row.m !== "affiliate" && isNull(row.cr), row);
  r = await owner.call("PUT", `${CC}/activities/${actId}`, { affiliateUrl: "https://partner.example/deal", monetizationType: "affiliate", affiliateNetwork: "Awin" });
  row = revenue();
  ok("the owner can set revenue terms", r.status === 200 && row.u === "https://partner.example/deal" && row.m === "affiliate", { status: r.status, row });
  r = await sec.dev.call("GET", `${CC}/activities/${actId}`);
  ok("catalogue staff see the revenue fields blanked", r.status === 200 && r.data.activity.affiliate_url === null && r.data.activity.affiliate_network === null && r.data.activity.commission_rate === null, r.data?.activity && { u: r.data.activity.affiliate_url });
  r = await owner.call("GET", `${CC}/activities/${actId}`);
  ok("the owner sees them", r.data?.activity?.affiliate_url === "https://partner.example/deal");
  r = await sec.dev.call("GET", `${CC}/activities/export.csv`);
  ok("the CSV export of catalogue staff has no revenue values", r.status === 200 && !r.text.includes("partner.example"), r.status);
  r = await owner.call("GET", `${CC}/activities/export.csv`);
  ok("the owner's CSV export has them", r.status === 200 && r.text.includes("partner.example"), r.status);
  r = await sec.dev.call("POST", `${CC}/activities?force=1`, { ...payload, title: "Leonidas" });
  ok("?force=1 is the owner's override: ignored for catalogue staff (the quality rules still refuse a shop)", r.status === 400, r);
  r = await owner.call("POST", `${CC}/activities?force=1`, { ...payload, title: "Leonidas" });
  ok("…while the owner can still force it", r.status === 201, r);
  r = await sec.dev.call("POST", `${CC}/activities`, { ...payload, title: "Link Scheme Test", websiteUrl: "javascript:alert(1)" });
  ok("javascript: links are refused (http/https only)", r.status === 400, r);
  r = await owner.call("POST", `${CC}/activities`, { ...payload, title: "Link Scheme Test 2", bookingUrl: "data:text/html,<script>alert(1)</script>" });
  ok("…for the owner too (data: link)", r.status === 400, r);

  // J5 — invitations follow their issuer's authority; peers with more access are off limits
  console.log("  – team: invitations + peers");
  const mgr = await joinViaInvite(owner, "mgr@test.local", ["catalogue", "team.manage"], "Mgr");
  const peer = await joinViaInvite(owner, "peer@test.local", ["catalogue", "files.read", "files.write"], "Peer");
  const low = await joinViaInvite(owner, "low@test.local", ["catalogue"], "Low");
  const idOf = (email) => rows(`SELECT id FROM users WHERE email_normalized = '${email}'`)[0].id;
  const peerId = idOf("peer@test.local");
  const lowId = idOf("low@test.local");
  const mgrId = idOf("mgr@test.local");
  r = await mgr.dev.call("DELETE", `${CC}/team/developers/${peerId}`);
  ok("a manager can't REMOVE a peer who holds more than they do (403)", r.status === 403, r);
  r = await mgr.dev.call("PATCH", `${CC}/team/developers/${peerId}`, { permissions: [] });
  ok("…nor strip their permissions (403)", r.status === 403, r);
  r = await mgr.dev.call("GET", `${CC}/team`);
  ok("the Team list marks that peer as not manageable and the low-access member as manageable", r.data.members.find((m) => m.id === peerId)?.manageable === false && r.data.members.find((m) => m.id === lowId)?.manageable === true, r.data.members?.map((m) => [m.email, m.manageable]));
  ok("a manager doesn't learn the owner's address or name from the list", r.data.members.find((m) => m.role === "owner")?.email === "" && r.data.members.find((m) => m.role === "owner")?.displayName === "Owner", r.data.members.find((m) => m.role === "owner"));
  r = await mgr.dev.call("PATCH", `${CC}/team/developers/${lowId}`, { permissions: [] });
  ok("a manager still manages members whose access is within their own", r.status === 200, r);
  r = await mgr.dev.call("POST", `${CC}/team/invite`, { email: "owner@test.local", permissions: ["catalogue"] });
  ok("a manager inviting the owner's address gets a neutral refusal (400)", r.status === 400 && !/owner/i.test(r.data?.message ?? ""), r.data);

  r = await owner.call("POST", `${CC}/team/invite`, { email: "ownerinv@test.local", permissions: ["catalogue"] });
  const ownerInvId = r.data.id;
  r = await mgr.dev.call("GET", `${CC}/team`);
  ok("a manager sees only the invitations they made themselves", !r.data.invites.some((i) => i.email === "ownerinv@test.local"), r.data.invites);
  r = await mgr.dev.call("DELETE", `${CC}/team/invites/${ownerInvId}`);
  ok("…and can't withdraw the owner's invitation (404)", r.status === 404, r);

  const inviteAs = async (client, email, perms) => (await client.call("POST", `${CC}/team/invite`, { email, permissions: perms })).data?.link?.split("#").pop();
  const tokLose = await inviteAs(mgr.dev, "late1@test.local", ["catalogue"]);
  r = await anon.call("POST", "/api/admin/auth/invite/peek", { token: tokLose });
  ok("an invitation made by a manager works while the manager may manage the team", r.status === 200 && r.data.permissions.join() === "catalogue", r.data);
  r = await owner.call("PATCH", `${CC}/team/developers/${mgrId}`, { permissions: ["catalogue"] });
  ok("owner takes 'manage the team' away from the manager", r.status === 200, r);
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: tokLose, password: PW });
  ok("…and the invitation links they handed out stop working", r.status === 401, r);

  r = await owner.call("PATCH", `${CC}/team/developers/${mgrId}`, { permissions: ["catalogue", "team.manage"] });
  const tokRemoved = await inviteAs(mgr.dev, "late2@test.local", ["catalogue"]);
  const tokClamp = await inviteAs(mgr.dev, "late3@test.local", ["catalogue"]);
  r = await owner.call("PATCH", `${CC}/team/developers/${mgrId}`, { permissions: ["team.manage"] });
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: tokClamp, password: PW });
  ok("when the manager loses a permission, an older invitation can no longer hand it out", r.status === 200, r);
  const clamped = rows("SELECT permissions FROM developer_access WHERE user_id = (SELECT id FROM users WHERE email_normalized = 'late3@test.local')")[0];
  ok("…the new account holds only what the issuer may still give (nothing)", clamped?.permissions === "[]", clamped);
  r = await owner.call("DELETE", `${CC}/team/developers/${mgrId}`);
  ok("owner removes the manager completely", r.status === 200, r);
  r = await new Client().call("POST", "/api/admin/auth/invite/accept", { token: tokRemoved, password: PW });
  ok("…their open invitation dies with their access (401)", r.status === 401, r);
  const openByRemoved = rows(`SELECT count(*) AS n FROM developer_invites WHERE invited_by = '${mgrId}' AND accepted_at IS NULL AND revoked_at IS NULL`)[0].n;
  ok("…and is revoked in the database", openByRemoved === 0, openByRemoved);

  // J6 — File Manager: enforced on the server, edits only ever go to the review branch
  console.log("  – File Manager hardening");
  const writer = await joinViaInvite(owner, "writer@test.local", ["catalogue", "files.write"], "Writer");
  for (const pth of ["src/worker/lib/other.ts", "src/worker/routes/me.ts", "src/shared/constants.ts", "deploy.bat", "vite.config.ts", ".gitignore"]) {
    const rd = await writer.dev.call("GET", `${CC}/files/read?path=${pth}`);
    r = await writer.dev.call("PUT", `${CC}/files/write`, { path: pth, content: "// pwned\n", sha: rd.data?.sha ?? "a".repeat(40) });
    ok(`a developer with files.write can't change server code / toolchain: ${pth}`, r.status === 403, r.status);
  }
  const homeRd = await writer.dev.call("GET", `${CC}/files/read?path=src/client/pages/Home.tsx`);
  ok("…but can read and edit the client app", homeRd.data?.canEdit === true && homeRd.data?.branchExists === true && homeRd.data?.viewing === "admin-edits", homeRd.data);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "src/client/pages/Home.tsx", content: "export const Home = () => 'hi';\n", sha: homeRd.data.sha, message: "Tweak home" });
  ok("…and the save lands on the review branch", r.status === 200 && commits.at(-1).path === "src/client/pages/Home.tsx" && commits.at(-1).branch === "admin-edits", r.data);
  const logoRd = await writer.dev.call("GET", `${CC}/files/read?path=public/logo.png`);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "public/logo.png", content: "not an image", sha: logoRd.data.sha });
  ok("the server refuses to overwrite a binary file even with its real sha (400)", r.status === 400, r);
  const hugeRd = await writer.dev.call("GET", `${CC}/files/read?path=big/huge.txt`);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "big/huge.txt", content: "small", sha: hugeRd.data.sha });
  ok("…or a file that is too large for the editor (400)", r.status === 400, r);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "README.md", content: "x", sha: "b".repeat(40) });
  ok("a wrong file version is a conflict (409)", r.status === 409, r);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "docs/brand-new.md", content: "x", sha: "c".repeat(40) });
  ok("saving can't create files (404)", r.status === 404, r);
  for (const pth of [".envrc", "config/key.p8"]) {
    r = await writer.dev.call("GET", `${CC}/files/read?path=${pth}`);
    ok(`sensitive file hidden: ${pth}`, r.status === 403, r.status);
  }
  ok("GitHub was never asked for those secrets", !calls.some((c2) => /\.envrc|key\.p8/.test(c2)), calls.filter((c2) => /\.envrc|key\.p8/.test(c2)));
  ok("EVERY commit so far went to the review branch; none to main", commits.length >= 2 && commits.every((c2) => c2.branch === "admin-edits"), commits.map((c2) => c2.branch));
  ok("main still has its original content", repo.get("README.md").content.toString() === "# VIBIN\nhello\n" && repo.get("docs/guide.md").content.toString() === "# Guide\n" && repo.get("src/client/pages/Home.tsx").content.toString() === "export const Home = () => null;\n");

  // when the review branch is (or becomes) the repository's default branch the File Manager refuses to write
  setDefaultBranch("admin-edits");
  const guideRd = await owner.call("GET", `${CC}/files/read?path=docs/guide.md`);
  const before = commits.length;
  r = await owner.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "live!\n", sha: guideRd.data.sha });
  ok("a review branch that is the repository's default (live) branch is refused (409)", r.status === 409 && commits.length === before, r);
  setDefaultBranch("main");

  // after the owner merges and deletes the review branch, the next read shows main and the next save recreates it
  const refsBefore = refCreations.length;
  branches.delete("admin-edits");
  r = await writer.dev.call("GET", `${CC}/files/read?path=docs/guide.md`);
  ok("branch deleted after a merge: files are shown from main again", r.status === 200 && r.data.branchExists === false && r.data.viewing === "main", r.data);
  r = await writer.dev.call("PUT", `${CC}/files/write`, { path: "docs/guide.md", content: "# Guide v2\n", sha: r.data.sha });
  ok("…and the next save recreates the review branch from main", r.status === 200 && refCreations.length === refsBefore + 1 && commits.at(-1).branch === "admin-edits", { status: r.status, refs: refCreations.length });
  r = await owner.call("GET", `${CC}/files/config`);
  ok("the owner gets a 'review & merge on GitHub' link target only when GitHub's real API is used (none against the mock)", r.status === 200 && r.data.reviewUrl === null, r.data);

  // J7 — changing a password ends admin sessions (they used to survive)
  console.log("  – sessions after a password change");
  const web = new Client();
  r = await web.call("POST", "/api/auth/login", { email: "sec@test.local", password: PW });
  ok("the staff member also has a normal VIBIN session", r.status === 200, r.status);
  r = await sec.dev.call("GET", `${CC}/activities?pageSize=1`);
  ok("their admin session works", r.status === 200, r.status);
  r = await web.call("PATCH", "/api/me/password", { currentPassword: PW, newPassword: "a-brand-new-password-9" }, { "x-vibin-csrf": web.jar.get("vibin_csrf") ?? "" });
  ok("they change their password", r.status === 200, r);
  r = await sec.dev.call("GET", `${CC}/activities?pageSize=1`);
  ok("…and the old admin session is dead at once (401/403)", r.status === 401 || r.status === 403, r.status);
  r = await new Client().call("POST", "/api/admin/auth/login", { email: "sec@test.local", password: PW });
  ok("the old password no longer signs in to /admin", r.status === 401, r.status);

  /* ------------------------------ documents folder -------------------------- */
  console.log("\n[K] Documents folder: its own permissions, separate from the project files");
  const docR = await joinViaInvite(owner, "docs.r@test.local", ["documents.read"], "DocReader");
  const docW = await joinViaInvite(owner, "docs.w@test.local", ["documents.write"], "DocWriter");
  const fileDev = await joinViaInvite(owner, "files.only@test.local", ["files.read", "files.write"], "FilesOnly");
  const stored = rows("SELECT permissions FROM developer_access WHERE user_id = (SELECT id FROM users WHERE email_normalized = 'docs.w@test.local')")[0];
  ok("documents.write is stored together with documents.read", stored?.permissions === '["documents.read","documents.write"]', stored);

  const entryNames = (res) => (res.data?.entries ?? []).map((e) => e.name).sort();
  r = await docR.dev.call("GET", `${CC}/files/config`);
  ok("viewer: config says documents yes, project files no, read-only", r.status === 200 && r.data.canReadDocuments === true && r.data.canReadFiles === false && r.data.canWrite === false && r.data.canCreateDocuments === false, r.data);
  r = await docR.dev.call("GET", `${CC}/files/list?path=`);
  ok("viewer: the repository root shows ONLY the Documents folder", r.status === 200 && JSON.stringify(entryNames(r)) === '["documents"]', entryNames(r));
  r = await docR.dev.call("GET", `${CC}/files/list?path=documents`);
  ok("viewer: can open the Documents folder", r.status === 200 && ["README.md", "contracts", "letters", "policies"].every((n) => entryNames(r).includes(n)), entryNames(r));
  r = await docR.dev.call("GET", `${CC}/files/read?path=documents/contracts/partner.md`);
  ok("viewer: can read a document, but not edit it", r.status === 200 && r.data.content.includes("Partner agreement") && r.data.canEdit === false, r.status);
  const markA = calls.length;
  for (const pth of ["README.md", "src/client/pages/Home.tsx", "docs/guide.md"]) {
    r = await docR.dev.call("GET", `${CC}/files/read?path=${pth}`);
    ok(`viewer: project file ${pth} is refused (403)`, r.status === 403, r.status);
  }
  for (const pth of ["src", "docs", "src/client"]) {
    r = await docR.dev.call("GET", `${CC}/files/list?path=${pth}`);
    ok(`viewer: project folder ${pth} is refused (403)`, r.status === 403, r.status);
  }
  ok("GitHub was never asked for any of those project files", !calls.slice(markA).some((c2) => /contents\/(README\.md|src|docs)/.test(c2)), calls.slice(markA));
  const dRd = await docR.dev.call("GET", `${CC}/files/read?path=documents/README.md`);
  r = await docR.dev.call("PUT", `${CC}/files/write`, { path: "documents/README.md", content: "# changed\n", sha: dRd.data.sha });
  ok("viewer: saving a document is refused (403)", r.status === 403, r);
  r = await docR.dev.call("POST", `${CC}/files/create`, { path: "documents/letters/viewer-try.md", content: "x" });
  ok("viewer: adding a document is refused (403)", r.status === 403, r);

  r = await docW.dev.call("GET", `${CC}/files/config`);
  ok("editor: config says it may add and edit documents", r.status === 200 && r.data.canCreateDocuments === true && r.data.canWrite === true && r.data.canReadFiles === false, r.data);
  r = await docW.dev.call("GET", `${CC}/files/list?path=`);
  ok("editor: the root shows only the Documents folder", JSON.stringify(entryNames(r)) === '["documents"]', entryNames(r));
  const beforeCommits = commits.length;
  const letterRd = await docW.dev.call("GET", `${CC}/files/read?path=documents/letters/outreach.md`);
  ok("editor: can open a document for editing", letterRd.status === 200 && letterRd.data.canEdit === true, letterRd.data);
  r = await docW.dev.call("PUT", `${CC}/files/write`, { path: "documents/letters/outreach.md", content: "# Outreach letter v2\n", sha: letterRd.data.sha, message: "Improve the letter" });
  ok("editor: saves a document", r.status === 200 && commits.length === beforeCommits + 1, r);
  ok("…as a commit on the REVIEW branch, main untouched", commits.at(-1).path === "documents/letters/outreach.md" && commits.at(-1).branch === "admin-edits" && repo.get("documents/letters/outreach.md").content.toString() === "# Outreach letter\n");
  r = await docW.dev.call("POST", `${CC}/files/create`, { path: "documents/letters/new-letter.md", content: "# New letter\n", message: "Add a letter" });
  ok("editor: adds a NEW document (201)", r.status === 201 && r.data.path === "documents/letters/new-letter.md", r);
  ok("…it exists on the review branch only", branches.get("admin-edits").has("documents/letters/new-letter.md") && !repo.has("documents/letters/new-letter.md") && commits.at(-1).created === true && commits.at(-1).branch === "admin-edits", commits.at(-1));
  r = await docW.dev.call("GET", `${CC}/files/read?path=documents/letters/new-letter.md`);
  ok("…and shows up straight away in the Documents view", r.status === 200 && r.data.content === "# New letter\n" && r.data.viewing === "admin-edits", r.data);
  r = await docW.dev.call("POST", `${CC}/files/create`, { path: "documents/letters/new-letter.md", content: "overwrite!" });
  ok("editor: can't 'create' over an existing document (409)", r.status === 409, r);
  ok("…the existing one is unchanged", branches.get("admin-edits").get("documents/letters/new-letter.md").content.toString() === "# New letter\n");
  for (const pth of ["src/client/pages/New.tsx", "docs/new.md", "documents/x.exe", "documents/../src/worker/x.md", "documents/has space.md", "documents/a/b/c/d.md", "README.md", "Documents/x.md"]) {
    r = await docW.dev.call("POST", `${CC}/files/create`, { path: pth, content: "x" });
    ok(`editor: can't create ${pth} (400)`, r.status === 400, r.status);
  }
  r = await docW.dev.call("GET", `${CC}/files/read?path=src/client/pages/Home.tsx`);
  ok("editor: still can't read project files (403)", r.status === 403, r.status);
  const homeRd2 = await owner.call("GET", `${CC}/files/read?path=src/client/pages/Home.tsx`);
  r = await docW.dev.call("PUT", `${CC}/files/write`, { path: "src/client/pages/Home.tsx", content: "// x\n", sha: homeRd2.data.sha });
  ok("editor: can't change project files (403)", r.status === 403, r.status);

  r = await fileDev.dev.call("GET", `${CC}/files/list?path=`);
  ok("project-files developer: the Documents folder is NOT in the list", r.status === 200 && !entryNames(r).includes("documents") && entryNames(r).includes("src"), entryNames(r));
  r = await fileDev.dev.call("GET", `${CC}/files/read?path=documents/contracts/partner.md`);
  ok("…can't read a contract (403)", r.status === 403, r.status);
  r = await fileDev.dev.call("GET", `${CC}/files/list?path=documents`);
  ok("…can't list the folder (403)", r.status === 403, r.status);
  r = await fileDev.dev.call("PUT", `${CC}/files/write`, { path: "documents/README.md", content: "x", sha: dRd.data.sha });
  ok("…can't edit a document even with files.write (403)", r.status === 403, r.status);
  r = await fileDev.dev.call("POST", `${CC}/files/create`, { path: "documents/letters/sneaky.md", content: "x" });
  ok("…can't add one either (403)", r.status === 403, r.status);
  ok("nothing sneaky reached the repository", !branches.get("admin-edits").has("documents/letters/sneaky.md") && !branches.get("admin-edits").has("documents/letters/viewer-try.md"));

  r = await owner.call("GET", `${CC}/files/list?path=`);
  ok("owner: sees the project AND the Documents folder", entryNames(r).includes("documents") && entryNames(r).includes("src"), entryNames(r));
  r = await owner.call("POST", `${CC}/files/create`, { path: "documents/policies/owner-note.md", content: "# Note\n" });
  ok("owner: can add a document", r.status === 201, r);
  const audits = rows("SELECT action, meta FROM audit_log WHERE action IN ('files.create', 'files.write_denied') ORDER BY created_at");
  ok("creations are audited, and every refusal says why", audits.some((a) => a.action === "files.create") && audits.some((a) => a.action === "files.write_denied" && /no_documents_write/.test(a.meta)), audits.length);
  ok("every commit of this whole run went to the review branch, none to main", commits.every((c2) => c2.branch === "admin-edits"), commits.map((c2) => c2.branch));

  r = await owner.call("GET", `${CC}/team`);
  const memberPerms = (email) => r.data.members.find((m) => m.email === email)?.permissions;
  ok("the Team page shows who holds the document permissions", JSON.stringify(memberPerms("docs.r@test.local")) === '["documents.read"]' && JSON.stringify(memberPerms("docs.w@test.local")) === '["documents.read","documents.write"]', r.data.members?.map((m) => [m.email, m.permissions]));
}

function bad2() {
  return "%252e%252e%252fsecrets";
}

try {
  await main();
} catch (e) {
  fail++;
  console.error("\nTEST CRASHED:", e);
} finally {
  stop();
  fs.rmSync(STATE, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
