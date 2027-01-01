/**
 * Black-box test for group deals and their codes, the company page, points and rewards, "who does what", "we went" and the
 * rainy-day swap. Uses a throw-away local copy and a local stand-in for the weather service (never production).
 *
 *   node tests/rewards.mjs        (needs `npm run build` first)
 */
import http from "node:http";
import { createHarness, CC } from "./helpers/harness.mjs";

const PORT = Number(process.env.PORT ?? 8931);
const WX_PORT = PORT + 1;
const h = createHarness({ port: PORT, extraVars: [`WEATHER_API_BASE:http://127.0.0.1:${WX_PORT}/wx`] });
const { ok, BASE } = h;

/* A forecast in MET Norway's shape: hourly for two days, then every six hours. Rain where lat starts with 51. */
function forecast(lat) {
  const wet = lat.startsWith("51");
  const start = Math.floor(Date.now() / 3600_000) * 3600_000 - 3 * 3600_000;
  const series = [];
  const block = { summary: { symbol_code: wet ? "rain" : "clearsky_day" }, details: { precipitation_amount: wet ? 6 : 0 } };
  for (let i = 0; i < 52; i++) {
    series.push({
      time: new Date(start + i * 3600_000).toISOString(),
      data: { instant: { details: { air_temperature: 8.4 } }, next_1_hours: { summary: block.summary, details: { precipitation_amount: wet ? 1.2 : 0 } }, next_6_hours: block },
    });
  }
  for (let i = 1; i < 30; i++) {
    series.push({ time: new Date(start + 52 * 3600_000 + i * 6 * 3600_000).toISOString(), data: { instant: { details: { air_temperature: 6 } }, next_6_hours: block } });
  }
  return { properties: { timeseries: series } };
}
let wxCalls = 0;
let wxAgent = "";
const wx = http.createServer((req, res) => {
  wxCalls++;
  wxAgent = String(req.headers["user-agent"] ?? "");
  const lat = new URL(req.url, "http://x").searchParams.get("lat") ?? "";
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(forecast(lat)));
});

/** A visitor of the website with its own cookies. */
function person() {
  const jar = new Map();
  const call = async (method, path, body, headers = {}) => {
    const head = { "content-type": "application/json", connection: "close", ...headers };
    if (jar.size) head.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") head["x-vibin-csrf"] ??= jar.get("vibin_csrf") ?? "";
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
    return { status: res.status, data, text, headers: res.headers };
  };
  call.jar = jar;
  return call;
}

