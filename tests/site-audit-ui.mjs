/**
 * The whole user site in a real browser: every public screen and every signed-in screen, in three languages (English, Dutch, French) and on three
 * screen sizes (phone, tablet, laptop). For each one it looks for what a visitor, a screen reader or a search engine would trip over:
 *
 *   - accessibility rules (axe-core, WCAG 2.2 level AA + best practice): contrast, names of buttons and fields, landmarks, target size, language ...
 *   - script errors, failed requests, images that do not load, requests to other websites
 *   - a title, exactly one main heading, the right page language, no sideways scrolling
 *   - texts that look like a missing translation (a key such as "title.login", "undefined", "NaN")
 *
 *   node tests/site-audit-ui.mjs                 (needs `npm run build` first; boots its own local copy with the real activity catalogue)
 *   AUDIT_QUICK=1 node tests/site-audit-ui.mjs   (English only, phone and laptop: about a third of the time)
 *   AUDIT_LANGS=fr node tests/site-audit-ui.mjs  (only some languages; AUDIT_SHOTS=1 also keeps a screenshot of every screen)
 *   AUDIT_ONLY=accessibility,privacy node tests/site-audit-ui.mjs   (only the screens with these names)
 *
 * axe-core is not a dependency of the project: it is installed in a temporary folder when it is missing (needs the npm registry), or point AXE to a copy.
 * The result is printed as a table and written to $AUDIT_OUT (default: the temp folder) as audit.json, with a screenshot of every screen that has findings.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const PORT = Number(process.env.PORT ?? 8951);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-audit-"));
const OUT = process.env.AUDIT_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-audit-out-"));
const IS_WIN = process.platform === "win32";
const QUICK = process.env.AUDIT_QUICK === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wr = (a) => execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN, maxBuffer: 1 << 28 });

/** axe-core: use AXE=/path/to/axe.min.js, the project's copy, or install it once into a temp folder. */
function axeSource() {
  const tries = [process.env.AXE, path.join(process.cwd(), "node_modules/axe-core/axe.min.js"), path.join(os.tmpdir(), "vibin-axe/node_modules/axe-core/axe.min.js")].filter(Boolean);
  for (const p of tries) if (fs.existsSync(p)) return fs.readFileSync(p, "utf8");
  const dir = path.join(os.tmpdir(), "vibin-axe");
  fs.mkdirSync(dir, { recursive: true });
  console.log("• installing axe-core into", dir);
  execFileSync(IS_WIN ? "npm.cmd" : "npm", ["install", "axe-core", "--no-audit", "--no-fund", "--prefix", dir], { stdio: "ignore", shell: IS_WIN });
  return fs.readFileSync(path.join(dir, "node_modules/axe-core/axe.min.js"), "utf8");
}

let server;
const stop = () => {
  try {
    if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGKILL");
  } catch {
    /* gone */
  }
};

