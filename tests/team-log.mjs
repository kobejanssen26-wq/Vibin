/**
 * "What is my team doing?" — the team log and "put this back", API and browser, on a throw-away local copy (never production).
 *
 *   node tests/team-log.mjs        (needs `npm run build` first)
 *
 * [1] a team member edits an activity: it is in the log with their name and the old title; the owner can put it back
 * [2] changed again in between: nothing is overwritten, the owner is told, and the earlier changes can be put back in turn
 * [3] a removed (hidden) activity comes back, and so does a category
 * [4] files and folders: rename and trash go back through the File Manager's own rules
 * [5] company requests, the rights of a team member
 * [6] people, filters, search, paging
 * [7] who may read the log and put things back (owner only), and what the log never shows
 * [8] the page in a browser (Dutch and English, a phone)
 * [9] every change leaves a line, even where the route writes none of its own (the safety net)
 */
import { createRequire } from "node:module";
import { createHarness, CC } from "./helpers/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const h = createHarness({ port: Number(process.env.PORT ?? 8905) });
const { ok, BASE, sleep } = h;

const act = (id) => h.rows(`SELECT title, city, active, status FROM activities WHERE id = '${id}'`)[0];
const entry = (r, action, label) => (r.data?.entries ?? []).find((e) => e.action === action && (label === undefined || e.label === label));

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const dana = await h.joinViaInvite(owner, "dana@test.local", ["catalogue", "storage.read", "storage.write", "partners.read", "partners.write"], "Dana Peeters");
  const eli = await h.joinViaInvite(owner, "eli@test.local", ["catalogue"], "Eli Maes");
  const team = (await owner.call("GET", `${CC}/team`)).data.members;
  const danaId = team.find((m) => m.email === "dana@test.local").id;
  const eliId = team.find((m) => m.email === "eli@test.local").id;
  const ownerId = team.find((m) => m.role === "owner").id;
  h.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_t', 'Test', 'dataset', 1, '{}', unixepoch())`);
  h.sql(`INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('sport', 'Sport', '🏅', 0, 1)`);
  for (const [id, title] of [["a1", "Escape Room Gent"], ["a2", "Bowling Brugge"]]) {
    h.sql(`INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, price_band, price_cents, status, active, source, tags, created_at, updated_at) VALUES ('${id}', 'prov_t', '${title}', 'Een test', 'sport', 'Gent', 'Gent', '10_25', 1500, 'verified', 1, 'test', '[]', unixepoch(), unixepoch())`);
  }

  console.log("\n[1] An edit is in the log, and can be put back");
  let r = await dana.call("PUT", `${CC}/activities/a1`, { title: "Escape Room Gent (nieuw)", city: "Brugge" });
  ok("a team member (catalogue) edits an activity", r.status === 200, r.text.slice(0, 120));
  r = await owner.call("GET", `${CC}/team-log?person=${danaId}`);
  const e1 = entry(r, "activity.update");
  ok("the owner sees it with the person's name, what it was about (the old title) and that it is a change", !!e1 && e1.person?.name === "Dana Peeters" && e1.label === "Escape Room Gent" && e1.kind === "change" && e1.targetId === "a1", [r.status, r.text.slice(0, 500)]);
  ok("…it can be put back", e1?.undoable === true && e1?.undone === null);
  ok("…and the answer carries no address, browser or secret", !/"ip"|user_agent|userAgent|password|token/i.test(r.text), r.text.slice(0, 200));
  r = await owner.call("GET", `${CC}/team-log/${e1.id}`);
  const lines = Object.fromEntries((r.data?.preview ?? []).map((l) => [l.field, l]));
  ok("what putting it back would change is shown first (the title and the city, from → to)", lines.title?.from === "Escape Room Gent (nieuw)" && lines.title?.to === "Escape Room Gent" && lines.city?.from === "Brugge" && lines.city?.to === "Gent", r.data?.preview);
  const was = h.rows("SELECT updated_at AS u FROM activities WHERE id = 'a1'")[0].u;
  await sleep(1100);
  r = await owner.call("POST", `${CC}/team-log/${e1.id}/undo`, {});
  ok("the owner puts it back", r.status === 200 && r.data?.ok === true, r.text.slice(0, 160));
  ok("…the activity is as it was", act("a1").title === "Escape Room Gent" && act("a1").city === "Gent", act("a1"));
  ok("…and it counts as changed now (the time moved on)", h.rows("SELECT updated_at AS u FROM activities WHERE id = 'a1'")[0].u > was);
  r = await owner.call("GET", `${CC}/team-log?person=${danaId}`);
  const again = entry(r, "activity.update");
  const undoRow = (await owner.call("GET", `${CC}/team-log?person=${ownerId}`)).data.entries.find((e) => e.action === "team.undo");
  ok("the 'put back' row names the person whose change it was (and the thing)", undoRow?.details?.by === "Dana Peeters" && undoRow?.label === "Escape Room Gent" && undoRow?.details?.undid === "activity.update", undoRow);
  ok("the log still shows the edit, now marked as put back (by whom, when) and without a button", again?.undoable === false && again?.undone?.by === (team.find((m) => m.role === "owner").displayName ?? again?.undone?.by) && again?.undone?.at > 0, again);
  ok("…and the putting back is in the log too (written down by the owner)", !!(await owner.call("GET", `${CC}/team-log?person=${ownerId}`)).data?.entries?.find((e) => e.action === "team.undo" && e.label === "Escape Room Gent"));
  r = await owner.call("POST", `${CC}/team-log/${e1.id}/undo`, {});
  ok("the same change cannot be put back twice", r.status === 409 && r.data?.error?.details?.code === "already" || r.status === 409, [r.status, r.text.slice(0, 120)]);

  console.log("\n[2] Changed again in between: nothing is overwritten");
  await dana.call("PUT", `${CC}/activities/a1`, { title: "Escape A" });
  await eli.call("PUT", `${CC}/activities/a1`, { title: "Escape B" });
  r = await owner.call("GET", `${CC}/team-log?q=Escape`);
  const edits = (r.data?.entries ?? []).filter((e) => e.action === "activity.update" && e.undoable);
  const danaEdit = edits.find((e) => e.person?.id === danaId);
  const eliEdit = edits.find((e) => e.person?.id === eliId);
  ok("both edits are in the log, each under its own person", !!danaEdit && !!eliEdit);
  r = await owner.call("POST", `${CC}/team-log/${danaEdit.id}/undo`, {});
  ok("putting back the first one is refused (it was changed again afterwards) with a plain message", r.status === 409 && /changed again/i.test(r.text), [r.status, r.text.slice(0, 160)]);
  ok("…nothing was overwritten", act("a1").title === "Escape B");
  ok("…and the refused one can still be put back later (it is not marked as done)", ((await owner.call("GET", `${CC}/team-log/${danaEdit.id}`)).data?.entry?.undone ?? null) === null);
  r = await owner.call("POST", `${CC}/team-log/${eliEdit.id}/undo`, {});
  ok("the later change goes back first", r.status === 200 && act("a1").title === "Escape A", act("a1"));
  r = await owner.call("POST", `${CC}/team-log/${danaEdit.id}/undo`, {});
  ok("…and then the earlier one", r.status === 200 && act("a1").title === "Escape Room Gent", act("a1"));

  console.log("\n[3] A removed activity and a category come back");
  r = await eli.call("DELETE", `${CC}/activities/a2`);
  ok("a team member removes an activity (it is only hidden)", r.status === 200 && act("a2").active === 0 && act("a2").status === "inactive", act("a2"));
  r = await owner.call("GET", `${CC}/team-log?person=${eliId}`);
  const del = entry(r, "activity.delete", "Bowling Brugge");
  ok("the log says who removed what, as a removal", !!del && del.kind === "delete" && del.undoable, del);
  r = await owner.call("POST", `${CC}/team-log/${del.id}/undo`, {});
  ok("putting it back makes it visible again, with its old status", r.status === 200 && act("a2").active === 1 && act("a2").status === "verified", act("a2"));
  r = await dana.call("PATCH", `${CC}/categories/sport`, { label: "Sporten" });
  ok("a category is renamed", r.status === 200 && h.rows("SELECT label FROM activity_categories WHERE id = 'sport'")[0].label === "Sporten", r.text.slice(0, 100));
  r = await owner.call("GET", `${CC}/team-log?q=category`);
  const cat = entry(r, "category.update", "Sport");
  ok("…it is in the log under its old name", !!cat?.undoable, cat);
  r = await owner.call("POST", `${CC}/team-log/${cat.id}/undo`, {});
  ok("…and goes back", r.status === 200 && h.rows("SELECT label FROM activity_categories WHERE id = 'sport'")[0].label === "Sport");

  console.log("\n[4] Files and folders");
  const cfg = (await dana.call("GET", `${CC}/storage/config`)).data;
  r = await dana.call("POST", `${CC}/storage/folders`, { parentId: cfg.rootId, name: "Alpha" });
  const folderId = r.data?.folder?.id;
  ok("a team member makes a folder", r.status === 201 && !!folderId, r.text.slice(0, 120));
  await dana.call("PATCH", `${CC}/storage/folders/${folderId}`, { name: "Beta" });
  r = await owner.call("GET", `${CC}/team-log?person=${danaId}&q=Beta`);
  const ren = entry(r, "storage.folder_rename");
  ok("the rename is in the log and can be put back", !!ren?.undoable && ren.label === "Beta", ren);
  r = await owner.call("POST", `${CC}/team-log/${ren.id}/undo`, {});
  ok("…and the folder has its old name again", r.status === 200 && h.rows(`SELECT name FROM doc_folders WHERE id = '${folderId}'`)[0].name === "Alpha", r.text.slice(0, 120));
  await dana.call("DELETE", `${CC}/storage/folders/${folderId}`);
  ok("trashing a folder puts it in the bin", h.rows(`SELECT deleted_at AS d FROM doc_folders WHERE id = '${folderId}'`)[0].d !== null);
  r = await owner.call("GET", `${CC}/team-log?person=${danaId}&only=undoable`);
  const trash = entry(r, "storage.folder_trash");
  ok("…and the log offers to take it out again", !!trash?.undoable && trash.kind === "delete", trash);
  r = await owner.call("POST", `${CC}/team-log/${trash.id}/undo`, {});
  ok("…which does", r.status === 200 && h.rows(`SELECT deleted_at AS d FROM doc_folders WHERE id = '${folderId}'`)[0].d === null, r.text.slice(0, 120));
  await dana.call("DELETE", `${CC}/storage/folders/${folderId}`);
  r = await owner.call("POST", `${CC}/storage/trash/purge`, { type: "folder", id: folderId });
  r = await owner.call("GET", `${CC}/team-log?person=${danaId}&only=undoable`);
  const trash2 = (r.data?.entries ?? []).filter((e) => e.action === "storage.folder_trash")[0];
  r = await owner.call("POST", `${CC}/team-log/${trash2.id}/undo`, {});
  ok("something deleted for good cannot be brought back (and the owner is told, nothing breaks)", r.status === 409 && /no longer exists/i.test(r.text), [r.status, r.text.slice(0, 120)]);

  console.log("\n[5] Company requests and the rights of a team member");
  h.sql(`INSERT INTO signups (id, kind, email, company, consent_version, status) VALUES ('biz0000001x', 'business', 'info@gentescape.test', 'Escape Gent', 'test', 'new')`);
  r = await owner.call("PATCH", `${CC}/signups/biz0000001x`, { status: "handled" });
  ok("the owner marks a company request as handled", r.status === 200 && h.rows("SELECT status FROM signups WHERE id = 'biz0000001x'")[0].status === "handled");
  r = await owner.call("GET", `${CC}/team-log?person=${ownerId}&q=signups`);
  const st = entry(r, "signups.status", "Escape Gent");
  ok("it is in the log (the owner's own actions too), and goes back", !!st?.undoable, st);
  r = await owner.call("POST", `${CC}/team-log/${st.id}/undo`, {});
  ok("…to 'new' with no handled-date", r.status === 200 && h.rows("SELECT status, handled_at AS h FROM signups WHERE id = 'biz0000001x'")[0].status === "new" && h.rows("SELECT handled_at AS h FROM signups WHERE id = 'biz0000001x'")[0].h === null);
  r = await owner.call("PATCH", `${CC}/team/developers/${eliId}`, { permissions: ["catalogue", "support"] });
  ok("the owner gives a team member one more right", r.status === 200, r.text.slice(0, 120));
  r = await owner.call("GET", `${CC}/team-log?person=${ownerId}&q=eli@`);
  const perm = entry(r, "team.permissions_changed");
  ok("it is in the log, with who it concerned", !!perm && perm.label === "eli@test.local" && perm.undoable, perm);
  r = await owner.call("POST", `${CC}/team-log/${perm.id}/undo`, {});
  const permsNow = JSON.parse(h.rows(`SELECT permissions FROM developer_access WHERE user_id = '${eliId}'`)[0].permissions);
  ok("…and the rights go back to what they were", r.status === 200 && permsNow.join() === "catalogue", permsNow);
  r = await eli.call("GET", `${CC}/support/tickets`);
  ok("(and the person really cannot use the extra right any more)", r.status === 403, r.status);
  await owner.call("GET", `${CC}/signups/export?kind=user`);

  console.log("\n[6] People, filters, search, paging");
  r = await owner.call("GET", `${CC}/team-log/people`);
  const people = r.data?.people ?? [];
  const pd = people.find((p) => p.id === danaId);
  ok("everybody who works in the admin is listed, the owner first", people.length === 3 && people[0].role === "owner" && !!pd && !!people.find((p) => p.id === eliId), people.map((p) => `${p.name}:${p.role}`));
  ok("…with what they did lately and when they were last active", pd.week >= 3 && pd.month >= pd.week && pd.lastAt > 0, pd);
  await dana.call("GET", `${CC}/team-log`); // not theirs: refused, and written down
  r = await owner.call("GET", `${CC}/team-log?only=denied`);
  ok("a refused attempt is in the log and in the 'Refused' filter", (r.data?.entries ?? []).some((e) => e.person?.id === danaId && e.kind === "security" && /denied/.test(e.action)), r.text.slice(0, 200));
  ok("…and counted on the person", (await owner.call("GET", `${CC}/team-log/people`)).data.people.find((p) => p.id === danaId).denied >= 1);
  r = await owner.call("GET", `${CC}/team-log?only=undoable`);
  ok("the 'can be put back' filter shows only changes that still can", (r.data?.entries ?? []).length > 0 && r.data.entries.every((e) => e.undoable === true), (r.data?.entries ?? []).map((e) => `${e.action}:${e.undoable}`));
  r = await owner.call("GET", `${CC}/team-log?only=reads`);
  ok("the 'opened or downloaded' filter shows exports and the like", (r.data?.entries ?? []).some((e) => e.action === "signups.export" && e.kind === "read") && r.data.entries.every((e) => e.kind === "read"), (r.data?.entries ?? []).map((e) => e.action));
  r = await owner.call("GET", `${CC}/team-log?q=${encodeURIComponent("bowling")}`);
  ok("search finds an entry by what it was about", (r.data?.entries ?? []).length >= 1 && r.data.entries.every((e) => /bowling/i.test(JSON.stringify(e))), (r.data?.entries ?? []).length);
  r = await owner.call("GET", `${CC}/team-log?q=${encodeURIComponent("%")}`);
  ok("a % in the search is only a character", r.status === 200 && (r.data?.entries ?? []).length === 0, (r.data?.entries ?? []).length);
  const p1 = await owner.call("GET", `${CC}/team-log?limit=3`);
  const p2 = await owner.call("GET", `${CC}/team-log?limit=3&before=${p1.data.next}`);
  const ids1 = p1.data.entries.map((e) => e.id);
  ok("paging: three at a time, newest first, the next page continues without repeating", p1.data.entries.length === 3 && !!p1.data.next && p2.data.entries.length > 0 && p2.data.entries.every((e) => !ids1.includes(e.id)) && p1.data.entries.every((e, i, a) => i === 0 || a[i - 1].at >= e.at), [ids1.length, p1.data.next]);
  for (const bad of ["person=../x", "before=nonsense", "person=a%20b"]) {
    const x = await owner.call("GET", `${CC}/team-log?${bad}`);
    ok(`a silly parameter is refused, not a server error (${bad})`, x.status === 400, x.status);
  }
  r = await owner.call("GET", `${CC}/team-log?limit=99999&only=whatever`);
  ok("a silly limit is put back in range and an unknown filter means 'everything'", r.status === 200 && r.data.entries.length <= 100);

  console.log("\n[7] Who may do what");
  const anon = new h.Client();
  for (const [who, client, expect] of [["a team member", dana, 403], ["a developer with one right", eli, 403], ["nobody signed in", anon, 401]]) {
    const a = await client.call("GET", `${CC}/team-log`);
    const b = await client.call("GET", `${CC}/team-log/people`);
    const c2 = await client.call("POST", `${CC}/team-log/${e1.id}/undo`, {});
    const d = await client.call("GET", `${CC}/team-log/${e1.id}`);
    ok(`${who}: the log, the people, an entry and "put back" are all refused (${expect})`, [a, b, c2, d].every((x) => x.status === expect), [a.status, b.status, c2.status, d.status]);
  }
  const t1 = await owner.call("GET", `${CC}/team-log/doesnotexist1`);
  ok("an entry that does not exist is a plain 404", t1.status === 404, t1.status);
  const t2 = await owner.call("POST", `${CC}/team-log/${(await owner.call("GET", `${CC}/team-log?only=reads&limit=1`)).data.entries[0].id}/undo`, {});
  ok("something that cannot be put back says so (400), it does not guess", t2.status === 400, [t2.status, t2.text.slice(0, 100)]);
  const sys = h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE actor_type = 'system'")[0].n;
  r = await owner.call("GET", `${CC}/team-log?limit=100`);
  ok("what the system did on its own (back-ups) is not 'the team'", (r.data?.entries ?? []).every((e) => e.person !== null) || sys === 0);

  console.log("\n[9] Every change leaves a line");
  {
    const before = h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.request'")[0].n;
    await owner.call("GET", `${CC}/categories`);
    await owner.call("GET", `${CC}/activities`);
    await owner.call("POST", `${CC}/milestones/seen`, {});
    ok("reading, and marking a party as seen, leave no line", h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.request'")[0].n === before);
    const cats = (await owner.call("GET", `${CC}/categories`)).data.categories.map((c) => c.id);
    r = await owner.call("POST", `${CC}/categories/reorder`, { ids: [...cats].reverse() });
    ok("a change whose route writes no audit line of its own (re-ordering the categories) works", r.status === 200, [r.status, r.text.slice(0, 100)]);
    r = await owner.call("GET", `${CC}/team-log?person=${ownerId}&q=reorder`);
    const line = (r.data?.entries ?? []).find((e) => e.action === "admin.request");
    ok("…and still leaves a plain line: who, when, which route (no body)", !!line && line.kind === "change" && line.details.method === "POST" && line.details.path === "/categories/reorder" && !/ids/.test(JSON.stringify(line)), line);
    ok("…it cannot be put back (nothing to put back with one click) but it is there", line?.undoable === false);
    const refused = await eli.call("PATCH", `${CC}/signups/biz0000001x`, { status: "handled" });
    r = await owner.call("GET", `${CC}/team-log?person=${eliId}&only=denied`);
    ok("a refused change is logged as the refusal it is, not as a change", refused.status === 403 && (r.data?.entries ?? []).some((e) => /denied/.test(e.action)) && !(r.data?.entries ?? []).some((e) => e.action === "admin.request"), [refused.status, (r.data?.entries ?? []).map((e) => e.action)]);
    const again = h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.request'")[0].n;
    await owner.call("PUT", `${CC}/activities/a1`, { city: "Aalst" });
    ok("a route that does write its own line does not get a second one", h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.request'")[0].n === again);
  }

  console.log("\n[8] The page");
  const browser = await chromium.launch();
  const open = async (client, lang = "nl", { width = 1366, height = 900 } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    await ctx.addCookies(h.cookiesFor(client));
    await ctx.addInitScript((l) => localStorage.setItem("vibin.admin.lang", l), lang);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    return { ctx, page };
  };
  const goto = async (page, p) => {
    await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
    await page.locator("aside").first().waitFor();
  };
  // something fresh to put back in the browser
  await eli.call("PUT", `${CC}/activities/a2`, { title: "Bowling Brugge Centrum" });
  {
    const { ctx, page } = await open(owner);
    await goto(page, "/admin/team-activity");
    await page.getByRole("heading", { name: "Wat doet mijn team?" }).waitFor();
    ok("the owner opens the page from the menu section 'Team en beveiliging'", (await page.getByRole("navigation", { name: /Onderdelen van/ }).getByRole("link", { name: "Teamactiviteit" }).getAttribute("aria-current")) === "page");
    await page.locator("[data-team-log] li").first().waitFor();
    const cards = page.locator("[data-team-people] button");
    ok("a card for everybody and one per person", (await cards.count()) === 4, await cards.allInnerTexts());
    const text = await page.locator("[data-team-people]").innerText();
    ok("…each with the role, when they were last active and what they did this week", /Dana Peeters/.test(text) && /Laatst actief/.test(text) && /deze week/.test(text), text.slice(0, 300));
    ok("…and the refused attempts of a person are pointed out", /geweigerde pogingen deze maand/.test(text), text.slice(0, 300));
    await page.locator('[data-person="' + eliId + '"]').click();
    await page.getByRole("heading", { name: "Wat Eli Maes deed" }).waitFor();
    await page.waitForTimeout(500);
    const rows = await page.locator("[data-team-log] li").allInnerTexts();
    ok("choosing a person shows only what that person did, in plain sentences", rows.length >= 2 && rows.every((x) => /Eli Maes/.test(x)) && rows.some((x) => /Paste de activiteit .Bowling Brugge. aan/.test(x)), rows.slice(0, 3));
    ok("…with the time of day, a day heading, and a label for the kind", (await page.locator("[data-team-log] h3").count()) >= 1 && /\d\d:\d\d/.test(rows[0]) && /wijziging|verwijderd/.test(rows[0]), rows[0]);
    const undo = page.locator('[data-entry="activity.update"] [data-undo]').first();
    await undo.click();
    await page.getByRole("heading", { name: "Dit terugzetten?" }).waitFor();
    const dialog = await page.locator("[data-undo-preview]").innerText();
    ok("'Zet terug' first shows what will change", /title/.test(dialog) && /Bowling Brugge Centrum/.test(dialog) && /Bowling Brugge/.test(dialog), dialog);
    await page.getByRole("button", { name: "Annuleren" }).click();
    ok("cancelling changes nothing", act("a2").title === "Bowling Brugge Centrum");
    await undo.click();
    await page.getByRole("button", { name: "Zet terug", exact: true }).last().click();
    await page.locator("[data-notice]").waitFor();
    ok("confirming puts it back and says so", (await page.locator("[data-notice]").innerText()).includes("Klaar. Het is weer zoals het was.") && act("a2").title === "Bowling Brugge", act("a2"));
    await page.locator("[data-undone]").first().waitFor();
    ok("…the row now says by whom it was put back (and has no button)", /Teruggezet door/.test(await page.locator("[data-undone]").first().innerText()) && (await page.locator('[data-entry="activity.update"] [data-undo]').count()) === 0);
    await page.locator('[data-team-people] button').first().click();
    await page.getByRole("group", { name: "Toon" }).getByRole("button", { name: "Geweigerd" }).click();
    await page.waitForTimeout(500);
    const denied = await page.locator("[data-team-log] li").allInnerTexts();
    ok("the 'Geweigerd' filter shows only refused attempts", denied.length >= 1 && denied.every((x) => /geweigerd/.test(x)), denied.slice(0, 2));
    await page.getByRole("group", { name: "Toon" }).getByRole("button", { name: "Alles" }).click();
    await page.getByRole("textbox", { name: "Zoek in het logboek" }).fill("zzzzzz-nothing");
    await page.locator("[data-empty]").waitFor();
    ok("a search without result says so", (await page.locator("[data-empty]").innerText()).includes("Hier staat nog niets"));
    ok("the page does not scroll sideways", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(owner, "en");
    await goto(page, "/admin/team-activity");
    await page.getByRole("heading", { name: "What is my team doing?" }).waitFor();
    await page.locator("[data-team-log] li").first().waitFor();
    const body = await page.locator("[data-team-log]").innerText();
    ok("in English too", /Edited the activity/.test(body) && /today/i.test(body) && /Put back/.test(await page.locator("[data-team-log]").innerText()), body.slice(0, 200));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(owner, "nl", { width: 390, height: 800 });
    await goto(page, "/admin/team-activity").catch(async () => {
      await page.goto(BASE + "/admin/team-activity");
    });
    await page.locator("[data-team-log] li").first().waitFor();
    ok("on a phone nothing scrolls sideways", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(dana);
    await page.goto(BASE + "/admin/team-activity", { waitUntil: "domcontentloaded" });
    await page.locator("aside").first().waitFor();
    await sleep(800);
    const main = await page.locator("main").innerText();
    ok("a team member who types the address gets no log (only the owner sees it)", !/Wat doet mijn team/.test(main) && (await page.locator("[data-team-log]").count()) === 0, main.slice(0, 120));
    ok("…and the tab is not in their menu", (await page.getByRole("link", { name: "Teamactiviteit" }).count()) === 0);
    await ctx.close();
  }
  await browser.close();
  h.finish();
}

main().catch((e) => {
  console.error("CRASHED", e);
  h.stop();
  process.exit(1);
});
