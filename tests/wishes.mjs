/**
 * "Everyone chooses their own" (start place, distance, budget) and members' profiles, black box: the stack only holds what fits
 * everybody, cards come back when wishes widen, distances per person, what others see of your choices, who may change what,
 * and surprise groups.
 * Boots its own `wrangler dev` on :8971.
 */
import { createHarness } from "./helpers/harness.mjs";

const PORT = 8971;
const BASE = `http://127.0.0.1:${PORT}`;
const h = createHarness({ port: PORT });
const ok = h.ok;

/** A visitor of the website with its own cookies. */
function person() {
  const jar = new Map();
  const call = async (method, path, body) => {
    const head = { "content-type": "application/json", connection: "close" };
    if (jar.size) head.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") head["x-vibin-csrf"] = jar.get("vibin_csrf") ?? "";
    const res = await fetch(`${BASE}/api${path}`, { method, headers: head, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, data, text };
  };
  return call;
}

async function account(name) {
  const api = person();
  const r = await api("POST", "/auth/signup", { email: `${name.toLowerCase()}@test.local`, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error("signup failed " + r.text);
  api.id = r.data.user.id;
  return api;
}

const GENT = [51.0543, 3.7174];
const ANTWERPEN = [51.2194, 4.4025];
const LOKEREN = [51.1036, 3.9915];
const SINTNIKLAAS = [51.1655, 4.1437];

function activity(id, [lat, lng], band = "10_25") {
  h.sql(
    `INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, lat, lng, price_band, price_cents, status, active, source, tags, image_url, created_at, updated_at)
     VALUES ('${id}', 'prov_t', 'Test ${id}', 'Een test', 'sport', 'Test', 'Test', ${Math.round(lat * 1e6)}, ${Math.round(lng * 1e6)}, '${band}', 1500, 'verified', 1, 'test', '[]', 'https://example.com/a.jpg', unixepoch(), unixepoch())`,
  );
}

const SETTINGS = { categories: [], allActivities: true, locationLabel: "Gent", lat: null, lng: null, radiusKm: 50, budgetBand: "any", dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null };

const ids = (state) => state.data.queue.map((c) => c.activity.id).sort().join(",");
const pool = (groupId) =>
  h.rows(`SELECT activity_id AS a FROM group_activity_pool WHERE group_id = '${groupId}' ORDER BY a`).map((r) => r.a).join(",");

async function main() {
  await h.start();
  h.sql("DELETE FROM activities");
  h.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_t', 'Test', 'dataset', 1, '{}', unixepoch())`);
  h.sql(`INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('sport', 'Sport', 'x', 0, 1)`);
  activity("a_gent", GENT);
  activity("a_gent_dear", GENT, "25_50");
  activity("a_lokeren", LOKEREN);
  activity("a_stnik", SINTNIKLAAS);
  activity("a_stnik_free", SINTNIKLAAS, "free");
  activity("a_stnik_dear", SINTNIKLAAS, "25_50");
  activity("a_antw", ANTWERPEN);

  console.log("\n[1] The organiser lets everyone choose");
  const sam = await account("Sam");
  const kim = await account("Kim");
  const eve = await account("Eve");
  const g = (await sam("POST", "/groups", { name: "Wensen" })).data.group;
  let r = await sam("PUT", `/groups/${g.id}/settings`, { ...SETTINGS, ownWishes: true });
  ok("saved, and the group says so", r.status === 200 && r.data.group.settings.ownWishes === true, r.data);
  ok("it is told in the chat", (await sam("GET", `/groups/${g.id}/messages`)).data.messages.some((m) => m.body.startsWith("Everyone can now choose")), r.data);
  await kim("POST", `/invites/${r.data.group.inviteCode}/join`, {});
  r = await sam("POST", `/groups/${g.id}/start`, {});
  ok("swiping starts", r.status === 200, r.data);
  ok("who chose nothing goes with the organiser (Gent, 50 km)", pool(g.id) === "a_gent,a_gent_dear,a_lokeren,a_stnik,a_stnik_dear,a_stnik_free", pool(g.id));

  console.log("\n[2] A member lives elsewhere");
  r = await kim("PUT", `/groups/${g.id}/wishes`, { locationLabel: "Antwerpen", radiusKm: 25, budgetBand: "10_25" });
  ok("the wishes are saved and something fits", r.status === 200 && r.data.fits === true && r.data.blocker === null, r.data);
  ok("…and shown back", r.data.group.myWishes?.own === true && r.data.group.myWishes.chosen.radiusKm === 25, r.data.group.myWishes);
  ok("only what is in both circles and within the lowest budget stays", pool(g.id) === "a_stnik,a_stnik_free", pool(g.id));
  r = await sam("GET", `/groups/${g.id}/swipe`);
  ok("the organiser swipes the same cards", ids(r) === "a_stnik,a_stnik_free", r.data.queue);
  const card = r.data.queue[0];
  ok("each card shows how far it is for both", card.distances?.length === 2 && card.distances[0].you && card.distances[0].name === "Sam" && card.distances[1].name === "Kim", card.distances);
  ok("the organiser's distance is from Gent, the other from Antwerp", card.distances[0].km > 25 && card.distances[1].km < 25, card.distances);
  ok("…and the card's own distance is the viewer's", card.activity.distanceKm === card.distances[0].km, card);
  r = await kim("GET", `/groups/${g.id}/swipe`);
  ok("the filter chips show your own wishes", r.data.filters.locationLabel === "Antwerpen" && r.data.filters.radiusKm === 25 && r.data.filters.budgetBand === "10_25", r.data.filters);

  console.log("\n[3] Nothing fits, and back again");
  ok("the organiser likes a card", (await sam("POST", `/groups/${g.id}/swipe`, { activityId: "a_stnik_free", value: "like" })).status === 200);
  r = await kim("PUT", `/groups/${g.id}/wishes`, { locationLabel: "Mechelen", radiusKm: 1 });
  ok("saved, but nothing fits; the limit is named", r.status === 200 && r.data.fits === false && r.data.blocker?.you === true && r.data.blocker.name === "Kim", r.data);
  ok("the stack is empty", pool(g.id) === "", pool(g.id));
  r = await sam("GET", `/groups/${g.id}/swipe`);
  ok("the swipe screen says nothing fits", r.data.nothingFits === true && r.data.queue.length === 0 && r.data.hasMore === false, r.data);
  ok("…the like is kept", h.rows(`SELECT COUNT(*) AS n FROM activity_votes WHERE group_id = '${g.id}'`)[0].n === 1);
  r = await kim("PUT", `/groups/${g.id}/wishes`, { reset: true });
  ok("reset: back to the organiser's wishes", r.data.fits === true && r.data.group.myWishes.own === false, r.data);
  ok("cards come back, also the voted one", pool(g.id).includes("a_stnik_free") && pool(g.id).includes("a_gent"), pool(g.id));
  r = await kim("POST", `/groups/${g.id}/swipe`, { activityId: "a_stnik_free", value: "like" });
  ok("the other yes makes it a match", r.status === 200 && r.data.newMatch?.activity.id === "a_stnik_free", r.data);
  r = await kim("GET", `/groups/${g.id}/distances/a_stnik_free`);
  ok("distances for a match", r.status === 200 && r.data.distances.length === 2 && r.data.distances[0].you && r.data.distances[0].name === "Kim", r.data);

  console.log("\n[4] Who may change what");
  ok("an outsider cannot set wishes here", (await eve("PUT", `/groups/${g.id}/wishes`, { radiusKm: 5 })).status === 403);
  ok("…or ask distances", (await eve("GET", `/groups/${g.id}/distances/a_stnik_free`)).status === 403);
  ok("distances only for things the group looked at", (await kim("GET", `/groups/${g.id}/distances/a_antw`)).status === 404);
  r = await sam("PUT", `/groups/${g.id}/wishes`, { radiusKm: 5 });
  ok("the organiser changes theirs in the setup", r.status === 400 && /setup/.test(r.data.message), r.data);
  r = await kim("PUT", `/groups/${g.id}/wishes`, { locationLabel: "Xyzzyplaats" });
  ok("an unknown place is refused", r.status === 400 && /isn't known/.test(r.data.message), r.data);
  ok("a distance that isn't offered is refused", (await kim("PUT", `/groups/${g.id}/wishes`, { radiusKm: 7 })).status === 400);

  console.log("\n[5] A guest chooses too");
  const guest = person();
  const inviteCode = (await sam("GET", `/groups/${g.id}`)).data.group.inviteCode;
  r = await guest("POST", `/public/invites/${inviteCode}/join`, { name: "Gast Joke", acceptedTerms: true });
  ok("the guest joins", r.status === 201, r.data);
  r = await guest("GET", "/geo/resolve?q=Lokeren");
  ok("the guest can look up a place", r.status === 200 && r.data?.lat > 50, r.data);
  r = await guest("PUT", `/groups/${g.id}/wishes`, { locationLabel: "Lokeren", radiusKm: 50 });
  ok("…and set wishes", r.status === 200 && r.data.group.myWishes.chosen.locationLabel === "Lokeren", r.data);

  console.log("\n[6] Leaving clears your place");
  await kim("PUT", `/groups/${g.id}/wishes`, { locationLabel: "Antwerpen", radiusKm: 25 });
  ok("narrowed again", !pool(g.id).includes("a_gent,"), pool(g.id));
  ok("the member leaves", (await kim("POST", `/groups/${g.id}/leave`, {})).status === 200);
  ok("their place is gone", h.rows(`SELECT COUNT(*) AS n FROM group_members WHERE group_id = '${g.id}' AND user_id = '${kim.id}' AND (wish_place IS NOT NULL OR wish_lat IS NOT NULL OR wish_radius_km IS NOT NULL)`)[0].n === 0);

  console.log("\n[7] One set of wishes for everyone (the default)");
  const h2 = (await sam("POST", "/groups", { name: "Samen" })).data.group;
  await sam("PUT", `/groups/${h2.id}/settings`, SETTINGS);
  await eve("POST", `/invites/${(await sam("GET", `/groups/${h2.id}`)).data.group.inviteCode}/join`, {});
  r = await eve("PUT", `/groups/${h2.id}/wishes`, { radiusKm: 5 });
  ok("members cannot set their own", r.status === 400 && /organiser/.test(r.data.message), r.data);
  await sam("POST", `/groups/${h2.id}/start`, {});
  r = await eve("GET", `/groups/${h2.id}/swipe`);
  ok("no distances per person and no own wishes", r.data.ownWishes === false && r.data.queue.every((c) => !c.distances), r.data.queue[0]);

  console.log("\n[8] Profiles and seeing each other's choices");
  const [c1, c2, c3] = r.data.queue.map((c) => c.activity.id);
  const h2Code = (await sam("GET", `/groups/${h2.id}`)).data.group.inviteCode;
  ok("the swipe screen says the group can see choices (on for new groups)", r.data.filters.openChoices === true, r.data.filters);
  ok("…and so does the invite page, for a visitor and for a member of the site", (await person()("GET", `/public/invites/${h2Code}`)).data.invite.openChoices === true && (await kim("GET", `/invites/${h2Code}`)).data.invite.openChoices === true);
  await eve("POST", `/groups/${h2.id}/swipe`, { activityId: c1, value: "like" });
  await eve("POST", `/groups/${h2.id}/swipe`, { activityId: c2, value: "nope" });
  const profile = async (who, userId) => (await who("GET", `/groups/${h2.id}/members/${userId}`)).data.profile;
  let p = await profile(sam, eve.id);
  ok("the profile: joined, swiped, and the organiser's wishes", p.swiped === 2 && p.joinedAt > 0 && p.role === "member" && p.wishes === null && p.groupWishes.locationLabel === "Gent", p);
  ok("nothing of their choices before you swiped those cards yourself", p.open === true && p.choices.length === 0 && p.hidden === 2 && p.liked === 0 && p.passed === 0, p);
  await sam("POST", `/groups/${h2.id}/swipe`, { activityId: c2, value: "like" });
  p = await profile(sam, eve.id);
  ok("your card: their no shows", p.choices.length === 1 && p.choices[0].activityId === c2 && p.choices[0].value === "nope" && p.passed === 1 && p.hidden === 1, p);
  p = await profile(eve, eve.id);
  ok("your own profile shows everything", p.isYou && p.choices.length === 2 && p.liked === 1 && p.passed === 1 && p.hidden === 0, p);

  r = await sam("PUT", `/groups/${h2.id}/settings`, { ...SETTINGS, openChoices: false });
  ok("the organiser can keep choices private", r.data.group.settings.openChoices === false, r.data);
  p = await profile(sam, eve.id);
  ok("…then only how many cards", p.open === false && p.choices.length === 0 && p.liked === 0 && p.swiped === 2, p);
  ok("…while you still see your own", (await profile(eve, eve.id)).choices.length === 2);
  h.sql(`UPDATE activity_votes SET updated_at = updated_at - 100 WHERE group_id = '${h2.id}'`);
  r = await sam("PUT", `/groups/${h2.id}/settings`, { ...SETTINGS, openChoices: true });
  ok("switched on again, and the chat says so", r.data.group.settings.openChoices === true && (await sam("GET", `/groups/${h2.id}/messages`)).data.messages.some((m) => m.body.startsWith("From now on the members")));
  p = await profile(sam, eve.id);
  ok("what was chosen while it was off stays private", p.open && p.olderPrivate && p.choices.length === 0 && p.hidden === 0, p);
  await eve("POST", `/groups/${h2.id}/swipe`, { activityId: c3, value: "superlike" });
  await sam("POST", `/groups/${h2.id}/swipe`, { activityId: c3, value: "nope" });
  p = await profile(sam, eve.id);
  ok("later choices show", p.choices.length === 1 && p.choices[0].value === "superlike" && p.liked === 1, p);

  ok("a guest can open profiles too", (await guest("GET", `/groups/${g.id}/members/${sam.id}`)).status === 200);
  ok("an outsider cannot", (await kim("GET", `/groups/${h2.id}/members/${eve.id}`)).status === 403);
  ok("someone who left has no profile any more", (await sam("GET", `/groups/${g.id}/members/${kim.id}`)).status === 404);

  console.log("\n[9] A surprise for somebody in the group");
  const jan = await account("Jan");
  await jan("POST", `/invites/${h2Code}/join`, {});
  r = await sam("POST", "/groups", { name: "Verrassing voor Jan", surpriseFor: { groupId: h2.id, userId: jan.id } });
  const s = r.data.group;
  ok("a surprise group starts with the same area, without that person", r.status === 201 && s.surprise?.name === "Jan" && s.settings.locationLabel === "Gent" && s.settings.radiusKm === 50 && s.members.length === 1, r.data);
  ok("it is not in their list and they can't open it", !(await jan("GET", "/groups")).data.groups.some((x) => x.id === s.id) && (await jan("GET", `/groups/${s.id}`)).status === 403);
  const invalid = (res) => res.status === 404 && /isn't valid/.test(res.data.message);
  ok("to them the invite link just isn't valid", invalid(await jan("GET", `/invites/${s.inviteCode}`)) && invalid(await jan("GET", `/public/invites/${s.inviteCode}`)));
  ok("…and joining with it fails", invalid(await jan("POST", `/invites/${s.inviteCode}/join`, {})) && invalid(await jan("POST", `/public/invites/${s.inviteCode}/open`, {})));
  r = await eve("POST", `/invites/${s.inviteCode}/join`, {});
  ok("the others join as usual and see who it is for", r.status === 200 && r.data.group.surprise?.name === "Jan", r.data);
  ok("no surprise for yourself", (await sam("POST", "/groups", { name: "Zelf", surpriseFor: { groupId: h2.id, userId: sam.id } })).status === 400);
  ok("nor for somebody outside the group", (await sam("POST", "/groups", { name: "Buiten", surpriseFor: { groupId: h2.id, userId: kim.id } })).status === 400);
  ok("nor from a group you're not in", (await kim("POST", "/groups", { name: "Vreemd", surpriseFor: { groupId: h2.id, userId: jan.id } })).status === 403);
  ok("only the organiser lets the surprise out", (await eve("DELETE", `/groups/${s.id}/surprise`)).status === 403);
  r = await sam("DELETE", `/groups/${s.id}/surprise`);
  ok("after that it is an ordinary group", r.data.group.surprise === null && (await jan("POST", `/invites/${s.inviteCode}/join`, {})).status === 200, r.data);
  r = await sam("POST", "/groups", { name: "Nog een verrassing", surpriseFor: { groupId: h2.id, userId: jan.id } });
  await jan("POST", "/me/delete", { password: "supersecret123" });
  ok("when that account goes, nothing of it stays on the group", h.rows(`SELECT surprise_for AS f FROM group_settings WHERE group_id = '${r.data.group.id}'`)[0].f === null);
}

main()
  .catch((e) => {
    console.error(e);
    ok("the test ran to the end", false, String(e?.stack ?? e));
  })
  .finally(() => h.finish());