async function account(name) {
  const api = person();
  const r = await api("POST", "/auth/signup", { email: `${name.toLowerCase()}@test.local`, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error("signup failed " + r.text);
  api.id = r.data.user.id;
  return api;
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
function activity(id, title, { indoor, lat, lng = 3.7, category = "sport" }) {
  h.sql(
    `INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, lat, lng, price_band, price_cents, status, active, source, tags, image_url, indoor_outdoor, created_at, updated_at)
     VALUES (${q(id)}, 'prov_t', ${q(title)}, 'Een test', ${q(category)}, 'Gent', 'Gent', ${Math.round(lat * 1e6)}, ${Math.round(lng * 1e6)}, '10_25', 1500, 'verified', 1, 'test', '[]', 'https://example.com/a.jpg', ${q(indoor)}, unixepoch(), unixepoch())`,
  );
}
function planFor(groupId, id, activityId, startsAt) {
  h.sql(`INSERT INTO matches (id, group_id, activity_id, status, starts_at, matched_at, created_at) VALUES ('m_${id}', ${q(groupId)}, ${q(activityId)}, 'complete', ${startsAt}, unixepoch(), unixepoch())`);
  h.sql(`INSERT INTO plans (id, group_id, match_id, activity_id, starts_at, location_label, created_at) VALUES (${q(id)}, ${q(groupId)}, 'm_${id}', ${q(activityId)}, ${startsAt}, 'Gent', unixepoch())`);
}
const balanceOf = async (api) => (await api("GET", "/points")).data;

async function main() {
  await new Promise((r) => wx.listen(WX_PORT, "127.0.0.1", r));
  await h.start();
  const owner = await h.ownerSetup();
  const viewer = await h.joinViaInvite(owner, "viewer@test.local", ["partners.read"], "Vera Kijkt");
  const catalogue = await h.joinViaInvite(owner, "cat@test.local", ["catalogue"], "Cas Catalogus");

  h.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_t', 'Test', 'dataset', 1, '{}', unixepoch())`);
  for (const [id, label] of [["sport", "Sport"], ["nature", "Natuur"]]) h.sql(`INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('${id}', '${label}', 'x', 0, 1)`);
  activity("a_park", "Park Golf", { indoor: "outdoor", lat: 51.01 });
  activity("a_bowl", "Bowling De Kegel", { indoor: "indoor", lat: 50.9 });
  activity("a_hall", "Klimzaal Binnen", { indoor: "indoor", lat: 51.02 });
  activity("a_laser", "Lasergame Binnen", { indoor: "indoor", lat: 51.03 });
  h.sql(`INSERT INTO partner_companies (id, name, status, created_at, updated_at) VALUES ('co1', 'Bowling De Kegel BV', 'active', unixepoch(), unixepoch()), ('co2', 'Andere Zaak', 'active', unixepoch(), unixepoch())`);

  console.log("\n[1] Who may manage deals");
  ok("without company rights: refused", (await catalogue.call("GET", `${CC}/deals/overview`)).status === 403);
  let r = await viewer.call("GET", `${CC}/deals/overview`);
  ok("with view rights: can look, not change", r.status === 200 && r.data.can.write === false && r.data.can.rules === false, r.data?.can);
  const dealIn = { companyId: "co1", activityId: "a_bowl", title: "Gratis nacho's vanaf 4 personen", conditions: "Eén schotel per groep.", minPeople: 4, feeCents: 100, feeBasis: "person", active: true };
  ok("…creating is refused", (await viewer.call("POST", `${CC}/deals/deals`, dealIn)).status === 403);
  ok("…and so are the point amounts", (await viewer.call("PUT", `${CC}/deals/points-rules`, { visit: 1, deal: 1, review: 1, vote_on_time: 1 })).status === 403);
  r = await owner.call("GET", `${CC}/deals/overview`);
  ok("nothing is filled in beforehand (no example deals or rewards)", r.data.deals.length === 0 && r.data.rewards.length === 0, r.data);
  r = await owner.call("POST", `${CC}/deals/deals`, dealIn);
  ok("the owner adds a deal", r.status === 200 && r.data.id, r.text.slice(0, 200));
  const dealId = r.data.id;
  ok("a deal needs an existing company", (await owner.call("POST", `${CC}/deals/deals`, { ...dealIn, companyId: "nope" })).status === 400);

  console.log("\n[2] A group and its deal code");
  const sam = await account("Sam");
  const kim = await account("Kim");
  const lee = await account("Lee");
  const eve = await account("Eve");
  const g = (await sam("POST", "/groups", { name: "Ploeg Test" })).data.group;
  await sam("PUT", `/groups/${g.id}/settings`, { categories: [], allActivities: true, locationLabel: "Gent", lat: null, lng: null, radiusKm: 50, budgetBand: "any", dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null });
  const code0 = (await sam("GET", `/groups/${g.id}`)).data.group.inviteCode;
  await kim("POST", `/invites/${code0}/join`, {});
  await lee("POST", `/invites/${code0}/join`, {});
  const now = Math.floor(Date.now() / 1000);
  planFor(g.id, "p_bowl", "a_bowl", now - 3600);

  r = await sam("GET", "/deals/active");
  ok("the running deal is listed for the swipe cards", r.data.deals.length === 1 && r.data.deals[0].activityId === "a_bowl", r.data);
  r = await sam("GET", "/plans/p_bowl/extras");
  ok("the plan page shows the deal and how many people are missing", r.status === 200 && r.data.deals[0]?.missing === 1 && r.data.inviteCode === code0, r.data);
  ok("…no code yet for a group that is too small", (await sam("POST", `/plans/p_bowl/deals/${dealId}/code`)).status === 409);
  ok("an outsider sees nothing of the plan", (await eve("GET", "/plans/p_bowl/extras")).status === 403);

  const noor = await account("Noor");
  await noor("POST", `/invites/${code0}/join`, {});
  r = await sam("POST", `/plans/p_bowl/deals/${dealId}/code`);
  const code = r.data?.code?.code;
  ok("with four people the group gets a code of 8 characters without look-alikes", r.status === 200 && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/.test(code ?? ""), r.data);
  r = await kim("POST", `/plans/p_bowl/deals/${dealId}/code`);
  ok("every member sees the same code", r.data?.code?.code === code, r.data);
  ok("no code through another website", (await sam("POST", `/plans/p_bowl/deals/${dealId}/code`, undefined, { origin: "https://evil.example" })).status === 403);

  console.log("\n[3] The company page");
  const bar = person();
  ok("a made-up link does not work", (await bar("POST", "/zaak/session", { token: "x".repeat(43) })).status === 401);
  ok("without the link there is nothing to see", (await bar("GET", "/zaak/me")).status === 401);
  r = await owner.call("POST", `${CC}/deals/companies/co1/link`);
  const token = r.data?.link?.split("#")[1];
  ok("the owner makes a secret link for the company", !!token && token.length >= 40 && r.data.link.includes("/zaak#"), r.data);
  ok("…only its hash is stored", h.rows("SELECT token_hash AS t FROM venue_access WHERE company_id = 'co1'")[0].t !== token);
  r = await bar("POST", "/zaak/session", { token });
  const cookie = r.headers.getSetCookie?.().join(";") ?? "";
  ok("the link opens the company page", r.status === 200 && r.data.companyName === "Bowling De Kegel BV", r.data);
  ok("…with a cookie only that part of the site gets", /HttpOnly/i.test(cookie) && /Path=\/api\/zaak/i.test(cookie) && /SameSite=Strict/i.test(cookie), cookie);
  r = await bar("GET", "/zaak/me");
  ok("…showing their own deal", r.data.companyName === "Bowling De Kegel BV" && r.data.deals.length === 1, r.data);

  const other = person();
  const otherLink = (await owner.call("POST", `${CC}/deals/companies/co2/link`)).data.link.split("#")[1];
  await other("POST", "/zaak/session", { token: otherLink });
  ok("another company cannot see this code", (await other("POST", "/zaak/check", { code })).status === 404);
  r = await bar("POST", "/zaak/check", { code: `${code.slice(0, 4).toLowerCase()} - ${code.slice(4)}` });
  ok("the company checks it (typed with spaces, lower case and a dash)", r.status === 200 && r.data.code.groupName === "Ploeg Test" && r.data.code.groupSize === 4 && r.data.code.minPeople === 4, r.data);
  ok("…and gets no names of members", !/Sam|Kim|Lee|Noor/.test(r.text), r.text);
  ok("an unknown code is just unknown", (await bar("POST", "/zaak/check", { code: "AAAAAAAA" })).status === 404);
  r = await bar("POST", "/zaak/confirm", { code, people: 4 });
  ok("the company confirms", r.status === 200 && r.data.code.status === "confirmed", r.data);
  ok("…only once", (await bar("POST", "/zaak/confirm", { code, people: 4 })).status === 409);
  const red = h.rows("SELECT people, fee_cents, confirmed_via FROM redemptions WHERE kind = 'deal'")[0];
  ok("the fee to bill is counted (4 x 1 euro)", red.people === 4 && red.fee_cents === 400 && red.confirmed_via === "venue", red);
  r = await bar("GET", "/zaak/me");
  ok("the company's month shows it", r.data.monthGroups === 1 && r.data.monthPeople === 4 && r.data.recent.length === 1, r.data);
  r = await sam("GET", "/plans/p_bowl/extras");
  ok("the plan page shows the deal as used", r.data.deals[0].usedAt > 0 && !r.data.deals[0].code, r.data.deals);
  let mine = await balanceOf(noor);
  ok("every member earned 50 points for the confirmed deal", mine.balance === 50 && mine.level === "goer", mine);
  const chat = (await sam("GET", `/groups/${g.id}/messages`)).data.messages.map((m) => m.body).join(" | ");
  ok("the group chat says it was confirmed", chat.includes('Your deal "Gratis nacho\'s vanaf 4 personen" was confirmed.'), chat);

  console.log('\n[4] "We went": answered once, in "How was it?"');
  // the question opens the day after the plan, for whoever was in the group by then
  h.sql(`UPDATE group_members SET joined_at = unixepoch() - 10 * 86400 WHERE group_id = ${q(g.id)}`);
  h.sql(`UPDATE plans SET starts_at = unixepoch() - 2 * 86400 WHERE id = 'p_bowl'`);
  const went = (api, planId) => api("POST", `/plans/${planId}/review`, { outcome: "yes", thumb: "up" });
  r = await went(kim, "p_bowl");
  ok("the first answer earns points for answering (10), the visit does not count yet", r.status === 201 && r.data.earned === 10 && (await balanceOf(kim)).balance === 60, r.data);
  r = await went(sam, "p_bowl");
  ok("the second one confirms the visit: 30 more", r.status === 201 && r.data.earned === 40 && (await balanceOf(sam)).balance === 90, r.data);
  ok("…the first one got the visit points too", (await balanceOf(kim)).balance === 90, await balanceOf(kim));
  ok("answering twice is refused", (await went(sam, "p_bowl")).status === 409 && (await balanceOf(sam)).balance === 90);
  planFor(g.id, "p_hall", "a_hall", now - 2 * 86400);
  r = await lee("POST", "/plans/p_hall/review", { outcome: "no" });
  ok('"we did not go" earns nothing and is no visit', r.status === 201 && r.data.earned === 0 && h.rows("SELECT COUNT(*) AS n FROM plan_visits WHERE plan_id = 'p_hall'")[0].n === 0, r.data);
  await went(sam, "p_hall");
  await went(kim, "p_hall");
  ok("a second visit and answer the same day earn nothing extra", (await balanceOf(sam)).balance === 90, await balanceOf(sam));

  console.log("\n[5] Rewards");
  r = await owner.call("POST", `${CC}/deals/rewards`, { companyId: "co1", title: "Gratis pintje", cost: 60, active: true });
  ok("a reward with alcohol is refused (members can be 13)", r.status === 400, r.text.slice(0, 160));
  r = await owner.call("POST", `${CC}/deals/rewards`, { companyId: "co1", title: "Gratis drankje", description: "Aan de bar.", cost: 60, stock: 1, perUser: 1, active: true });
  const rewardId = r.data?.id;
  ok("the owner adds a reward", r.status === 200 && !!rewardId, r.text.slice(0, 200));
  r = await sam("POST", `/points/rewards/${rewardId}/redeem`);
  const samCode = r.data?.code;
  ok("Sam takes it: points come off and there is a code", r.status === 200 && r.data.points.balance === 30 && samCode.code.length === 8, r.data);
  ok("…and the level does not drop", r.data.points.level === "goer" && r.data.points.earned === 90, r.data.points);
  ok("Kim: sold out", (await kim("POST", `/points/rewards/${rewardId}/redeem`)).status === 409);
  ok("Sam cannot take it twice", (await sam("POST", `/points/rewards/${rewardId}/redeem`)).status === 409);
  r = await sam("POST", `/points/codes/${samCode.id}/cancel`);
  ok("Sam cancels: points back", r.status === 200 && r.data.points.balance === 90, r.data);
  ok("…only once", (await sam("POST", `/points/codes/${samCode.id}/cancel`)).status === 404);
  r = await noor("POST", `/points/rewards/${rewardId}/redeem`);
  ok("not enough points is refused and takes nothing", r.status === 409 && (await balanceOf(noor)).balance === 50, r.data);
  r = await kim("POST", `/points/rewards/${rewardId}/redeem`);
  const kimCode = r.data?.code;
  ok("now Kim can", r.status === 200 && r.data.points.balance === 30, r.data);
  ok("…somebody else cannot cancel it", (await sam("POST", `/points/codes/${kimCode.id}/cancel`)).status === 404);
  h.sql(`UPDATE profiles SET display_name = 'Kim Peeters' WHERE user_id = ${q(kim.id)}`);
  r = await bar("POST", "/zaak/check", { code: kimCode.code });
  ok("the company sees the reward and the first name, not the last name", r.data.code.kind === "reward" && r.data.code.personName === "Kim", r.data);
  ok("…and confirms it", (await bar("POST", "/zaak/confirm", { code: kimCode.code, people: 1 })).status === 200);
  h.sql(`UPDATE profiles SET display_name = 'Kim' WHERE user_id = ${q(kim.id)}`);
  ok("a used code cannot be cancelled", (await kim("POST", `/points/codes/${kimCode.id}/cancel`)).status === 404);
  h.sql(`UPDATE redemptions SET status = 'open', confirmed_at = NULL, expires_at = unixepoch() - 10 WHERE id = ${q(kimCode.id)}`);
  r = await bar("POST", "/zaak/confirm", { code: kimCode.code, people: 1 });
  ok("an expired code is refused", r.status === 409, r.data);
  ok("…and the points come back", (await balanceOf(kim)).balance === 90);

  console.log("\n[6] Who books, who drives");
  r = await sam("PUT", "/plans/p_hall/roles/book");
  ok("Sam books", r.status === 200 && r.data.roles.booker?.name === "Sam", r.data);
  ok("Kim cannot take it over", (await kim("PUT", "/plans/p_hall/roles/book")).status === 409);
  ok("only the booker ticks 'booked'", (await kim("PUT", "/plans/p_hall/booked", { booked: true })).status === 409);
  r = await sam("PUT", "/plans/p_hall/booked", { booked: true });
  ok("…Sam ticks it", r.data.roles.booker.booked === true, r.data);
  await lee("PUT", "/plans/p_hall/roles/drive", { seats: 1 });
  r = await kim("PUT", "/plans/p_hall/roles/ride", { driverId: lee.id });
  ok("Kim rides with Lee", r.data.roles.drivers[0]?.riders[0]?.name === "Kim", r.data);
  ok("a full car is full", (await sam("PUT", "/plans/p_hall/roles/ride", { driverId: lee.id })).status === 409);
  ok("you cannot ride with yourself", (await lee("PUT", "/plans/p_hall/roles/ride", { driverId: lee.id })).status === 409);
  r = await lee("DELETE", "/plans/p_hall/roles/drive");
  ok("Lee stops driving: Kim's seat goes too", r.data.roles.drivers.length === 0 && h.rows("SELECT COUNT(*) AS n FROM plan_roles WHERE role = 'ride'")[0].n === 0, r.data);

  console.log("\n[7] Rain");
  h.sql(`INSERT INTO activity_votes (id, group_id, activity_id, user_id, value, created_at) VALUES ('v1', ${q(g.id)}, 'a_laser', ${q(sam.id)}, 'like', unixepoch()), ('v2', ${q(g.id)}, 'a_laser', ${q(kim.id)}, 'like', unixepoch())`);
  h.sql(`UPDATE plans SET starts_at = unixepoch() + 2 * 86400 WHERE id = 'p_hall'`);
  h.sql(`DELETE FROM plan_roles`);
  planFor(g.id, "p_park", "a_park", now + 20 * 3600);
  r = await sam("GET", "/plans/p_park/weather");
  ok("rain is forecast for the outdoor plan", r.status === 200 && r.data.weather.state === "ok" && r.data.weather.wet && r.data.outdoor, r.data);
  ok("the weather service is told who is asking", wxAgent.includes("VIBIN") && wxAgent.includes("contact@vibin.be"), wxAgent);
  ok("indoor places are suggested, what the group liked first", r.data.alternatives[0]?.id === "a_laser" && r.data.alternatives[0].likes === 2 && r.data.needed === 4, r.data);
  const before = wxCalls;
  await sam("GET", "/plans/p_park/weather");
  ok("the forecast is cached", wxCalls === before, { before, wxCalls });
  h.sql(`UPDATE plans SET starts_at = unixepoch() - 2 * 86400 WHERE id = 'p_bowl'`);
  r = await sam("GET", "/plans/p_bowl/weather");
  ok("a plan that is over shows no forecast", r.data.weather.state === "none" && r.data.alternatives.length === 0, r.data);
  ok("you can only pick a suggestion", (await sam("PUT", "/plans/p_park/swap-choice", { activityId: "a_park" })).status === 409);
  for (const p of [sam, kim, lee]) r = await p("PUT", "/plans/p_park/swap-choice", { activityId: "a_laser" });
  ok("three of four is not everybody: nothing changes", r.data.switched === false && h.rows("SELECT activity_id AS a FROM plans WHERE id = 'p_park'")[0].a === "a_park", r.data);
  await sam("PUT", "/plans/p_park/roles/book");
  await sam("PUT", "/plans/p_park/booked", { booked: true });
  r = await noor("GET", "/plans/p_park/weather");
  ok("once booked nothing is suggested", r.data.booked === true && r.data.alternatives.length === 0, r.data);
  ok("…and nobody can move it", (await noor("PUT", "/plans/p_park/swap-choice", { activityId: "a_laser" })).status === 409);
  await sam("PUT", "/plans/p_park/booked", { booked: false });
  r = await noor("PUT", "/plans/p_park/swap-choice", { activityId: "a_laser" });
  ok("when everybody agrees the plan moves indoors", r.data.switched === true && h.rows("SELECT activity_id AS a FROM plans WHERE id = 'p_park'")[0].a === "a_laser", r.data);
  ok("…and the choices are cleared", h.rows("SELECT COUNT(*) AS n FROM plan_swap_votes")[0].n === 0);
  r = await sam("GET", `/groups/${g.id}/plans`);
  ok("the group's plans show the new place", r.data.plans.some((p) => p.id === "p_park" && p.activity.title === "Lasergame Binnen"), r.data.plans?.map((p) => p.activity.title));
  h.sql(`INSERT INTO date_options (id, match_id, group_id, starts_at, label, sort, created_at) VALUES ('d1', 'm_p_park', ${q(g.id)}, unixepoch() + 86400, 'Morgen', 0, unixepoch()), ('d2', 'm_p_park', ${q(g.id)}, unixepoch() + 30 * 86400, 'Later', 1, unixepoch())`);
  h.sql(`UPDATE matches SET matched_at = unixepoch() + 5 WHERE id = 'm_p_park'`);
  r = await sam("GET", `/groups/${g.id}/date-weather`);
  ok("date options get a forecast, far ones say 'later'", r.data.weather.d1?.state === "ok" && r.data.weather.d2?.state === "later", r.data);

  console.log("\n[8] Guests, data export and deleting an account");
  const guest = person();
  r = await guest("POST", `/public/invites/${code0}/join`, { name: "Gast" });
  ok("a guest joins by the link", r.status === 201, r.data);
  r = await guest("GET", "/plans/p_bowl/extras");
  ok("a guest may see the plan's extras", r.status === 200);
  ok("…without the invite code (guests can't invite)", r.data.inviteCode === null && !r.text.includes(code0), r.data);
  ok("…but not the points page", (await guest("GET", "/points")).status === 403);
  ok("…and a guest who has not swiped does not count yet", (await sam("GET", "/plans/p_park/weather")).data.needed === 4);
  r = await sam("GET", "/me/export");
  ok("the data export holds the points and codes", r.data.points.length >= 2 && r.data.codes.length >= 1, Object.keys(r.data));
  const samId = sam.id;
  r = await sam("POST", "/me/delete", { password: "supersecret123" });
  ok("deleting the account removes the points and unlinks the codes", r.status === 200 && h.rows(`SELECT COUNT(*) AS n FROM points_ledger WHERE user_id = ${q(samId)}`)[0].n === 0 && h.rows(`SELECT COUNT(*) AS n FROM redemptions WHERE user_id = ${q(samId)}`)[0].n === 0, r.data);
  ok("…the deal stays counted for the bill", h.rows("SELECT COUNT(*) AS n FROM redemptions WHERE kind = 'deal' AND status = 'confirmed'")[0].n === 1);

  console.log("\n[9] Figures, hand confirmation, links and the point amounts");
  r = await owner.call("GET", `${CC}/deals/overview`);
  const d = r.data.deals[0];
  ok("the deal's figures", d.confirmed === 1 && d.people === 4 && d.billedCents === 400 && d.seenByPeople >= 1 && d.matchedGroups === 1, d);
  r = await owner.call("GET", `${CC}/deals/stats`);
  ok("the totals (visits stay counted after an account is gone)", r.data.dealsUsed === 1 && r.data.billedCents === 400 && r.data.visits === 2 && r.data.rainSwaps === 1 && r.data.points.earned >= 180 && r.data.perMonth.length === 1, r.data);
  r = await owner.call("GET", `${CC}/deals/redemptions?kind=deal`);
  ok("the list of codes", r.data.total === 1 && r.data.rows[0].groupName === "Ploeg Test" && r.data.rows[0].channel === "web", r.data);
  r = await owner.call("GET", `${CC}/deals/redemptions.csv`);
  ok("…downloadable", r.status === 200 && r.text.includes("Ploeg Test") && r.text.includes("te factureren"), r.text.slice(0, 200));
  ok("a deal that was used cannot be deleted", (await owner.call("DELETE", `${CC}/deals/deals/${dealId}`)).status === 409);
  r = await owner.call("PUT", `${CC}/deals/deals/${dealId}`, { ...dealIn, active: false });
  ok("…but switched off", r.status === 200 && (await kim("GET", "/deals/active")).data.deals.length === 0, r.data);
  r = await owner.call("GET", `${CC}/team-log?q=nacho`);
  ok("the change is in the team log and can be put back", r.data.entries?.some((e) => e.action === "deal.update" && e.undoable), r.data.entries?.map((e) => [e.action, e.undoable]));
  r = await owner.call("PUT", `${CC}/deals/points-rules`, { visit: 10, deal: 20, review: 5, vote_on_time: 0 });
  ok("the owner changes the point amounts", r.status === 200 && (await balanceOf(kim)).rules.visit === 10, r.data);
  await owner.call("DELETE", `${CC}/deals/companies/co1/link`);
  ok("a withdrawn link stops working at once", (await bar("GET", "/zaak/me")).status === 401);
  await owner.call("POST", `${CC}/deals/companies/co2/link`);
  ok("a new link cancels the old one", (await other("GET", "/zaak/me")).status === 401);

  console.log("\n[10] Make a day of it");
  for (const [id, label] of [["food_drinks", "Eten"], ["entertainment", "Uit"], ["culture", "Cultuur"], ["relaxation", "Rust"]]) h.sql(`INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('${id}', '${label}', 'x', 0, 1)`);
  // around the bowling alley (50.9, 3.7)
  activity("a_pizza", "Pizzeria Test", { indoor: "indoor", lat: 50.901, category: "food_drinks" });
  activity("a_frituur", "Frituur Test", { indoor: "indoor", lat: 50.92, category: "food_drinks" });
  activity("a_film", "Cinema Test", { indoor: "indoor", lat: 50.91, category: "entertainment" });
  activity("a_museum", "Museum Test", { indoor: "indoor", lat: 50.94, category: "culture" });
  activity("a_pricy", "Dure Spa", { indoor: "indoor", lat: 50.902, category: "relaxation" });
  activity("a_far", "Ver Restaurant", { indoor: "indoor", lat: 51.4, category: "food_drinks" });
  h.sql(`UPDATE activities SET price_band = '100_plus', price_cents = 15000 WHERE id = 'a_pricy'`);
  const g2 = (await kim("POST", "/groups", { name: "Dagje Test" })).data.group;
  await kim("PUT", `/groups/${g2.id}/settings`, { categories: [], allActivities: true, locationLabel: "Gent", lat: null, lng: null, radiusKm: 50, budgetBand: "10_25", dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null });
  const code2 = (await kim("GET", `/groups/${g2.id}`)).data.group.inviteCode;
  await lee("POST", `/invites/${code2}/join`, {});
  planFor(g2.id, "p_day", "a_bowl", now + 3 * 86400);
  const day = "/plans/p_day/dayout";
  const ids = (list) => list.map((i) => i.activity.id).join();
  r = await kim("GET", day);
  ok("places of another kind nearby are suggested, food first", r.status === 200 && ids(r.data.dayOut.suggestions) === "a_pizza,a_film,a_museum" && r.data.dayOut.added.length === 0, r.data);
  ok("…with the distance from the plan, not from home", r.data.dayOut.suggestions[0].km === 0.1, r.data.dayOut.suggestions[0]);
  ok("an outsider sees nothing", (await eve("GET", day)).status === 403);
  ok("a place that is too far cannot be added", (await kim("PUT", `${day}/a_far`)).status === 400);
  ok("nor one above the group's budget", (await kim("PUT", `${day}/a_pricy`)).status === 400);
  ok("nor something of the plan's own kind", (await kim("PUT", `${day}/a_hall`)).status === 400);
  r = await kim("PUT", `${day}/a_pizza`);
  ok("a member adds a place", r.data.dayOut?.added[0]?.activity.id === "a_pizza" && r.data.dayOut.added[0].addedBy === "Kim" && r.data.dayOut.added[0].canRemove, r.data);
  ok("…then no second place to eat is suggested", !r.data.dayOut.suggestions.some((i) => i.activity.category === "food_drinks"), ids(r.data.dayOut.suggestions));
  ok("…and the chat says so", h.rows(`SELECT COUNT(*) AS n FROM messages WHERE group_id = ${q(g2.id)} AND body = 'Kim added Pizzeria Test to the plan.'`)[0].n === 1);
  ok("another member cannot take it off", (await lee("DELETE", `${day}/a_pizza`)).status === 403);
  r = await lee("PUT", `${day}/a_film`);
  ok("somebody else adds one too", r.data.dayOut?.added.length === 2, r.data);
  r = await kim("DELETE", `${day}/a_film`);
  ok("the organiser can take it off", r.status === 200 && ids(r.data.dayOut.added) === "a_pizza", r.data);
  await lee("PUT", `${day}/a_film`);
  await lee("PUT", `${day}/a_museum`);
  ok("three extras is the most", (await kim("PUT", `${day}/a_frituur`)).status === 400);
  r = await kim("GET", day);
  ok("…and then nothing more is suggested", r.data.dayOut.added.length === 3 && r.data.dayOut.suggestions.length === 0, r.data);
  ok("the data export holds what somebody added", (await lee("GET", "/me/export")).data.dayOutAdded?.length === 2);
  const guest2 = person();
  await guest2("POST", `/public/invites/${code2}/join`, { name: "Gast Twee" });
  ok("a guest sees it too, and cannot remove what somebody else added", (await guest2("GET", day)).status === 200 && (await guest2("DELETE", `${day}/a_pizza`)).status === 403);
}

main()
  .catch((e) => {
    console.error(e);
    ok("the test ran to the end", false, String(e?.stack ?? e));
  })
  .finally(() => {
    wx.close();
    h.finish();
  });
