/**
 * The admin in English, page by page, in a real browser on a throw-away local copy.
 *
 *   node tests/admin-language-ui.mjs        (needs `npm run build` first)
 *
 * The admin is written in English with a Dutch dictionary next to it. This opens every page of the menu as the owner, in English, and checks that no
 * Dutch is left on the screen (a list of Dutch words that English does not have), that no {placeholder}, "undefined" or "NaN" shows, and that the page
 * did not fail. Then it switches to Dutch through the sidebar (the page reloads) and back, and looks at a few pages in Dutch.
 */
import { createRequire } from "node:module";
import { createHarness } from "./helpers/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const h = createHarness({ port: Number(process.env.PORT ?? 8897) });
const { ok, BASE } = h;

/** Words that are Dutch and not English (not "in", "is", "of" ...): finding one on an English screen means a text was not translated. */
const DUTCH =
  /\b(het|een|niet|wordt|worden|geen|voor|naar|jouw|jij|bestanden|bestand|activiteiten|activiteit|bedrijven|bedrijf|nieuwe|opslaan|annuleren|verwijderen|sluiten|laden|alle|zoek|zoeken|toevoegen|gebruikers|aanmeldingen|beheer|mislukt|gelukt|klaar|bezig|eerst|daarna|eigenaar|terugzetten|herstellen|aanpassen|wijzigen|openen|downloaden|kies|vul|geef|typ|onbekend|nog|staat|hier|deze|dit|zijn|maar|ook|kan|moet|mag|wie|wat|waar|hoe|omdat|zonder|tussen|binnen|boven|onder|alleen|altijd|nooit|vandaag|gisteren|morgen|dagen|uur|maand|jaar|rijen|tabellen|instellingen|gegevens|overzicht|geschiedenis|beloningen|punten|cijfers|onderdelen|contracten|facturen|betalingen|mrt|mei|okt|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)\b/gi;

/** Text that is data, not interface: the person's own name and what they typed. Words in it do not count. */
const IGNORE_LINE = /^(owner|owner@|admin@|.*@test\.local.*)$|Repository permissions|dash\.cloudflare\.com|wrangler|GITHUB_/i;
/** The names of the folders the server makes itself ("Bedrijven", "Contracten" ...) are real names, stored in the database: they stay as they are. */
const FOLDER_NAMES = /\b(Bedrijven|Contracten|Facturen|Betalingen|Contactgegevens|Afbeeldingen|Brieven|Beleid|Sjablonen)\b/g;
/** English words that Dutch does not use: finding one on a Dutch screen means a text was not translated. */
const ENGLISH = /\b(the|and|with|your|you|this|that|from|are|will|cannot|please|click|yet|nothing|failed|loading|choose|cancel|delete|close|search|empty|there|here|have|has|not|for|can)\b/gi;

const PAGES = [
  "/admin", "/admin/signups", "/admin/activities", "/admin/categories", "/admin/swipe", "/admin/data-quality", "/admin/quality", "/admin/events",
  "/admin/providers", "/admin/partners", "/admin/contracts", "/admin/finance", "/admin/storage", "/admin/files", "/admin/documents", "/admin/file-access",
  "/admin/support", "/admin/reports", "/admin/users", "/admin/groups", "/admin/guests", "/admin/reviews", "/admin/team", "/admin/team-activity",
  "/admin/deals", "/admin/outreach", "/admin/dashboard", "/admin/analytics", "/admin/funnel", "/admin/errors", "/admin/flags", "/admin/settings",
  "/admin/backups", "/admin/database", "/admin/system", "/admin/system-info", "/admin/audit", "/admin/vault", "/admin/developer/database", "/admin/developer/code", "/admin/developer/live",
];

