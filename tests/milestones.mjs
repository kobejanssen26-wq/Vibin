/**
 * Milestones: API and browser, on a throw-away local copy (never production).
 *
 *   node tests/milestones.mjs        (needs `npm run build` first)
 *
 * [1] the first look is quiet (what was already reached is history, no party for it)
 * [2] a threshold crossed later is written down once, and everybody on the team gets the party once (each person on their own)
 * [3] changing the rules: checked input, unknown metrics refused, what is already reached under a new list stays quiet, standard lists come back
 * [4] the cron notices a milestone by itself
 * [5] who may do what (the rules and the numbers are the owner's; the party is for everybody on the team; nobody signed in gets nothing)
 * [6] the owner's Home: the party opens, closes, does not come back, and is listed under "Behaalde mijlpalen"
 * [7] a team member gets the same party on their Home, without any numbers
 * [8] Settings → Mijlpalen: shows the numbers, saves a list, refuses a wrong one, brings back the standard lists; English too
 */
import { createRequire } from "node:module";
import { createHarness, CC } from "./helpers/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const h = createHarness({ port: Number(process.env.PORT ?? 8903) });
const { ok, BASE, sleep } = h;

const addSignups = (n, from = 0) => {
  for (let i = from; i < from + n; i++) {
    h.sql(`INSERT INTO signups (id, kind, email, consent_version) VALUES ('t${i}', 'user', 'p${i}@milestone-tests.dev', 'test')`);
  }
};
const cron = () => fetch(`${BASE}/__scheduled?cron=*%2F30+*+*+*+*`).then((r) => r.status);
const unseenOf = (r) => (r.data?.unseen ?? []).map((m) => `${m.metric}:${m.threshold}`).sort();

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const staff = await h.joinViaInvite(owner, "staff@test.local", ["catalogue"], "Staff Person");

  console.log("\n[1] The first look is quiet");
  let r = await owner.call("GET", `${CC}/milestones`);
  ok("the first look answers, and nothing is to be celebrated yet", r.status === 200 && unseenOf(r).length === 0, r.text.slice(0, 200));
  ok("the answer says only what was reached, never a number of today", !/"value"|"count"|"total"/.test(r.text), r.text.slice(0, 200));
  const already = h.rows("SELECT metric, threshold, silent FROM milestones");
  ok("whatever was reached before the first look is written down as history (silent)", already.every((m) => m.silent === 1), already);

  console.log("\n[2] A milestone crossed later: written down once, a party for everybody once");
  addSignups(10);
  r = await owner.call("GET", `${CC}/milestones`);
  ok("ten sign-ups: the owner has a party for '10 sign-ups'", unseenOf(r).join() === "signups:10", unseenOf(r));
  r = await owner.call("GET", `${CC}/milestones`);
  ok("asking again does not write it down a second time", h.rows("SELECT id FROM milestones WHERE metric = 'signups' AND threshold = 10").length === 1 && unseenOf(r).join() === "signups:10");
  let s = await staff.call("GET", `${CC}/milestones`);
  ok("the team member (only the catalogue) has the same party for themselves", unseenOf(s).join() === "signups:10", s.text.slice(0, 200));
  const seen = await owner.call("POST", `${CC}/milestones/seen`, {});
  r = await owner.call("GET", `${CC}/milestones`);
  s = await staff.call("GET", `${CC}/milestones`);
  ok("the owner has seen it: no party again for the owner…", seen.status === 200 && unseenOf(r).length === 0, unseenOf(r));
  ok("…and the team member still has theirs (everybody once, each on their own)", unseenOf(s).join() === "signups:10", unseenOf(s));
  await staff.call("POST", `${CC}/milestones/seen`, {});
  s = await staff.call("GET", `${CC}/milestones`);
  ok("…until they have seen it too", unseenOf(s).length === 0);
  ok("it stays in the list of what was reached, for both", (r.data.recent ?? []).some((m) => m.metric === "signups" && m.threshold === 10) && (s.data.recent ?? []).some((m) => m.metric === "signups" && m.threshold === 10));

  console.log("\n[3] Changing the rules");
  r = await owner.call("GET", `${CC}/milestone-rules`);
  const signupsRule = r.data?.metrics?.find((m) => m.key === "signups");
  ok("the owner sees every number with its value now, its list, the standard list and the next milestone", r.status === 200 && r.data.metrics.length === 11 && signupsRule?.value === 10 && signupsRule?.next === 25, signupsRule);
  const bad = [
    ["a word", { rules: { signups: ["x"] } }],
    ["a fraction", { rules: { signups: [1.5] } }],
    ["zero", { rules: { signups: [0] } }],
    ["negative", { rules: { signups: [-1] } }],
    ["too big", { rules: { signups: [1e12] } }],
    ["not a list", { rules: { signups: 5 } }],
    ["an unknown metric", { rules: { nonsense: [5] } }],
    ["no rules at all", {}],
    ["too many", { rules: { signups: Array.from({ length: 41 }, (_v, i) => i + 1) } }],
  ];
  for (const [what, body] of bad) {
    const x = await owner.call("PUT", `${CC}/milestone-rules`, body);
    ok(`refused: ${what}`, x.status === 400, [x.status, x.text.slice(0, 100)]);
  }
  ok("…and nothing was changed by the refusals", (await owner.call("GET", `${CC}/milestone-rules`)).data.metrics.find((m) => m.key === "signups").thresholds.join() === signupsRule.thresholds.join());
  r = await owner.call("PUT", `${CC}/milestone-rules`, { rules: { signups: [20, 5, 5, 12] } });
  const after = r.data?.metrics?.find((m) => m.key === "signups");
  ok("a list is saved sorted and without duplicates", r.status === 200 && after?.thresholds.join() === "5,12,20", after);
  r = await owner.call("GET", `${CC}/milestones`);
  ok("5 is below what is reached already (10): history, no party", unseenOf(r).length === 0, unseenOf(r));
  ok("…and written down as quiet", h.rows("SELECT silent FROM milestones WHERE metric = 'signups' AND threshold = 5")[0]?.silent === 1);
  ok("12 is not reached yet: still to come (next = 12)", after?.next === 12);
  addSignups(10, 10);
  r = await owner.call("GET", `${CC}/milestones`);
  ok("twenty sign-ups: a party for 12 and for 20", unseenOf(r).join() === "signups:12,signups:20", unseenOf(r));
  r = await owner.call("PUT", `${CC}/milestone-rules`, { rules: { signups: [] } });
  ok("an empty list switches that milestone off", r.status === 200 && r.data.metrics.find((m) => m.key === "signups").thresholds.length === 0 && r.data.metrics.find((m) => m.key === "signups").next === null);
  r = await owner.call("PUT", `${CC}/milestone-rules`, { reset: true });
  ok("the standard lists come back", r.status === 200 && r.data.metrics.find((m) => m.key === "signups").thresholds.join() === signupsRule.defaults.join(), r.data?.metrics?.find((m) => m.key === "signups"));
  ok("…and the change is in the audit log", h.rows("SELECT action FROM audit_log WHERE action LIKE 'milestones.%'").length >= 3, h.rows("SELECT action FROM audit_log WHERE action LIKE 'milestones.%'"));

  console.log("\n[4] The cron notices a milestone by itself");
  addSignups(5, 20); // 25 sign-ups: the standard list has 25
  ok("the 30-minute cron runs", (await cron()) === 200);
  await sleep(1500);
  ok("…and wrote '25 sign-ups' down without anybody opening the admin", h.rows("SELECT silent FROM milestones WHERE metric = 'signups' AND threshold = 25")[0]?.silent === 0);
  r = await owner.call("GET", `${CC}/milestones`);
  ok("…so the party is waiting for the owner", unseenOf(r).includes("signups:25"), unseenOf(r));
  await owner.call("POST", `${CC}/milestones/seen`, {});
  await staff.call("POST", `${CC}/milestones/seen`, {});

  console.log("\n[5] Who may do what");
  const anon = new h.Client();
  const checks = [
    ["GET", `${CC}/milestones`, undefined],
    ["POST", `${CC}/milestones/seen`, {}],
    ["GET", `${CC}/milestone-rules`, undefined],
    ["PUT", `${CC}/milestone-rules`, { rules: { signups: [1] } }],
  ];
  for (const [m, p, b] of checks) {
    const x = await anon.call(m, p, b);
    ok(`nobody signed in: ${m} ${p.replace(CC, "")} → 401`, x.status === 401, x.status);
  }
  const sRules = await staff.call("GET", `${CC}/milestone-rules`);
  const sPut = await staff.call("PUT", `${CC}/milestone-rules`, { rules: { signups: [1] } });
  ok("a team member cannot read the numbers or change the rules (403)", sRules.status === 403 && sPut.status === 403, [sRules.status, sPut.status]);
  ok("…and their try changed nothing", (await owner.call("GET", `${CC}/milestone-rules`)).data.metrics.find((m) => m.key === "signups").thresholds.join() === signupsRule.defaults.join());

  console.log("\n[6] The owner's Home");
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
  addSignups(25, 30); // 50 sign-ups: a new milestone for the browser to celebrate
  {
    const { ctx, page } = await open(owner);
    await goto(page, "/admin");
    const party = page.locator("[data-milestone-party]");
    await party.waitFor();
    ok("the party opens on Home", await party.isVisible());
    ok("…it says what was reached, in Dutch", /50 mensen op de wachtlijst/.test(await party.innerText()), await party.innerText());
    ok("…with confetti", (await party.locator("canvas").count()) === 1);
    ok("…and no number of today (only the milestone itself)", !/\b(51|52|53|54)\b/.test(await party.innerText()));
    await page.getByRole("button", { name: "Hoera!" }).click();
    await party.waitFor({ state: "detached" });
    ok("the button closes it", (await party.count()) === 0);
    await sleep(500);
    await goto(page, "/admin");
    await sleep(1200);
    ok("it does not come back on the next visit", (await page.locator("[data-milestone-party]").count()) === 0);
    await page.getByText("Behaalde mijlpalen").waitFor();
    const list = await page.locator("[data-milestone-recent]").innerText();
    ok("…but it is listed under 'Behaalde mijlpalen' (with the earlier ones)", /50 mensen op de wachtlijst/.test(list) && /25 mensen op de wachtlijst/.test(list), list);
    addSignups(50, 100); // 100: the party again, closed this time with Escape
    await goto(page, "/admin");
    await page.locator("[data-milestone-party]").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-milestone-party]").waitFor({ state: "detached" });
    ok("Escape closes it too", true);
    await goto(page, "/admin");
    await sleep(1000);
    ok("…and that counts as seen", (await page.locator("[data-milestone-party]").count()) === 0);
    await ctx.close();
  }

  console.log("\n[7] A team member gets the same party");
  {
    const { ctx, page } = await open(staff);
    await goto(page, "/admin");
    const party = page.locator("[data-milestone-party]");
    await party.waitFor();
    const text = await party.innerText();
    ok("the team member (only the catalogue) sees the party on their Home", /mijlpalen!/.test(text) && /mensen op de wachtlijst/.test(text), text);
    ok("…without the numbers: Home has no number tiles for them", (await page.locator("[data-home-numbers]").count()) === 0);
    await page.getByRole("button", { name: "Hoera!" }).click();
    await party.waitFor({ state: "detached" });
    await ctx.close();
  }

  console.log("\n[8] Settings → Mijlpalen");
  {
    const { ctx, page } = await open(owner);
    await goto(page, "/admin/settings");
    const panel = page.locator("[data-milestone-settings]");
    await panel.waitFor();
    ok("the owner sees a row for every number", (await panel.locator("[data-metric]").count()) === 11);
    const row = panel.locator('[data-metric="signups"]');
    ok("…with the value now and the next milestone", /nu 100/.test(await row.innerText()) && /volgende 250/.test(await row.innerText()), await row.innerText());
    const input = row.locator("input");
    ok("…and the list in a field", (await input.inputValue()) === "10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000", await input.inputValue());
    const save = page.getByRole("button", { name: "Mijlpalen opslaan" });
    ok("saving is off until something changes", await save.isDisabled());
    await input.fill("1,000");
    await save.click();
    await page.getByText(/zonder duizendtalpunten/).waitFor();
    ok("'1,000' is refused with a plain sentence (nothing is saved)", (await owner.call("GET", `${CC}/milestone-rules`)).data.metrics.find((m) => m.key === "signups").thresholds.length === 10);
    await input.fill("150 300, 600");
    await save.click();
    await page.getByText(/Opgeslagen/).waitFor();
    ok("a good list is saved", (await owner.call("GET", `${CC}/milestone-rules`)).data.metrics.find((m) => m.key === "signups").thresholds.join() === "150,300,600");
    await sleep(500);
    ok("…and the field shows it tidied up", (await row.locator("input").inputValue()) === "150, 300, 600", await row.locator("input").inputValue());
    ok("…with the next milestone updated", /volgende 150/.test(await row.innerText()), await row.innerText());
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Standaard mijlpalen" }).click();
    await page.getByText(/Terug naar de standaard/).waitFor();
    ok("the standard milestones come back", (await owner.call("GET", `${CC}/milestone-rules`)).data.metrics.find((m) => m.key === "signups").thresholds.length === 10);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(owner, "en");
    await goto(page, "/admin/settings");
    await page.locator("[data-milestone-settings]").waitFor();
    const text = await page.locator("[data-metric]").first().innerText();
    ok("in English too", /People on the wait list/.test(await page.locator('[data-metric="signups"]').innerText()) && !/nu \d/.test(text), text);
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
