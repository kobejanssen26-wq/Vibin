/**
 * The new admin pages in a real browser (Chromium via Playwright). Needs `npm run build` first.
 *
 *   node tests/upgrade-ui.mjs
 *
 * Boots its own throw-away server, signs the owner in and drives the pages like a person on a computer and on a phone:
 *   [1] Systeeminformatie
 */
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import { createHarness } from "./helpers/harness.mjs";

const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-upgrade-shots-"));
const h = createHarness({ port: Number(process.env.PORT ?? 8831) });
const { ok } = h;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const browser = await chromium.launch();
  const open = async (w, hgt, touch) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, isMobile: touch, hasTouch: touch });
    await ctx.addCookies(h.cookiesFor(owner));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    return { ctx, page, errors };
  };
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  /* ------------------------------ Systeeminformatie ----------------------------- */
  console.log("\n[1] Systeeminformatie");
  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]]) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    await page.goto(`${h.BASE}/admin/system-info`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Systeeminformatie" }).waitFor();
    ok(`(${label}) the page opens on the overview and says VIBIN runs at Cloudflare`, (await page.getByText("Alles samen draait bij één bedrijf").count()) > 0);
    ok(`(${label}) the sidebar has the page`, label === "phone" || (await page.locator("aside").innerText()).includes("Systeeminformatie"));
    // every tab shows its own content
    const tabs = [
      ["Schema", "Hoe de onderdelen met elkaar verbonden zijn"],
      ["Techniek", "Waaruit VIBIN is gebouwd"],
      ["Database", "Draait VIBIN op Microsoft SQL Server?"],
      ["Integraties", "Mogelijke koppelingen (onderzocht)"],
      ["Veelgestelde vragen", "Waar staat mijn database?"],
    ];
    for (const [tab, text] of tabs) {
      await page.getByRole("tab", { name: tab }).click();
      await page.getByText(text).first().waitFor({ timeout: 8000 });
      ok(`(${label}) tab "${tab}" shows its content`, true);
      ok(`(${label}) tab "${tab}": no sideways scrollbar`, (await sideways(page)) <= 1, await sideways(page));
    }
    // the address follows the tab, and opening a tab by its address works
    ok(`(${label}) the address carries the tab (#faq)`, page.url().endsWith("#faq"));
    await page.goto(`${h.BASE}/admin/system-info#database`, { waitUntil: "domcontentloaded" });
    await page.getByText("Draait VIBIN op Microsoft SQL Server?").waitFor();
    ok(`(${label}) a link to #database opens that tab`, true);
    // real facts: the version from package.json, the tables from the live database
    await page.getByRole("tab", { name: "Techniek" }).click();
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    ok(`(${label}) the React version shown is the one in package.json`, (await page.locator("body").innerText()).includes(pkg.dependencies.react.replace(/^[\^~]/, "")));
    await page.getByRole("tab", { name: "Database" }).click();
    await page.getByText("Wat zit er in de database").waitFor();
    ok(`(${label}) the real tables are listed (users, activities …)`, (await page.getByText("system_settings", { exact: true }).count()) > 0 && (await page.getByText("audit_log", { exact: true }).count()) > 0);
    await page.getByPlaceholder("Zoek een tabel…").fill("outreach_c");
    ok(`(${label}) the table search narrows the list`, (await page.getByText("outreach_campaigns", { exact: true }).count()) === 1 && (await page.getByText("system_settings", { exact: true }).count()) === 0);
    await page.getByRole("tab", { name: "Integraties" }).click();
    await page.getByText("Wat is er nu gekoppeld?").waitFor();
    const integ = await page.locator("body").innerText();
    ok(`(${label}) Integraties tells what is and is not connected (nothing secret)`, /niet ingesteld/.test(integ) && /verbonden/.test(integ) && !integ.includes("ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="));
    await page.getByRole("tab", { name: "Veelgestelde vragen" }).click();
    await page.getByText("Hoe maak ik een backup?").click();
    ok(`(${label}) a question opens and shows the Time Travel answer`, await page.getByText(/Time Travel/).first().isVisible());
    await page.screenshot({ path: path.join(SHOTS, `systeminfo-${label}.png`) });
    ok(`(${label}) no script errors`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  await browser.close();
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