/** Pages that only show their texts after a click (a tab, a panel). Each step runs after the page has loaded, in whichever language is on. */
const STEPS = {
  "/admin/developer/database": async (page) => {
    await page.getByRole("tab", { name: /^(Data|Gegevens)$/ }).click();
    await page.getByText(/Newest first|Nieuwste eerst/).waitFor();
  },
  "/admin/developer/code": async (page) => {
    await page.getByRole("tab", { name: /^(Folders|Mappen)$/ }).click();
    await page.getByText(/Every change to the database|Elke wijziging aan de database/).waitFor();
  },
  "/admin/outreach": async (page) => {
    await page.getByRole("button", { name: /^(Settings|Instellingen)$/ }).click();
    await page.getByText(/Language of the mail|Taal van de mail/).waitFor();
  },
};

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  await ctx.addCookies(h.cookiesFor(owner));
  await ctx.addInitScript(() => { if (localStorage.getItem("vibin.admin.lang") === null) localStorage.setItem("vibin.admin.lang", "en"); });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

  /** Opens every page in the chosen language and returns the lines that still hold a word of the OTHER language, and the pages that look broken. */
  async function scanAll(wordsOfTheOtherLanguage) {
    const foreign = [];
    const broken = [];
    for (const p of PAGES) {
      try {
        await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
        await page.locator("aside").first().waitFor();
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(400);
        if (STEPS[p]) await STEPS[p](page);
        if (process.env.SHOT_DIR && STEPS[p]) await page.screenshot({ path: `${process.env.SHOT_DIR}/lang-${p.replace(/\W+/g, "_")}.png`, fullPage: true });
        const text = await page.evaluate(() => {
          const main = document.querySelector("main") ?? document.body;
          const attrs = [...main.querySelectorAll("[title],[placeholder],[aria-label]")].flatMap((e) => [e.getAttribute("title"), e.getAttribute("placeholder"), e.getAttribute("aria-label")]).filter(Boolean);
          return main.innerText + "\n" + attrs.join("\n");
        });
        const lines = text.replace(FOLDER_NAMES, "").split("\n").filter((l) => l.trim() && !IGNORE_LINE.test(l.trim()));
        const hits = [];
        for (const l of lines) if (l.match(wordsOfTheOtherLanguage)) hits.push(l.trim().slice(0, 90));
        if (hits.length) foreign.push(`${p}: ${[...new Set(hits)].slice(0, 6).join(" | ")}`);
        const bad = [...text.matchAll(/(?<!\{)\{[A-Za-z]+\}(?!\})|\bundefined\b|\bNaN\b|\[object Object\]/g)].map((m) => m[0]); // {{provider}} (double braces) is a template word the owner may type, not a gap
        if (bad.length) broken.push(`${p}: ${[...new Set(bad)].join(", ")}`);
      } catch (e) {
        broken.push(`${p}: ${String(e).slice(0, 120)}`);
      }
    }
    return { foreign, broken };
  }

  console.log("\n[1] Every page in English: no Dutch, no raw placeholders");
  const en = await scanAll(DUTCH);
  ok(`no Dutch word on any of the ${PAGES.length} pages in English`, en.foreign.length === 0, en.foreign);
  ok("no raw {placeholder}, undefined, NaN or [object Object] on any page (English)", en.broken.length === 0, en.broken);

  console.log("\n[1b] Every page in Dutch: no English, no raw placeholders");
  await page.evaluate(() => localStorage.setItem("vibin.admin.lang", "nl"));
  const nl = await scanAll(ENGLISH);
  ok(`no English word on any of the ${PAGES.length} pages in Dutch`, nl.foreign.length === 0, nl.foreign);
  ok("no raw {placeholder}, undefined, NaN or [object Object] on any page (Dutch)", nl.broken.length === 0, nl.broken);
  await page.evaluate(() => localStorage.setItem("vibin.admin.lang", "en"));
  ok("no script error in the browser", errors.length === 0, errors);

  console.log("\n[2] Switching the language");
  await page.goto(BASE + "/admin/backups", { waitUntil: "domcontentloaded" });
  await page.locator("aside").first().waitFor();
  const side = page.locator("aside").first();
  ok("English: the menu says Sign-ups", (await side.innerText()).includes("Sign-ups"));
  await Promise.all([page.waitForLoadState("domcontentloaded"), side.getByRole("combobox", { name: "Language" }).selectOption("nl")]);
  await page.locator("aside").first().waitFor();
  await page.waitForFunction(() => document.querySelector("aside")?.innerText.includes("Aanmeldingen"));
  ok("Dutch after the switch: the menu says Aanmeldingen (the page reloaded by itself)", (await page.locator("aside").first().innerText()).includes("Aanmeldingen"));
  ok("…and the page itself is Dutch (Back-ups)", (await page.locator("main").first().innerText()).includes("Back-ups") || (await page.locator("main").first().innerText()).includes("Terugzetten"));
  ok("the choice is kept for next time", (await page.evaluate(() => localStorage.getItem("vibin.admin.lang"))) === "nl");
  await page.goto(BASE + "/admin/signups", { waitUntil: "domcontentloaded" });
  await page.locator("aside").first().waitFor();
  await page.waitForTimeout(500);
  const dutchSignups = await page.locator("main").first().innerText();
  ok("Dutch: the Sign-ups page shows Dutch texts", /Aanmeldingen|Wachtlijst|Welkomstmail/.test(dutchSignups), dutchSignups.slice(0, 200));
  await Promise.all([page.waitForLoadState("domcontentloaded"), page.locator("aside").first().getByRole("combobox").selectOption("en")]);
  await page.waitForFunction(() => document.querySelector("aside")?.innerText.includes("Sign-ups"));
  ok("and back to English", true);

  await browser.close();
  h.finish();
}

main().catch((e) => {
  console.error("CRASHED", e);
  h.stop();
  process.exit(1);
});
