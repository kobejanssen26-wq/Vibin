/**
 * Black-box test for rounds, the deadline (reminders, final, "most votes wins") and the queued messages.
 * Runs against a running LOCAL Worker with a seeded database, started with --test-scheduled and OUTBOX_ANY_HOUR=1:
 *   BASE=http://127.0.0.1:8787 node tests/rounds.mjs
 * The deadline and e-mail confirmation are set straight in the local database (nobody waits a day in a test).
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
    console.error(`  ✗ ${name}${extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : ""}`);
  }
}

function sql(command) {
  const win = process.platform === "win32";
  const out = execFileSync(win ? "npx.cmd" : "npx", ["wrangler", "d1", "execute", "vibin-db", "--local", "--json", "--command", command], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: win });
  // `wrangler d1 execute --json` prints SQL NULL as the text "null": turn it back
  return JSON.parse(out.slice(out.indexOf("[")))[0].results.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === "null" ? null : v])));
}

function client() {
  const jar = new Map();
  const call = async (method, path, body) => {
    const h = { "content-type": "application/json", "x-vibin-lang": "nl", connection: "close" };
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cron = async () => {
  await fetch(`${BASE}/__scheduled?cron=*/30+*+*+*+*`);
  await sleep(2500);
};

async function account(name, { confirmed = true } = {}) {
  const api = client();
  const r = await api("POST", "/auth/signup", { email: `${name.toLowerCase()}-${uniq()}@example.com`, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error(`signup failed: ${JSON.stringify(r.json)}`);
  api.id = r.json.user.id;
  if (confirmed) sql(`UPDATE users SET email_verified_at = unixepoch() WHERE id = '${api.id}'`);
  return api;
}

const settings = {
  categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50,
  budgetBand: "any", dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null,
};

async function group(owner, others, round) {
  const g = (await owner("POST", "/groups", { name: `Ronde ${uniq()}` })).json.group;
  await owner("PUT", `/groups/${g.id}/settings`, settings);
  if (round) await owner("PUT", `/groups/${g.id}/round`, { roundSize: round });
  await owner("POST", `/groups/${g.id}/start`, {});
  const code = (await owner("GET", `/groups/${g.id}`)).json.group.inviteCode;
  for (const o of others) await o("POST", `/invites/${code}/join`, {});
  return { ...g, code };
}

const state = async (api, gid) => (await api("GET", `/groups/${gid}/swipe`)).json;
const vote = (api, gid, activityId, value = "like") => api("POST", `/groups/${gid}/swipe`, { activityId, value });
const sent = (gid, userId, kind, channel = "mail") => sql(`SELECT sent_at, skip_reason FROM outbox WHERE group_id='${gid}' AND user_id='${userId}' AND kind='${kind}' AND channel='${channel}'`);

async function run() {
  console.log(`\nVIBIN rounds test → ${BASE}\n`);
  const sam = await account("Sam");
  const sara = await account("Sara");

  // rounds
  const g = await group(sam, [sara]);
  let s = await state(sam, g.id);
  ok("a new group swipes a round of 30", s.roundSize === 30 && s.deckSize === 30, { r: s.roundSize, d: s.deckSize });
  await sam("POST", `/groups/${g.id}/swipe/extend`, {});
  ok("the stack does not grow past the round", (await state(sam, g.id)).deckSize === 30);
  await sam("PUT", `/groups/${g.id}/round`, { roundSize: 20 });
  s = await state(sam, g.id);
  ok("the organiser can pick 20", s.roundSize === 20 && s.deckSize === 20, { r: s.roundSize, d: s.deckSize });
  ok("only 20, 30 or 40", (await sam("PUT", `/groups/${g.id}/round`, { roundSize: 25 })).status === 400);
  ok("only the organiser", (await sara("PUT", `/groups/${g.id}/round`, { roundSize: 40 })).status === 403);
  for (const c of s.queue) await vote(sam, g.id, c.activity.id, "nope");
  let view = (await sara("GET", `/groups/${g.id}`)).json.group;
  ok("progress and 'finished' are visible", view.members.find((m) => m.displayName === "Sam").done === true && view.members.find((m) => m.displayName === "Sara").done === false && view.roundSize === 20, view.members);
  await sam("POST", `/groups/${g.id}/round/more`, {});
  s = await state(sam, g.id);
  ok("another round adds 20 cards", s.roundSize === 40 && s.deckSize === 40 && s.queue.length === 20, { r: s.roundSize, d: s.deckSize, q: s.queue.length });

  // deadline choices
  ok("a deadline in the past is refused", (await sam("PUT", `/groups/${g.id}/round`, { deadline: { choice: "custom", at: "2001-01-01T10:00" } })).status === 400);
  const fri = (await sam("PUT", `/groups/${g.id}/round`, { deadline: { choice: "friday" } })).json.group;
  ok("friday 20:00 is stored", fri.deadlineAt > Date.now() / 1000);
  ok("a member sees the deadline", (await sara("GET", `/groups/${g.id}`)).json.group.deadlineAt === fri.deadlineAt);

  // reminders: 2 hours before, only to who is not finished, never twice
  const g2 = await group(sam, [sara], 20);
  for (const c of (await state(sam, g2.id)).queue) await vote(sam, g2.id, c.activity.id, "nope");
  sql(`UPDATE group_settings SET deadline_at = unixepoch() + 3600 WHERE group_id='${g2.id}'`);
  await cron();
  await cron();
  const saraRem = sent(g2.id, sara.id, "deadline");
  ok("who is not finished gets one reminder mail", saraRem.length === 1 && saraRem[0].sent_at, saraRem);
  ok("who is finished gets none", sent(g2.id, sam.id, "deadline").length === 0);
  ok("and one in-app reminder", (await sara("GET", "/me/notifications")).json.notifications.filter((n) => n.kind === "deadline_reminder" && n.data.groupId === g2.id).length === 1);

  // after the deadline: the final
  const tom = await account("Tom");
  const g3 = await group(sam, [sara, tom], 20);
  const deck = (await state(sam, g3.id)).queue.map((c) => c.activity.id);
  await vote(sam, g3.id, deck[0]);
  await vote(sara, g3.id, deck[0]);
  await vote(tom, g3.id, deck[0], "nope");
  await vote(sam, g3.id, deck[1]);
  await vote(sara, g3.id, deck[1], "nope");
  await vote(sam, g3.id, deck[2]);
  await vote(sam, g3.id, deck[3]);
  ok("no final before the deadline", (await sam("GET", `/groups/${g3.id}/near`)).json.finale !== true);
  sql(`UPDATE group_settings SET deadline_at = unixepoch() - 60 WHERE group_id='${g3.id}'`);
  await cron();
  const near = (await tom("GET", `/groups/${g3.id}/near`)).json;
  ok("after the deadline: a final with the 3 closest", near.finale === true && near.cards.length === 3 && near.cards[0].activityId === deck[0] && near.cards[0].yes === 2 && near.cards[0].total === 3, near);
  ok("names only for cards you voted on", near.cards[0].names?.length === 2 && near.cards[1].names === null, near.cards);
  ok("voting stays possible: 'OK after all' makes the match", (await vote(tom, g3.id, deck[0])).json.newMatch != null);

  // most votes wins, and "don't count"
  const g4 = await group(sam, [sara, tom], 20);
  const d4 = (await state(sam, g4.id)).queue.map((c) => c.activity.id);
  await vote(sam, g4.id, d4[0]);
  await vote(sam, g4.id, d4[1]);
  await vote(sara, g4.id, d4[0], "nope");
  await vote(sara, g4.id, d4[1]);
  // a chosen deadline has to be still to come and at most two months ahead, so it counts from today
  const inTwoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await sam("PUT", `/groups/${g4.id}/round`, { majorityWins: true, deadline: { choice: "custom", at: `${inTwoWeeks}T20:00` } });
  sql(`UPDATE group_settings SET deadline_at = unixepoch() - 60 WHERE group_id='${g4.id}'`);
  await sam("GET", `/groups/${g4.id}`);
  const won = (await sam("GET", `/groups/${g4.id}/matches`)).json.matches;
  ok("'most votes wins' picks that card", won.length === 1 && won[0].activity.id === d4[1], won);
  const g5 = await group(sam, [sara, tom], 20);
  const d5 = (await state(sam, g5.id)).queue.map((c) => c.activity.id);
  await vote(sam, g5.id, d5[0]);
  await vote(sara, g5.id, d5[0]);
  await sam("PATCH", `/groups/${g5.id}/members/${tom.id}`, { status: "inactive" });
  ok("'don't count' the silent one: match", (await sam("GET", `/groups/${g5.id}/matches`)).json.matches.length === 1);

  // messages: match mail, per-kind switch, unconfirmed address, unsubscribe link
  const eva = await account("Eva", { confirmed: false });
  const ben = await account("Ben");
  await ben("PUT", "/me/notification-prefs", { n_match: false });
  const kim = await account("Kim");
  const g6 = await group(sam, [eva, ben, kim], 20);
  const c6 = (await state(sam, g6.id)).queue[0].activity.id;
  for (const m of [kim, eva, ben]) await vote(m, g6.id, c6);
  await vote(sam, g6.id, c6);
  await sleep(2500);
  ok("match mail to a confirmed address", sent(g6.id, kim.id, "match")[0]?.sent_at, sent(g6.id, kim.id, "match"));
  ok("not to an unconfirmed one", sent(g6.id, eva.id, "match")[0]?.skip_reason === "no confirmed address", sent(g6.id, eva.id, "match"));
  ok("not when switched off", sent(g6.id, ben.id, "match")[0]?.skip_reason === "switched off", sent(g6.id, ben.id, "match"));
  ok("not to the person who just made it", sent(g6.id, sam.id, "match").length === 0);
  ok("a bad unsubscribe link does nothing", (await fetch(`${BASE}/optout/n/nm:x:match.abc`)).status === 400);

  // almost a match: 3 of 4 = yes, 2 of 4 = not; names only after your own vote; never a message to whoever said no
  const lea = await account("Lea");
  const mo = await account("Mo");
  const nik = await account("Nik");
  const g7 = await group(sam, [lea, mo, nik], 20);
  const d7 = (await state(sam, g7.id)).queue.map((c) => c.activity.id);
  await vote(sam, g7.id, d7[0]);
  await vote(lea, g7.id, d7[0]);
  await vote(sam, g7.id, d7[1]);
  await vote(lea, g7.id, d7[1]);
  await vote(nik, g7.id, d7[0], "nope");
  ok("2 of 4 is not 'almost'", (await sam("GET", `/groups/${g7.id}/near`)).json.cards.length === 0);
  await vote(mo, g7.id, d7[0]);
  await sleep(2500);
  const forMo = (await mo("GET", `/groups/${g7.id}/near`)).json;
  ok("3 of 4 is 'almost', not a final", forMo.finale === false && forMo.cards.length === 1 && forMo.cards[0].yes === 3 && forMo.cards[0].total === 4, forMo);
  ok("names of the yes voters after your own vote", forMo.cards[0].names?.length === 3);
  ok("an 'almost' message to the others", sent(g7.id, lea.id, "near").length === 1 && sent(g7.id, sam.id, "near").length === 1);
  ok("never to who said no", sent(g7.id, nik.id, "near").length === 0 && sent(g7.id, nik.id, "near", "push").length === 0);
  await vote(mo, g7.id, d7[1]);
  await sleep(2500);
  ok("at most one 'almost' mail a day", sent(g7.id, lea.id, "near").filter((r) => r.sent_at).length === 1, sent(g7.id, lea.id, "near"));
  ok("'OK after all' makes it a match", (await vote(nik, g7.id, d7[0])).json.newMatch != null);
  ok("and it leaves the 'almost' list", !(await sam("GET", `/groups/${g7.id}/near`)).json.cards.some((c) => c.activityId === d7[0]));
  const g8 = await group(sam, [lea], 20);
  await vote(sam, g8.id, (await state(sam, g8.id)).queue[0].activity.id);
  ok("two people never get 'almost'", (await lea("GET", `/groups/${g8.id}/near`)).json.cards.length === 0);

  // web push subscriptions
  const key = (await kim("GET", "/me/push-key")).json.publicKey;
  ok("the site has a push key", typeof key === "string" && key.length > 80, key);
  const keys = { p256dh: key, auth: "A".repeat(22) };
  ok("only real push services are accepted", (await kim("POST", "/me/web-push", { endpoint: "https://evil.example/x", keys })).status === 400);
  ok("a browser can subscribe", (await kim("POST", "/me/web-push", { endpoint: `https://fcm.googleapis.com/fcm/send/${uniq()}`, keys })).status === 200);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
