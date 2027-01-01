/**
 * The new sign-in screens in a real browser: the robot check travels along with every form, signing in with a mailed code, a passkey
 * (Chromium's virtual authenticator), accounts without a password, and the waiting page. Mail and Turnstile are local stand-ins; the
 * Turnstile script itself is replaced in the browser, so the run needs no internet.
 *
 *   node tests/login-ui.mjs            (SHOTS=dir to keep the screenshots)
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHarness, PW } from "./helpers/harness.mjs";

const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const PORT = Number(process.env.PORT ?? 8953);
const MOCK = PORT + 1;
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-login-shots-"));
const mails = [];
const tokens = []; // what the server asked Turnstile to check

const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (d) => chunks.push(d));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url === "/mail") {
      mails.push(JSON.parse(body));
      return res.end(JSON.stringify({ id: "m" }));
    }
    const token = new URLSearchParams(body).get("response") ?? "";
    tokens.push(token);
    const m = /^ok:([\w-]+):/.exec(token);
    res.end(JSON.stringify(m ? { success: true, action: m[1] } : { success: false, "error-codes": ["invalid-input-response"] }));
  });
});
await new Promise((r) => mock.listen(MOCK, "127.0.0.1", r));

/** What replaces Cloudflare's script: same calls, and a fresh single-use answer per widget. */
const FAKE_TURNSTILE = `(() => {
  let n = 0;
  const widgets = new Map();
  const fresh = (w) => { w.token = "ok:" + w.action + ":" + Math.random().toString(36).slice(2); if (w.input) w.input.value = w.token; };
  window.turnstile = {
    render(el, o) {
      const id = "w" + ++n;
      const w = { action: o.action, input: document.createElement("input") };
      w.input.type = "hidden";
      w.input.name = "cf-turnstile-response";
      el.appendChild(w.input);
      widgets.set(id, w);
      fresh(w);
      return id;
    },
    getResponse: (id) => widgets.get(id)?.token,
    reset: (id) => { const w = widgets.get(id); if (w) fresh(w); },
    remove: (id) => { widgets.get(id)?.input.remove(); widgets.delete(id); },
  };
})();`;

const h = createHarness({
  port: PORT,
  extraVars: [
    "TURNSTILE_SITE_KEY:1x00000000000000000000AA",
    "TURNSTILE_SECRET_KEY:test-turnstile-secret",
    `TURNSTILE_VERIFY_URL:http://127.0.0.1:${MOCK}/turnstile`,
    "GOOGLE_CLIENT_ID:test-client.apps.googleusercontent.com",
    "GOOGLE_CLIENT_SECRET:test-google-secret",
    "EMAIL_API_KEY:test-mail-key",
    `EMAIL_API_URL:http://127.0.0.1:${MOCK}/mail`,
  ],
});
const { ok } = h;
const SITE = `http://localhost:${PORT}`;
const codeFor = (to) => mails.filter((m) => m.to === to).at(-1)?.subject.match(/^(\d{6})/)?.[1];
const uniq = () => Math.random().toString(36).slice(2, 8);

