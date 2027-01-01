/**
 * "Can a team member get at what is only the owner's?" — black-box, on a throw-away local copy (never production).
 *
 * The most powerful team member there can be (role beheerder, EVERY permission ticked, including "manage the team") is put against every
 * admin route the code has (the list comes from the code itself, tests/helpers/dump-routes.ts) and against the secrets of the site:
 *
 *   [1] every route group is classified here, by hand, as "owner only" or "can be handed to a team member": a new route group fails
 *       this test until somebody decides on purpose (the owner's list below is written independently of lib/admin-rbac.ts).
 *   [2] every owner-only route answers 403, for that team member, for a developer with one permission, and 401 for nobody signed in.
 *   [3] the team member's own areas do work (so the 403s above are not just a broken login).
 *   [4] no answer to the team member contains a secret: the site's keys (made-up values are set for this test), the owner's authenticator
 *       secret, the owner's password hash, the owner's e-mail address (the team list hides it).
 *   [5] climbing: nobody can give out "manage the team", change their own rights or the owner's, suspend the owner, or hand out more than they hold.
 *   [6] a paused team member is locked out at once, and a removed one too.
 *   [7] a safety back-up is made when somebody gets access, and before a list is wiped.
 *
 *   node tests/team-security.mjs
 */
import { execFileSync } from "node:child_process";
import { createHarness, CC, PW, totp } from "./helpers/harness.mjs";

const IS_WIN = process.platform === "win32";
const SENT = { maps: "SENTINEL_MAPS_KEY_91bcd2", recovery: "SENTINEL_RECOVERY_77def1" };
const ENC_KEY = "ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="; // the harness's ENCRYPTION_KEY
const h = createHarness({ port: Number(process.env.PORT ?? 8897), extraVars: [`GOOGLE_MAPS_API_KEY:${SENT.maps}`, `OWNER_RECOVERY_SECRET:${SENT.recovery}`] });
const { ok, BASE, sleep } = h;
const ALL = ["catalogue", "support", "events", "files.read", "files.write", "documents.read", "documents.write", "storage.read", "storage.write", "partners.read", "partners.write", "contracts.read", "contracts.write", "finance.read", "finance.write", "team.manage"];

const routes = JSON.parse(
  execFileSync(IS_WIN ? "npx.cmd" : "npx", ["tsx", "--tsconfig", "tsconfig.worker.json", "tests/helpers/dump-routes.ts"], { encoding: "utf8", maxBuffer: 50_000_000, shell: IS_WIN, stdio: ["ignore", "pipe", "pipe"] }),
).filter((r) => r.path.startsWith("/api/admin/cc"));
const fill = (p, v = "x1") =>
  p
    .replace(/:[A-Za-z]+\{([^}]*)\}/g, (_m, re) => (/^[\w|-]+$/.test(re) ? re.split("|")[0] : "avatars/x1"))
    .replace(/:[A-Za-z]+/g, v)
    .replace(/\/\*$/, "/x");
const isWrite = (r) => ["POST", "PUT", "PATCH", "DELETE"].includes(r.method);
const seg = (p) => p.split("/")[4] ?? "";

/** What is the owner's alone, written down here by hand (not read from the code under test). */
const OWNER_ONLY = new Set(["developer", "milestone-rules", "team-log", "audit", "backups", "communications", "contacts", "database", "errors", "flags", "funnel", "groups", "guest-stats", "reviews", "outreach", "overview", "providers", "quality", "rank-explain", "retention", "search", "settings", "signups", "stats", "swipe", "sysinfo", "system", "users", "vault"]);
/** What every person who works in the admin gets, with no permission needed (and nothing else): the milestone celebrations, which carry no numbers. */
const EVERY_STAFF = new Set(["milestones"]);
/** What the owner may hand to a team member, one permission at a time. */
const HANDED_OUT = new Set(["activities", "categories", "contracts", "data-quality", "deals", "event-sources", "events", "events-coverage", "files", "finance", "images", "partners", "rankings", "reports", "storage", "support", "team"]);
/** (the starter files and the point amounts are in handed-out groups, but those routes keep them for the owner) */
const ownerOnly = (r) => OWNER_ONLY.has(seg(r.path)) || r.path.startsWith("/api/admin/cc/files/access") || r.path === "/api/admin/cc/storage/starter-files" || r.path === "/api/admin/cc/deals/points-rules";
const BINARY = (r) => r.method === "PUT" && /\/(import|upload)$/.test(r.path);

