/**
 * The catalogue rules the owner asked for, as the app serves them (API, on a throw-away local copy, never production):
 *
 * [1] no photo of the venue itself, no card: a stock picture, an empty picture and no picture are never dealt, listed or swiped
 * [2] "Who's coming?": the youngest person in a group decides which activities are dealt (and the setting is checked), alcohol included
 * [3] the same, changed while the group is already swiping
 * [4] retired categories are not offered
 *
 *   node tests/catalogue-rules.mjs        (needs `npm run build` first)
 */
import { createHarness } from "./helpers/harness.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8907) });
const { ok } = h;

const PIX = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"; // a one-pixel picture: no network needed
const act = (id, title, o = {}) => {
  const e = { img: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", generic: 0, minAge: null, active: 1, cat: "sport", ...o };
  const img = e.img === null ? "NULL" : `'${e.img}'`;
  const age = e.minAge === null ? "NULL" : e.minAge;
  return `INSERT INTO activities (id, provider_id, title, category_id, location_label, city, address, price_band, provider, website_url, status, active, lat, lng, description, image_url, image_is_generic, min_age)
          VALUES ('${id}','p-test','${title}','${e.cat}','Gent','Gent','Teststraat 1','10_25','${title}','https://${id}.test','verified',${e.active},51050000,3720000,'Beschrijving van ${title}.',${img},${e.generic},${age});`;
};

const SETTINGS = { categories: [], allActivities: true, locationLabel: "Gent", lat: null, lng: null, radiusKm: 50, budgetBand: "any", dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null };

async function user(name) {
  const c = new h.Client();
  const r = await c.call("POST", "/api/auth/signup", { displayName: name, email: `${name.toLowerCase()}${Date.now()}@example.com`, password: "supersecret123" });
  if (r.status >= 300) throw new Error(`signup failed: ${r.status} ${r.text.slice(0, 120)}`);
  return (m, p, b) => c.call(m, `/api/${p.replace(/^\//, "")}`, b, m === "GET" ? {} : { "x-vibin-csrf": c.jar.get("vibin_csrf") ?? "" });
}
/** A new group with these settings, started: the ids in its deck. */
async function deck(U, extra = {}, start = true) {
  const g = await U("POST", "/groups", { name: `G${Math.random().toString(36).slice(2, 7)}` });
  const gid = g.data.group.id;
  const s = await U("PUT", `/groups/${gid}/settings`, { ...SETTINGS, ...extra });
  if (s.status !== 200) return { gid, settings: s, ids: [] };
  if (start) await U("POST", `/groups/${gid}/start`, {});
  const q = await U("GET", `/groups/${gid}/swipe`);
  return { gid, settings: s, ids: (q.data?.queue ?? []).map((c) => c.activity.id).sort() };
}

async function main() {
  await h.start();
  h.sql(`INSERT INTO providers (id, name, kind) VALUES ('p-test','Test','dataset');`);
  h.sql(`INSERT INTO activity_categories (id, label, icon, sort, active) VALUES ('sport','Sport','🏅',0,1),('nightlife','Nightlife','🌃',1,0),('culture','Culture','🏛️',2,1)`);
  h.sql(
    [
      act("own1", "Alpha (no minimum age)"),
      act("own2", "Beta (6+)", { minAge: 6 }),
      act("own3", "Gamma (12+)", { minAge: 12 }),
      act("own4", "Delta (16+)", { minAge: 16 }),
      act("own5", "Epsilon (18+)", { minAge: 18 }),
      act("stock1", "Stock photo only", { generic: 1 }),
      act("nophoto1", "No photo at all", { img: null }),
      act("emptyphoto", "Empty picture", { img: "" }),
      act("hidden1", "Hidden by the audit", { active: 0 }),
    ].join("\n"),
  );
  const U = await user("Anna");

  console.log("\n[1] No photo of the venue itself, no card");
  const all = await deck(U);
  ok("the deck has the five activities with a photo of their own", all.ids.join() === "own1,own2,own3,own4,own5", all.ids);
  ok("…and not the stock picture, the empty picture, the missing picture or the hidden one", !all.ids.some((i) => /stock1|nophoto1|emptyphoto|hidden1/.test(i)));
  let r = await U("GET", "/activities?limit=100");
  const listed = (r.data?.activities ?? []).map((a) => a.id).sort();
  ok("the catalogue list shows exactly those five", r.status === 200 && listed.join() === "own1,own2,own3,own4,own5", listed);
  r = await U("GET", "/activities/stock1");
  ok("a plan that already exists can still open its activity (the detail page only needs it to be active)", r.status === 200 && r.data?.activity?.id === "stock1", r.status);
  r = await U("GET", "/activities/hidden1");
  ok("…but a hidden one is gone (404)", r.status === 404, r.status);
  // an activity that loses its photo disappears from a running deck, and cannot be swiped any more
  const g1 = await deck(U);
  h.sql(`UPDATE activities SET image_url = NULL WHERE id = 'own5'`);
  let q = await U("GET", `/groups/${g1.gid}/swipe`);
  ok("an activity whose photo is taken away leaves the running deck", !q.data.queue.some((c) => c.activity.id === "own5"), q.data.queue.map((c) => c.activity.id));
  r = await U("POST", `/groups/${g1.gid}/swipe`, { activityId: "own5", value: "like" });
  ok("…and a vote on it is refused (a stale card)", r.status === 409, [r.status, r.text.slice(0, 100)]);
  h.sql(`UPDATE activities SET image_url = '${PIX}' WHERE id = 'own5'`);

  console.log("\n[2] Who's coming?");
  const ages = { 3: "own1", 6: "own1,own2", 12: "own1,own2,own3", 16: "own1,own2,own3,own4", 18: "own1,own2,own3,own4,own5" };
  for (const [age, expected] of Object.entries(ages)) {
    const d = await deck(U, { youngestAge: Number(age) });
    ok(`the youngest is ${age}: the deck has ${expected.replace(/own/g, "").split(",").length} activities (the ones that person may join)`, d.ids.join() === expected, d.ids);
    ok(`…and the setting comes back as ${age}`, d.settings.data?.group?.settings?.youngestAge === Number(age), d.settings.data?.group?.settings?.youngestAge);
  }
  const none = await deck(U, { youngestAge: null });
  ok("no age chosen: no filter (all five)", none.ids.join() === "own1,own2,own3,own4,own5" && none.settings.data?.group?.settings?.youngestAge === null, none.ids);
  // alcohol without a minimum age in the data: its kind decides for a group with someone under age
  h.sql(
    [act("wine1", "Wijngaard Test"), act("gin1", "Gin Atelier"), act("casino1", "Circus Casino Test")].join("\n") +
      `UPDATE activities SET subcategory = 'Wine tasting' WHERE id = 'wine1'; UPDATE activities SET subcategory = 'Gin tasting' WHERE id = 'gin1';`,
  );
  const extra = async (age) => (await deck(U, { youngestAge: age })).ids.filter((i) => /wine1|gin1|casino1/.test(i)).join();
  ok("with a 12-year-old: no wine and no spirits", (await extra(12)) === "", await extra(12));
  ok("with a 16-year-old: wine yes, spirits no", (await extra(16)) === "wine1", await extra(16));
  ok("adults only: both", (await extra(18)) === "gin1,wine1", await extra(18));
  ok("no age chosen: both (the venue checks ages at the door)", (await extra(null)) === "gin1,wine1", await extra(null));
  const casinoList = await U("GET", "/activities?limit=100");
  ok("a casino is never dealt or listed, whatever its photo", !(await deck(U, { youngestAge: 18 })).ids.includes("casino1") && !casinoList.data.activities.some((a) => a.id === "casino1"));
  h.sql(`DELETE FROM activities WHERE id IN ('wine1','gin1','casino1')`);
  const omitted = await deck(U, {});
  ok("an app that does not send the setting (an older screen) is not refused", omitted.settings.status === 200, omitted.settings.status);
  for (const bad of [7, 0, 1.5, -3, 99, "12", true, {}, []]) {
    const d = await deck(U, { youngestAge: bad }, false);
    ok(`a silly age is refused (400): ${JSON.stringify(bad)}`, d.settings.status === 400, d.settings.status);
  }
  // keeping the old value when the screen does not send one
  const g2 = await U("POST", "/groups", { name: "Keeper" });
  const gid2 = g2.data.group.id;
  await U("PUT", `/groups/${gid2}/settings`, { ...SETTINGS, youngestAge: 12 });
  r = await U("PUT", `/groups/${gid2}/settings`, { ...SETTINGS });
  ok("a save without the setting leaves it as it was", r.data?.group?.settings?.youngestAge === 12, r.data?.group?.settings?.youngestAge);

  console.log("\n[3] Changed while the group is swiping");
  const g3 = await deck(U, {});
  ok("(a started group deals all five)", g3.ids.join() === "own1,own2,own3,own4,own5", g3.ids);
  r = await U("PUT", `/groups/${g3.gid}/settings`, { ...SETTINGS, youngestAge: 12 });
  q = await U("GET", `/groups/${g3.gid}/swipe`);
  const after = q.data.queue.map((c) => c.activity.id).sort();
  ok("choosing a younger group while swiping takes the too-old cards out of the unswiped part of the deck", r.status === 200 && after.join() === "own1,own2,own3", after);
  ok("…and the filter bar knows about it", q.data?.filters?.youngestAge === 12, q.data?.filters);
  r = await U("PUT", `/groups/${g3.gid}/settings`, { ...SETTINGS, youngestAge: null });
  q = await U("GET", `/groups/${g3.gid}/swipe`);
  ok("and removing the age puts them back", q.data.queue.map((c) => c.activity.id).sort().join() === "own1,own2,own3,own4,own5", q.data.queue.map((c) => c.activity.id));

  console.log("\n[4] Retired categories");
  r = await U("GET", "/categories");
  const cats = (r.data?.categories ?? []).map((c) => c.id);
  ok("a category that is switched off is not offered for new groups", cats.includes("sport") && cats.includes("culture") && !cats.includes("nightlife"), cats);
  r = await U("POST", "/groups", { name: "Old filter" });
  const gid4 = r.data.group.id;
  r = await U("PUT", `/groups/${gid4}/settings`, { ...SETTINGS, allActivities: false, categories: ["nightlife", "sport"] });
  ok("…but a group that saved it earlier can still save its filter (nothing breaks)", r.status === 200 && r.data?.group?.settings?.categories?.includes("nightlife"), [r.status, r.text.slice(0, 100)]);
  h.finish();
}

main().catch((e) => {
  console.error("CRASHED", e);
  h.stop();
  process.exit(1);
});
