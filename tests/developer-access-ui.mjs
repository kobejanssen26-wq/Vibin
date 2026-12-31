/**
 * Developer access + File Manager — real-browser check (Chromium via Playwright). Needs `npm run build` first.
 *
 *   node tests/developer-access-ui.mjs
 *
 * Boots a throw-away local D1, a mock GitHub and `wrangler dev`; signs in as owner through the API, then drives the
 * pages like a person: invite a developer on the Team page, accept the invitation in a second browser, enrol an
 * authenticator, check the developer only sees what they may, open/edit/save files in the editor, the unsaved-changes
 * warning, syntax highlighting and a phone-sized screen. Screenshots go to SHOTS (default: tmp).
 */
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createMockGitHub } from "./helpers/mock-github.mjs";

const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/usr/lib/node_modules/playwright"));
}

const PORT = Number(process.env.PORT ?? 8813);
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 9932);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-devui-"));
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-devui-shots-"));
const IS_WIN = process.platform === "win32";

let pass = 0;
let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", name);
  } else {
    fail++;
    console.error("  ✗", name, extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 500)}` : "");
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** the folder tree on the left (folders only) */
const folderTree = (page) => page.getByRole("navigation", { name: "Mappen" });
/** go to a folder through the tree, one step at a time */
const goFolder = async (page, ...names) => {
  for (const name of names) await folderTree(page).getByRole("button", { name, exact: true }).first().click();
};
/** the names listed in the middle (folders and files of the open folder) */
const namesInList = async (page) => page.getByRole("list", { name: "Inhoud van de map" }).getByRole("listitem").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
const fileRow = (page, name) => page.getByRole("list", { name: "Inhoud van de map" }).getByRole("button", { name: new RegExp(`^${esc(name)}`) }).first();
/** open a file from the list (double click = the quick way; the details panel has an "Openen" button too) */
const openFromList = async (page, name) => {
  await fileRow(page, name).waitFor();
  await fileRow(page, name).dblclick();
};
const w = (a) => execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });

const { mock, repo, branches, commits } = createMockGitHub();

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const totp = (s) => {
  let bits = "";
  for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
};

let server;
const stop = () => {
  try {
    mock.close();
  } catch {
    /* closed */
  }
  try {
    if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
  } catch {
    /* gone */
  }
};

async function api(jar, method, p, body) {
  const headers = { "content-type": "application/json", connection: "close" };
  if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  if (method !== "GET" && jar.get("vibin_admin_csrf")) headers["x-vibin-admin-csrf"] = jar.get("vibin_admin_csrf");
  const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const line of res.headers.getSetCookie?.() ?? []) {
    const seg = line.split(";")[0];
    const i = seg.indexOf("=");
    jar.set(seg.slice(0, i), seg.slice(i + 1));
  }
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function main() {
  console.log("• migrating throw-away local D1 …");
  w(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
  await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
  const vars = [
    "APP_ENV:development",
    `APP_URL:${BASE}`,
    "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA=",
    "GITHUB_TOKEN:test-token",
    "GITHUB_REPO:acme/vibin",
    "GITHUB_BRANCH:admin-edits",
    `GITHUB_API_BASE:http://127.0.0.1:${MOCK_PORT}`,
  ].flatMap((v) => ["--var", v]);
  server = spawn(IS_WIN ? "npx.cmd" : "npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", STATE, ...vars], {
    stdio: "ignore",
    shell: IS_WIN,
    detached: !IS_WIN,
  });
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - t0 > 120_000) throw new Error("wrangler dev did not start");
    await sleep(700);
  }

  // owner through the API, then hand the cookies to the browser
  const ownerJar = new Map();
  const r = await api(ownerJar, "POST", "/api/admin/auth/setup/begin", { email: "owner@test.local", password: "correct-horse-battery-1" });
  await api(ownerJar, "POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(r.data.secret) });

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
  const cookiesFor = (jar) => [...jar].map(([name, value]) => ({ name, value, url: BASE }));

  /* ------------------------------- owner: Team ------------------------------ */
  console.log("\n[1] owner → Team / Developers");
  const octx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await octx.addCookies(cookiesFor(ownerJar));
  const op = await octx.newPage();
  const errors = [];
  op.on("pageerror", (e) => errors.push(e.message));
  op.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await op.goto(`${BASE}/admin/team`);
  await op.getByRole("heading", { name: "Team / Developers" }).waitFor();
  ok("Team page opens for the owner", true);
  ok("owner is listed and can't be edited", (await op.getByText("Eigenaar", { exact: true }).count()) > 0 && (await op.getByRole("button", { name: "Verwijderen" }).count()) === 0);
  await op.getByPlaceholder("developer@example.com").fill("dev.ui@test.local");
  ok("files:edit and manage-developers start unticked", !(await op.getByLabel(/Bestanden: aanpassen/).isChecked()) && !(await op.getByLabel(/Developers beheren/).isChecked()));
  await op.getByRole("button", { name: "Uitnodigingslink maken" }).click();
  const linkEl = op.locator("code", { hasText: "/admin/invite#" });
  await linkEl.waitFor();
  const link = (await linkEl.innerText()).trim();
  ok("an invitation link is shown", /\/admin\/invite#[\w-]{64}$/.test(link), link);
  ok("the pending invitation is listed", (await op.getByText("dev.ui@test.local").count()) > 0);
  await op.screenshot({ path: path.join(SHOTS, "team-owner.png"), fullPage: true });

  /* ----------------------- developer: accept + authenticator ---------------- */
  console.log("\n[2] developer accepts the invitation");
  const dctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const dp = await dctx.newPage();
  dp.on("pageerror", (e) => errors.push(e.message));
  await dp.goto(link);
  await dp.getByRole("heading", { name: "Word lid van het VIBIN-team" }).waitFor();
  ok("invitation page shows the invited address", (await dp.getByText("dev.ui@test.local").count()) > 0);
  await dp.getByLabel("Je naam").fill("Dev UI");
  await dp.getByLabel("Kies een wachtwoord").fill("correct-horse-battery-1");
  await dp.screenshot({ path: path.join(SHOTS, "invite.png") });
  await dp.getByRole("button", { name: "Accepteren en verder" }).click();
  await dp.getByText("Tweestapsverificatie instellen").waitFor();
  ok("after accepting, the authenticator step follows", true);
  const secret = (await dp.locator("code").first().innerText()).trim();
  await dp.getByPlaceholder("123456").fill(totp(secret));
  await dp.getByRole("button", { name: "Bevestigen" }).click();
  await dp.getByText("Tweestapsverificatie aan").waitFor();
  await dp.getByRole("button", { name: "Ik heb ze bewaard" }).click();
  await dp.getByRole("heading", { name: /Welkom, Dev UI/ }).waitFor();
  ok("developer lands on their own dashboard", true);
  const nav = (await dp.locator("aside").innerText()).replace(/\s+/g, " ");
  const homeTabs = await dp.locator("[data-home-sections]").innerText();
  ok("sidebar shows only permitted areas", /Bestanden/.test(nav) && /Activiteiten/.test(nav) && !/Gebruikers/.test(nav) && !/Systeem/.test(nav) && !/Cijfers/.test(nav) && !/Gegevens en back-ups/.test(nav) && !/Aanmeldingen/.test(nav), nav);
  ok("…and the Home buttons list only the permitted pages (no Users, Settings, Credential vault, Outreach, Team, Swipe, File access)", /Project files/.test(homeTabs) && /Activiteiten/.test(homeTabs) && !/Gebruikers/.test(homeTabs) && !/Instellingen/.test(homeTabs) && !/Kluis/.test(homeTabs) && !/Outreach/.test(homeTabs) && !/Team \/ Developers/.test(homeTabs) && !/Swipe/.test(homeTabs) && !/Bestandstoegang/.test(homeTabs), homeTabs);
  await dp.screenshot({ path: path.join(SHOTS, "dev-dashboard.png") });
  await dp.goto(`${BASE}/admin/users`);
  await dp.getByText("Geen toegang").waitFor();
  ok("typing an owner-only address shows 'No access'", true);
  const apiBlocked = await dp.evaluate(async () => (await fetch("/api/admin/cc/users")).status);
  ok("…and the API itself says 403", apiBlocked === 403, apiBlocked);

  /* -------------------- developer: read-only File Manager ------------------- */
  console.log("\n[3] developer (view only) in the File Manager");
  await dp.goto(`${BASE}/admin/files`);
  await dp.getByRole("heading", { name: "Project files", exact: true }).waitFor();
  await dp.getByText("Alleen lezen", { exact: true }).first().waitFor();
  await dp.getByRole("list", { name: "Inhoud van de map" }).getByRole("listitem").first().waitFor();
  const rootItems = await namesInList(dp);
  ok("the developer's root folder lists only src and tests — not README, docs, public or the config files", rootItems.includes("src") && rootItems.includes("tests") && !rootItems.some((t) => /README|docs|public|deploy|package|wrangler|vite/.test(t)), rootItems);
  ok("the folder tree on the left shows the same folders (src, tests)", (await folderTree(dp).getByRole("button", { name: "src", exact: true }).count()) === 1 && (await folderTree(dp).getByRole("button", { name: "docs", exact: true }).count()) === 0);
  ok("environment files are not listed", !rootItems.some((t) => /^\.env/.test(t)), rootItems);
  await goFolder(dp, "src");
  await dp.getByRole("button", { name: /^client/ }).first().waitFor();
  const inSrc = await namesInList(dp);
  await goFolder(dp, "client");
  await dp.getByRole("button", { name: /^pages/ }).first().waitFor();
  const inClient = await namesInList(dp);
  ok("inside src the server code and the shared rules aren't even listed", !inSrc.includes("worker") && !inSrc.includes("shared") && !inClient.includes("admin") && (await folderTree(dp).getByRole("button", { name: "worker", exact: true }).count()) === 0, { inSrc, inClient });
  await goFolder(dp, "pages");
  await openFromList(dp, "Home.tsx");
  await dp.locator(".cm-content").waitFor();
  ok("a file opens in the editor, in the same page (the list is replaced, the folder tree stays)", (await dp.locator(".cm-content").innerText()).includes("Home") && (await folderTree(dp).count()) === 1);
  ok("the path above the editor shows where the file is", (await dp.getByRole("navigation", { name: "Waar je bent" }).innerText()).replace(/\s+/g, " ").includes("src client pages Home.tsx"));
  ok("read-only: no Opslaan button, an 'Alleen lezen' badge", (await dp.getByRole("button", { name: "Opslaan", exact: true }).count()) === 0 && (await dp.getByText("Alleen lezen", { exact: true }).count()) > 0);
  ok("the toolbar says who may change the file", (await dp.getByText("Aan te passen door: Eigenaar + beheerders + developers").count()) > 0);
  await dp.getByRole("button", { name: "Terug naar de map" }).click();
  await fileRow(dp, "Home.tsx").waitFor();
  ok("'Terug naar de map' brings back the list, with the file still selected", (await fileRow(dp, "Home.tsx").getAttribute("aria-pressed")) === "true");
  await fileRow(dp, "Home.tsx").click();
  await dp.getByRole("button", { name: "Openen", exact: true }).waitFor();
  ok("selecting a file shows its details on the right (kind, size, who may change it, can I change it)", (await dp.getByText("Mag jij dit aanpassen?").count()) === 1 && (await dp.getByText("Nee, alleen bekijken").count()) === 1 && (await dp.getByText("src/client/pages/Home.tsx").count()) >= 1);
  await dp.screenshot({ path: path.join(SHOTS, "files-folder-desktop.png") });
  await dp.goto(`${BASE}/admin/file-access`);
  await dp.getByText("Geen toegang").waitFor();
  ok("the File access page is closed to a developer ('No access')", true);
  const accessBlocked = await dp.evaluate(async () => (await fetch("/api/admin/cc/files/access")).status);
  ok("…and so is its API (403)", accessBlocked === 403, accessBlocked);
  await dctx.close();

  /* ------------------------- owner: edit + save + warning ------------------- */
  console.log("\n[4] owner edits and saves");
  await op.goto(`${BASE}/admin/files`);
  await op.getByRole("heading", { name: "Project files", exact: true }).waitFor();
  await openFromList(op, "README.md");
  await op.locator(".cm-content").waitFor();
  const dialogs = [];
  op.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  await op.locator(".cm-content").click();
  await op.keyboard.press("Control+End");
  await op.keyboard.type("EDITED-BY-TEST");
  await op.getByText("● Niet opgeslagen").waitFor();
  ok("typing marks the file as unsaved (dot + status)", (await op.getByLabel("Niet opgeslagen wijzigingen").count()) > 0);
  await goFolder(op, "docs");
  await sleep(300);
  ok("going to another folder asks before discarding", dialogs.some((d) => /niet zijn opgeslagen/i.test(d)), dialogs);
  ok("…and stays on README.md when you say no", (await op.locator(".cm-content").innerText()).includes("EDITED-BY-TEST"));
  await op.getByRole("link", { name: "Home", exact: true }).click();
  await sleep(300);
  ok("leaving the page asks too (in-app navigation)", dialogs.filter((d) => /niet zijn opgeslagen/i.test(d)).length >= 2 && op.url().endsWith("/admin/files"), { n: dialogs.length, url: op.url() });
  await op.locator(".cm-content").click();
  await op.keyboard.press("Control+s");
  await op.getByText(/Opgeslagen op de reviewtak admin-edits/).waitFor();
  ok("Ctrl+S saves and says which branch/commit (and that it is not live yet)", (await op.getByText(/NIET live/).count()) > 0);
  ok("a commit with the new content reached the review branch", commits.at(-1)?.path === "README.md" && commits.at(-1)?.branch === "admin-edits" && branches.get("admin-edits").get("README.md").content.toString().includes("EDITED-BY-TEST"), commits.at(-1));
  ok("…and main (the live branch) was not touched", !repo.get("README.md").content.toString().includes("EDITED-BY-TEST") && commits.every((c) => c.branch === "admin-edits"));
  ok("status bar is back to Opgeslagen", (await op.getByText("Opgeslagen", { exact: true }).count()) > 0);
  await goFolder(op, "docs");
  await openFromList(op, "guide.md");
  await op.locator(".cm-content", { hasText: "guide" }).waitFor().catch(() => undefined);
  await sleep(400);
  ok("after saving, switching folders and files doesn't warn again", dialogs.length === 2, dialogs);

  console.log("\n[5] syntax highlighting");
  await goFolder(op, "src");
  await goFolder(op, "client");
  await goFolder(op, "pages");
  await openFromList(op, "Home.tsx");
  await op.getByText("TypeScript JSX", { exact: true }).waitFor();
  const coloured = await op.evaluate(() => {
    const spans = [...document.querySelectorAll(".cm-content .cm-line span")];
    return new Set(spans.map((s) => getComputedStyle(s).color)).size;
  });
  ok("TSX is highlighted (several token colours)", coloured >= 3, coloured);
  await op.screenshot({ path: path.join(SHOTS, "files-desktop.png") });

  /* --------------------------------- phone ---------------------------------- */
  console.log("\n[6] phone-sized screen");
  const mctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
  await mctx.addCookies(cookiesFor(ownerJar));
  const mp = await mctx.newPage();
  await mp.goto(`${BASE}/admin/files`);
  await mp.getByRole("heading", { name: "Project files", exact: true }).waitFor();
  await fileRow(mp, "README.md").waitFor();
  const fits = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok("no horizontal page scroll on a phone", fits);
  await mp.getByRole("button", { name: "Mappen", exact: true }).click();
  await mp.getByRole("dialog").getByRole("button", { name: "docs", exact: true }).first().click();
  await fileRow(mp, "guide.md").waitFor();
  await mp.getByRole("dialog").waitFor({ state: "hidden", timeout: 5000 }).catch(() => undefined);
  ok("on a phone the folder tree opens from the 'Mappen' button and closes after choosing a folder", (await mp.getByRole("dialog").count()) === 0 && (await namesInList(mp)).includes("guide.md"), { dialogs: await mp.getByRole("dialog").count(), names: await namesInList(mp) });
  await mp.getByRole("navigation", { name: "Waar je bent" }).getByRole("button", { name: "VIBIN (code)" }).click();
  await fileRow(mp, "README.md").click();
  await mp.getByRole("dialog").getByRole("button", { name: "Openen", exact: true }).click();
  await mp.locator(".cm-content").waitFor();
  ok("a file is opened from its details sheet, which closes", (await mp.getByRole("dialog").count()) === 0);
  await mp.screenshot({ path: path.join(SHOTS, "files-phone.png") });
  await mp.goto(`${BASE}/admin/team`);
  await mp.getByRole("heading", { name: "Team / Developers" }).waitFor();
  ok("Team page fits a phone", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mp.screenshot({ path: path.join(SHOTS, "team-phone.png"), fullPage: true });

  /* ------------------------------ documents page ---------------------------- */
  console.log("\n[6b] Documents (letters, contracts, policies)");
  await op.goto(`${BASE}/admin/documents`);
  await op.getByRole("heading", { name: "Documenten", exact: true }).waitFor();
  await folderTree(op).getByRole("button", { name: "contracts", exact: true }).waitFor();
  const sidebar = await op.getByRole("navigation", { name: "Onderdelen van Bestanden" }).innerText();
  ok("the Bestanden tabs have a Documents entry next to the project files (the code File Manager)", /Documenten/.test(sidebar) && /Project files/.test(sidebar), sidebar);
  ok("the tree starts at the Documents folder (not the whole project)", (await folderTree(op).getByRole("button", { name: "letters", exact: true }).count()) > 0 && (await folderTree(op).getByRole("button", { name: "src", exact: true }).count()) === 0 && (await folderTree(op).getByRole("button", { name: "Documenten", exact: true }).count()) === 1);
  await goFolder(op, "contracts");
  await openFromList(op, "partner.md");
  await op.locator(".cm-content").waitFor();
  ok("a contract opens in the editor", (await op.locator(".cm-content").innerText()).includes("Partner agreement"));
  await op.getByRole("button", { name: "Terug naar de map" }).click();
  await op.getByRole("button", { name: "Nieuw document" }).click();
  await op.getByRole("form", { name: "Nieuw document" }).waitFor();
  await op.getByLabel("Map", { exact: true }).fill("documents/letters");
  await op.getByLabel("Naam van het document").fill("ui-note");
  ok("the form shows exactly where the document will be created", (await op.getByText("documents/letters/ui-note.md").count()) > 0);
  await op.getByRole("button", { name: "Maken", exact: true }).click();
  // wait until the NEW document itself is open in the editor (it loads after the form closes)
  await op.locator(".cm-content", { hasText: "Ui note" }).waitFor();
  ok("the new document exists on the review branch only", branches.get("admin-edits").has("documents/letters/ui-note.md") && !repo.has("documents/letters/ui-note.md"));
  ok("it is open in the editor with a starter heading", (await op.locator(".cm-content").innerText()).includes("Ui note"));
  await op.locator(".cm-content").click();
  await op.keyboard.press("Control+End");
  await op.keyboard.type("Hello from the UI test");
  await op.keyboard.press("Control+s");
  await op.getByText(/Opgeslagen op de reviewtak admin-edits/).waitFor();
  ok("editing and saving it works", branches.get("admin-edits").get("documents/letters/ui-note.md").content.toString().includes("Hello from the UI test") && commits.every((c) => c.branch === "admin-edits"));
  await op.screenshot({ path: path.join(SHOTS, "documents-desktop.png") });
  await op.getByRole("button", { name: "Terug naar de map" }).click();
  await op.getByRole("list", { name: "Inhoud van de map" }).getByRole("listitem").first().waitFor();
  await op.screenshot({ path: path.join(SHOTS, "documents-folder-desktop.png") });
  await mp.goto(`${BASE}/admin/documents`);
  await mp.getByRole("heading", { name: "Documenten", exact: true }).waitFor();
  ok("the Documents page fits a phone", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mp.screenshot({ path: path.join(SHOTS, "documents-phone.png") });

  /* ------------------------------ file access page --------------------------- */
  console.log("\n[6c] owner → File access (who may open / change which file)");
  op.removeAllListeners("dialog");
  const accessDialogs = [];
  op.on("dialog", async (d) => {
    accessDialogs.push(d.message());
    await d.accept();
  });
  const ownerNav = await op.getByRole("navigation", { name: "Onderdelen van Bestanden" }).innerText();
  ok("the owner's Bestanden tabs have File access next to File Manager and Documents", /Bestandstoegang/.test(ownerNav) && /Documenten/.test(ownerNav) && /Project files/.test(ownerNav), ownerNav);
  await op.goto(`${BASE}/admin/file-access`);
  await op.getByRole("heading", { name: "Bestandstoegang" }).waitFor();
  await op.getByText("Vergrendeld: alleen ik").first().waitFor();
  ok("the three levels are explained in plain Dutch", (await op.getByText("Alleen ik (eigenaar)").count()) > 0 && (await op.getByText("Ik + beheerders", { exact: true }).count()) > 0 && (await op.getByText("Ik + beheerders + developers", { exact: true }).count()) > 0);
  ok("locked areas show a lock instead of a selector", (await op.getByText("Vergrendeld: alleen ik").count()) >= 40 && (await op.getByLabel("Wie mag openen: src/worker/", { exact: true }).count()) === 0);
  ok("an adjustable rule has a selector for opening and one for changing", (await op.getByLabel("Wie mag openen: src/client/pages/", { exact: true }).count()) === 1 && (await op.getByLabel("Wie mag aanpassen: src/client/pages/", { exact: true }).count()) === 1);
  const rowsAll = await op.locator("tbody tr").count();
  await op.getByPlaceholder("Zoek een bestand of map…").fill("login");
  const rowsFiltered = await op.locator("tbody tr").count();
  ok("the search box narrows the overview", rowsFiltered >= 1 && rowsFiltered < rowsAll, { rowsAll, rowsFiltered });
  await op.getByPlaceholder("Zoek een bestand of map…").fill("");
  await op.screenshot({ path: path.join(SHOTS, "file-access-desktop.png"), fullPage: true });

  await op.getByPlaceholder("map/bestand.txt", { exact: true }).fill("src/client/pages/Home.tsx");
  await op.getByRole("button", { name: "Controleer" }).click();
  await op.getByText("openen: niveau 3, aanpassen: niveau 3").waitFor();
  ok("the test box tells what each role may do with a path", (await op.getByText("✓ mag", { exact: true }).count()) === 6);
  await op.getByPlaceholder("map/bestand.txt", { exact: true }).fill("src/worker/index.ts");
  await op.getByRole("button", { name: "Controleer" }).click();
  await op.getByText("openen: niveau 1, aanpassen: niveau 1").waitFor();
  ok("…and says a locked path is for the owner alone", (await op.getByText("✓ mag", { exact: true }).count()) === 2 && (await op.getByText("✗ mag niet", { exact: true }).count()) === 4);

  await op.getByPlaceholder("map/ of map/bestand.txt", { exact: true }).fill("assets/");
  await op.getByRole("button", { name: "Toevoegen" }).click();
  await op.getByText("Eigen regel", { exact: true }).waitFor();
  await op.getByText("1 wijziging, nog niet opgeslagen.").waitFor();
  ok("a new own rule shows up with an 'Eigen regel' badge and the page counts the change", true);
  await op.getByRole("button", { name: "Opslaan" }).click();
  await op.getByText("Opgeslagen. Dit geldt meteen voor iedereen.").waitFor();
  ok("opening up something that was owner-only asks 'Zeker weten?' first", accessDialogs.some((d) => /alleen voor jou/.test(d) && /assets\//.test(d) && /Zeker weten/.test(d)), accessDialogs);
  let ac = await api(ownerJar, "GET", "/api/admin/cc/files/access");
  ok("the rule is stored on the server", ac.data.custom.length === 1 && ac.data.custom[0].pattern === "assets/" && ac.data.custom[0].read === 3 && ac.data.custom[0].write === 3, ac.data.custom);

  await op.getByLabel("Wie mag aanpassen: src/client/pages/", { exact: true }).selectOption("2");
  await op.getByText("Aangepast", { exact: true }).waitFor();
  ok("changing a selector marks the row 'Aangepast' and offers 'Terugzetten'", (await op.getByRole("button", { name: "Terugzetten", exact: true }).count()) === 1);
  await op.getByRole("button", { name: "Opslaan" }).click();
  await op.getByText("Opgeslagen. Dit geldt meteen voor iedereen.").waitFor();
  ac = await api(ownerJar, "GET", "/api/admin/cc/files/access");
  ok("both rules are stored (pages: open 3, change 2)", ac.data.custom.length === 2 && ac.data.custom.some((x) => x.pattern === "src/client/pages/" && x.read === 3 && x.write === 2), ac.data.custom);
  await op.getByPlaceholder("map/bestand.txt", { exact: true }).fill("src/client/pages/Home.tsx");
  await op.getByRole("button", { name: "Controleer" }).click();
  await op.getByText("openen: niveau 3, aanpassen: niveau 2").waitFor();
  ok("the test box follows the saved rules at once (developers can open the pages but not change them)", (await op.getByText("✗ mag niet", { exact: true }).count()) === 1);
  await op.screenshot({ path: path.join(SHOTS, "file-access-changed.png"), fullPage: true });

  await op.getByRole("button", { name: "Alles terugzetten naar standaard" }).click();
  await op.getByRole("button", { name: "Opslaan" }).click();
  await op.getByText("Opgeslagen. Dit geldt meteen voor iedereen.").waitFor();
  ac = await api(ownerJar, "GET", "/api/admin/cc/files/access");
  ok("'Alles terugzetten naar standaard' + save clears every own rule", ac.data.custom.length === 0, ac.data.custom);

  await mp.goto(`${BASE}/admin/file-access`);
  await mp.getByRole("heading", { name: "Bestandstoegang" }).waitFor();
  await mp.getByText("Vergrendeld: alleen ik").first().waitFor();
  ok("the File access page fits a phone (no sideways page scroll)", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await sleep(900); // let the page's fade-in finish before taking the picture
  await mp.screenshot({ path: path.join(SHOTS, "file-access-phone.png") });
  await mp.getByPlaceholder("Zoek een bestand of map…").fill("app");
  await sleep(300);
  await mp.getByRole("heading", { name: "De app: onderdelen" }).scrollIntoViewIfNeeded();
  await sleep(300);
  await mp.screenshot({ path: path.join(SHOTS, "file-access-phone-rows.png") });
  op.removeAllListeners("dialog");

  /* ------------------------------ roles in Users ---------------------------- */
  console.log("\n[7] owner → Users → Role & access");
  await op.goto(`${BASE}/admin/users`);
  await op.getByRole("heading", { name: "Gebruikers" }).waitFor();
  await op.getByLabel("Filter op rol").selectOption("staff");
  await op.getByRole("link", { name: "Dev UI" }).waitFor();
  ok("role filter 'Team' lists the owner and Dev UI with role badges", (await op.getByText("Developer", { exact: true }).count()) > 0 && (await op.getByText("Eigenaar", { exact: true }).count()) > 0);
  await op.screenshot({ path: path.join(SHOTS, "users-roles.png") });
  await op.getByRole("link", { name: "Dev UI" }).click();
  await op.getByText("Rol en toegang", { exact: true }).waitFor();
  ok("the account page has a Role & access panel set to Developer", (await op.locator("#role-select").inputValue()) === "developer");
  ok("…with their permissions ticked (view yes, edit no)", (await op.getByLabel(/Bestanden: bekijken/).isChecked()) && !(await op.getByLabel(/Bestanden: aanpassen/).isChecked()));
  await op.locator("#role-select").selectOption("admin");
  await op.getByRole("button", { name: "Rol opslaan" }).click();
  await op.getByText(/Opgeslagen\. dev\.ui@test\.local kan inloggen op \/admin/).waitFor();
  ok("changing the role to Admin saves and explains how they sign in", true);
  const appears = async (loc) => {
    try {
      await loc.first().waitFor({ timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  };
  ok("the Role row now says Admin (page reloaded)", await appears(op.locator("dl").getByText("Beheerder", { exact: true })));
  await op.screenshot({ path: path.join(SHOTS, "user-role-panel.png"), fullPage: true });
  // an account with a role finds the admin panel from the normal site (Profile page). A fresh database is in
  // "binnenkort" mode, so open the site first (the Worker caches that setting for ~15 s).
  w(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--command", "INSERT INTO system_settings (key, value) VALUES ('maintenance_mode', '0') ON CONFLICT(key) DO UPDATE SET value = excluded.value;"]);
  await sleep(16_000);
  const profileLinks = async (email, password) => {
    const c = await browser.newContext({ viewport: { width: 1000, height: 800 } });
    const pg = await c.newPage();
    const seen = []; // what the page's own requests answered: shown if the sign-in does not go through
    pg.on("response", async (res) => {
      const u = new URL(res.url());
      if (u.pathname === "/api/auth/login" || u.pathname === "/api/status") {
        seen.push(`${res.request().method()} ${u.pathname} -> ${res.status()}${u.pathname === "/api/auth/login" ? ` ${(await res.text().catch(() => "")).slice(0, 160)}` : ""}`);
      }
    });
    await pg.goto(`${BASE}/login`);
    // The sign-in form is a React form that can still be settling right after the page loads; if it re-rendered
    // after we typed, the fields are empty again and the browser refuses to submit. Retry a couple of times and
    // report what the form looked like if it never goes through.
    let sent = false;
    let fields = "";
    for (let attempt = 1; attempt <= 3 && !sent; attempt++) {
      await pg.getByLabel(/e-?mail/i).fill(email);
      await pg.getByLabel(/wachtwoord|password/i).fill(password);
      const request = pg.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/auth/login", { timeout: 10_000 }).then(() => true, () => false);
      await pg.locator("form button[type=submit]").click();
      sent = await request;
      if (!sent) fields = `attempt ${attempt}: email "${await pg.getByLabel(/e-?mail/i).inputValue().catch(() => "?")}", password ${(await pg.getByLabel(/wachtwoord|password/i).inputValue().catch(() => "")).length} chars`;
    }
    // Wait for the page itself, not for every external picture to finish loading (those can hang in a sandbox).
    try {
      await pg.waitForURL((u) => !u.pathname.startsWith("/login"), { waitUntil: "domcontentloaded" });
    } catch (e) {
      const alerts = await pg.locator("[role=alert]").allInnerTexts().catch(() => []);
      throw new Error(`signing in as ${email} did not leave /login (url ${pg.url()}); sent=${sent}; ${fields}; responses ${JSON.stringify(seen)}; alerts ${JSON.stringify(alerts)}; ${e.message.split("\n")[0]}`);
    }
    await pg.goto(`${BASE}/settings`, { waitUntil: "domcontentloaded" });
    await pg.getByText(/Jouw profiel|Your profile/).first().waitFor();
    const n = await pg.getByRole("link", { name: /Open (beheerpaneel|admin panel)/ }).count();
    await c.close();
    return n;
  };
  ok("an Admin finds the admin panel from their profile on the normal site", (await profileLinks("dev.ui@test.local", "correct-horse-battery-1")) === 1);

  op.removeAllListeners("dialog");
  op.on("dialog", (d) => void d.accept());
  await op.locator("#role-select").selectOption("user");
  ok("choosing User hides the permission list", (await op.getByText("Wat ze kunnen openen").count()) === 0);
  await op.getByRole("button", { name: "Rol opslaan" }).click();
  await op.getByText("Rol ingetrokken. Hun beheersessies zijn beëindigd.").waitFor();
  ok("taking the role away works", true);
  ok("…and the account is a plain user again", await appears(op.locator("dl").getByText("Gebruiker", { exact: true })));
  ok("a plain user sees no admin-panel link", (await profileLinks("dev.ui@test.local", "correct-horse-battery-1")) === 0);
  await op.goto(`${BASE}/admin/users?role=staff`);
  await op.getByText("owner@test.local").first().waitFor();
  ok("after removing the role, Dev UI is gone from the team filter", (await op.getByRole("link", { name: "Dev UI" }).count()) === 0);

  const listed = await api(ownerJar, "GET", "/api/admin/cc/users?q=dev.ui%40test.local");
  await mp.goto(`${BASE}/admin/users/${listed.data.rows[0].id}`);
  await mp.getByText("Rol en toegang", { exact: true }).waitFor();
  ok("the role panel fits a phone", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mp.screenshot({ path: path.join(SHOTS, "user-role-phone.png"), fullPage: true });

  ok("no page errors in the browser console", errors.length === 0, errors.slice(0, 5));
  await browser.close();
}

try {
  await main();
} catch (e) {
  fail++;
  console.error("\nTEST CRASHED:", e);
} finally {
  stop();
  fs.rmSync(STATE, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed — screenshots in ${SHOTS}`);
process.exit(fail ? 1 : 0);