let browser;
try {
  await h.start();
  browser = await chromium.launch();

  const errors = [];
  const open = async (lang = "nl", viewport = { width: 390, height: 780 }) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    await ctx.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "application/javascript", body: FAKE_TURNSTILE }));
    await ctx.addInitScript((l) => localStorage.setItem("vibin_lang", l), lang);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    return { ctx, page };
  };
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  const home = (page) => page.waitForURL((u) => u.pathname === "/app", { timeout: 15_000 });

  console.log("\nthe login page");
  const a = await open();
  await a.page.goto(`${SITE}/login`);
  await a.page.getByRole("link", { name: "Doorgaan met Google" }).waitFor();
  ok("offers Google", (await a.page.getByRole("link", { name: "Doorgaan met Google" }).getAttribute("href")) === "/api/auth/google?from=%2Fapp&lang=nl");
  ok("offers Face ID / fingerprint", await a.page.getByRole("button", { name: "Inloggen met Face ID of vingerafdruk" }).isVisible());
  ok("offers a code by mail", await a.page.getByRole("button", { name: "Liever een code per e-mail" }).isVisible());
  ok("fits on a phone", (await a.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await shot(a.page, "login");

  const fr = await open("fr", { width: 360, height: 740 });
  await fr.page.goto(`${SITE}/login`);
  await fr.page.getByRole("link", { name: "Continuer avec Google" }).waitFor();
  await fr.page.getByRole("button", { name: "Plutôt un code par e-mail" }).click();
  await fr.page.getByRole("button", { name: "Envoyez-moi un code" }).waitFor();
  ok("speaks French and still fits a small phone", (await fr.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await shot(fr.page, "login-fr");
  await fr.ctx.close();

  console.log("\nsigning up with a password");
  const email = `ui-${uniq()}@test.local`;
  await a.page.goto(`${SITE}/signup`);
  await a.page.getByLabel("Je naam").fill("Ursula");
  await a.page.getByLabel("E-mail").fill(email);
  await a.page.getByLabel("Wachtwoord").fill(PW);
  await a.page.getByRole("checkbox").check();
  await a.page.getByRole("button", { name: "Account aanmaken" }).click();
  await home(a.page);
  ok("works, and the robot check went along", tokens.at(-1)?.startsWith("ok:signup:"), tokens.at(-1));

  console.log("\nFace ID (virtual authenticator)");
  const cdp = await a.ctx.newCDPSession(a.page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await a.page.goto(`${SITE}/settings`);
  await a.page.getByRole("button", { name: "Aanzetten op dit toestel" }).click();
  await a.page.getByLabel("Huidig wachtwoord").fill(PW);
  await a.page.getByRole("button", { name: "Aanzetten op dit toestel" }).click();
  await a.page.getByText("Klaar. Volgende keer is het één tik.").waitFor({ timeout: 15_000 });
  ok("turns on for this device and shows it", await a.page.getByText(/^Toegevoegd op /).isVisible());
  await a.page.getByText("Face ID of vingerafdruk", { exact: true }).scrollIntoViewIfNeeded();
  await shot(a.page, "profile-passkey");
  await a.ctx.clearCookies();
  await a.page.goto(`${SITE}/login`);
  await a.page.getByRole("button", { name: "Inloggen met Face ID of vingerafdruk" }).click();
  await home(a.page);
  ok("then one tap signs in", (await a.page.evaluate(async () => (await (await fetch("/api/auth/session")).json()).user?.email)) === email);

  console.log("\na code by mail, new account");
  const b = await open();
  const fresh = `nieuw-${uniq()}@test.local`;
  await b.page.goto(`${SITE}/login`);
  await b.page.getByRole("button", { name: "Liever een code per e-mail" }).click();
  await b.page.getByLabel("E-mail").fill(fresh);
  await b.page.getByRole("button", { name: "Stuur me een code" }).click();
  await b.page.getByLabel("Code van 6 cijfers").waitFor();
  ok("asks for the code, with the robot check sent", tokens.at(-1)?.startsWith("ok:code:"), tokens.at(-1));
  ok("the code step stays put on a phone", await b.page.evaluate(() => [...document.querySelectorAll("*")].every((el) => el.scrollLeft === 0) && document.documentElement.scrollWidth <= innerWidth));
  await shot(b.page, "code");
  await b.page.getByLabel("Code van 6 cijfers").fill(codeFor(fresh));
  await b.page.getByLabel("Je naam").waitFor();
  ok("six digits are enough; a new account only needs a name", true);
  await b.page.getByLabel("Je naam").fill("Nina");
  await b.page.getByRole("checkbox").check();
  await b.page.getByRole("button", { name: "Account aanmaken" }).click();
  await home(b.page);
  ok("and is signed in", (await b.page.evaluate(async () => (await (await fetch("/api/auth/session")).json()).user)).email === fresh);

  console.log("\nan account without a password");
  await b.page.goto(`${SITE}/settings`);
  await b.page.getByText("Nog niet ingesteld").waitFor();
  ok("the profile says no password is set", true);
  await b.page.getByRole("button", { name: "Verwijderen", exact: true }).click();
  const dialog = b.page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Stuur me een code" }).click();
  await dialog.getByText("We mailden je een code").waitFor();
  await dialog.getByLabel("Code uit je e-mail").fill(codeFor(fresh));
  await shot(b.page, "delete-with-code");
  await dialog.getByRole("button", { name: /voorgoed/i }).click();
  await b.page.waitForURL((u) => u.pathname === "/", { timeout: 15_000 });
  ok("can be deleted with the mailed code", h.rows(`SELECT COUNT(*) AS n FROM users WHERE email_normalized='${fresh}'`)[0].n === 0);

  console.log("\nforgot password and contact");
  const c = await open("en");
  await c.page.goto(`${SITE}/forgot-password`);
  await c.page.getByLabel("Email").fill(email);
  await c.page.getByRole("button", { name: "Send reset link" }).click();
  await c.page.getByText("If an account exists").waitFor();
  ok("the reset form sends its check", tokens.at(-1)?.startsWith("ok:reset:"), tokens.at(-1));
  await c.page.goto(`${SITE}/contact`);
  await c.page.getByLabel("Your name").or(c.page.getByLabel("Name")).first().fill("Vraag");
  await c.page.getByLabel(/e-?mail/i).first().fill("vraag@test.local");
  await c.page.locator("textarea").fill("Is dit een echte vraag?");
  await c.page.getByRole("button", { name: /send/i }).click();
  await c.page.waitForTimeout(1500);
  ok("the contact form sends its check", tokens.at(-1)?.startsWith("ok:contact:"), tokens.at(-1));

  console.log("\nthe waiting page");
  h.sql("INSERT INTO system_settings (key, value) VALUES ('maintenance_mode','1') ON CONFLICT(key) DO UPDATE SET value='1'");
  await h.sleep(16_000);
  const d = await open();
  await d.page.goto(`${SITE}/?lang=nl`);
  await d.page.locator("input[name=cf-turnstile-response]").first().waitFor({ state: "attached" });
  await d.page.locator("form[data-signup=user] input[name=email]").fill(`wacht-${uniq()}@test.local`);
  await d.page.locator("form[data-signup=user] button[type=submit]").click();
  await d.page.locator("[data-signup-box] .ok").waitFor({ timeout: 15_000 });
  ok("signs people up with the check", tokens.at(-1)?.startsWith("ok:waitlist:"), tokens.at(-1));
  await d.page.locator("#bedrijven summary").click();
  await d.page.locator("form[data-signup=business] input[name=cf-turnstile-response]").waitFor({ state: "attached" });
  ok("the company form gets its check when it is opened", true);
  await shot(d.page, "waiting-page");

  ok("no errors in the browser", errors.length === 0, errors);
  console.log("\nscreenshots:", SHOTS);
} catch (e) {
  await browser?.contexts().at(-1)?.pages()[0]?.screenshot({ path: path.join(SHOTS, "failure.png"), fullPage: true }).catch(() => {});
  ok("the run reached the end", false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  mock.close();
  h.finish();
}
