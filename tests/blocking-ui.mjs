/**
 * Browser test of blocking a person: the "Block" link under a message in the group chat (with its confirmation), the tag and "Unblock" in the member list,
 * and the list "Blocked people" in Profile & settings. In English, Dutch and French, on a phone and a laptop, with the accessibility scanner on these screens.
 * Boots its own throw-away local copy of the app (no catalogue needed; run `npm run build` first):
 *   node tests/blocking-ui.mjs          (AUDIT_OUT=folder keeps a screenshot of every step)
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

const PORT = Number(process.env.PORT ?? 8961);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-blockui-"));
const OUT = process.env.AUDIT_OUT ?? "";
const IS_WIN = process.platform === "win32";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${extra !== undefined ? " " + JSON.stringify(extra).slice(0, 400) : ""}`);
  }
};

function axeSource() {
  const tries = [process.env.AXE, path.join(process.cwd(), "node_modules/axe-core/axe.min.js"), path.join(os.tmpdir(), "vibin-axe/node_modules/axe-core/axe.min.js")].filter(Boolean);
  for (const p of tries) if (fs.existsSync(p)) return fs.readFileSync(p, "utf8");
  const dir = path.join(os.tmpdir(), "vibin-axe");
  fs.mkdirSync(dir, { recursive: true });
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
  api.cookies = () => [...jar].map(([name, value]) => ({ name, value, url: BASE }));
  return api;
}
const uniq = () => Math.random().toString(36).slice(2, 8);

/** what the three buttons are called in each language (visible text) */
const WORDS = {
  en: { block: "Block", unblock: "Unblock", tag: "blocked", title: "Blocked people", none: "Nobody blocked.", confirm: /^Block Ben\?$/ },
  nl: { block: "Blokkeren", unblock: "Deblokkeren", tag: "geblokkeerd", title: "Geblokkeerde mensen", none: "Je hebt niemand geblokkeerd.", confirm: /^Ben blokkeren\?$/ },
  fr: { block: "Bloquer", unblock: "Débloquer", tag: "bloqué", title: "Personnes bloquées", none: "Vous n'avez bloqué personne.", confirm: /^Bloquer Ben \?$/ },
};

async function main() {
  console.log("• migrating a throw-away local D1 and starting the app …");
  const run = (args) => execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });
  run(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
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

  const axe = axeSource();
  const browser = await chromium.launch();
  if (OUT) fs.mkdirSync(OUT, { recursive: true });

  for (const lang of ["en", "nl", "fr"]) {
    const W = WORDS[lang];
    console.log(`\n— ${lang}`);
    // a fresh group for every language: Ann reads, Ben writes
    const ann = client();
    const ben = client();
    const s1 = await ann("POST", "/auth/signup", { email: `ann-${uniq()}@example.com`, password: "supersecret123", displayName: "Ann", acceptedTerms: true });
    const s2 = await ben("POST", "/auth/signup", { email: `ben-${uniq()}@example.com`, password: "supersecret123", displayName: "Ben", acceptedTerms: true });
    if (s1.status !== 201 || s2.status !== 201) throw new Error("signup failed");
    const g = (await ann("POST", "/groups", { name: `Vrijdag ${lang}` })).json.group;
    await ben("POST", `/invites/${g.inviteCode}/join`, {});
    const said = `Ben zegt iets ${uniq()}`;
    await ben("POST", `/groups/${g.id}/messages`, { body: said });

    for (const [size, w, h, touch] of [["phone", 390, 844, true], ["laptop", 1366, 768, false]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch });
      await ctx.addCookies(ann.cookies());
      await ctx.addInitScript((l) => localStorage.setItem("vibin_lang", l), lang);
      const page = await ctx.newPage();
      const shot = async (name) => OUT && (await page.screenshot({ path: path.join(OUT, `${lang}_${size}_${name}.png`) }));
      const scan = async (name) => {
        await page.evaluate(axe);
        const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] } })).violations.map((x) => `${x.id}: ${x.nodes[0]?.target?.join(" ")}`));
        ok(`${lang}/${size}: no accessibility findings on ${name}`, v.length === 0, v);
      };

      // ---- the chat
      await page.goto(`${BASE}/groups/${g.id}?tab=chat`, { waitUntil: "networkidle" });
      await page.getByText(said).waitFor({ timeout: 15000 });
      const blockLink = page.getByRole("button", { name: new RegExp(`^${W.block}`) }).first();
      ok(`${lang}/${size}: a "${W.block}" link sits under the message`, await blockLink.isVisible());
      await shot("chat");
      await scan("the chat");
      // ---- the confirmation
      await blockLink.click();
      const title = page.getByRole("heading", { name: W.confirm });
      ok(`${lang}/${size}: asks before blocking ("${(await title.innerText().catch(() => "")).trim()}")`, await title.isVisible());
      await page.waitForTimeout(900); // the dialog slides in: scan it once it has settled (mid-animation its colours are see-through)
      await shot("confirm");
      await scan("the confirmation");
      await page.getByRole("dialog").getByRole("button", { name: W.block }).click();
      await page.getByText(said).waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
      ok(`${lang}/${size}: the message is gone from the chat`, (await page.getByText(said).count()) === 0);

      // ---- the member list (the "plan" tab)
      await page.goto(`${BASE}/groups/${g.id}`, { waitUntil: "networkidle" });
      await page.getByText(W.tag, { exact: false }).first().waitFor({ timeout: 15000 }).catch(() => {});
      ok(`${lang}/${size}: the member list says Ben is blocked`, (await page.getByText(W.tag, { exact: false }).count()) > 0);
      ok(`${lang}/${size}: and offers "${W.unblock}"`, await page.getByRole("button", { name: new RegExp(`^${W.unblock}`) }).first().isVisible());
      await shot("members");
      await scan("the member list");

      // ---- profile & settings
      await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: W.title }).or(page.getByText(W.title, { exact: true })).first().waitFor({ timeout: 15000 });
      ok(`${lang}/${size}: "${W.title}" lists Ben`, (await page.locator("li", { hasText: "Ben" }).count()) >= 1);
      await page.locator("li", { hasText: "Ben" }).first().scrollIntoViewIfNeeded();
      await shot("settings");
      await scan("profile and settings");
      await page.locator("li", { hasText: "Ben" }).getByRole("button", { name: new RegExp(`^${W.unblock}`) }).click();
      await page.getByText(W.none).waitFor({ timeout: 15000 });
      ok(`${lang}/${size}: after "${W.unblock}" the list says "${W.none}"`, true);

      // ---- back in the chat: the message is there again, and can be blocked again for the next size
      await page.goto(`${BASE}/groups/${g.id}?tab=chat`, { waitUntil: "networkidle" });
      await page.getByText(said).waitFor({ timeout: 15000 });
      ok(`${lang}/${size}: the message is back after unblocking`, true);
      await ctx.close();
    }
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed\n`);
  stop();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error("CRASHED", e);
  stop();
  process.exit(1);
});
