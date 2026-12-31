/**
 * Popups, scrolling and screen sizes — real-browser regression suite (Chromium via Playwright). Needs `npm run build` first.
 *
 *   node tests/responsive-ui.mjs
 *
 * Boots a throw-away local D1 with a few activities and its own `wrangler dev`, then checks, on phones (small, large, portrait,
 * landscape), tablets, laptops and big monitors, the things that were broken before:
 *
 *  - "Meer info": after scrolling the page, the sheet sits exactly on the screen, its close button is always reachable, the page
 *    behind cannot scroll, and after closing the page is back where it was (this broke when an animated page wrapper turned
 *    `position: fixed` into "fixed to the page");
 *  - every way to close a popup works (close button, tap outside, Escape) and keyboard focus stays inside it and returns;
 *  - the swipe screen shows the card AND the four buttons without scrolling;
 *  - the match celebration can always be continued, even on a phone held sideways;
 *  - standard dialogs (Modal, Confirm) stay on the screen and scroll when they are taller than it;
 *  - no sideways scrollbar on the main public and signed-in pages.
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

const PORT = Number(process.env.PORT ?? 8821);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-resp-"));
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-resp-shots-"));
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
const wr = (a) => execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });
const sql = (command) => wr(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--command", command]);

let server;
const stop = () => {
  try {
    if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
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
const cookies = (api) => [...api.jar].map(([name, value]) => ({ name, value, url: BASE }));
async function userWithGroup(name, dateMode = "specific") {
  const api = client();
  const s = await api("POST", "/auth/signup", { email: `${name.toLowerCase()}-${uniq()}@example.com`, password: "supersecret123", displayName: name });
  if (s.status !== 201) throw new Error("signup failed " + JSON.stringify(s.json));
  const g = (await api("POST", "/groups", { name: `Test ${uniq()}` })).json.group;
  await api("PUT", `/groups/${g.id}/settings`, {
    categories: [], allActivities: true, locationLabel: "Antwerpen", lat: null, lng: null, radiusKm: 50, budgetBand: "any",
    dateMode, dateSpecific: dateMode === "specific" ? Math.floor(Date.now() / 1000) + 3 * 86400 : null, timeBand: "evening", timeSpecific: null,
  });
  const started = await api("POST", `/groups/${g.id}/start`, {});
  if (started.status !== 200) throw new Error(`could not start the group: ${started.status} ${JSON.stringify(started.json)}`);
  return { api, groupId: g.id };
}

/* ---------------------------------- screens ---------------------------------- */
const SCREENS = [
  ["small phone 320x568", 320, 568, true],
  ["phone 360x640", 360, 640, true],
  ["phone 390x844", 390, 844, true],
  ["large phone 430x932", 430, 932, true],
  ["phone sideways 667x375", 667, 375, true],
  ["phone sideways 844x390", 844, 390, true],
  ["tablet 768x1024", 768, 1024, true],
  ["tablet sideways 1024x768", 1024, 768, true],
  ["laptop 1366x768", 1366, 768, false],
  ["desktop 1920x1080", 1920, 1080, false],
  ["big monitor 2560x1440", 2560, 1440, false],
];
const touchPhone = (w, touch) => touch && w < 800;
/** Wait for the swipe card; if it never shows, say what the page showed instead (and keep a picture). */
async function waitForCard(page, tag) {
  try {
    await page.waitForSelector(".swipe-stack article", { timeout: 15_000 });
  } catch (e) {
    const text = (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
    await page.screenshot({ path: path.join(SHOTS, `no-card-${tag}.png`) }).catch(() => {});
    console.error(`    the swipe card did not appear (${tag}); the page says: "${text}"`);
    throw e;
  }
}

async function main() {
  // The server turns a group's place name ("Antwerpen") into coordinates and only deals activities within the radius,
  // so the test activities get coordinates next to Antwerp (stored as degrees x 1,000,000).
  console.log("• migrating throw-away local D1 and adding a few activities …");
  wr(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
  const rows = Array.from({ length: 12 }, (_, i) => {
    const long = i % 3 === 0 ? " — a rather long name that needs more than one line on a small card" : "";
    return `('act_resp_${i}','prov_web','Test activity ${i}${long}','entertainment','Antwerpen',${51221100 + i * 900},${4399700 + i * 700},'free','A reasonably long description of test activity ${i}. '||'It repeats so that the detail sheet has enough text to scroll on a small screen. '||'It repeats so that the detail sheet has enough text to scroll on a small screen. '||'It repeats so that the detail sheet has enough text to scroll on a small screen.','active',1,'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',0)`;
  }).join(",");
  sql(
    "INSERT OR IGNORE INTO providers (id, name, kind) VALUES ('prov_web','Web','seed');" +
      "INSERT OR IGNORE INTO activity_categories (id, label, icon, sort, active) VALUES ('entertainment','Entertainment','🎬',1,1);" +
      `INSERT OR IGNORE INTO activities (id, provider_id, title, category_id, location_label, lat, lng, price_band, description, status, active, image_url, image_is_generic) VALUES ${rows};` +
      "INSERT INTO system_settings (key, value) VALUES ('maintenance_mode','0') ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
  );

  const have = JSON.parse(wr(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--json", "--command", "SELECT count(*) AS n FROM activities WHERE active = 1"]).replace(/^[^[]*/, ""))[0].results[0].n;
  if (have < 12) throw new Error(`only ${have} test activities were created`);
  console.log("• starting wrangler dev on", BASE);
  const vars = ["APP_ENV:development", `APP_URL:${BASE}`, "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="].flatMap((v) => ["--var", v]);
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
  const newPage = async (api, w, h, touch) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touchPhone(w, touch), hasTouch: touch });
    if (api) await ctx.addCookies(cookies(api));
    // the app is English until somebody picks a language; this test reads Dutch texts ("Meer info →"), so it picks Dutch like a person would
    await ctx.addInitScript(() => localStorage.setItem("vibin_lang", "nl"));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    return { ctx, page, errors };
  };

  /* ---- the swipe screen and the "Meer info" sheet, on every screen ---- */
  for (const [label, w, h, touch] of SCREENS) {
    console.log(`\n[${label}]`);
    const U = await userWithGroup("Resp");
    const { ctx, page, errors } = await newPage(U.api, w, h, touch);
    await page.goto(`${BASE}/groups/${U.groupId}/swipe`);
    await waitForCard(page, `${w}x${h}`);
    await page.waitForTimeout(700); // the page fades in
    const fit = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll(".swipe-page .swipe-buttons button")].map((b) => Math.round(b.getBoundingClientRect().bottom));
      const stack = document.querySelector(".swipe-stack").getBoundingClientRect();
      return { vh: innerHeight, vw: innerWidth, lowest: Math.max(...buttons), n: buttons.length, left: Math.round(stack.left), right: Math.round(stack.right), sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    ok("swipe screen: card and all four buttons are in view without scrolling", fit.n === 4 && fit.lowest <= fit.vh, fit);
    ok("swipe screen: no sideways scrollbar, card inside the screen", fit.sideways <= 1 && fit.left >= 0 && fit.right <= fit.vw, fit);

    // scroll as far as the page allows (if it scrolls at all), then tap "Meer info" like a person would
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolledTo = await page.evaluate(() => window.scrollY);
    await page.getByText(/Meer info →/).first().click();
    await page.waitForSelector('[role="dialog"]');
    await page.waitForTimeout(650); // the sheet slides in for 0.4s
    const g = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]');
      const x = d.querySelector("button[aria-label]").getBoundingClientRect();
      const panel = d.firstElementChild.getBoundingClientRect();
      const o = d.getBoundingClientRect();
      const ancestors = [];
      for (let e = d.parentElement; e; e = e.parentElement) {
        const t = getComputedStyle(e).transform;
        if (t && t !== "none") ancestors.push(e.tagName);
      }
      return {
        vh: innerHeight,
        vw: innerWidth,
        overlay: { t: Math.round(o.top), b: Math.round(o.bottom) },
        panel: { t: Math.round(panel.top), b: Math.round(panel.bottom) },
        x: { t: Math.round(x.top), b: Math.round(x.bottom), l: Math.round(x.left), r: Math.round(x.right) },
        ancestors,
        inBody: d.parentElement === document.body,
      };
    });
    ok("sheet: covers exactly the screen and hangs directly in <body>", g.overlay.t === 0 && g.overlay.b === g.vh && g.inBody && g.ancestors.length === 0, g);
    ok("sheet: the whole panel is inside the screen", g.panel.t >= 0 && g.panel.b <= g.vh, g);
    ok("sheet: the close button is inside the screen", g.x.t >= 0 && g.x.b <= g.vh && g.x.l >= 0 && g.x.r <= g.vw, g);
    const locked = await page.evaluate(() => Math.round(-parseFloat(document.body.style.top || "0")));
    ok("sheet: the page behind is locked at the scroll position it had", Math.abs(locked - scrolledTo) <= 1, { locked, scrolledTo });
    await page.mouse.move(Math.max(3, g.vw / 2), 4);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(120);
    ok("sheet: scrolling outside it does not move the page", (await page.evaluate(() => Math.round(-parseFloat(document.body.style.top || "0")))) === locked);
    // the long text scrolls INSIDE the sheet and the close button stays put
    const scrolledInside = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]');
      const sc = [...d.querySelectorAll("div")].find((e) => getComputedStyle(e).overflowY === "auto");
      if (!sc) return { found: false };
      const x = d.querySelector("button[aria-label]");
      const before = x.getBoundingClientRect().top;
      sc.scrollTop = sc.scrollHeight;
      return { found: true, moved: sc.scrollTop, buttonStayed: Math.abs(x.getBoundingClientRect().top - before) < 1 };
    });
    ok("sheet: scrolling its text never moves the close button", scrolledInside.found && scrolledInside.buttonStayed, scrolledInside);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    ok("sheet: keyboard focus stays inside it", await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')));
    await page.screenshot({ path: path.join(SHOTS, `sheet-${w}x${h}.png`) });
    // close with the button: the page is exactly where it was
    await page.locator('[role="dialog"] button[aria-label]').first().click();
    await page.waitForSelector('[role="dialog"]', { state: "detached" });
    ok("closing with the button puts the page back exactly where it was", Math.abs((await page.evaluate(() => window.scrollY)) - scrolledTo) <= 1, { now: await page.evaluate(() => window.scrollY), scrolledTo });
    ok("…and the page is no longer locked or hidden from keyboards", await page.evaluate(() => document.body.style.position === "" && !document.getElementById("root").hasAttribute("inert")));
    // other ways out
    await page.getByText(/Meer info →/).first().click();
    await page.waitForSelector('[role="dialog"]');
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    ok("Escape closes the sheet", await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 2000 }).then(() => true, () => false));
    await page.getByText(/Meer info →/).first().click();
    await page.waitForSelector('[role="dialog"]');
    await page.waitForTimeout(500);
    const topEdge = await page.evaluate(() => Math.round(document.querySelector('[role="dialog"]').firstElementChild.getBoundingClientRect().top));
    if (topEdge > 8) {
      await page.mouse.click(Math.max(4, w / 2), Math.min(4, topEdge / 2));
      ok("a tap outside the sheet closes it", await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 2000 }).then(() => true, () => false));
    } else {
      await page.keyboard.press("Escape"); // the sheet fills the screen: no room to tap beside it
      ok("a tap outside the sheet closes it (not applicable: the sheet fills the screen)", true);
    }
    ok("no script errors on this screen", errors.length === 0, errors.slice(0, 2));
    await ctx.close();
  }

  /* ---- swiping by dragging ---- */
  console.log("\n[swiping]");
  {
    const U = await userWithGroup("Drag");
    const { ctx, page } = await newPage(U.api, 390, 844, true);
    await page.goto(`${BASE}/groups/${U.groupId}/swipe`);
    await page.waitForSelector(".swipe-stack article");
    await page.waitForTimeout(700);
    const firstTitle = await page.locator(".swipe-stack article h2").first().innerText();
    const box = await page.locator(".swipe-stack").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 170, box.y + box.height / 2 + 10, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(800);
    const state = (await U.api("GET", `/groups/${U.groupId}/swipe`)).json;
    ok("dragging the card to the right records a like and moves on", state.swipedByYou >= 1 || state.queue[0]?.activity.title !== firstTitle, { firstTitle, swiped: state.swipedByYou });
    await ctx.close();
  }

  /* ---- the match celebration, also on a phone held sideways ---- */
  console.log("\n[match celebration]");
  for (const [label, w, h, touch] of [["phone sideways 667x375", 667, 375, true], ["phone 390x844", 390, 844, true], ["laptop 1366x768", 1366, 768, false]]) {
    const A = await userWithGroup("Match"); // one member: a single like is unanimous
    const { ctx, page } = await newPage(A.api, w, h, touch);
    await page.goto(`${BASE}/groups/${A.groupId}/swipe`);
    await page.waitForSelector(".swipe-stack article");
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /^Ja|yes|like/i }).last().click().catch(async () => {
      await page.locator(".swipe-page .swipe-buttons button").last().click();
    });
    const shown = await page.waitForSelector('[role="dialog"]', { timeout: 6000 }).then(() => true, () => false);
    ok(`celebration appears (${label})`, shown);
    if (shown) {
      await page.waitForTimeout(2200); // its staged animation
      const btn = await page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        const b = [...d.querySelectorAll("button")].pop();
        const r = b.getBoundingClientRect();
        const sc = d.scrollHeight > d.clientHeight;
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, scrollable: sc };
      });
      // reachable = visible now, or the overlay scrolls so it can be brought into view
      ok(`the "continue" button can always be reached (${label})`, (btn.top >= 0 && btn.bottom <= btn.vh) || btn.scrollable, btn);
      await page.locator('[role="dialog"] button').last().scrollIntoViewIfNeeded();
      const inView = await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].pop().getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
      ok(`…and after scrolling to it, it is fully on the screen (${label})`, inView);
      await page.screenshot({ path: path.join(SHOTS, `celebration-${w}x${h}.png`) });
      await page.locator('[role="dialog"] button').last().click();
      ok(`continuing leaves the celebration (${label})`, await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 4000 }).then(() => true, () => false));
    }
    await ctx.close();
  }

  /* ---- standard dialogs: Modal (delete account) ---- */
  console.log("\n[dialogs]");
  for (const [label, w, h, touch] of [["phone sideways 667x375", 667, 375, true], ["small phone 320x568", 320, 568, true], ["laptop 1366x768", 1366, 768, false]]) {
    const U = await userWithGroup("Dialog");
    const { ctx, page } = await newPage(U.api, w, h, touch);
    await page.goto(`${BASE}/settings`);
    await page.waitForSelector("text=/Jouw profiel|Your profile/");
    await page.waitForTimeout(600);
    const del = page.getByRole("button", { name: /^(Verwijderen|Delete)$/ }).last();
    if (await del.count()) {
      await del.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      await del.click();
      await page.waitForSelector('[role="dialog"]');
      await page.waitForTimeout(550);
      const m = await page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        const p = d.firstElementChild.getBoundingClientRect();
        const x = d.querySelector("button[aria-label]").getBoundingClientRect();
        return { vh: innerHeight, panel: { t: Math.round(p.top), b: Math.round(p.bottom) }, xTop: Math.round(x.top), xBottom: Math.round(x.bottom) };
      });
      ok(`dialog stays on the screen with its close button visible (${label})`, m.panel.t >= 0 && m.panel.b <= m.vh && m.xTop >= 0 && m.xBottom <= m.vh, m);
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="dialog"]', { state: "detached" });
      ok(`Escape closes the dialog and the page stays where it was (${label})`, Math.abs((await page.evaluate(() => window.scrollY)) - before) <= 1);
    } else {
      ok(`delete-account dialog (${label}) — button not found`, false);
    }
    await ctx.close();
  }

  /* ---- sideways scrolling on the main pages ---- */
  console.log("\n[no sideways scrollbar]");
  {
    const U = await userWithGroup("Wide");
    for (const [label, w, h, touch] of [["small phone", 320, 568, true], ["phone", 390, 844, true], ["phone sideways", 844, 390, true], ["tablet", 768, 1024, true], ["laptop", 1366, 768, false], ["big monitor", 2560, 1440, false]]) {
      const { ctx, page } = await newPage(U.api, w, h, touch);
      const bad = [];
      for (const p of ["/", "/login", "/signup", "/privacy", "/terms", "/contact", "/app", "/groups/new", `/groups/${U.groupId}`, `/groups/${U.groupId}/configure`, `/groups/${U.groupId}/swipe`, "/settings", "/help"]) {
        await page.goto(`${BASE}${p}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(450);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over > 1) bad.push(`${p} (+${over})`);
      }
      ok(`${label} ${w}x${h}: none of 13 pages scrolls sideways`, bad.length === 0, bad);
      await ctx.close();
    }
  }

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
