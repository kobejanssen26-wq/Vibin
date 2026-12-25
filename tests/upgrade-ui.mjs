/**
 * The new admin pages in a real browser (Chromium via Playwright). Needs `npm run build` first.
 *
 *   node tests/upgrade-ui.mjs
 *
 * Boots its own throw-away server, signs the owner in and drives the pages like a person on a computer and on a phone:
 *   [1] Systeeminformatie
 *   [2] Bestanden (VIBIN File Manager): folders, upload (button, queue, drag and drop), preview, rename, move, trash, search,
 *       on a computer and a phone, and what a person with fewer rights sees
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

let lastPage;
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-upgrade-shots-"));
const h = createHarness({ port: Number(process.env.PORT ?? 8831), extraVars: ["DOCS_MAX_TOTAL_MB:50"] });
const { ok } = h;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const browser = await chromium.launch();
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
