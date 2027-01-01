/**
 * Black-box test for blocking somebody in a group: their chat messages and "how was it" sentences disappear for the person who blocked them,
 * that person hears nothing more about what they do, nobody else notices anything, and the limits hold.
 * Runs against a running LOCAL Worker with a seeded database, like guests.mjs:
 *   BASE=http://127.0.0.1:8787 node tests/blocking.mjs
 */
import { execFileSync } from "node:child_process";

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
function sql(command) {
  const win = process.platform === "win32";
  const out = execFileSync(win ? "npx.cmd" : "npx", ["wrangler", "d1", "execute", "vibin-db", "--local", "--json", "--command", command], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: win });
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

function client() {
  const jar = new Map();
  const call = async (method, path, body) => {
    const h = { "content-type": "application/json" };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") h["x-vibin-csrf"] = jar.get("vibin_csrf") ?? "";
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
  return call;
}
const uniq = () => Math.random().toString(36).slice(2, 10);

async function account(name) {
  const api = client();
  const r = await api("POST", "/auth/signup", { email: `${name.toLowerCase()}-${uniq()}@example.com`, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error(`signup failed: ${JSON.stringify(r.json)}`);
  api.id = r.json.user.id;
  return api;
}
const SETTINGS = { categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50, budgetBand: "any", dateMode: "specific", dateSpecific: Math.floor(Date.now() / 1000) + 3 * 86400, timeBand: "evening", timeSpecific: null };

const bodiesOf = async (api, gid) => (await api("GET", `/groups/${gid}/messages`)).json.messages.filter((m) => m.kind === "text").map((m) => m.body);
const systemOf = async (api, gid) => (await api("GET", `/groups/${gid}/messages`)).json.messages.filter((m) => m.kind === "system").length;
const chatNotes = async (api) => (await api("GET", "/me/notifications")).json.notifications.filter((n) => n.kind === "message");

async function run() {
  console.log(`\nVIBIN blocking test → ${BASE}\n`);
  const ann = await account("Ann");
  const ben = await account("Ben");
  const cleo = await account("Cleo");
  const g = (await ann("POST", "/groups", { name: `Blok ${uniq()}` })).json.group;
  await ann("PUT", `/groups/${g.id}/settings`, SETTINGS);
  await ann("POST", `/groups/${g.id}/start`, {});
  await ben("POST", `/invites/${g.inviteCode}/join`, {});
  await cleo("POST", `/invites/${g.inviteCode}/join`, {});

  await ben("POST", `/groups/${g.id}/messages`, { body: "Hallo van Ben" });
  await cleo("POST", `/groups/${g.id}/messages`, { body: "Hallo van Cleo" });
  ok("before blocking Ann reads everybody", (await bodiesOf(ann, g.id)).join("|").includes("Hallo van Ben") && (await bodiesOf(ann, g.id)).join("|").includes("Hallo van Cleo"));
  ok("and Ann was notified about Ben's message", (await chatNotes(ann)).some((n) => n.title.startsWith("Ben")));
  ok("nobody has blocked anyone yet", (await ann("GET", "/me/blocks")).json.blocks.length === 0);

  /* ---- the limits ---- */
  ok("you cannot block yourself", (await ann("POST", "/me/blocks", { userId: ann.id })).status === 400);
  const stranger = await account("Vreemde");
  ok("you cannot block somebody you never shared a group with (looks like not found)", (await ann("POST", "/me/blocks", { userId: stranger.id })).status === 404);
  ok("nor an id that does not exist", (await ann("POST", "/me/blocks", { userId: "does-not-exist" })).status === 404);
  ok("a bad request is refused", (await ann("POST", "/me/blocks", {})).status === 400);
  ok("none of that blocked anybody", (await ann("GET", "/me/blocks")).json.blocks.length === 0);

  /* ---- blocking ---- */
  const done = await ann("POST", "/me/blocks", { userId: ben.id });
  ok("Ann blocks Ben", done.status === 200, done);
  ok("blocking again changes nothing", (await ann("POST", "/me/blocks", { userId: ben.id })).status === 200 && (await ann("GET", "/me/blocks")).json.blocks.length === 1);
  const list = (await ann("GET", "/me/blocks")).json.blocks;
  ok("the list shows Ben by name", list.length === 1 && list[0].id === ben.id && list[0].displayName === "Ben" && typeof list[0].blockedAt === "number", list);
  const mine = (await bodiesOf(ann, g.id)).join("|");
  ok("Ann no longer reads Ben", !mine.includes("Hallo van Ben") && mine.includes("Hallo van Cleo"), mine);
  ok("system messages stay in Ann's chat", (await systemOf(ann, g.id)) >= 1);
  ok("what Ben sent before is gone from Ann's notifications", !(await chatNotes(ann)).some((n) => n.title.startsWith("Ben")), await chatNotes(ann));
  ok("Ben still reads everything, including his own", (await bodiesOf(ben, g.id)).join("|").includes("Hallo van Ben") && (await bodiesOf(ben, g.id)).join("|").includes("Hallo van Cleo"));
  ok("Cleo notices nothing", (await bodiesOf(cleo, g.id)).join("|").includes("Hallo van Ben"));
  ok("Ben is not told (nothing new in his notifications about it)", !(await ben("GET", "/me/notifications")).json.notifications.some((n) => /block/i.test(`${n.kind} ${n.title}`)));

  await ben("POST", `/groups/${g.id}/messages`, { body: "Nog een bericht van Ben" });
  await cleo("POST", `/groups/${g.id}/messages`, { body: "Nog een bericht van Cleo" });
  ok("a new message from Ben stays out of Ann's chat", !(await bodiesOf(ann, g.id)).join("|").includes("Nog een bericht van Ben"));
  ok("Ann hears nothing about Ben's new message", !(await chatNotes(ann)).some((n) => n.title.startsWith("Ben")));
  ok("but she does hear about Cleo's", (await chatNotes(ann)).some((n) => n.title.startsWith("Cleo") && n.body.includes("Nog een bericht van Cleo")));
  ok("Cleo does hear about Ben's message (blocking is private)", (await chatNotes(cleo)).some((n) => n.title.startsWith("Ben") && n.body.includes("Nog een bericht van Ben")));

  /* ---- in the member list ---- */
  const seenByAnn = (await ann("GET", `/groups/${g.id}`)).json.group.members;
  ok("Ann's member list marks Ben (and only Ben) as blocked by her", seenByAnn.find((m) => m.id === ben.id)?.blockedByYou === true && seenByAnn.filter((m) => m.blockedByYou).length === 1, seenByAnn.map((m) => [m.displayName, m.blockedByYou]));
  ok("Ben is still a member who counts", seenByAnn.find((m) => m.id === ben.id)?.status === "active");
  const seenByBen = (await ben("GET", `/groups/${g.id}`)).json.group.members;
  ok("nobody else sees the mark", seenByBen.every((m) => m.blockedByYou === undefined));

  /* ---- "how was it": the sentence of somebody you blocked is left out, the thumbs still count ---- */
  const cardIds = (await ann("GET", `/groups/${g.id}/swipe`)).json.queue.map((c) => c.activity.id);
  for (const p of [ann, ben, cleo]) await p("POST", `/groups/${g.id}/swipe`, { activityId: cardIds[0], value: "like" });
  let plan = (await ann("GET", `/groups/${g.id}/plans`)).json.plans[0];
  if (!plan) {
    const dm = (await ann("GET", `/groups/${g.id}/date-match`)).json;
    for (const p of [ann, ben, cleo]) await p("POST", `/groups/${g.id}/date-match/vote`, { optionId: dm.options[0].id, value: "yes" });
    plan = (await ann("GET", `/groups/${g.id}/plans`)).json.plans[0];
  }
  ok("the group has a plan to review", !!plan);
  if (plan) {
    sql(`UPDATE plans SET starts_at = unixepoch() - 86400 WHERE id='${plan.id}'`);
    ok("Ben answers with a sentence", (await ben("POST", `/plans/${plan.id}/review`, { outcome: "yes", thumb: "up", comment: "Sentence from Ben" })).status === 201);
    ok("Cleo answers with a sentence", (await cleo("POST", `/plans/${plan.id}/review`, { outcome: "yes", thumb: "up", comment: "Sentence from Cleo" })).status === 201);
    const forAnn = (await ann("GET", `/groups/${g.id}/reviews`)).json.past[0];
    const forCleo = (await cleo("GET", `/groups/${g.id}/reviews`)).json.past[0];
    ok("Ann does not see Ben's sentence, but sees Cleo's", forAnn.comments.map((c) => c.text).join("|") === "Sentence from Cleo", forAnn);
    ok("the thumbs of both still count", forAnn.up === 2, forAnn);
    ok("Cleo sees both sentences", forCleo.comments.length === 2, forCleo);
  }

  /* ---- what we hold on a person ---- */
  const dump = (await ann("GET", "/me/export")).json;
  ok("the download lists the people Ann blocked", Array.isArray(dump.blockedPeople) && dump.blockedPeople.length === 1 && dump.blockedPeople[0].blockedId === ben.id, dump.blockedPeople);

  /* ---- guests cannot use it (they have no chat) ---- */
  const guestHost = await account("Host");
  const g2 = (await guestHost("POST", "/groups", { name: `Gast ${uniq()}` })).json.group;
  await guestHost("PUT", `/groups/${g2.id}/settings`, SETTINGS);
  await guestHost("POST", `/groups/${g2.id}/start`, {});
  const guest = client();
  await guest("POST", `/public/invites/${g2.inviteCode}/join`, { name: "Gast", acceptedTerms: true });
  ok("a guest cannot block (and has no chat)", (await guest("POST", "/me/blocks", { userId: guestHost.id })).status === 403);

  /* ---- unblocking ---- */
  ok("Ann unblocks Ben", (await ann("DELETE", `/me/blocks/${ben.id}`)).status === 200);
  ok("Ann reads Ben again, old and new", (await bodiesOf(ann, g.id)).join("|").includes("Hallo van Ben") && (await bodiesOf(ann, g.id)).join("|").includes("Nog een bericht van Ben"));
  ok("the list is empty again", (await ann("GET", "/me/blocks")).json.blocks.length === 0);
  ok("Ann sees Ben's sentence again", (await ann("GET", `/groups/${g.id}/reviews`)).json.past[0].comments.length === 2);
  ok("unblocking somebody who was not blocked is fine", (await ann("DELETE", `/me/blocks/${cleo.id}`)).status === 200);

  /* ---- a deleted account takes the block with it ---- */
  await ann("POST", "/me/blocks", { userId: cleo.id });
  ok("Ann blocks Cleo", (await ann("GET", "/me/blocks")).json.blocks.length === 1);
  await cleo("POST", "/me/delete", { password: "supersecret123" });
  ok("when Cleo deletes her account the block is gone too", (await ann("GET", "/me/blocks")).json.blocks.length === 0);
  ok("and nothing is left in the table", sql(`SELECT count(*) AS n FROM user_blocks WHERE blocked_id='${cleo.id}' OR blocker_id='${cleo.id}'`)[0].n === 0);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