/* --------------------------------- API client -------------------------------- */
const uniq = () => Math.random().toString(36).slice(2, 10);
function client() {
  const jar = new Map();
  const api = async (method, p, body) => {
    const headers = { "content-type": "application/json", connection: "close" };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") headers["x-vibin-csrf"] = jar.get("vibin_csrf") ?? "";
    const res = await fetch(`${BASE}/api${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };
  api.jar = jar;
  return api;
}
const cookiesOf = (api) => [...api.jar].map(([name, value]) => ({ name, value, url: BASE }));

const SETTINGS = (over = {}) => ({
  categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50, budgetBand: "any",
  dateMode: "unknown", dateSpecific: null, timeBand: "unknown", timeSpecific: null, ...over,
});

/* ------------------------------------ the catalogue ------------------------------------ */
/** The real activity catalogue, loaded in chunks (one huge file crashes the local D1), into this run's own throw-away database. */
function seedCatalogue() {
  const sql = fs.readFileSync(path.join(process.cwd(), "seed/seed.sql"), "utf8");
  const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean).map((s) => s + ";");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-audit-seed-"));
  for (let i = 0, n = 0; i < statements.length; i += 200, n++) {
    const file = path.join(dir, `chunk${n}.sql`);
    fs.writeFileSync(file, statements.slice(i, i + 200).join("\n"));
    wr(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--file", file]);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ------------------------------------- what to look at ------------------------------------- */
const LANGS = (process.env.AUDIT_LANGS ?? (QUICK ? "en" : "en,nl,fr")).split(",").map((l) => l.trim()).filter(Boolean);
const SHOTS = process.env.AUDIT_SHOTS === "1"; // a screenshot of every screen, not only of those with findings
const SIZES = QUICK
  ? [["phone", 390, 844, true], ["laptop", 1366, 768, false]]
  : [["phone", 390, 844, true], ["tablet", 768, 1024, true], ["laptop", 1366, 768, false]];

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** A text that reads like a missing translation or a bug. */
const LEAK = /\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b|(^|[\s(])[a-z]{2,12}\.[a-zA-Z]{2,20}(\.[a-zA-Z]{2,20})?(?=[\s).,!?]|$)/;
const LEAK_IGNORE = /\b(vibin\.be|hello|contact|privacy|security)@|\.(be|com|org|eu)\b|openstreetmap|e\.g\.|i\.e\.|No\.|vs\.|approx\.|etc\.|\.\.\./i;

/** Quiet noise that is expected: the browser asks who is signed in (401) on every public page. */
const EXPECTED_FAIL = (u, status) => status === 401 && /\/api\/(auth\/me|me)\b/.test(u);

async function main() {
  console.log("• migrating throw-away local D1 and loading the activity catalogue …");
  wr(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
  seedCatalogue();
  // the catalogue only shows places with a photo of their own; the seed has them. Make sure the site is open (no coming-soon screen, no maintenance).
  wr(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--command", "INSERT INTO system_settings (key, value) VALUES ('maintenance_mode','0') ON CONFLICT(key) DO UPDATE SET value = excluded.value;"]);
  console.log("• starting wrangler dev on", BASE);
  const vars = ["APP_ENV:development", `APP_URL:${BASE}`, "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="].flatMap((v) => ["--var", v]);
  server = spawn(IS_WIN ? "npx.cmd" : "npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", STATE, ...vars], { stdio: "ignore", shell: IS_WIN, detached: !IS_WIN });
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - t0 > 180_000) throw new Error("wrangler dev did not start");
    await sleep(700);
  }

  /* ---- the people and groups every signed-in screen needs ---- */
  const me = client();
  const s = await me("POST", "/auth/signup", { email: `audit-${uniq()}@example.com`, password: "supersecret123", displayName: "Audit Anna" });
  if (s.status !== 201) throw new Error("signup failed " + JSON.stringify(s.json));
  const fresh = (await me("POST", "/groups", { name: "Friday crew" })).json.group; // set up, not started: the configure screen
  const swiping = (await me("POST", "/groups", { name: "Swipe night" })).json.group;
  await me("PUT", `/groups/${swiping.id}/settings`, SETTINGS());
  await me("POST", `/groups/${swiping.id}/start`, {});
  const planned = (await me("POST", "/groups", { name: "Weekend plan" })).json.group;
  await me("PUT", `/groups/${planned.id}/settings`, SETTINGS());
  await me("POST", `/groups/${planned.id}/start`, {});
  const deck = (await me("GET", `/groups/${planned.id}/swipe`)).json;
  const liked = await me("POST", `/groups/${planned.id}/swipe`, { activityId: deck.queue[0].activity.id, value: "like" });
  const dateGroup = (await me("POST", "/groups", { name: "Date night" })).json.group; // matched, waiting for a date vote: the date screen
  await me("PUT", `/groups/${dateGroup.id}/settings`, SETTINGS());
  await me("POST", `/groups/${dateGroup.id}/start`, {});
  const deck2 = (await me("GET", `/groups/${dateGroup.id}/swipe`)).json;
  await me("POST", `/groups/${dateGroup.id}/swipe`, { activityId: deck2.queue[0].activity.id, value: "like" });
  const dm = (await me("GET", `/groups/${planned.id}/date-match`)).json;
  if (dm?.options?.length) await me("POST", `/groups/${planned.id}/date-match/vote`, { optionId: dm.options[1 % dm.options.length].id, value: "yes" });
  const detail = (await me("GET", `/groups/${swiping.id}`)).json;
  const invite = detail?.group?.inviteCode ?? detail?.inviteCode ?? null;
  console.log(`• ready: ${deck.queue?.length ?? 0} cards, invite code ${invite ?? "(none found)"}, first like matched: ${!!liked.json?.newMatch}`);

  const PUBLIC = [["landing", "/"], ["login", "/login"], ["signup", "/signup"], ["forgot password", "/forgot-password"], ["privacy", "/privacy"], ["terms", "/terms"], ["accessibility", "/accessibility"], ["contact", "/contact"], ["not found", "/this-page-does-not-exist"]];
  if (invite) PUBLIC.push(["invite link", `/join/${invite}`]);
  const SIGNED_IN = [
    ["dashboard", "/app"], ["new group", "/groups/new"], ["group home", `/groups/${swiping.id}`], ["group settings", `/groups/${fresh.id}/configure`],
    ["swipe", `/groups/${swiping.id}/swipe`], ["date vote", `/groups/${dateGroup.id}/date`], ["plan", `/groups/${planned.id}/plan`], ["profile and settings", "/settings"], ["points", "/points"], ["help", "/help"],
  ];

  // AUDIT_ONLY=accessibility,privacy: only the screens with these names (handy after a change to one page)
  const only = (process.env.AUDIT_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (only.length) {
    for (const list of [PUBLIC, SIGNED_IN]) for (let i = list.length - 1; i >= 0; i--) if (!only.includes(list[i][0])) list.splice(i, 1);
  }

  const axe = axeSource();
  const browser = await chromium.launch();
  const findings = [];
  const titles = new Map();
  const photoNotes = new Set();

  for (const lang of LANGS) {
    for (const [sizeName, w, h, touch] of SIZES) {
      for (const [group, list, signedIn] of [["public", PUBLIC, false], ["signed in", SIGNED_IN, true]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch && w < 800, hasTouch: touch, locale: lang === "en" ? "en-GB" : lang === "nl" ? "nl-BE" : "fr-BE" });
        if (signedIn) await ctx.addCookies(cookiesOf(me));
        await ctx.addInitScript((l) => localStorage.setItem("vibin_lang", l), lang);
        for (const [name, url] of list) {
          const page = await ctx.newPage();
          const consoleMsgs = [];
          const failed = [];
          const hosts = new Set();
          page.on("pageerror", (e) => consoleMsgs.push("pageerror: " + String(e.message).slice(0, 200)));
          const notes = [];
          const isPhoto = (r) => r.resourceType() === "image" && new URL(r.url()).hostname !== "127.0.0.1";
          page.on("requestfailed", (r) => (isPhoto(r) ? notes : failed).push(`${r.method()} ${r.url().slice(0, 120)} ${r.failure()?.errorText ?? ""}`));
          page.on("response", (r) => { if (r.status() >= 400 && !EXPECTED_FAIL(r.url(), r.status())) (isPhoto(r.request()) ? notes : failed).push(`${r.status()} ${r.request().method()} ${r.url().slice(0, 120)}`); });
          page.on("request", (r) => { try { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1" && u.protocol.startsWith("http") && !isPhoto(r)) hosts.add(u.hostname); } catch { /* data: */ } });
          // the console repeats what the failed request above already said
          page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/Failed to load resource|violates the following Content Security Policy directive: "img-src|net::ERR_BLOCKED_BY_ORB/.test(m.text())) consoleMsgs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
          const where = `${lang}/${sizeName}/${name}`;
          try {
            await page.goto(BASE + url, { waitUntil: "networkidle", timeout: 45_000 });
            // scroll through the page once: parts that animate in or load when they come into view are then in their final state
            await page.evaluate(async () => {
              for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
                window.scrollTo(0, y);
                await new Promise((r) => setTimeout(r, 90));
              }
              window.scrollTo(0, 0);
            });
            await page.waitForTimeout(1600);
            const info = await page.evaluate(() => ({
              title: document.title,
              lang: document.documentElement.lang,
              h1: [...document.querySelectorAll("h1")].map((e) => e.innerText.trim()),
              main: !!document.querySelector("main, [role=main]"),
              overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
              brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => (i.currentSrc || i.src).slice(0, 100)),
              path: location.pathname,
              text: document.body.innerText,
            }));
            const issues = [];
            if (new URL(page.url()).pathname !== url && !["invite link", "dashboard"].includes(name)) issues.push(`went to ${new URL(page.url()).pathname}`);
            if (!info.title) issues.push("no title");
            if (info.h1.length !== 1) issues.push(`${info.h1.length} main headings`);
            if (!info.main) issues.push("no main landmark");
            if (info.overflow) issues.push("scrolls sideways");
            if (info.lang !== lang && !["privacy", "terms", "accessibility"].includes(name)) issues.push(`page language is "${info.lang}", expected "${lang}"`);
            // a picture that did not arrive from another website (the venue's or Wikimedia's) is worth knowing about, but is not a fault of this site
            const ownBroken = info.brokenImages.filter((u) => u.startsWith(BASE) || u.startsWith("/"));
            if (ownBroken.length) issues.push(`broken images: ${ownBroken.slice(0, 2).join(", ")}`);
            if (notes.length || info.brokenImages.length > ownBroken.length) photoNotes.add(`${name}: ${[...notes, ...info.brokenImages.filter((u) => !ownBroken.includes(u))].slice(0, 2).join(" | ")}`);
            const leak = info.text.split("\n").map((l) => l.trim()).filter((l) => l && LEAK.test(l) && !LEAK_IGNORE.test(l)).slice(0, 3);
            if (leak.length) issues.push(`looks like a missing text: ${leak.map((l) => `"${l.slice(0, 50)}"`).join(", ")}`);
            if (hosts.size) issues.push(`requests to other websites: ${[...hosts].join(", ")}`);
            if (failed.length) issues.push(`failed requests: ${failed.slice(0, 3).join(" | ")}`);
            if (consoleMsgs.length) issues.push(`console: ${consoleMsgs.slice(0, 3).join(" | ")}`);
            const key = `${lang}|${info.title}`;
            if (info.title && titles.has(key) && titles.get(key) !== name && !["not found"].includes(name)) issues.push(`same title as "${titles.get(key)}": ${info.title}`);
            else titles.set(key, name);

            await page.evaluate(axe); // evaluated through the browser's debugger, so the site's strict script policy does not stop it
            const res = await page.evaluate(async (tags) => {
              const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
              return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: (v.nodes[0]?.target ?? []).join(" ").slice(0, 100), summary: (v.nodes[0]?.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 160) }));
            }, AXE_TAGS);
            const bad = issues.length || res.length;
            findings.push({ where, url, issues, axe: res });
            if (bad || SHOTS) await page.screenshot({ path: path.join(OUT, `${where.replace(/[^\w]+/g, "_")}.png`), fullPage: false }).catch(() => {});
            process.stdout.write(bad ? "x" : ".");
          } catch (e) {
            findings.push({ where, url, issues: [`could not check: ${String(e.message).slice(0, 160)}`], axe: [] });
            process.stdout.write("!");
          }
          await page.close();
        }
        await ctx.close();
      }
    }
  }
  await browser.close();
  console.log("");

  /* ---- the report ---- */
  fs.writeFileSync(path.join(OUT, "audit.json"), JSON.stringify(findings, null, 1));
  const screens = findings.length;
  const withFindings = findings.filter((f) => f.issues.length || f.axe.length);
  console.log(`\n${screens} screens checked, ${withFindings.length} with findings. Details: ${path.join(OUT, "audit.json")}\n`);
  // group the same finding over languages / sizes, so the list is about problems, not about screens
  const groups = new Map();
  for (const f of findings) {
    const screen = f.where.split("/").slice(2).join("/");
    for (const i of f.issues) {
      const k = `${screen} — ${i.replace(/^(went to|page language is).*/, "$1 ...")}`;
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(f.where.split("/").slice(0, 2).join("/"));
    }
    for (const a of f.axe) {
      const k = `${screen} — [${a.impact}] ${a.id}: ${a.help} (${a.sample}) ${a.summary}`;
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(f.where.split("/").slice(0, 2).join("/"));
    }
  }
  const lines = [...groups].map(([k, v]) => `  ${k}\n      in: ${[...v].join(", ")}`);
  console.log(lines.length ? lines.join("\n") : "  nothing found");
  if (photoNotes.size) console.log(`\n  Photos from other websites that did not load (rate limits, or a broken link in the test catalogue; not counted as findings):\n${[...photoNotes].slice(0, 12).map((n) => "    " + n.slice(0, 200)).join("\n")}`);
  console.log("");
  stop();
  process.exit(withFindings.length ? 1 : 0);
}

main().catch((e) => {
  console.error("CRASHED", e);
  stop();
  process.exit(1);
});
