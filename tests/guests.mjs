/**
 * Black-box test for voting without an account, "we are with N", the invite link, the personal link and the channels.
 * Runs against a running LOCAL Worker with a seeded database, like integration.mjs:
 *   BASE=http://127.0.0.1:8787 node tests/guests.mjs
 */
const BASE = (process.env.BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
let passed = 0;
let failed = 0;
function ok(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${extra !== undefined ? " " + JSON.stringify(extra).slice(0, 500) : ""}`);
  }
}

function client(extraHeaders = {}) {
  const jar = new Map();
  const call = async (method, path, body, headers = {}) => {
    const h = { "content-type": "application/json", ...extraHeaders, ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") h["x-vibin-csrf"] ??= jar.get("vibin_csrf") ?? "";
    const res = await fetch(`${BASE}/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };
  call.jar = jar;
  return call;
}

const uniq = () => Math.random().toString(36).slice(2, 10);

async function account(name, headers) {
  const api = client(headers);
  const email = `${name.toLowerCase()}-${uniq()}@example.com`;
  const r = await api("POST", "/auth/signup", { email, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error(`signup failed: ${JSON.stringify(r.json)}`);
  api.email = email;
  api.id = r.json.user.id;
  return api;
}

async function swipingGroup(owner, dateMode = "unknown") {
  const g = (await owner("POST", "/groups", { name: `Ploeg ${uniq()}` })).json.group;
  await owner("PUT", `/groups/${g.id}/settings`, {
    categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50,
    budgetBand: "any", dateMode, dateSpecific: null, timeBand: "unknown", timeSpecific: null,
  });
  await owner("POST", `/groups/${g.id}/start`, {});
  return (await owner("GET", `/groups/${g.id}`)).json.group;
}

const cards = async (api, gid) => (await api("GET", `/groups/${gid}/swipe`)).json.queue.map((c) => c.activity.id);
const vote = (api, gid, activityId, value = "like") => api("POST", `/groups/${gid}/swipe`, { activityId, value });
const matchesOf = async (api, gid) => (await api("GET", `/groups/${gid}/matches`)).json.matches;

async function guest(code, name) {
  const api = client();
  const r = await api("POST", `/public/invites/${code}/join`, { name });
  if (r.status !== 201) throw new Error(`guest join failed: ${r.status} ${JSON.stringify(r.json)}`);
  api.groupId = r.json.groupId;
  return api;
}

async function run() {
  console.log(`\nVIBIN guest test → ${BASE}\n`);
  const sam = await account("Sam");
  const g = await swipingGroup(sam);
  const code = g.inviteCode;

  const anon = client();
  const preview = await anon("GET", `/public/invites/${code}`);
  ok("invite preview works without an account", preview.status === 200 && preview.json.invite.inviterName === "Sam" && preview.json.invite.groupName === g.name, preview);
  ok("preview shows no member data", !JSON.stringify(preview.json).includes("@"));
  ok("opening the link can be counted", (await anon("POST", `/public/invites/${code}/open`, {})).status === 200);
  ok("a bad code is not found", (await anon("GET", `/public/invites/ZZZZZZZZ`)).status === 404);
  ok("a name is required", (await anon("POST", `/public/invites/${code}/join`, {})).status === 400);
  const evil = await fetch(`${BASE}/api/public/invites/${code}/join`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: '{"name":"Evil"}' });
  ok("another website cannot join for someone", evil.status === 403);

  const noor = await guest(code, "Noor");
  const me = (await noor("GET", "/auth/session")).json.user;
  ok("a guest session is a guest, with no e-mail shown", me.isGuest === true && me.email === "" && me.displayName === "Noor", me);
  const view = (await noor("GET", `/groups/${g.id}`)).json.group;
  ok("a guest sees the group but not the invite link", view.name === g.name && view.inviteCode === null && view.inviteUrl === null);
  ok("a guest does not see how others came in", view.members.every((m) => m.joinedVia === undefined));

  // what a guest may not do
  const forbidden = [
    ["POST", "/groups", { name: "Mine" }],
    ["PUT", `/groups/${g.id}/settings`, {}],
    ["PUT", `/groups/${g.id}/expected`, { expected: 2 }],
    ["POST", `/groups/${g.id}/invite/renew`, {}],
    ["POST", `/groups/${g.id}/start`, {}],
    ["POST", `/groups/${g.id}/swipe/reset`, {}],
    ["DELETE", `/groups/${g.id}`],
    ["PATCH", `/groups/${g.id}/members/${sam.id}`, { status: "removed" }],
    ["GET", `/groups/${g.id}/messages`],
    ["POST", `/groups/${g.id}/messages`, { body: "hoi" }],
    ["POST", `/groups/${g.id}/date-match/options`, { startsAt: 2000000000 }],
    ["PATCH", "/me", { displayName: "X Y" }],
    ["PATCH", "/me/password", { currentPassword: "!", newPassword: "supersecret123" }],
    ["PATCH", "/me/email", { currentPassword: "!", newEmail: "a@b.be" }],
    ["GET", `/invites/${code}`],
    ["GET", "/support"],
    ["GET", "/activities"],
  ];
  for (const [m, p, b] of forbidden) {
    const r = await noor(m, p, b);
    ok(`guest refused: ${m} ${p.replace(g.id, ":g").replace(sam.id, ":u")}`, r.status === 403, r);
  }
  ok("guest has no admin access", (await noor("GET", "/admin/cc/guest-stats")).status === 401);
  const other = await swipingGroup(await account("Otto"));
  ok("guest cannot open another group", (await noor("GET", `/groups/${other.id}`)).status === 403);
  ok("guest cannot swipe in another group", (await vote(noor, other.id, "x")).status === 403);
  ok("guest write without CSRF token is refused", (await noor("POST", `/groups/${g.id}/swipe`, {}, { "x-vibin-csrf": "nope" })).status === 403);

  // counting after 5 swipes
  const deck = await cards(sam, g.id);
  await sam("PUT", `/groups/${g.id}/expected`, { expected: 2 });
  await vote(sam, g.id, deck[0]);
  ok("'we are with 2': no match while the guest does not count yet", (await matchesOf(sam, g.id)).length === 0);
  for (let i = 0; i < 4; i++) await vote(noor, g.id, deck[i]);
  ok("4 swipes: still not counting", (await sam("GET", `/groups/${g.id}`)).json.group.countingCount === 1 && (await matchesOf(sam, g.id)).length === 0);
  const fifth = await vote(noor, g.id, deck[4]);
  ok("5th swipe: counts, and the card both liked matches at once", fifth.json.newMatch?.activity.id === deck[0], fifth.json);
  const mem = (await sam("GET", `/groups/${g.id}`)).json.group.members.find((m) => m.displayName === "Noor");
  ok("organiser sees label, progress and counting", mem.joinedVia === "guest" && mem.lastVia === "guest" && mem.swiped === 5 && mem.counts === true, mem);

  // date vote and plan
  const dm = (await noor("GET", `/groups/${g.id}/date-match`)).json;
  await noor("POST", `/groups/${g.id}/date-match/vote`, { optionId: dm.options[0].id, value: "yes" });
  const done = await sam("POST", `/groups/${g.id}/date-match/vote`, { optionId: dm.options[0].id, value: "yes" });
  ok("guest can vote on the date and see the plan", done.json.completed === true && (await noor("GET", `/groups/${g.id}/plans`)).json.plans.length === 1, done.json);

  // "we are with N" lowered -> recalculated; removal -> recalculated
  const g2 = await swipingGroup(sam);
  const d2 = await cards(sam, g2.id);
  await sam("PUT", `/groups/${g2.id}/expected`, { expected: 3 });
  const lo = await guest(g2.inviteCode, "Lo");
  await vote(sam, g2.id, d2[0]);
  for (let i = 0; i < 5; i++) await vote(lo, g2.id, d2[i]);
  ok("N=3 with 2 counting: no match", (await matchesOf(sam, g2.id)).length === 0);
  await sam("PUT", `/groups/${g2.id}/expected`, { expected: null });
  ok("N removed: the match appears", (await matchesOf(sam, g2.id)).length === 1);

  const g3 = await swipingGroup(sam);
  const d3 = await cards(sam, g3.id);
  const a = await guest(g3.inviteCode, "Jules");
  const b = await guest(g3.inviteCode, "Jules");
  for (let i = 0; i < 5; i++) await vote(a, g3.id, d3[i]);
  for (let i = 0; i < 5; i++) await vote(b, g3.id, d3[i], "nope");
  await vote(sam, g3.id, d3[0]);
  const members3 = (await sam("GET", `/groups/${g3.id}`)).json.group.members;
  ok("a second Jules gets another colour", members3.filter((m) => m.displayName === "Jules").some((m) => m.tone === 1), members3);
  const bId = members3.filter((m) => m.displayName === "Jules").sort((x, y) => x.joinedAt - y.joinedAt)[1];
  const bUser = (await b("GET", "/auth/session")).json.user.id;
  ok("a nope blocks the match", (await matchesOf(sam, g3.id)).length === 0 && !!bId);
  await sam("PATCH", `/groups/${g3.id}/members/${bUser}`, { status: "removed" });
  ok("removing that person makes the match", (await matchesOf(sam, g3.id)).length === 1);
  ok("a removed guest is out", (await b("GET", `/groups/${g3.id}`)).status === 403);
  ok("and cannot walk back in through the link", (await b("POST", `/public/invites/${g3.inviteCode}/join`, {})).status === 403);

  // withdraw the link
  const renewed = (await sam("POST", `/groups/${g3.id}/invite/renew`, {})).json.group;
  ok("withdrawing gives a new code", renewed.inviteCode && renewed.inviteCode !== g3.inviteCode);
  ok("the old link no longer works", (await client()("POST", `/public/invites/${g3.inviteCode}/join`, { name: "Late" })).status === 400);

  // personal link
  const link = (await noor("POST", "/guest/link", {})).json.url;
  const token = link.split("#")[1];
  ok("personal link has a long secret after #", link.includes("/terug#") && token.length >= 40, link);
  const elsewhere = client();
  const back = await elsewhere("POST", "/public/guest/resume", { token });
  ok("another browser signs in with it", back.status === 200 && (await elsewhere("GET", "/auth/session")).json.user.displayName === "Noor", back);
  const busy = await guest(code, "Busy");
  ok("someone else's link does not silently take over a browser", (await busy("POST", "/public/guest/resume", { token })).status === 409);
  ok("unless they say so", (await busy("POST", "/public/guest/resume", { token, replace: true })).status === 200);
  ok("a wrong code does not", (await client()("POST", "/public/guest/resume", { token: "x".repeat(40) })).status === 404);
  ok("guest can leave an e-mail address", (await noor("POST", "/guest/email", { email: `noor-${uniq()}@example.com`, lang: "nl" })).status === 200);
  ok("but not a fake .invalid one for an account", (await noor("POST", "/auth/signup", { email: "x@gast.invalid", password: "supersecret123", displayName: "Noor" })).status === 400);

  // guest -> account keeps groups and votes
  const email = `noor-${uniq()}@example.com`;
  const up = await noor("POST", "/auth/signup", { email, password: "supersecret123", displayName: "Noor" });
  ok("guest makes an account and stays the same person", up.status === 201 && up.json.user.isGuest === false, up);
  ok("groups and votes stayed", (await noor("GET", "/groups")).json.groups.length === 1 && (await noor("GET", `/groups/${g.id}/swipe`)).json.swipedByYou === 5);
  ok("the personal link stopped working", (await client()("POST", "/public/guest/resume", { token })).status === 404);
  ok("the old browser with the link is signed out", (await elsewhere("GET", "/auth/session")).json.user === null);

  // guest signs in to an existing account: votes move over
  const tom = await account("Tom");
  const g4 = await swipingGroup(sam);
  const d4 = await cards(sam, g4.id);
  const tg = await guest(g4.inviteCode, "Tom");
  await vote(tg, g4.id, d4[0]);
  const login = await tg("POST", "/auth/login", { email: tom.email, password: "supersecret123" });
  ok("guest logs in to an existing account", login.status === 200 && login.json.user.id === tom.id, login);
  const after = (await sam("GET", `/groups/${g4.id}`)).json.group.members;
  ok("the group has Tom once, with the guest's vote", after.length === 2 && after.find((m) => m.id === tom.id)?.swiped === 1, after);

  // app channel and delete
  const appUser = await account("Ap", { "x-vibin-client": "mobile" });
  await appUser("POST", `/invites/${g4.inviteCode}/join`, {});
  ok("the app is recorded as app", (await sam("GET", `/groups/${g4.id}`)).json.group.members.find((m) => m.id === appUser.id)?.joinedVia === "app");
  const del = await guest(g4.inviteCode, "Weg");
  ok("a guest can delete their data", (await del("POST", "/guest/delete", {})).status === 200 && (await del("GET", "/auth/session")).json.user === null);
  ok("and is gone from the member list", !(await sam("GET", `/groups/${g4.id}`)).json.group.members.some((m) => m.displayName === "Weg"));
  const chat = (await sam("GET", `/groups/${g4.id}/messages`)).json.messages.map((m) => m.body).join(" ");
  ok("and the name is gone from the group's messages", !chat.includes("Weg"));

  // "I am at least 13 and accept the terms" is on record: when, and which version of the texts (visible in the person's own data download)
  const agreed = client();
  const agreedEmail = `agreed-${uniq()}@example.com`;
  ok("signing up with the box unticked is refused", (await client()("POST", "/auth/signup", { email: `no-${uniq()}@example.com`, password: "supersecret123", displayName: "Nee", acceptedTerms: false })).status === 400);
  ok("signing up with the box ticked works", (await agreed("POST", "/auth/signup", { email: agreedEmail, password: "supersecret123", displayName: "Akkoord", acceptedTerms: true })).status === 201);
  const agreedUser = (await agreed("GET", "/me/export")).json.user;
  ok("the time and version are kept for an account", typeof agreedUser.termsAcceptedAt === "number" && Math.abs(agreedUser.termsAcceptedAt - Date.now() / 1000) < 120 && /^\d{4}-\d{2}-\d{2}$/.test(agreedUser.termsVersion), agreedUser);
  const older = await account("Oud"); // an older copy of the page does not send the box yet: still works, nothing recorded
  const olderUser = (await older("GET", "/me/export")).json.user;
  ok("an older page without the box still works, with nothing recorded", olderUser.termsAcceptedAt === null && olderUser.termsVersion === null, olderUser);
  const starter = client();
  const host = await account("Gastheer");
  const gStart = await swipingGroup(host);
  await starter("POST", `/public/invites/${gStart.inviteCode}/join`, { name: "Begint", acceptedTerms: true });
  const starterUser = (await starter("GET", "/me/export")).json.user;
  ok("a guest who starts through a link is on record too", typeof starterUser.termsAcceptedAt === "number" && typeof starterUser.termsVersion === "string", starterUser);

  // the organiser deletes their account: a guest never becomes the organiser
  const boss = await account("Boss");
  const g5 = await swipingGroup(boss);
  const early = await guest(g5.inviteCode, "Early");
  const heir = await account("Heir");
  await heir("POST", `/invites/${g5.inviteCode}/join`, {});
  await boss("POST", "/me/delete", { password: "supersecret123" });
  const after5 = (await heir("GET", `/groups/${g5.id}`)).json.group;
  ok("an account member takes over, not the guest", after5.isCreator === true && (await early("GET", `/groups/${g5.id}`)).json.group.isCreator === false, after5);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
