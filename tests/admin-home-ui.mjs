/**
 * The admin's new Home and menu, in a real browser on a throw-away local copy.
 *
 *   node tests/admin-home-ui.mjs        (needs `npm run build` first)
 *
 * Covers: Home with big buttons per section (and the numbers and "needs attention" for the owner only), a short menu (Home + eleven sections in
 * three groups), tabs on top of every section with the right tab marked, the breadcrumb, that every Home button opens a page that works, what a
 * team member sees (only their own sections, no numbers), the phone menu (drawer, no sideways scrolling), the owner-only list and the
 * pause / resume buttons on the Team page, and the welcome-mail panel on the sign-ups page.
 */
import { createRequire } from "node:module";
import { createHarness, CC } from "./helpers/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const h = createHarness({ port: Number(process.env.PORT ?? 8899) });
const { ok, BASE, sleep } = h;

const open = async (browser, client, { width = 1366, height = 900, mobile = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  await ctx.addCookies(h.cookiesFor(client));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page };
};
const goto = async (page, p) => {
  await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
  await page.locator("aside").first().waitFor();
};
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const staff = await h.joinViaInvite(owner, "staff@test.local", ["catalogue", "support", "files.read", "documents.read", "partners.read", "team.manage"], "Dev UI");
  await fetch(`${BASE}/api/waitlist`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "user", email: "anna@welcome-tests.dev" }) });
  const browser = await chromium.launch();

  // these checks read the admin in Dutch; English is the default, so ask for Dutch in every page this browser opens
  const _newContext = browser.newContext.bind(browser);
  browser.newContext = async (opts) => {
    const c = await _newContext(opts);
    await c.addInitScript(() => { if (localStorage.getItem("vibin.admin.lang") === null) localStorage.setItem("vibin.admin.lang", "nl"); });
    // the milestone party has its own test (tests/milestones.mjs); here it would only get in the way of a click
    await c.route("**/api/admin/cc/milestones", (route) => (route.request().method() === "GET" ? route.fulfill({ contentType: "application/json", body: JSON.stringify({ unseen: [], recent: [] }) }) : route.continue()));
    return c;
  };

  console.log("\n[1] The owner's Home");
  {
    const { ctx, page } = await open(browser, owner);
    await goto(page, "/admin");
    await page.getByRole("heading", { name: /Welkom, owner/ }).waitFor();
    ok("the owner is welcomed by name", true);
    await page.locator("[data-home-numbers] a").first().waitFor();
    ok("four numbers on top (wait list, companies, users, last back-up)", (await page.locator("[data-home-numbers] a").count()) === 4);
    ok("…and a panel for what needs attention", (await page.getByText("Dit heeft aandacht nodig").count()) === 1);
    const buttons = page.locator("[data-home-sections] a");
    ok("eleven big buttons, one per section", (await buttons.count()) === 11, await buttons.allInnerTexts());
    const names = (await buttons.allInnerTexts()).map((t) => t.split("\n")[0].trim());
    ok("…with plain names", ["Aanmeldingen", "Activiteiten", "Events en aanbieders", "Bedrijven", "Bestanden", "Support", "Gebruikers", "Team en beveiliging", "Cijfers", "Gegevens en back-ups", "Systeem"].every((n) => names.includes(n)), names);
    const side = page.locator("aside").first();
    ok("the menu is short: Home plus the same eleven sections (and the person's own sessions link)", (await side.getByRole("navigation", { name: "Hoofdmenu" }).getByRole("link").count()) === 12 && (await side.getByRole("link", { name: "Mijn sessies" }).count()) === 1);
    const sideText = (await side.innerText()).replace(/\s+/g, " ");
    ok("…in three groups: Werk, Mensen, Cijfers en systeem", sideText.indexOf("WERK") < sideText.indexOf("MENSEN") && sideText.indexOf("MENSEN") < sideText.indexOf("CIJFERS EN SYSTEEM") && sideText.indexOf("WERK") >= 0);
    ok("Home is marked as the current page in the menu", (await side.getByRole("link", { name: "Home", exact: true }).getAttribute("class")).includes("bg-white/10"));
    ok("the breadcrumb says Home", (await page.locator("[data-crumb]").innerText()) === "Home");

    // every button opens a page that works
    const hrefs = await buttons.evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    const problems = [];
    for (const href of hrefs) {
      await goto(page, href);
      await sleep(400);
      const body = await page.locator("main").innerText();
      if (/No access|Something went wrong|Unexpected Application Error/i.test(body) || (await page.locator("main h1, main h2").count()) === 0) problems.push(`${href}: ${body.slice(0, 80)}`);
    }
    ok(`every one of the ${hrefs.length} buttons opens a page that works (${hrefs.join(" ")})`, problems.length === 0, problems);

    // a section: tabs on top, current tab marked, breadcrumb
    await goto(page, "/admin");
    await page.locator("[data-home-sections]").getByRole("link", { name: /^Activiteiten/ }).click();
    await page.getByRole("heading", { name: "Activiteiten", exact: true }).waitFor();
    const tabs = page.getByRole("navigation", { name: "Onderdelen van Activiteiten" });
    ok("clicking a button opens the section with its tabs on top", page.url().endsWith("/admin/activities") && (await tabs.getByRole("link").count()) === 5, await tabs.innerText());
    ok("…the current tab is marked and the breadcrumb names section and tab", (await tabs.getByRole("link", { name: "Activiteiten" }).getAttribute("aria-current")) === "page" && (await page.locator("[data-crumb]").innerText()).includes("Activiteiten") && ((await page.locator("[data-crumb]").innerText()).match(/Activiteiten/g) ?? []).length === 2);
    ok("…and the section is marked in the menu", (await side.getByRole("link", { name: "Activiteiten" }).getAttribute("aria-current")) === "page");
    await tabs.getByRole("link", { name: "Categorieën" }).click();
    await page.getByRole("heading", { name: "Categorieën", exact: true }).waitFor();
    ok("another tab opens its page and moves the mark", page.url().endsWith("/admin/categories") && (await tabs.getByRole("link", { name: "Categorieën" }).getAttribute("aria-current")) === "page");
    await goto(page, "/admin/partners");
    ok("a company page belongs to the Bedrijven section (five tabs for the owner)", (await page.getByRole("navigation", { name: "Onderdelen van Bedrijven" }).getByRole("link").count()) === 5);
    await goto(page, "/admin/dashboard");
    await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
    ok("the old dashboard is a tab of Cijfers now", (await page.getByRole("navigation", { name: "Onderdelen van Cijfers" }).getByRole("link", { name: "Dashboard" }).getAttribute("aria-current")) === "page");
    await ctx.close();
  }

  console.log("\n[2] A team member");
  {
    const { ctx, page } = await open(browser, staff);
    await goto(page, "/admin");
    await page.getByRole("heading", { name: /Welkom, Dev UI/ }).waitFor();
    const names = (await page.locator("[data-home-sections] a").allInnerTexts()).map((t) => t.split("\n")[0].trim());
    ok("only their own sections get a button", names.join("|") === "Activiteiten|Bedrijven|Bestanden|Support|Team en beveiliging", names);
    ok("no numbers and no attention panel for a team member", (await page.locator("[data-home-numbers]").count()) === 0 && (await page.getByText("Dit heeft aandacht nodig").count()) === 0);
    const tabsText = await page.locator("[data-home-sections]").innerText();
    ok("the buttons list only the pages they may open", /Activiteiten/.test(tabsText) && !/Swipe|Providers|Aanbieders|Outreach|Bestandstoegang|Gebruikers|Instellingen|Kluis/.test(tabsText), tabsText);
    await goto(page, "/admin/users");
    await page.getByText("Geen toegang").waitFor();
    ok("typing an owner-only address shows \"No access\"", true);
    await goto(page, "/admin/team");
    ok("a section with one page for them shows no tab bar", (await page.getByRole("navigation", { name: /Onderdelen van/ }).count()) === 0);
    await ctx.close();
  }

  console.log("\n[3] On a phone");
  {
    const { ctx, page } = await open(browser, owner, { width: 390, height: 844, mobile: true });
    await goto(page, "/admin");
    await page.getByRole("heading", { name: /Welkom/ }).waitFor();
    await sleep(500);
    ok("the Home does not scroll sideways", await noSideways(page));
    await page.getByRole("button", { name: "Menu openen" }).click();
    await sleep(400);
    ok("the menu button opens the menu", await page.locator("aside").first().getByRole("link", { name: "Support" }).isVisible());
    await page.locator("aside").first().getByRole("link", { name: "Support" }).click();
    await page.getByRole("heading", { name: "Support", exact: true }).waitFor();
    await sleep(500);
    const drawer = await page.locator("aside").first().boundingBox();
    ok("choosing a section closes the menu (it slides out of view) and opens the page", page.url().endsWith("/admin/support") && drawer.x + drawer.width <= 1, [page.url(), drawer]);
    ok("…and the section tabs scroll inside their bar, not the page", await noSideways(page));
    await goto(page, "/admin/partners");
    await sleep(500);
    ok("four tabs on a phone: no sideways scrolling of the page", await noSideways(page));
    await ctx.close();
  }

  console.log("\n[4] Team page: what is the owner's alone, pause and resume");
  {
    const { ctx, page } = await open(browser, owner);
    await goto(page, "/admin/team");
    await page.locator("[data-owner-only]").waitFor();
    const only = await page.locator("[data-owner-only]").innerText();
    ok("the owner sees what no team member can ever open", ["Back-ups", "Gebruikers", "Kluis", "Instellingen", "Logboek", "Aanmeldingen", "Databasebeheer"].every((x) => only.includes(x)) && !/Activities|Support\b/.test(only), only);
    const row = page.locator("tr", { hasText: "staff@test.local" });
    await row.getByRole("button", { name: "Pauzeer" }).click(); // (the confirm dialog is accepted below)
    await page.waitForTimeout(100);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, owner);
    page.on("dialog", (d) => void d.accept());
    await goto(page, "/admin/team");
    const row = page.locator("tr", { hasText: "staff@test.local" });
    await row.getByRole("button", { name: "Pauzeer" }).click();
    await row.getByText("Gepauzeerd").waitFor();
    ok("pausing marks the person as paused and offers to resume", (await row.getByRole("button", { name: "Hervat" }).count()) === 1);
    const out = await staff.call("GET", `${CC}/activities`);
    ok("…and the paused person is out at once", out.status === 401, out.status);
    await row.getByRole("button", { name: "Hervat" }).click();
    await row.getByRole("button", { name: "Pauzeer" }).waitFor();
    ok("resuming takes the mark away again", (await row.getByText("Gepauzeerd").count()) === 0);
    await ctx.close();
  }

  console.log("\n[5] Sign-ups page: the list first, the welcome-mail panel below");
  {
    const { ctx, page } = await open(browser, owner, { height: 1300 });
    await goto(page, "/admin/signups");
    await page.getByRole("heading", { name: "Aanmeldingen", exact: true }).waitFor();
    await page.getByText("anna@welcome-tests.dev").waitFor();
    const y = async (loc) => (await loc.first().boundingBox()).y;
    const ys = { tabs: await y(page.getByRole("tab", { name: /Wachtlijst/ })), row: await y(page.getByText("anna@welcome-tests.dev")), panel: await y(page.getByRole("heading", { name: "Welkomstmail", exact: true })), stats: await y(page.getByRole("heading", { name: "Laatste 30 dagen" })) };
    ok("the list of people comes before the welcome-mail panel and the statistics", ys.tabs < ys.panel && ys.row < ys.panel && ys.panel < ys.stats, ys);
    await page.getByText("Verstuurd", { exact: true }).first().waitFor();
    ok("each person shows what happened to their welcome mail", (await page.locator("tr", { hasText: "anna@welcome-tests.dev" }).getByText("Verstuurd").count()) === 1);
    ok("each person has a number in the line and the exact date and time (with seconds)", /^1$/.test((await page.locator("[data-rank]").first().innerText()).trim()) && /\d\d\/\d\d\/\d{4},? \d\d:\d\d:\d\d/.test(await page.locator("tr", { hasText: "anna@welcome-tests.dev" }).innerText()), await page.locator("tr", { hasText: "anna@welcome-tests.dev" }).innerText());
    const order = page.getByRole("group", { name: "Volgorde" });
    await order.getByRole("button", { name: "Oudste eerst" }).click();
    ok("the order can be switched to oldest first", (await order.getByRole("button", { name: "Oudste eerst" }).getAttribute("aria-pressed")) === "true");
    await order.getByRole("button", { name: "Eerste 50" }).click();
    ok("…and 'Eerste 50' shows the first wave, oldest first, on one page", (await order.getByRole("button", { name: "Eerste 50" }).getAttribute("aria-pressed")) === "true" && (await page.locator("[data-rank]").first().innerText()).trim() === "1");
    await order.getByRole("button", { name: "Nieuwste eerst" }).click();
    await page.getByRole("group", { name: "Filter op welkomstmail" }).getByRole("button", { name: "Wacht" }).click();
    await page.getByText("Niets gevonden met deze filters.").waitFor();
    await page.getByRole("group", { name: "Filter op welkomstmail" }).getByRole("button", { name: "Verstuurd" }).click();
    await page.getByText("anna@welcome-tests.dev").waitFor();
    ok("the filter shows who has had the mail and who is waiting", true);
    ok("the panel shows the counts and the text of the mail", (await page.locator("[data-mail-counts]").innerText()).includes("1 verstuurd"));
    await page.getByText("Bekijk de tekst van de mail").click();
    ok("…the text includes the early-bird line", (await page.getByText("Early bird bonus:", { exact: false }).count()) > 0);
    await page.getByRole("button", { name: "Stuur een testmail naar mezelf" }).click();
    await page.getByText(/Testmail klaar|Testmail verstuurd/).waitFor();
    ok("\"send a test mail to myself\" answers", true);
    await page.getByRole("button", { name: "Zet uit" }).click();
    await page.getByText("De welkomstmail staat nu uit.").waitFor();
    await page.getByText("De welkomstmail staat uit: er wordt niets verstuurd").waitFor();
    ok("the switch turns the mail off (and says so)", (await page.getByRole("button", { name: "Zet aan" }).count()) === 1);
    await page.getByRole("button", { name: "Zet aan" }).click();
    await page.getByText("De welkomstmail staat nu aan.").waitFor();
    await page.getByRole("button", { name: "Zet uit" }).waitFor();
    ok("…and on again", (await page.getByText("De welkomstmail staat uit: er wordt niets verstuurd").count()) === 0);
    ok("the page does not scroll sideways", await noSideways(page));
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
