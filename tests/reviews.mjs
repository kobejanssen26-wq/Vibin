/**
 * Black-box test for "How was it?": asked the day after, once per person, the 5-groups rule, and the morning message.
 * Local Worker with a seeded database, --test-scheduled and OUTBOX_ANY_HOUR=1; plan dates are moved in the local database.
 *   BASE=http://127.0.0.1:8787 node tests/reviews.mjs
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
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}
function client() {
  const jar = new Map();
  return async (method, path, body) => {
    const h = { "content-type": "application/json", connection: "close" };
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
}
const uniq = () => Math.random().toString(36).slice(2, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A solo group with a finished plan for the first card of its deck (the given activity is swapped in). */
async function planned(activityId) {
  const api = client();
  await api("POST", "/auth/signup", { email: `rev-${uniq()}@example.com`, password: "supersecret123", displayName: "Rev" });
  const g = (await api("POST", "/groups", { name: `Hoe ${uniq()}` })).json.group;
  await api("PUT", `/groups/${g.id}/settings`, {
    categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50, budgetBand: "any",
    dateMode: "specific", dateSpecific: Math.floor(Date.now() / 1000) + 3 * 86400, timeBand: "evening", timeSpecific: null,
  });
  await api("POST", `/groups/${g.id}/start`, {});
  let card = (await api("GET", `/groups/${g.id}/swipe`)).json.queue[0].activity.id;
  if (activityId) {
    // the wanted activity may already sit further down this group's pool (the order of a deck differs a little per group):
    // that row has to go first, or the swap trips over the primary key (group_id, activity_id)
    if (activityId !== card) {
      sql(`DELETE FROM group_activity_pool WHERE group_id='${g.id}' AND activity_id='${activityId}'`);
      sql(`UPDATE group_activity_pool SET activity_id='${activityId}' WHERE group_id='${g.id}' AND activity_id='${card}'`);
    }
    card = activityId;
  }
  await api("POST", `/groups/${g.id}/swipe`, { activityId: card, value: "like" });
  // a venue that is closed at the chosen time starts a date vote instead: settle it
  let plan = (await api("GET", `/groups/${g.id}/plans`)).json.plans[0];
  if (!plan) {
    const dm = (await api("GET", `/groups/${g.id}/date-match`)).json;
    await api("POST", `/groups/${g.id}/date-match/vote`, { optionId: dm.options[0].id, value: "yes" });
    plan = (await api("GET", `/groups/${g.id}/plans`)).json.plans[0];
  }
  return { api, groupId: g.id, planId: plan.id, activityId: card };
}
const daysAgo = (planId, n) => sql(`UPDATE plans SET starts_at = unixepoch() - ${n} * 86400 WHERE id='${planId}'`);

async function run() {
  console.log(`\nVIBIN "how was it" test → ${BASE}\n`);
  const a = await planned();
  const ask = async (p) => (await p.api("GET", `/groups/${p.groupId}/reviews`)).json.ask;
  ok("nothing is asked before the day", (await ask(a)).length === 0);
  ok("and an early answer is refused", (await a.api("POST", `/plans/${a.planId}/review`, { outcome: "yes" })).status === 400);
  daysAgo(a.planId, 1);
  ok("the day after it is asked", (await ask(a)).length === 1);
  await fetch(`${BASE}/__scheduled?cron=*/30+*+*+*+*`);
  await sleep(2500);
  const notes = (await a.api("GET", "/me/notifications")).json.notifications.filter((n) => n.kind === "how_was_it");
  // the morning message only goes out from 08:00 Belgian time
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit" }).format(new Date()));
  ok("a message in the morning (from 08:00)", notes.length === (hour >= 8 ? 1 : 0), { hour, notes });
  const first = await a.api("POST", `/plans/${a.planId}/review`, { outcome: "yes", thumb: "up", labels: ["fun"], comment: "Dat was shit leuk" });
  ok("an answer is stored", first.status === 201, first);
  ok("once only", (await a.api("POST", `/plans/${a.planId}/review`, { outcome: "no" })).status === 409);
  ok("then it is no longer asked", (await ask(a)).length === 0);
  const past = (await a.api("GET", `/groups/${a.groupId}/reviews`)).json.past[0];
  ok("the group sees the thumbs and the sentence, filtered", past.up === 1 && past.comments[0].text === "Dat was s*** leuk", past);
  const stranger = await planned();
  ok("a stranger cannot answer for another group", (await stranger.api("POST", `/plans/${a.planId}/review`, { outcome: "no" })).status === 403);

  // "x of y groups": only from five groups
  sql(`DELETE FROM reviews WHERE activity_id='${a.activityId}' AND group_id <> '${a.groupId}'`);
  const rating = async () => (await a.api("GET", `/activities/${a.activityId}/rating`)).json.rating;
  for (let i = 0; i < 3; i++) {
    const g = await planned(a.activityId);
    daysAgo(g.planId, 1);
    await g.api("POST", `/plans/${g.planId}/review`, { outcome: "yes", thumb: i === 0 ? "down" : "up" });
  }
  ok("four groups: nothing shown", (await rating()) === null, await rating());
  const fifth = await planned(a.activityId);
  daysAgo(fifth.planId, 1);
  await fifth.api("POST", `/plans/${fifth.planId}/review`, { outcome: "yes", thumb: "up" });
  const r = await rating();
  ok("five groups: 4 of 5 liked it", r?.groups === 5 && r?.liked === 4, r);
  const gone = await planned();
  daysAgo(gone.planId, 20);
  ok("after two weeks it is no longer asked", (await ask(gone)).length === 0);
  ok("members cannot reach the owner's list", (await a.api("GET", "/admin/cc/reviews")).status === 401);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
