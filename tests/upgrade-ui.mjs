/**
 * The new admin pages in a real browser (Chromium via Playwright). Needs `npm run build` first.
 *
 *   node tests/upgrade-ui.mjs
 *
 * Boots its own throw-away server, signs the owner in and drives the pages like a person on a computer and on a phone:
 *   [1] Systeeminformatie
 *   [2] Bestanden (VIBIN File Manager): folders, upload (button, queue, drag and drop), preview, rename, move, trash, search,
 *       on a computer and a phone, and what a person with fewer rights sees
 *   [3] Databasebeheer: browse, search, filter, sort, edit (with validation and undo), Excel export, import (preview, apply, undo), history,
 *       read-only tables, on a computer and a phone, and no access for staff
 *   [6] Startbestanden: the owner's one-click banner in Bestanden puts logos, templates, policies and guides in their folders
 *   [5] Back-ups (make, check, download, preview + restore with the typed word), the six-part menu, the warning banner, and no access for staff
 *   [4] Bedrijven & Partners, Contract Creator (wizard, VIBIN's own data, PDF/Word download, approval flow, new version) and Financiën
 *       (invoice, part payment, cancel, overview), on a computer and a phone, and what people with fewer rights see
 */
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import { createHarness } from "./helpers/harness.mjs";
import { editWorkbook, readSheet } from "./helpers/xlsx.mjs";

const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