async function call(client, r) {
  const p = fill(r.path);
  if (BINARY(r)) return client.call(r.method, p, "", { "content-type": "application/octet-stream" }, true);
  return client.call(r.method, p, isWrite(r) ? {} : undefined);
}

async function accept(owner, email, permissions, name) {
  const inv = await owner.call("POST", `${CC}/team/invite`, { email, permissions });
  const c = new h.Client();
  await c.call("POST", "/api/admin/auth/invite/accept", { token: inv.data.link.split("#").pop(), password: PW, displayName: name });
  const enr = await c.call("POST", "/api/admin/auth/mfa/enroll");
  await c.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(enr.data.secret) });
  return c;
}

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const ownerPasswordHash = h.rows("SELECT password_hash FROM users WHERE email = 'owner@test.local'")[0]?.password_hash;

  console.log("\n[7a] A safety back-up is made when somebody gets access");
  let list = await owner.call("GET", `${CC}/backups`);
  ok("before anybody is added there is no back-up yet", list.status === 200 && (list.data?.snapshots?.length ?? -1) === 0, list.text.slice(0, 120));
  const dev = await accept(owner, "all@test.local", ALL, "Everything");
  let safety = null;
  for (let i = 0; i < 20 && !safety; i++) {
    await sleep(700);
    safety = (await owner.call("GET", `${CC}/backups`)).data?.snapshots?.find((s) => s.kind === "pre_change");
  }
  ok("accepting the invitation made a safety back-up first (and says why)", !!safety && /toegang/.test(safety.note ?? "") && safety.status === "ok", safety);
  const team = (await owner.call("GET", `${CC}/team`)).data.members;
  const ownerId = team.find((m) => m.role === "owner").id;
  const devId = team.find((m) => m.email === "all@test.local").id;
  let r = await owner.call("PUT", `${CC}/users/${devId}/role`, { role: "admin" });
  ok("the owner makes this person a beheerder (admin) with every permission", r.status === 200, r.text);
  const few = await accept(owner, "few@test.local", ["catalogue"], "Few");
  await sleep(1500);
  list = await owner.call("GET", `${CC}/backups`);
  ok("a second person within hours does not make another one (the first is as good)", list.data.snapshots.filter((s) => s.kind === "pre_change").length === 1, list.data.snapshots.map((s) => s.kind));
  r = await dev.call("GET", `${CC}/team`);
  ok("(sanity) the beheerder is an admin with all permissions", r.status === 200 && r.data.you.role === "admin" && ALL.every((p) => r.data.you.permissions.includes(p)), r.data?.you);

  console.log("\n[1] Every route group is classified");
  const groups = [...new Set(routes.map((r) => seg(r.path)))];
  const unknown = groups.filter((g) => !OWNER_ONLY.has(g) && !HANDED_OUT.has(g) && !EVERY_STAFF.has(g));
  ok(`all ${groups.length} route groups (${routes.length} routes) are on the owner-only list, the hand-out list or the every-team-member list`, unknown.length === 0, unknown);
  const gone = [...OWNER_ONLY, ...HANDED_OUT, ...EVERY_STAFF].filter((g) => !groups.includes(g));
  ok("…and nothing on those lists is stale", gone.length === 0, gone);

  console.log("\n[2] The owner's routes are closed to a team member with every permission");
  const owners = routes.filter(ownerOnly);
  const bad = [];
  const badFew = [];
  const badAnon = [];
  for (const rt of owners) {
    const a = await call(dev, rt);
    if (a.status !== 403) bad.push(`${rt.method} ${rt.path} -> ${a.status}`);
    const b = await call(few, rt);
    if (b.status !== 403) badFew.push(`${rt.method} ${rt.path} -> ${b.status}`);
    const n = await fetch(BASE + fill(rt.path), { method: rt.method, headers: BINARY(rt) ? { "content-type": "application/octet-stream" } : { "content-type": "application/json" }, body: isWrite(rt) ? (BINARY(rt) ? "" : "{}") : undefined });
    if (n.status !== 401) badAnon.push(`${rt.method} ${rt.path} -> ${n.status}`);
  }
  ok(`${owners.length} owner-only routes: the beheerder with every permission gets 403 on all`, bad.length === 0, bad.slice(0, 10));
  ok(`…a developer with one permission gets 403 on all`, badFew.length === 0, badFew.slice(0, 10));
  ok(`…nobody signed in gets 401 on all`, badAnon.length === 0, badAnon.slice(0, 10));

  console.log("\n[3] Their own areas do work");
  const mine = routes.filter((r) => !ownerOnly(r) && r.method === "GET");
  const refused = [];
  let served = 0;
  const bodies = [];
  for (const rt of mine) {
    const a = await dev.call("GET", fill(rt.path));
    bodies.push(`${rt.path}\n${a.text}`);
    if (a.status === 403) refused.push(`${rt.path} -> 403`);
    else if (a.status < 500 || a.status === 503) served++;
  }
  ok(`a beheerder with every permission is not refused on the ${mine.length} routes of the areas handed to them`, refused.length === 0, refused.slice(0, 8));
  ok("…and those routes answer (no server errors)", served === mine.length, `${served}/${mine.length}`);
  const party = await few.call("GET", `${CC}/milestones`);
  const partySeen = await few.call("POST", `${CC}/milestones/seen`, {});
  const rules = await few.call("GET", `${CC}/milestone-rules`);
  const rulesPut = await few.call("PUT", `${CC}/milestone-rules`, { rules: { signups: [1] } });
  ok("the milestone party is for every team member, whatever they were given (and it carries no numbers)", party.status === 200 && partySeen.status === 200 && !/"value"|"count"|"total"/.test(party.text), [party.status, partySeen.status, party.text.slice(0, 120)]);
  ok("…but the numbers behind it and the rules to change them are the owner's alone", rules.status === 403 && rulesPut.status === 403, [rules.status, rulesPut.status]);
  const fewOwn = (await few.call("GET", `${CC}/activities`)).status;
  const fewOther = (await few.call("GET", `${CC}/support/tickets`)).status;
  ok("a developer with only the catalogue reaches the catalogue and not support", fewOwn === 200 && fewOther === 403, [fewOwn, fewOther]);

  console.log("\n[4] No answer contains a secret");
  for (const rt of owners.filter((x) => x.method === "GET")) bodies.push(`${rt.path}\n${(await dev.call("GET", fill(rt.path))).text}`);
  for (const p of [`${CC}/team`, "/api/admin/auth/session", `${CC}/activities?limit=50`, `${CC}/support/tickets`, `${CC}/partners`]) bodies.push(`${p}\n${(await dev.call("GET", p)).text}`);
  const all = bodies.join("\n");
  const ownerTotp = owner.totpSecret;
  const needles = { "the Google Maps key": SENT.maps, "the owner-recovery secret": SENT.recovery, "the encryption key": ENC_KEY, "the owner's authenticator secret": ownerTotp, "the owner's password hash": ownerPasswordHash, "a password hash column": "password_hash", "an authenticator column": "totp_secret", "the owner's e-mail address": "owner@test.local" };
  for (const [what, value] of Object.entries(needles)) ok(`${what} appears in none of the ${bodies.length} answers`, !!value && !all.includes(value), value ? undefined : "(needle missing)");
  ok("no answer carries a stack trace or an internal error", !/SQLITE_|D1_ERROR|node_modules|\bat [\w$.<>]+ \(.*:\d+:\d+\)/.test(all));

  console.log("\n[5] Climbing");
  r = await dev.call("POST", `${CC}/team/invite`, { email: "x1@test.local", permissions: ["team.manage"] });
  ok("a team manager cannot hand out \"manage the team\"", r.status === 403, r.text);
  r = await dev.call("PATCH", `${CC}/team/developers/${ownerId}`, { permissions: [] });
  ok("…cannot change the owner's rights", r.status >= 400 && r.status < 500, [r.status, r.text.slice(0, 100)]);
  r = await dev.call("DELETE", `${CC}/team/developers/${ownerId}`);
  ok("…cannot remove the owner", r.status >= 400 && r.status < 500, [r.status, r.text.slice(0, 100)]);
  r = await dev.call("PATCH", `${CC}/team/developers/${devId}`, { permissions: ALL });
  ok("…cannot change their own rights", r.status >= 400 && r.status < 500, [r.status, r.text.slice(0, 100)]);
  r = await dev.call("POST", `${CC}/users/${ownerId}/status`, { status: "suspended", reason: "coup" });
  ok("…cannot suspend the owner", r.status === 403, r.status);
  r = await dev.call("PUT", `${CC}/users/${devId}/role`, { role: "owner" });
  ok("…cannot make themselves the owner", r.status === 403, r.status);
  r = await dev.call("POST", `${CC}/users/${devId}/status`, { status: "active" });
  ok("…cannot even touch the user accounts", r.status === 403, r.status);
  const t2 = (await dev.call("GET", `${CC}/team`)).data;
  const seenOwner = t2.members.find((m) => m.role === "owner");
  ok("the team list does not show the owner's address or name to them", seenOwner && seenOwner.email === "" && seenOwner.displayName === "Owner", seenOwner);
  r = await dev.call("POST", `${CC}/team/invite`, { email: "sub@test.local", permissions: ["support"] });
  ok("a team manager can invite someone with what they themselves hold", r.status === 200 && !!r.data?.link, r.text);
  const sub = new h.Client();
  const a1 = await sub.call("POST", "/api/admin/auth/invite/accept", { token: r.data.link.split("#").pop(), password: PW, displayName: "Sub" });
  const enr = await sub.call("POST", "/api/admin/auth/mfa/enroll");
  const c1 = await sub.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(enr.data?.secret ?? "AAAA") });
  ok("(sanity) the person invited by the team manager can join", a1.status === 200 && enr.status === 200 && c1.status === 200, [a1.status, a1.text.slice(0, 160), enr.status, c1.status, c1.text.slice(0, 160)]);
  const subStatus = [(await sub.call("GET", `${CC}/support/tickets`)).status, (await sub.call("GET", `${CC}/signups`)).status, (await sub.call("GET", `${CC}/users`)).status, (await sub.call("GET", `${CC}/team`)).status];
  ok("…and that person has only that (support yes; signups, users, team no)", subStatus.join() === "200,403,403,403", subStatus);

  console.log("\n[6] Pausing and removing lock somebody out at once");
  r = await owner.call("POST", `${CC}/users/${devId}/status`, { status: "suspended", reason: "test" });
  ok("the owner pauses the beheerder", r.status === 200, r.text);
  const after = [(await dev.call("GET", `${CC}/activities`)).status, (await dev.call("GET", `${CC}/team`)).status, (await dev.call("GET", "/api/admin/auth/session")).data?.stage];
  ok("…who is out immediately: no more answers from any admin route, no session", after[0] >= 401 && after[0] <= 403 && after[1] >= 401 && after[1] <= 403 && (after[2] === "none" || after[2] === undefined), after);
  const t3 = (await owner.call("GET", `${CC}/team`)).data.members.find((m) => m.id === devId);
  ok("the team list shows them as paused (status suspended)", t3?.status === "suspended", t3?.status);
  r = await owner.call("POST", `${CC}/users/${devId}/status`, { status: "active" });
  ok("the owner can resume them", r.status === 200, r.text);
  const stillOut = (await dev.call("GET", `${CC}/activities`)).status;
  ok("…but the old session stays dead (they have to sign in again)", stillOut === 401, stillOut);
  r = await owner.call("DELETE", `${CC}/team/developers/${(await owner.call("GET", `${CC}/team`)).data.members.find((m) => m.email === "few@test.local").id}`);
  const removed = (await few.call("GET", `${CC}/activities`)).status;
  ok("removing the developer ends their access at once", r.status === 200 && removed === 401, [r.status, removed]);

  console.log("\n[7b] A safety back-up before a list is wiped");
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "user", confirm: "nee" });
  ok("wiping needs the word WISSEN", r.status === 400, r.status);
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "user", confirm: "WISSEN" });
  list = await owner.call("GET", `${CC}/backups`);
  ok("wiping works and a back-up of the last ten minutes exists (the one from earlier counts)", r.status === 200 && r.data?.ok === true && list.data.snapshots.some((s) => s.status === "ok" && Date.now() / 1000 - s.createdAt < 600), [r.text, list.data.snapshots.map((s) => s.createdAt)]);

  h.finish();
}

main().catch((e) => {
  console.error("CRASHED", e);
  h.stop();
  process.exit(1);
});