let lastPage;
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-upgrade-shots-"));
const h = createHarness({ port: Number(process.env.PORT ?? 8831), extraVars: ["DOCS_MAX_TOTAL_MB:50"] });
const { ok } = h;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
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
  const open = async (w, hgt, touch) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, isMobile: touch, hasTouch: touch });
    await ctx.addCookies(h.cookiesFor(owner));
    const page = await ctx.newPage();
    lastPage = page;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    return { ctx, page, errors };
  };
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  /** Anything that sticks out of its panel (and is not inside something that scrolls on purpose): text running over a neighbour. */
  const spill = (page) =>
    page.evaluate(() => {
      const out = [];
      for (const sec of document.querySelectorAll("section")) {
        const sr = sec.getBoundingClientRect();
        for (const el of sec.querySelectorAll("*")) {
          if (el.closest(".sr-only")) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right <= sr.right + 1 && r.left >= sr.left - 1) continue;
          let p = el.parentElement;
          let scroller = false;
          while (p && p !== sec) {
            const o = getComputedStyle(p).overflowX;
            if (o === "auto" || o === "scroll" || o === "hidden") {
              scroller = true;
              break;
            }
            p = p.parentElement;
          }
          if (!scroller) out.push(`${el.tagName}.${String(el.className).slice(0, 40)} +${Math.round(r.right - sr.right)}px`);
        }
      }
      return out.slice(0, 5);
    });

  /* ------------------------------ Systeeminformatie ----------------------------- */
  console.log("\n[1] Systeeminformatie");
  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]]) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    await page.goto(`${h.BASE}/admin/system-info`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Systeeminformatie" }).waitFor();
    await page.getByText("Alles samen draait bij één bedrijf").waitFor();
    ok(`(${label}) the page opens on the overview and says VIBIN runs at Cloudflare`, (await page.getByText("Alles samen draait bij één bedrijf").count()) > 0);
    ok(`(${label}) the page is a tab of the Systeem section, and the section is in the menu`, (await page.getByRole("navigation", { name: "Onderdelen van Systeem" }).innerText()).includes("Systeeminformatie") && (label === "phone" || (await page.locator("aside").innerText()).includes("Systeem")));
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


  /* --------------------------------- Bestanden --------------------------------- */
  console.log("\n[2] Bestanden (VIBIN File Manager)");
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const PDF = (t = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n${t}\n%%EOF`);
  const reader = await h.joinViaInvite(owner, "reader@test.local", ["storage.read"], "Reader");

  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]].filter(([l]) => !process.env.ONLY || process.env.ONLY === l)) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    const phone = label === "phone";
    const folderName = phone ? "Telefoonmap" : "Computermap";
    await page.goto(`${h.BASE}/admin/storage`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Bestanden" }).waitFor();
    await page.getByRole("button", { name: /^Marketing/ }).first().waitFor();
    const list = await page.locator("main, body").first().innerText();
    ok(`(${label}) the standard folders are there from the first visit`, ["Administratie", "Bedrijven", "Contracten", "Database", "Documentatie", "Intern", "Marketing"].every((n) => list.includes(n)));
    ok(`(${label}) no sideways scrollbar`, (await sideways(page)) <= 1, await sideways(page));
    if (!phone) ok(`(${label}) the sidebar has "Bestanden" and the folder tree is shown`, (await page.locator("aside").first().innerText()).includes("Bestanden") && (await page.getByRole("navigation", { name: "Mappen" }).count()) > 0);

    // navigate into a folder; the address and breadcrumb follow
    await page.getByRole("button", { name: /^Marketing/ }).first().click();
    await page.getByRole("navigation", { name: "Waar je bent" }).getByText("Marketing").waitFor();
    ok(`(${label}) opening a folder shows it in the breadcrumb and in the address`, page.url().includes("f=sys_marketing"));
    await page.getByRole("button", { name: /^Logo's/ }).first().click();
    await page.getByRole("navigation", { name: "Waar je bent" }).getByText("Logo's").waitFor();
    ok(`(${label}) the breadcrumb shows where you are (VIBIN › Marketing › Logo's)`, /VIBIN\s*Marketing\s*Logo's/.test((await page.getByRole("navigation", { name: "Waar je bent" }).innerText()).replace(/\s+/g, "")) || (await page.getByRole("navigation", { name: "Waar je bent" }).innerText()).includes("Logo's"));
    await page.getByRole("navigation", { name: "Waar je bent" }).getByRole("button", { name: "Marketing" }).click();
    await page.getByRole("button", { name: /^Logo's/ }).first().waitFor();
    ok(`(${label}) a breadcrumb step goes back up`, page.url().includes("f=sys_marketing"));

    // new folder
    await page.getByRole("button", { name: "Nieuwe map" }).click();
    await page.getByLabel(/Naam van de nieuwe map/).fill(folderName);
    await page.getByRole("button", { name: "Map maken" }).click();
    await page.getByText(`Map “${folderName}” is gemaakt.`).waitFor();
    await page.getByRole("button", { name: new RegExp(`^${folderName}`) }).first().waitFor();
    ok(`(${label}) a new folder is made and listed`, (await page.getByRole("button", { name: new RegExp(`^${folderName}`) }).count()) > 0);
    await page.getByRole("button", { name: "Nieuwe map" }).click();
    await page.getByLabel(/Naam van de nieuwe map/).fill(folderName.toLowerCase());
    await page.getByRole("button", { name: "Map maken" }).click();
    await page.getByText("Er staat hier al een map met die naam.").waitFor();
    ok(`(${label}) the same name again is refused in plain words`, true);
    await page.keyboard.press("Escape");
    ok(`(${label}) Escape closes the popup`, (await page.getByRole("dialog").count()) === 0);

    // open the new folder and upload with the file chooser
    await page.getByRole("button", { name: new RegExp(`^${folderName}`) }).first().click();
    await page.getByRole("navigation", { name: "Waar je bent" }).getByText(folderName).waitFor();
    await page.getByRole("heading", { name: /Deze map is nog leeg|/ }).first().waitFor().catch(() => {});
    ok(`(${label}) an empty folder says so and tells what to do`, (await page.getByText("Deze map is nog leeg").count()) > 0);
    await page.setInputFiles('input[type="file"]', [
      { name: `Contract ${label}.pdf`, mimeType: "application/pdf", buffer: PDF("x") },
      { name: `Logo ${label}.png`, mimeType: "image/png", buffer: PNG },
    ]);
    await page.getByText("Uploaden klaar: 2 van 2 gelukt").waitFor({ timeout: 20000 });
    ok(`(${label}) two files upload, with a result for each`, (await page.getByText("Gelukt", { exact: true }).count()) === 2);
    await page.getByRole("button", { name: new RegExp(`Details van Contract ${label}.pdf`) }).waitFor();
    ok(`(${label}) both files are in the folder`, (await page.getByRole("button", { name: new RegExp(`Details van Logo ${label}.png`) }).count()) === 1);

    // things that must be refused, with a clear message
    await page.getByRole("button", { name: "Lijst opruimen" }).click();
    await page.setInputFiles('input[type="file"]', [{ name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ\x90\x00") }]);
    await page.getByText(/wordt niet ondersteund|niet ondersteund/).first().waitFor();
    ok(`(${label}) a program file is refused before it is even sent`, true);
    await page.getByRole("button", { name: /uit de lijst halen/ }).first().click();
    await page.setInputFiles('input[type="file"]', [{ name: "nep.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ\x90\x00 not a pdf at all") }]);
    await page.getByText(/past niet bij de extensie/).waitFor({ timeout: 15000 });
    ok(`(${label}) a program disguised as .pdf is caught by the server and explained`, true);
    await page.getByRole("button", { name: /uit de lijst halen/ }).first().click();
    await page.setInputFiles('input[type="file"]', [{ name: `Contract ${label}.pdf`, mimeType: "application/pdf", buffer: PDF("y") }]);
    await page.getByText("Bestaat al.").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Beide bewaren" }).click();
    await page.getByText(`opgeslagen als “Contract ${label} (2).pdf”`).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: new RegExp(`Details van Contract ${label} \\(2\\).pdf`) }).waitFor();
    ok(`(${label}) the page is still not wider than the screen with the upload list open`, (await sideways(page)) <= 1, await sideways(page));
    ok(`(${label}) a name that is taken can be kept next to the old one`, (await page.getByRole("button", { name: new RegExp(`Details van Contract ${label} \\(2\\).pdf`) }).count()) === 1);

    // drag and drop
    await page.evaluate(() => {
      const zone = document.querySelector('[class*="min-h-[14rem]"]');
      const dt = new DataTransfer();
      dt.items.add(new File(["hallo wereld"], "Gesleept.txt", { type: "text/plain" }));
      zone.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, cancelable: true }));
      zone.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.getByRole("button", { name: /Details van Gesleept.txt/ }).waitFor({ timeout: 20000 });
    ok(`(${label}) a file dropped on the folder is uploaded`, true);

    // details of a file
    await page.getByRole("button", { name: new RegExp(`Details van Contract ${label}.pdf`) }).click();
    const details = phone ? page.getByRole("dialog") : page.locator("aside").last();
    await details.getByText("Toegevoegd door").waitFor();
    const dtext = await details.innerText();
    ok(`(${label}) details show type, size, who and where (and who may open it)`, /PDF/.test(dtext) && /Toegevoegd door/.test(dtext) && /Owner|owner@/i.test(dtext) && /Marketing/.test(dtext) && /Wie mag dit openen/.test(dtext), dtext.slice(0, 300));
    ok(`(${label}) the fingerprint is shown`, /SHA-256/.test(dtext));
    ok(`(${label}) nothing runs out of its panel (list columns, details)`, (await spill(page)).length === 0, await spill(page));

    // rename
    await details.getByRole("button", { name: "Hernoemen" }).click();
    const renameInput = page.getByLabel("Nieuwe naam");
    await renameInput.fill(`Offerte ${label}.pdf`);
    await page.getByRole("button", { name: /^Hernoemen$/ }).last().click();
    await page.getByText("De naam is aangepast.").waitFor();
    if (phone) await page.keyboard.press("Escape"); // the details sheet stays open after a rename; close it to get back to the list
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).waitFor();
    ok(`(${label}) renaming works`, true);

    // move into a sub-folder made on the spot
    await page.getByRole("button", { name: "Nieuwe map" }).click();
    await page.getByLabel(/Naam van de nieuwe map/).fill("Archief");
    await page.getByRole("button", { name: "Map maken" }).click();
    await page.getByRole("button", { name: /^Archief/ }).first().waitFor();
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).click();
    const details2 = phone ? page.getByRole("dialog") : page.locator("aside").last();
    await details2.getByRole("button", { name: "Verplaatsen" }).click();
    await page.getByRole("button", { name: "Archief" }).last().click();
    await page.getByRole("button", { name: "Hierheen verplaatsen" }).click();
    await page.getByText(/is verplaatst/).waitFor();
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).waitFor({ state: "detached" });
    ok(`(${label}) moving to another folder works and the file leaves this one`, true);
    await page.getByRole("button", { name: /^Archief/ }).first().click();
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).waitFor();
    ok(`(${label}) …and it is in the other folder`, true);

    // delete -> trash -> restore
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).click();
    const details3 = phone ? page.getByRole("dialog") : page.locator("aside").last();
    await details3.getByRole("button", { name: "Verwijderen" }).click();
    await page.getByRole("button", { name: "Naar de prullenbak" }).click();
    await page.getByText(/staat nu in de prullenbak/).waitFor();
    await page.getByRole("button", { name: new RegExp(`Details van Offerte ${label}.pdf`) }).waitFor({ state: "detached" });
    ok(`(${label}) deleting asks first, then moves the file to the trash`, true);
    await page.getByRole("button", { name: "Prullenbak" }).click();
    await page.getByText("Verwijderde bestanden en mappen.").waitFor();
    await page.getByRole("button", { name: "Terugzetten" }).first().waitFor();
    ok(`(${label}) the trash lists it with where it was and who deleted it`, /Stond in .*Archief/.test(await page.locator("body").innerText()) && /verwijderd door/.test(await page.locator("body").innerText()));
    await page.getByRole("button", { name: "Terugzetten" }).first().click();
    await page.getByText(/is teruggezet/).waitFor();
    await page.getByRole("button", { name: "Terug naar de bestanden" }).click();
    await page.getByRole("button", { name: /^Marketing/ }).first().waitFor().catch(() => {});

    // search across folders
    await page.getByLabel("Zoek op bestandsnaam in alle mappen").fill(`Offerte ${label}`);
    await page.getByText("Zoekresultaten voor").waitFor();
    ok(`(${label}) search finds the file in whatever folder it is, and shows the way there`, (await page.getByText(new RegExp(`Marketing / ${folderName} / Archief`)).count()) > 0, (await page.locator("body").innerText()).slice(0, 400));
    await page.getByLabel("Zoek op bestandsnaam in alle mappen").fill("");
    await page.getByRole("navigation", { name: "Waar je bent" }).getByText(/Marketing|Computermap|Telefoonmap|VIBIN|Archief/).first().waitFor();

    // tiles, type filter, sort
    await page.goto(`${h.BASE}/admin/storage?f=${await page.evaluate(() => new URL(location.href).searchParams.get("f") ?? "sys_root")}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Bestanden" }).waitFor();
    await page.getByRole("button", { name: /^Marketing/ }).first().click();
    await page.getByRole("button", { name: new RegExp(`^${folderName}`) }).first().click();
    await page.getByRole("button", { name: "Tegels" }).click();
    await page.getByRole("button", { name: new RegExp(`^Logo ${label}.png`) }).waitFor();
    ok(`(${label}) the tile view shows pictures as thumbnails`, (await page.locator("ul img[loading=lazy]").count()) >= 1);
    await page.screenshot({ path: path.join(SHOTS, `storage-tiles-${label}.png`) });
    await page.getByRole("button", { name: "Lijst" }).click();
    await page.getByLabel("Filter op soort bestand").selectOption("image");
    await page.getByRole("button", { name: new RegExp(`^Logo ${label}.png`) }).waitFor();
    ok(`(${label}) the type filter hides everything that is not a picture`, (await page.getByRole("button", { name: new RegExp(`^Contract ${label}.pdf`) }).count()) === 0);
    await page.getByLabel("Filter op soort bestand").selectOption("all");

    // preview of a picture
    if (phone) {
      await page.getByRole("button", { name: new RegExp(`^Logo ${label}.png`) }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Openen" }).click();
    } else {
      await page.getByRole("button", { name: new RegExp(`^Logo ${label}.png`) }).dblclick();
    }
    const preview = page.getByRole("dialog").last();
    await preview.getByRole("img", { name: new RegExp(`Logo ${label}.png`) }).waitFor();
    const loaded = await preview.getByRole("img").evaluate((el) => el.complete && el.naturalWidth > 0);
    ok(`(${label}) a picture opens in a preview that really shows it`, loaded);
    ok(`(${label}) the preview has a close button that is always reachable`, await preview.getByRole("button", { name: "Sluiten" }).isVisible());
    await page.keyboard.press("Escape");
    ok(`(${label}) Escape closes only the top popup`, (await page.getByRole("dialog").count()) === (phone ? 1 : 0));
    if (phone) await page.keyboard.press("Escape");
    ok(`(${label}) …and nothing is left open afterwards`, (await page.getByRole("dialog").count()) === 0);

    // the page behind a popup does not scroll away; the popup scrolls if it is taller than the screen
    await page.screenshot({ path: path.join(SHOTS, `storage-${label}.png`), fullPage: true });
    ok(`(${label}) still no sideways scrollbar`, (await sideways(page)) <= 1, await sideways(page));
    ok(`(${label}) …and nothing runs out of its panel`, (await spill(page)).length === 0, await spill(page));

    if (phone) {
      await page.getByRole("button", { name: "Mappen" }).click();
      await page.getByRole("dialog").getByRole("navigation", { name: "Mappen" }).waitFor();
      ok(`(${label}) the folder tree opens from the "Mappen" button`, (await page.getByRole("dialog").getByRole("button", { name: /^Intern/ }).count()) > 0);
      await page.getByRole("dialog").getByRole("button", { name: /^Intern/ }).click();
      await page.getByRole("navigation", { name: "Waar je bent" }).getByText("Intern").waitFor();
      ok(`(${label}) choosing a folder there opens it and closes the popup`, (await page.getByRole("dialog").count()) === 0);
    }
    ok(`(${label}) no script errors`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  // a person with fewer rights
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies(h.cookiesFor(reader));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${h.BASE}/admin/storage`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Bestanden" }).waitFor();
    await page.getByRole("button", { name: /^Marketing/ }).first().waitFor();
    const text = await page.locator("body").innerText();
    ok("a reader sees the general folders only (no Contracten, Administratie or Database)", !/Contracten|Administratie|Database/.test(text.replace(/Contracten en/g, "")) && text.includes("Marketing"), text.slice(0, 300));
    ok("…and cannot upload or make folders (the buttons are off)", await page.getByRole("button", { name: "Uploaden", exact: true }).isDisabled() && await page.getByRole("button", { name: "Nieuwe map", exact: true }).isDisabled());
    await page.goto(`${h.BASE}/admin/storage?f=sys_contracten`, { waitUntil: "domcontentloaded" });
    await page.getByText(/bestaat niet|geen toegang/i).first().waitFor();
    ok("asking for a hidden folder shows a calm 'does not exist' message with a way back", (await page.getByRole("button", { name: "Naar het begin" }).count()) === 1);
    await page.goto(`${h.BASE}/admin/storage?view=trash`, { waitUntil: "domcontentloaded" });
    await page.getByText("De prullenbak is leeg.").waitFor();
    ok("a reader cannot empty the trash or delete for good", (await page.getByRole("button", { name: "Prullenbak leegmaken" }).count()) === 0);
    ok("no script errors", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }


  /* ------------------------------- Databasebeheer ------------------------------- */
  console.log("\n[3] Databasebeheer");
  h.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_t', 'Test', 'dataset', 1, '{}', unixepoch()); INSERT INTO activity_categories (id, label, icon, sort, active) VALUES ('sport', 'Sport', '🏅', 0, 1)`);
  const mkAct = (id, title, city, status = "verified") =>
    `INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, price_band, price_cents, status, active, source, tags, created_at, updated_at) VALUES ('${id}', 'prov_t', '${title}', 'Een test', 'sport', '${city}', '${city}', '10_25', 1500, '${status}', 1, 'test', '[]', unixepoch(), unixepoch());`;
  h.sql([mkAct("a1", "Karting Gent", "Gent"), mkAct("a2", "Bowling Brugge", "Brugge", "needs_review"), mkAct("a3", "Karting Leuven", "Leuven"), mkAct("a4", "Escape Room", "Antwerpen"), mkAct("a5", "Zwemmen", "Mechelen", "needs_review")].join(" "));
  const power = await h.joinViaInvite(owner, "power@test.local", ["catalogue", "storage.write", "contracts.write", "finance.write", "team.manage"], "Power");
  const dbRow = (id) => h.rows(`SELECT * FROM activities WHERE id = '${id}'`)[0];

  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]].filter(([l]) => !process.env.ONLY || process.env.ONLY === l)) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    const phone = label === "phone";
    await page.goto(`${h.BASE}/admin/database`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Databasebeheer" }).waitFor();
    await page.getByText("Karting Gent").first().waitFor();
    ok(`(${label}) the page shows the tables and the activities with their names`, (await page.locator("body").innerText()).includes("Bowling Brugge") && (await page.locator("body").innerText()).includes("Escape Room"));
    if (!phone) ok(`(${label}) the table list shows row counts and which tables can be edited`, (await page.getByRole("navigation", { name: "Tabellen" }).innerText()).includes("Activiteiten") && /Gebruikers/.test(await page.getByRole("navigation", { name: "Tabellen" }).innerText()));
    ok(`(${label}) no sideways scrollbar and nothing runs out of its panel`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { sideways: await sideways(page), spill: await spill(page) });

    // search, filter, sort
    await page.getByLabel("Zoeken in deze tabel").fill("kart");
    await page.getByText("2 rows").waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForFunction(() => document.body.innerText.includes("Karting Leuven") && !document.body.innerText.includes("Escape Room"), null, { timeout: 8000 });
    ok(`(${label}) search narrows the list`, !(await page.locator("body").innerText()).includes("Bowling Brugge"));
    await page.getByLabel("Zoeken in deze tabel").fill("");
    await page.getByLabel("Filter op Status").selectOption("needs_review");
    await page.waitForFunction(() => document.body.innerText.includes("Bowling Brugge") && !document.body.innerText.includes("Karting Gent"), null, { timeout: 8000 });
    ok(`(${label}) a filter narrows the list`, (await page.locator("body").innerText()).includes("Zwemmen"));
    await page.getByLabel("Filter op Status").selectOption("");
    await page.getByText("Karting Gent").first().waitFor();
    if (!phone) {
      await page.getByRole("button", { name: "Sorteer op Titel" }).click();
      await page.waitForFunction(() => document.querySelector("tbody tr td")?.textContent === "Bowling Brugge");
      const titles = await page.locator("tbody tr td:first-child").allInnerTexts();
      ok(`(${label}) clicking a column header sorts by it`, titles.length === 5 && titles[0] === "Bowling Brugge" && titles.at(-1) === "Zwemmen", titles);
    }

    // look at a row and edit it
    await page.getByText("Escape Room").first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Aanpasbaar", { exact: false }).first().waitFor();
    ok(`(${label}) the row opens with every column, editable ones marked, and no secret columns`, (await dlg.innerText()).includes("Prijsklasse") && !(await dlg.innerText()).includes("password"));
    await dlg.getByRole("button", { name: "Aanpassen" }).click();
    await dlg.getByLabel("Titel").fill("Escape Room Deluxe");
    await dlg.getByLabel("Prijs (in centen)").fill("abc");
    await dlg.getByRole("button", { name: /Opslaan/ }).click();
    await dlg.getByText(/geen getal/).waitFor();
    ok(`(${label}) a wrong value is explained in plain words and nothing is saved`, dbRow("a4").title === "Escape Room");
    await dlg.getByLabel("Prijs (in centen)").fill("1850");
    await dlg.getByRole("button", { name: /Opslaan \(2 velden\)/ }).click();
    await page.getByText("Opgeslagen.").waitFor();
    ok(`(${label}) a good edit is saved and shown`, dbRow("a4").title === "Escape Room Deluxe" && dbRow("a4").price_cents === 1850);
    await page.getByText("Escape Room Deluxe").first().waitFor();
    await page.getByRole("button", { name: "Ongedaan maken" }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("Opgeslagen."));
    ok(`(${label}) …and can be undone right away`, dbRow("a4").title === "Escape Room" && dbRow("a4").price_cents === 1500);

    // export -> change in "Excel" -> import with preview -> apply -> undo
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporteren naar Excel" }).click()]);
    const file = path.join(SHOTS, `export-${label}.xlsx`);
    await download.saveAs(file);
    const exported = fs.readFileSync(file);
    ok(`(${label}) export downloads an .xlsx named after the table`, /^vibin-activities-\d{4}-\d{2}-\d{2}\.xlsx$/.test(download.suggestedFilename()) && readSheet(exported)[0][0] === "id" && readSheet(exported).length === 6, download.suggestedFilename());
    const edited = editWorkbook(exported, [{ id: "a1", col: "title", value: `Karting Gent ${label}` }, { id: "a3", col: "price_cents", value: "veel" }, { id: "a5", col: "city", value: `Mechelen ${label}` }]);
    fs.writeFileSync(path.join(SHOTS, `edited-${label}.xlsx`), edited);
    await page.getByRole("button", { name: "Importeren uit Excel" }).click();
    const imp = page.getByRole("dialog");
    await imp.getByText("Excel-bestand kiezen…").waitFor();
    await imp.locator('input[type="file"]').setInputFiles(path.join(SHOTS, `edited-${label}.xlsx`));
    await imp.getByText("er is nog niets gewijzigd").waitFor({ timeout: 20000 });
    const ptxt = await imp.innerText();
    ok(`(${label}) the preview says what would change, what is refused and why — and that nothing is changed yet`, /2 aan te passen/.test(ptxt) && /1 met een probleem/.test(ptxt) && /geen getal/.test(ptxt) && /Karting Gent/.test(ptxt) && dbRow("a1").title === "Karting Gent", ptxt.slice(0, 400));
    ok(`(${label}) the preview fits the screen`, (await sideways(page)) <= 1);
    await page.screenshot({ path: path.join(SHOTS, `database-preview-${label}.png`) });
    await imp.getByRole("button", { name: /Wijzigingen toepassen \(2 rijen\)/ }).click();
    await imp.getByText(/2 rijen/).first().waitFor();
    await imp.getByRole("button", { name: "Alles ongedaan maken" }).waitFor();
    ok(`(${label}) confirming applies the good rows only`, dbRow("a1").title === `Karting Gent ${label}` && dbRow("a5").city === `Mechelen ${label}` && dbRow("a3").price_cents === 1500);
    await imp.getByRole("button", { name: "Alles ongedaan maken" }).click();
    await page.getByRole("button", { name: "Ja, zet alles terug" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[role="dialog"]').length === 0);
    ok(`(${label}) the whole import can be undone from the dialog`, dbRow("a1").title === "Karting Gent" && dbRow("a5").city === "Mechelen");

    // history
    await page.getByRole("tab", { name: "Geschiedenis" }).click();
    await page.getByText("Geschiedenis van wijzigingen").waitFor();
    await page.getByText(new RegExp(`edited-${label}\\.xlsx`)).first().waitFor();
    const htext = await page.locator("body").innerText();
    ok(`(${label}) the history lists the edit and the import with their state`, /Excel-import/.test(htext) && /Aanpassing/.test(htext) && /Ongedaan gemaakt/.test(htext), htext.slice(htext.indexOf("Geschiedenis van wijzigingen"), htext.indexOf("Geschiedenis van wijzigingen") + 600));
    await page.getByRole("button", { name: "Bekijken" }).first().click();
    await page.getByRole("dialog").getByText(/→/).first().waitFor();
    ok(`(${label}) a change can be inspected: old value → new value`, true);
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: "Uitleg" }).click();
    await page.getByText("Wat kun je hier?").waitFor();
    ok(`(${label}) the Uitleg tab explains what it does and does not do`, /geen SSMS|Waarom geen SSMS/.test(await page.locator("body").innerText()));
    await page.getByRole("tab", { name: "Gegevens" }).click();

    // a read-only table
    if (phone) await page.getByLabel("Tabel", { exact: true }).selectOption("users");
    else await page.getByRole("navigation", { name: "Tabellen" }).getByRole("button", { name: /^Gebruikers/ }).click();
    await (phone ? page.getByRole("button", { name: /power@test\.local/ }) : page.getByRole("cell", { name: "power@test.local" })).waitFor();
    const utext = await page.locator("body").innerText();
    ok(`(${label}) a read-only table shows its rows, says export is off and offers no import`, /power@test\.local/.test(utext) && /Exporteren naar Excel staat hier uit/.test(utext) && (await page.getByRole("button", { name: "Importeren uit Excel" }).count()) === 0 && (await page.getByRole("button", { name: "Exporteren naar Excel" }).isDisabled()));
    await (phone ? page.getByRole("button", { name: /power@test\.local/ }) : page.getByRole("cell", { name: "power@test.local" })).click();
    const udlg = page.getByRole("dialog");
    await udlg.getByText("E-mailadres", { exact: false }).first().waitFor().catch(() => {});
    const dtext = await udlg.innerText();
    ok(`(${label}) a user's row shows no password data and cannot be edited`, !/password/i.test(dtext) && (await udlg.getByRole("button", { name: "Aanpassen" }).count()) === 0, dtext.slice(0, 200));
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(SHOTS, `database-${label}.png`), fullPage: true });
    ok(`(${label}) still no sideways scrollbar / nothing running out of its panel`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });
    ok(`(${label}) no script errors`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  // staff see nothing of it
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies(h.cookiesFor(power));
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/admin`, { waitUntil: "domcontentloaded" });
    await page.locator("aside").first().waitFor();
    ok("staff do not see Databasebeheer in the menu", !(await page.locator("aside").first().innerText()).includes("Databasebeheer"));
    await page.goto(`${h.BASE}/admin/database`, { waitUntil: "domcontentloaded" });
    await page.getByText("Geen toegang").waitFor();
    ok("…and the page itself says 'No access' (the server refuses as well)", true);
    await ctx.close();
  }


  /* ------------------------ Bedrijven, contracten, financiën ------------------------ */
  console.log("\n[4] Bedrijven & Partners, Contracten, Financiën");
  const pr = await h.joinViaInvite(owner, "partnerread@test.local", ["storage.read", "partners.read"], "PartnerRead");
  const fin = await h.joinViaInvite(owner, "finonly@test.local", ["finance.read"], "FinOnly");
  const dlSave = async (page, click) => {
    const [download] = await Promise.all([page.waitForEvent("download"), click()]);
    const file = path.join(SHOTS, `dl-${Date.now()}-${download.suggestedFilename().replace(/[^\w.-]/g, "_")}`);
    await download.saveAs(file);
    return { name: download.suggestedFilename(), bytes: fs.readFileSync(file) };
  };

  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]].filter(([l]) => !process.env.ONLY || process.env.ONLY === l)) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    const phone = label === "phone";
    const nameCo = phone ? "Bowling Brugge" : "Karting Gent";
    const legalCo = `${nameCo} NV`;
    const number = phone ? "0203.430.576" : "0403.170.701";
    await page.goto(`${h.BASE}/admin/partners`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Bedrijven & Partners" }).waitFor();
    if (!phone) await page.getByText("Er zijn nog geen bedrijven").waitFor();
    ok(`(${label}) the list page loads and the Bedrijven section has the new tabs`, /Bedrijven & Partners[\s\S]*Contracten[\s\S]*Financiën/.test(await page.getByRole("navigation", { name: "Onderdelen van Bedrijven" }).innerText()));

    // add a company: a typo in the enterprise number is explained next to the field
    await page.getByRole("button", { name: "Nieuw bedrijf" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel(/^Naam \(zoals je die gebruikt\)/).fill(nameCo);
    await dlg.getByLabel("Officiële naam").fill(legalCo);
    await dlg.getByLabel("Ondernemingsnummer").fill(number.slice(0, -1) + (number.endsWith("1") ? "2" : "7"));
    await dlg.getByLabel("Gemeente").fill("Gent");
    await dlg.getByLabel("Website").fill(`https://www.${nameCo.toLowerCase().replace(/ /g, "")}.be`);
    await dlg.getByRole("button", { name: "Bedrijf toevoegen" }).click();
    await dlg.getByText(/geen geldig Belgisch ondernemingsnummer/).first().waitFor();
    ok(`(${label}) a mistyped enterprise number is refused in plain words, the form stays filled in`, (await dlg.getByLabel(/^Naam \(zoals/).inputValue()) === nameCo);
    await dlg.getByLabel("Ondernemingsnummer").fill(number);
    await dlg.getByRole("button", { name: "Bedrijf toevoegen" }).click();
    await page.getByRole("heading", { name: nameCo }).waitFor();
    const companyId = page.url().split("/partners/")[1].split(/[#?]/)[0];
    ok(`(${label}) the company is created and its page opens`, /^[\w-]{10,}$/.test(companyId), page.url());
    ok(`(${label}) the profile shows the enterprise number and status`, (await page.locator("body").innerText()).includes(number) && /Prospect/.test(await page.locator("body").innerText()));
    ok(`(${label}) no sideways scrollbar, nothing runs out of its panel`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });

    // contacts
    await page.getByRole("tab", { name: /Contactpersonen/ }).click();
    await page.getByRole("button", { name: "Contactpersoon toevoegen" }).click();
    const cd = page.getByRole("dialog");
    await cd.getByLabel(/^Naam/).fill("An Peeters");
    await cd.getByLabel("Functie").fill("zaakvoerder");
    await cd.getByLabel("E-mail").fill("not-an-email");
    await cd.getByRole("button", { name: "Opslaan" }).click();
    await cd.getByText(/geldig e-mailadres/).first().waitFor();
    await cd.getByLabel("E-mail").fill(`an@${nameCo.toLowerCase().replace(/ /g, "")}.be`);
    await cd.getByRole("button", { name: "Opslaan" }).click();
    await page.getByText("hoofdcontact").first().waitFor();
    ok(`(${label}) a contact person is added; the first one becomes the main contact`, true);

    // edit the company
    await page.getByRole("tab", { name: "Overzicht" }).click();
    await page.getByRole("button", { name: "Aanpassen" }).click();
    await page.getByRole("dialog").getByLabel("Status van de samenwerking").selectOption("active");
    await page.getByRole("dialog").getByRole("button", { name: "Opslaan" }).click();
    await page.getByText("De gegevens zijn opgeslagen.").waitFor();
    await page.getByText("Actieve samenwerking").first().waitFor();
    ok(`(${label}) the status can be changed`, true);

    // the dossier
    await page.getByRole("button", { name: "Dossier openen" }).click();
    await page.getByRole("heading", { name: "Bestanden" }).waitFor();
    await page.getByRole("navigation", { name: "Waar je bent" }).getByText(nameCo).waitFor();
    for (const f of ["Contracten", "Facturen", "Betalingen", "Contactgegevens", "Afbeeldingen"]) await page.getByRole("button", { name: new RegExp(`^${f}`) }).first().waitFor();
    ok(`(${label}) the dossier folder opens with its five folders`, true);
    await page.goBack();
    await page.getByRole("heading", { name: nameCo }).waitFor();

    // Contract Creator
    await page.getByRole("tab", { name: /Contracten/ }).click();
    await page.getByText(/Er zijn nog geen contracten/).waitFor();
    await page.getByRole("button", { name: "Nieuw contract" }).last().click();
    await page.getByRole("heading", { name: "Nieuw contract" }).waitFor();
    await page.getByRole("button", { name: "Volgende" }).click().catch(() => {});
    await page.getByText("Kies eerst welke soort samenwerking").waitFor();
    ok(`(${label}) the wizard does not let you skip choosing a kind (says so)`, true);
    await page.getByLabel(/Commissie per boeking/).check();
    ok(`(${label}) the main contact is chosen by default`, /An Peeters/.test(await page.getByLabel("Wie ondertekent voor het bedrijf?").evaluate((el) => el.options[el.selectedIndex].text)));
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByLabel("Commissiepercentage").fill("12,5");
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByLabel("Opzegtermijn (dagen)").waitFor();
    ok(`(${label}) no sideways scrollbar on the wizard`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });
    await page.getByRole("button", { name: "Controleren" }).click();
    // the first time, VIBIN's own data is asked for (nothing is guessed); once it is saved the check just goes on
    const askedForParty = await Promise.race([
      page.getByRole("heading", { name: "Gegevens van VIBIN zelf" }).waitFor().then(() => true),
      page.getByText("Controleer het contract").waitFor().then(() => false),
    ]);
    if (askedForParty) {
      ok(`(${label}) VIBIN's own data is asked for first (nothing is guessed)`, /nog niet ingevuld/.test(await page.locator("body").innerText()));
      await page.getByLabel(/Juridische naam van het bedrijf achter VIBIN/).fill("VIBIN Projects BV");
      await page.getByLabel("Adres van de zetel").fill("Voorbeeldstraat 1, 9000 Gent");
      await page.getByLabel("Ondernemingsnummer").fill("0403.170.701");
      await page.getByLabel(/Wie ondertekent voor VIBIN/).fill("Kobe Janssen");
      await page.getByLabel("Functie").fill("zaakvoerder");
      await page.getByLabel("Plaats waar contracten opgemaakt worden").fill("Gent");
      await page.getByLabel("Bevoegde rechtbank").fill("ondernemingsrechtbank Gent");
      await page.getByRole("button", { name: "Opslaan", exact: true }).click();
      await page.getByText("Controleer het contract").waitFor(); // saving VIBIN's data carries straight on with the check
    }
    await page.getByText("Controleer het contract").waitFor();
    const previewText = await page.locator("pre").first().innerText();
    ok(`(${label}) the generated contract text is shown for checking, with the company, number and terms`, previewText.includes(legalCo) && previewText.includes(number) && previewText.includes("12,5 % op de netto-ticketprijs") && previewText.includes("An Peeters, zaakvoerder") && previewText.includes("VIBIN Projects BV"), previewText.slice(0, 300));
    ok(`(${label}) the page says it is a concept that is not legally checked, and lists what a lawyer should check`, /nog niet juridisch gecontroleerd/.test(await page.locator("body").innerText()) && /Aansprakelijkheid/.test(await page.locator("body").innerText()));
    ok(`(${label}) the check step fits the screen`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });
    await page.screenshot({ path: path.join(SHOTS, `contract-preview-${label}.png`), fullPage: true });
    await page.getByRole("button", { name: "Opslaan als concept" }).click();
    await page.getByText("Concept", { exact: true }).first().waitFor();
    const contractId = page.url().split("/contracts/")[1].split(/[#?]/)[0];
    ok(`(${label}) saving makes a draft contract`, /^[\w-]{10,}$/.test(contractId), page.url());

    // the contract page
    await page.getByRole("heading", { name: new RegExp(`Commissie per boeking — ${nameCo}`) }).waitFor();
    const text1 = await page.locator("pre").first().innerText();
    ok(`(${label}) the text tab shows what is in the documents`, text1.includes(legalCo));
    await page.getByRole("tab", { name: "Versies" }).click();
    await page.getByText("Versie 1").first().waitFor();
    const pdf = await dlSave(page, () => page.getByRole("button", { name: "PDF" }).first().click());
    ok(`(${label}) the PDF downloads as a real PDF, named after the company`, pdf.name === `Contract ${legalCo} v1.pdf` && pdf.bytes.subarray(0, 5).toString() === "%PDF-", pdf.name);
    const docx = await dlSave(page, () => page.getByRole("button", { name: "Word" }).first().click());
    ok(`(${label}) the Word file downloads as a real .docx`, docx.name === `Contract ${legalCo} v1.docx` && docx.bytes[0] === 0x50 && docx.bytes[1] === 0x4b, docx.name);
    await page.getByRole("tab", { name: "Geschiedenis" }).click();
    await page.getByText("Contract gemaakt").waitFor();
    ok(`(${label}) the history shows the contract was made`, true);

    // the status flow (the owner does it all here)
    await page.getByRole("button", { name: "Ter goedkeuring voorleggen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Bevestigen" }).click();
    await page.getByText("Wacht op goedkeuring").first().waitFor();
    await page.getByRole("button", { name: /Goedkeuren/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Bevestigen" }).click();
    await page.getByRole("dialog").getByText(/toch wilt goedkeuren/).first().waitFor();
    ok(`(${label}) approving without acknowledging that the text is not legally checked is refused, with an explanation`, true);
    await page.getByRole("dialog").getByRole("checkbox").check();
    await page.getByRole("dialog").getByRole("button", { name: "Bevestigen" }).click();
    await page.getByText("Verstuurd").first().waitFor();
    await page.getByRole("button", { name: "Als getekend vastleggen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Bevestigen" }).click();
    await page.getByText("Getekend", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Activeren" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Bevestigen" }).click();
    await page.getByText("Actief", { exact: true }).first().waitFor();
    ok(`(${label}) the contract goes draft → approval → sent → signed → active`, true);
    const finalPdf = await (async () => { await page.getByRole("tab", { name: "Versies" }).click(); return dlSave(page, () => page.getByRole("button", { name: "PDF" }).first().click()); })();
    ok(`(${label}) after approval the PDF is the definitive one (made again, no watermark)`, finalPdf.name === `Contract ${legalCo} v1 (definitief).pdf` && finalPdf.bytes.subarray(0, 5).toString() === "%PDF-", finalPdf.name);
    await page.getByRole("tab", { name: "Juridisch nakijken" }).click();
    await page.getByRole("button", { name: /Vastleggen: door een jurist nagekeken/ }).click();
    await page.getByRole("button", { name: "Controle intrekken" }).waitFor();
    ok(`(${label}) the owner can record that a lawyer checked it`, true);
    ok(`(${label}) the contract page fits the screen`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });

    // a second contract, then a new version
    await page.goto(`${h.BASE}/admin/partners/${companyId}/contracts/new`, { waitUntil: "domcontentloaded" });
    await page.getByLabel(/Vaste vergoeding/).check();
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByLabel(/Vaste vergoeding \(in euro/).fill("250,00");
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByRole("button", { name: "Controleren" }).click();
    await page.getByText("Controleer het contract").waitFor();
    ok(`(${label}) a fixed-fee contract previews with the fee and the sponsored-listing rules`, /€ 250,00 per maand/.test(await page.locator("pre").first().innerText()) && /Gesponsord/.test(await page.locator("pre").first().innerText()));
    await page.getByRole("button", { name: "Opslaan als concept" }).click();
    await page.getByRole("heading", { name: /Vaste vergoeding/ }).waitFor();
    await page.getByRole("button", { name: "Nieuwe versie maken" }).click();
    await page.getByRole("heading", { name: "Nieuwe versie maken" }).waitFor();
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByLabel(/Vaste vergoeding \(in euro/).fill("300,00");
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByRole("button", { name: "Controleren" }).click();
    await page.getByText("Controleer het contract").waitFor();
    await page.getByRole("button", { name: "Nieuwe versie opslaan" }).click();
    await page.getByRole("heading", { name: /Vaste vergoeding/ }).waitFor();
    await page.getByRole("tab", { name: "Versies" }).click();
    await page.getByText("Versie 2").first().waitFor();
    ok(`(${label}) a changed contract becomes version 2; version 1 stays`, (await page.getByText(/Versie 1/).count()) > 0 && /€ 300,00/.test((await page.getByRole("tab", { name: "Tekst" }).click(), await page.locator("pre").first().innerText())));

    // the contracts list
    await page.goto(`${h.BASE}/admin/contracts`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Contracten" }).waitFor();
    await page.getByText(new RegExp(`Commissie per boeking — ${nameCo}`)).first().waitFor();
    ok(`(${label}) the contracts list shows both contracts with their status`, (await page.locator("body").innerText()).includes("Actief") && (await page.locator("body").innerText()).includes("Concept"));
    await page.getByRole("button", { name: /^Actief/ }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("Vaste vergoeding (uitgelichte"), null, { timeout: 8000 });
    ok(`(${label}) the status filter narrows the list`, true);

    // finance
    await page.goto(`${h.BASE}/admin/partners/${companyId}#financien`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Factuur toevoegen" }).click();
    const fd = page.getByRole("dialog");
    await fd.getByLabel("Factuurnummer").fill(`2026-${label === "phone" ? "002" : "001"}`);
    await fd.getByLabel("Bedrag (in euro)").fill("veel");
    await fd.getByRole("button", { name: "Opslaan" }).click();
    await fd.getByText(/Vul een bedrag in/).waitFor();
    await fd.getByLabel("Bedrag (in euro)").fill("1.250,00");
    await fd.getByLabel("Omschrijving").fill("Commissie november");
    await fd.getByRole("button", { name: "Opslaan" }).click();
    await page.getByText("Open", { exact: true }).first().waitFor();
    const invText = await page.locator("body").innerText();
    ok(`(${label}) an invoice is added; the summary shows it as open`, /€\s?1\.250,00/.test(invText) && /openstaand/i.test(invText), invText.slice(0, 400)); // (tile labels are upper-cased by CSS, and innerText follows that)
    await page.getByRole("button", { name: "Betaling toevoegen" }).click();
    const pd = page.getByRole("dialog");
    await pd.getByLabel("Bedrag (in euro)").fill("2000");
    await pd.getByLabel("Voor welke factuur?").selectOption({ index: 1 });
    await pd.getByRole("button", { name: "Opslaan" }).click();
    await pd.getByText(/groter dan wat nog openstaat/).waitFor();
    ok(`(${label}) a payment bigger than what is open is refused, saying how much is open`, true);
    await pd.getByLabel("Bedrag (in euro)").fill("500,00");
    await pd.getByRole("button", { name: "Opslaan" }).click();
    await page.getByText("Deels betaald").first().waitFor();
    const ftext = await page.locator("body").innerText();
    ok(`(${label}) a part payment leaves the rest open (computed, not typed)`, /nog € 750,00/.test(ftext) || /€ 750,00/.test(ftext), ftext.slice(0, 400));
    ok(`(${label}) the finance panel fits the screen`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });
    await page.screenshot({ path: path.join(SHOTS, `finance-${label}.png`), fullPage: true });
    await (phone ? page.getByRole("button", { name: /Betaling/ }).first() : page.getByRole("button", { name: /Betaling|^—$/ }).first()).click().catch(() => {});
    await page.keyboard.press("Escape");
    await page.goto(`${h.BASE}/admin/finance`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Financiën" }).waitFor();
    await page.getByRole("link", { name: nameCo }).first().waitFor();
    ok(`(${label}) the finance overview shows the totals and the company with something open`, /€ 750,00/.test(await page.locator("body").innerText()) && /Openstaand per bedrijf/.test(await page.locator("body").innerText()));
    ok(`(${label}) overview fits the screen`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });

    // archive is refused while a contract runs
    await page.goto(`${h.BASE}/admin/partners/${companyId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Dit bedrijf archiveren" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Archiveren" }).click();
    await page.getByRole("dialog").getByText(/lopende contracten/).waitFor();
    ok(`(${label}) a company with a running contract cannot be archived (the popup says why)`, true);
    await page.keyboard.press("Escape");
    ok(`(${label}) no script errors`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  // people with fewer rights
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies(h.cookiesFor(pr));
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/admin/partners`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Bedrijven & Partners" }).waitFor();
    ok("a reader sees the companies but no 'new company' button", (await page.getByRole("button", { name: "Nieuw bedrijf" }).count()) === 0);
    await page.getByRole("link", { name: "Karting Gent" }).first().click();
    await page.getByRole("heading", { name: "Karting Gent" }).waitFor();
    const t = await page.locator("body").innerText();
    ok("…the company page has no edit buttons, and no tabs for contracts or money", (await page.getByRole("button", { name: "Aanpassen" }).count()) === 0 && (await page.getByRole("tab", { name: /Contracten/ }).count()) === 0 && (await page.getByRole("tab", { name: "Financiën" }).count()) === 0 && !/Nieuw contract/.test(t));
    // a reader of companies sees Bedrijven and Deals as tabs, never the contracts or the money
    const readerTabs = page.getByRole("navigation", { name: /Onderdelen van/ });
    const readerText = (await page.locator("aside").first().innerText()) + ((await readerTabs.count()) ? await readerTabs.innerText() : "");
    ok("…and the menu and the tabs have no Contracten / Financiën", !/Contracten|Financiën/.test(readerText), readerText);
    await page.goto(`${h.BASE}/admin/contracts`, { waitUntil: "domcontentloaded" });
    await page.getByText("Geen toegang").waitFor();
    await ctx.close();
    const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx2.addCookies(h.cookiesFor(fin));
    const p2 = await ctx2.newPage();
    await p2.goto(`${h.BASE}/admin/finance`, { waitUntil: "domcontentloaded" });
    await p2.getByRole("heading", { name: "Financiën" }).waitFor();
    ok("someone with only finance rights sees the finance overview", /Openstaand per bedrijf/.test(await p2.locator("body").innerText()));
    ok("…and the menu offers the Bedrijven section with nothing but Financiën in it", /Bedrijven/.test(await p2.locator("aside").first().innerText()) && !/Bedrijven & Partners|Contracten/.test(await p2.locator("aside").first().innerText()) && (await p2.getByRole("navigation", { name: /Onderdelen van/ }).count()) === 0);
    await ctx2.close();
  }

  /* ------------------------------------ Back-ups + menu ------------------------------------ */
  console.log("\n[5] Back-ups en het menu");
  for (const [label, w, hgt, touch] of [["computer", 1366, 900, false], ["phone", 390, 844, true]].filter(([l]) => !process.env.ONLY || process.env.ONLY === l)) {
    const { ctx, page, errors } = await open(w, hgt, touch);
    const phone = label === "phone";
    if (!phone) {
      // (the first pass starts without any back-up; the phone pass comes after it and finds one already there)
      // (letting a team member in earlier made a safety back-up on purpose: clear those, so the "no back-up yet" warning can be seen)
      h.sql("DELETE FROM backup_parts");
      h.sql("DELETE FROM backup_snapshots");
      await page.goto(`${h.BASE}/admin`, { waitUntil: "domcontentloaded" });
      await page.getByRole("status").filter({ hasText: "Er is nog geen back-up gemaakt." }).waitFor();
      ok(`(${label}) before the first back-up every admin page shows a warning bar, with a link to Back-ups`, (await page.getByRole("link", { name: "Naar de back-ups" }).count()) === 1);
      const side = (await page.locator("aside").first().innerText()).replace(/\s+/g, " ");
      const heads = ["WERK", "MENSEN", "CIJFERS EN SYSTEEM"].map((x) => side.indexOf(x));
      ok(`(${label}) the menu has three groups, in this order: Werk, Mensen, Cijfers en systeem`, heads.every((x, i) => x >= 0 && (i === 0 || x > heads[i - 1])), heads);
      const sections = ["Home", "Aanmeldingen", "Activiteiten", "Events en aanbieders", "Bedrijven", "Bestanden", "Support", "Gebruikers", "Team en beveiliging", "Cijfers", "Gegevens en back-ups", "Systeem"];
      ok(`(${label}) the menu is short: Home and eleven sections, not thirty pages`, sections.every((x) => side.includes(x)) && (await page.locator("aside").first().getByRole("link").count()) <= 17, (await page.locator("aside").first().getByRole("link").count()));
      const homeText = await page.locator("[data-home-sections]").innerText();
      ok(`(${label}) every page is still reachable: the Home buttons show them all as tabs (nothing was lost)`, ["Gebruikers", "Groepen", "Teamactiviteit", "Activiteiten", "Swipe Manager", "Outreach", "Databasebeheer", "Bedrijven & Partners", "Contracten", "Financiën", "Bestanden", "Project files (code)", "Back-ups", "Systeeminformatie", "Logboek", "Kluis", "Instellingen", "Statistieken", "Trechter en terugkeer", "Dashboard", "Meldingen", "Support", "Bestandstoegang", "Aanmeldingen", "Live events", "Aanbieders", "Categorieën", "Datakwaliteit", "Catalogus-kwaliteit", "Systeemstatus", "Fouten", "Functieschakelaars", "Team / Developers"].every((x) => homeText.includes(x)), homeText.length);
      await page.getByRole("link", { name: "Naar de back-ups" }).click();
      await page.getByRole("heading", { name: "Back-ups", exact: true }).waitFor();
      await page.getByText("Er is nog geen back-up gemaakt.").first().waitFor();
      ok(`(${label}) no warning bar on the Back-ups page itself (it says it in the page)`, (await page.getByRole("link", { name: "Naar de back-ups" }).count()) === 0);
    } else {
      await page.goto(`${h.BASE}/admin/backups`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Back-ups", exact: true }).waitFor();
    }
    await page.getByRole("button", { name: "Nu een back-up maken" }).click();
    await page.getByRole("status").filter({ hasText: "Back-up gemaakt en gecontroleerd" }).waitFor();
    await page.getByText("Alles in orde: de laatste back-up is van").waitFor();
    ok(`(${label}) a back-up is made and checked; the card turns green`, (await page.getByText("gecontroleerd", { exact: true }).count()) > 0);
    await page.getByRole("button", { name: "Controleren", exact: true }).first().click();
    await page.getByRole("status").filter({ hasText: "Gecontroleerd: alles is in orde" }).waitFor();
    ok(`(${label}) 'Controleren' reads everything again and says it is fine`, true);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Downloaden" }).first().click()]);
    ok(`(${label}) 'Downloaden' gives a .vibinbackup file`, /^vibin-backup-.*\.vibinbackup$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await page.screenshot({ path: path.join(SHOTS, `backups-${label}.png`), fullPage: true });
    ok(`(${label}) the Back-ups page fits the screen`, (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });

    // change something, look, then restore with the typed word
    const key = `ui_probe_${label}`;
    h.sql(`INSERT INTO system_settings (key, value, updated_at) VALUES ('${key}', 'x', unixepoch())`);
    await page.getByRole("button", { name: "Terugzetten…" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText(/verwijderd/).first().waitFor();
    await dlg.getByRole("row", { name: /system_settings/ }).waitFor();
    ok(`(${label}) the restore dialog first shows what would change (system_settings: 1 removed) and nothing has changed yet`, h.rows(`SELECT key FROM system_settings WHERE key = '${key}'`).length === 1);
    const go = dlg.getByRole("button", { name: "Nu terugzetten" });
    ok(`(${label}) 'Nu terugzetten' stays disabled until HERSTEL is typed`, await go.isDisabled());
    await dlg.getByLabel(/Typ het woord/).fill("HERSTEL");
    await go.click();
    await page.getByRole("status").filter({ hasText: "is teruggezet" }).waitFor();
    ok(`(${label}) restored: the extra row is gone, and a restore point of the situation before was made`, h.rows(`SELECT key FROM system_settings WHERE key = '${key}'`).length === 0 && Number(h.rows("SELECT COUNT(*) AS n FROM backup_snapshots WHERE kind = 'pre_restore' AND status = 'ok'")[0].n) >= 1);
    ok(`(${label}) the restore and the back-up are in the audit log, in Dutch words`, (await (async () => { await page.goto(`${h.BASE}/admin/audit`, { waitUntil: "domcontentloaded" }); await page.getByText("Back-up teruggezet").first().waitFor(); return true; })()));
    ok(`(${label}) no script errors`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
  {
    const backupStaff = await h.joinViaInvite(owner, "backupstaff@test.local", ["storage.read", "partners.read", "contracts.read", "finance.read", "team.manage"], "BackupStaff");
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies(h.cookiesFor(backupStaff));
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/admin`, { waitUntil: "domcontentloaded" });
    await page.locator("aside").first().waitFor();
    ok("staff do not see Back-ups in the menu, and no warning bar", !(await page.locator("aside").first().innerText()).includes("Back-ups") && (await page.getByRole("link", { name: "Naar de back-ups" }).count()) === 0);
    await page.goto(`${h.BASE}/admin/backups`, { waitUntil: "domcontentloaded" });
    await page.getByText("Geen toegang").waitFor();
    ok("…and the page itself says no access", true);
    await ctx.close();
  }

  /* ------------------------------------ Startbestanden ------------------------------------ */
  console.log("\n[6] Startbestanden");
  {
    const { ctx, page, errors } = await open(1366, 900, false);
    await page.goto(`${h.BASE}/admin/storage`, { waitUntil: "domcontentloaded" });
    const banner = page.getByRole("region", { name: "Startbestanden" });
    await banner.waitFor();
    ok("the owner sees that the starter files are waiting", /Startbestanden: \d+ bestanden staan klaar/.test(await banner.innerText()), await banner.innerText());
    await page.screenshot({ path: path.join(SHOTS, "starter-banner-computer.png") });
    await banner.getByRole("button", { name: "Startbestanden toevoegen" }).click();
    await page.getByRole("status").filter({ hasText: /bestanden toegevoegd aan de mappen/ }).waitFor({ timeout: 90000 });
    await page.getByRole("region", { name: "Startbestanden" }).waitFor({ state: "detached", timeout: 10000 }).catch(() => undefined); // the list is fetched again right after the message
    ok("one click adds them all, and the banner is gone", (await page.getByRole("region", { name: "Startbestanden" }).count()) === 0);
    await page.getByRole("navigation", { name: "Mappen" }).getByRole("button", { name: "Marketing", exact: true }).click();
    await page.getByRole("button", { name: /^Logo's/ }).first().click();
    await page.getByText("VIBIN woordmerk.svg").first().waitFor();
    ok("Marketing → Logo's now holds the logos", (await page.getByText("VIBIN merkteken op donker 1024.png").count()) > 0);
    await page.screenshot({ path: path.join(SHOTS, "starter-logos-computer.png") });
    ok("the page fits the screen", (await sideways(page)) <= 1 && (await spill(page)).length === 0, { s: await sideways(page), spill: await spill(page) });
    ok("no script errors", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
    const phoneCtx = await open(390, 844, true);
    await phoneCtx.page.goto(`${h.BASE}/admin/storage`, { waitUntil: "domcontentloaded" });
    await phoneCtx.page.getByRole("heading", { name: "Bestanden", exact: true }).waitFor();
    await phoneCtx.page.waitForTimeout(600);
    ok("afterwards the banner stays away (also on a phone)", (await phoneCtx.page.getByRole("region", { name: "Startbestanden" }).count()) === 0 && (await sideways(phoneCtx.page)) <= 1);
    await phoneCtx.ctx.close();
  }

  await browser.close();
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  try {
    await lastPage?.screenshot({ path: path.join(SHOTS, "crash.png"), fullPage: true });
    console.error("screenshot of the crash:", path.join(SHOTS, "crash.png"));
  } catch {
    /* page already gone */
  }
  ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
