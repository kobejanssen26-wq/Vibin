/**
 * The public landing page and the owner's Aanmeldingen page, in a real browser (Chromium) on a computer and on a phone, against a throw-away local copy.
 *
 *   node tests/landing-ui.mjs        (needs `npm run build` first: the privacy and terms pages are the real app)
 *
 * Covers: what is on screen and above the fold, no sideways scrolling from 320 px up, no script errors or blocked requests, signing up as a person and
 * as a company (with typos, mistakes and the share buttons), the page without JavaScript, keyboard use, the privacy statement and the way back, reduced motion,
 * and the owner's overview (numbers, search, download, turning a request into a company, removing, the ad-link maker).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHarness, CC } from "./helpers/harness.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const SHOTS = process.env.SHOTS ?? fs.mkdtempSync(path.join(os.tmpdir(), "vibin-landing-shots-"));

const h = createHarness({ port: Number(process.env.PORT ?? 8891) });
const { ok, BASE } = h;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const BAD_REQUEST = (url) => !/\/favicon|\/apple-touch|\/manifest/.test(url);

async function open(browser, { width, height, mobile = false, js = true, reduced = false }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, javaScriptEnabled: js, reducedMotion: reduced ? "reduce" : "no-preference" });
  if (!mobile) await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: h.BASE }).catch(() => {});
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("requestfailed", (r) => BAD_REQUEST(r.url()) && errors.push(`failed: ${r.url()}`));
  page.on("response", (r) => r.status() >= 400 && BAD_REQUEST(r.url()) && !/\/api\/(auth|me|status)/.test(r.url()) && !r.url().endsWith("/groups/abc") && errors.push(`http ${r.status()}: ${r.url()}`));
  return { ctx, page, errors };
}

/** The admin opens in English for someone who never chose; the checks below read it in Dutch. */
const adminInDutch = (ctx) => ctx.addInitScript(() => localStorage.setItem("vibin.admin.lang", "nl"));

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  await owner.call("PUT", `${CC}/settings`, { key: "maintenance_mode", value: "1" });
  let probe = await fetch(BASE + "/");
  for (let i = 0; i < 25 && !(await probe.text()).includes('data-page="landing"'); i++) {
    await h.sleep(1000);
    probe = await fetch(BASE + "/");
  }
  const browser = await chromium.launch();

  for (const [label, width, height, mobile] of [["computer", 1366, 900, false], ["telefoon", 390, 844, true]]) {
    console.log(`\n[1] The page on a ${label}`);
    const { ctx, page, errors } = await open(browser, { width, height, mobile });
    await page.goto(`${BASE}/?utm_source=instagram&utm_medium=advertentie&utm_campaign=lancering`, { waitUntil: "networkidle" });
    ok(`${label}: the headline and the e-mail field are on screen at once, without scrolling`, await (async () => {
      const h1 = await page.locator("h1").boundingBox();
      const btn = await page.getByRole("button", { name: "Keep me posted" }).boundingBox();
      return !!h1 && !!btn && h1.y >= 0 && btn.y + btn.height <= height;
    })());
    ok(`${label}: one h1 that says where things stand, language is English, title mentions VIBIN`, (await page.locator("h1").count()) === 1 && (await page.locator("h1").innerText()) === "VIBIN is still in the making." && (await page.locator("html").getAttribute("lang")) === "en" && /VIBIN/.test(await page.title()));
    ok(`${label}: no sideways scrolling`, (await sideways(page)) <= 0, await sideways(page));
    ok(`${label}: no script errors, blocked requests or policy violations`, errors.length === 0, errors.slice(0, 4));
    ok(`${label}: the text is readable (at least 16 px)`, (await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".lede")).fontSize))) >= 16);
    ok(`${label}: it is short (no more than two screens, no pictures: only the logo and two big faint V's)`, (await page.evaluate(() => document.documentElement.scrollHeight)) <= (mobile ? 2000 : 1500) && (await page.locator("img").count()) === 0 && (await page.locator("svg").count()) === 3, await page.evaluate(() => document.documentElement.scrollHeight));
    await page.screenshot({ path: path.join(SHOTS, `landing-${label}-boven.png`) });
    await page.screenshot({ path: path.join(SHOTS, `landing-${label}-volledig.png`), fullPage: true });
    const tapTargets = await page.evaluate(() => [...document.querySelectorAll("button, input:not([type=hidden]):not([tabindex='-1']), textarea, summary, a.to-biz, a.brand")].filter((e) => e.offsetParent).map((e) => [(e.textContent || e.name || "").trim().slice(0, 20), Math.round(e.getBoundingClientRect().height)]));
    ok(`${label}: buttons and fields are big enough to tap (40 px)`, tapTargets.every(([, hgt]) => hgt >= 40), tapTargets.filter(([, hgt]) => hgt < 40));

    console.log(`\n[2] Staying informed: a person puts their address in (${label})`);
    const emailField = page.getByRole("textbox", { name: "Your email address", exact: true });
    const countBefore = Number((await h.rows("SELECT count(*) AS n FROM signups"))[0].n);
    await emailField.fill("jan@");
    await page.getByRole("button", { name: "Keep me posted" }).click();
    ok(`${label}: a wrong address gets a clear message and is not sent`, /doesn.t look right/.test(await page.locator("#email-msg").innerText()) && (await page.locator("#email-msg").getAttribute("role")) === "alert");
    ok(`${label}: nothing was stored`, Number((await h.rows("SELECT count(*) AS n FROM signups"))[0].n) === countBefore);
    await emailField.fill(`${label}@gmial.com`);
    await emailField.blur();
    const hint = page.getByRole("button", { name: `Did you mean ${label}@gmail.com?` });
    ok(`${label}: a typo in a well-known domain is caught, with a one-tap fix`, await hint.isVisible());
    await hint.click();
    ok(`${label}: the fix is applied`, (await emailField.inputValue()) === `${label}@gmail.com`);
    await page.getByRole("button", { name: "Keep me posted" }).click();
    await page.locator("#aanmelden .ok").waitFor({ timeout: 8000 });
    ok(`${label}: a plain thank-you replaces the field, announced to screen readers and focused`, /You're on the list!/.test(await page.locator("#aanmelden .ok").innerText()) && (await page.locator("#aanmelden .ok").getAttribute("role")) === "status" && (await page.evaluate(() => document.activeElement?.classList.contains("ok"))));
    ok(`${label}: below the thank-you there is a share block and two optional questions (and nothing that promises anything)`, (await page.getByText("Doing this with your group?").isVisible()) && (await page.getByText("Two quick questions, if you like").isVisible()) && (await page.locator("#aanmelden .chip").count()) === 9);
    ok(`${label}: the WhatsApp link needs no script and carries a link marked as coming from a friend`, ((await page.getByRole("link", { name: "WhatsApp" }).getAttribute("href")) ?? "").includes(encodeURIComponent("utm_source=share")));
    if (!mobile) {
      await page.getByRole("button", { name: "Copy link" }).click();
      await page.getByRole("button", { name: "Link copied" }).waitFor();
      ok(`${label}: "Copy link" copies the share link (a link marked as coming from a friend) and says so`, (await page.evaluate(() => navigator.clipboard.readText())).includes("utm_source=share&utm_medium=friend"));
    }
    await page.getByLabel("Sport & active", { exact: true }).check();
    await page.getByLabel("Food & drink experiences", { exact: true }).check();
    await page.getByLabel("Which activity do you definitely want to see in VIBIN?").fill("Indoor skydiving");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByText("Thanks, that helps!").waitFor();
    const answered = (await h.rows(`SELECT interests, wish FROM signups WHERE email = '${label}@gmail.com'`))[0];
    ok(`${label}: the answers are sent without leaving the page and stored (ticked things, and the wish)`, JSON.parse(answered?.interests ?? "[]").join() === "sport,food" && answered.wish === "Indoor skydiving", answered);
    ok(`${label}: the questions make way for a thank-you; the share block stays`, (await page.locator("#aanmelden form.ask").count()) === 0 && (await page.getByText("Doing this with your group?").isVisible()));
    ok(`${label}: there is a burst of confetti, and it clears itself away`, (await page.locator(".confetti i").count()) >= 20 && (await page.waitForFunction(() => document.querySelectorAll(".confetti").length === 0, null, { timeout: 5000 }).then(() => true, () => false)));
    await page.screenshot({ path: path.join(SHOTS, `landing-${label}-aangemeld.png`) });
    const row = (await h.rows(`SELECT * FROM signups WHERE email = '${label}@gmail.com'`))[0];
    ok(`${label}: stored with the advertisement from the address bar and the version of the notice`, row?.kind === "user" && row.utm_source === "instagram" && row.utm_medium === "advertentie" && row.utm_campaign === "lancering" && row.consent_version === "landing-2026-12-v2", row);
    ok(`${label}: the address bar is cleaned up (a reload shows the form again)`, !/aangemeld/.test(page.url()));

    console.log(`\n[3] A company writes in (${label})`);
    ok(`${label}: the company form is folded away under one line until someone asks for it`, !(await page.locator("#biz-company").isVisible()));
    await page.getByText("Are you a business or an organiser?").click();
    await page.locator("#biz-company").fill("B");
    await page.locator("#biz-email").fill("info@bowling-destrike.be");
    await page.getByRole("button", { name: "Get in touch" }).click();
    ok(`${label}: a company name that is too short is flagged`, /name of your company/.test(await page.locator("#biz-msg").innerText()));
    await page.locator("#biz-company").fill("Bowling De Strike");
    await page.locator("#biz-name").fill("Piet Janssens");
    await page.locator("#biz-website").fill("www.bowling-destrike.be");
    await page.locator("#biz-message").fill("Wij hebben 12 banen en zoeken groepen op weekdagen.");
    await page.getByRole("button", { name: "Get in touch" }).click();
    await page.locator("#zakelijk .ok").waitFor({ timeout: 8000 });
    ok(`${label}: a plain thank-you replaces the company form`, /We've received your message/.test(await page.locator("#zakelijk .ok").innerText()));
    const biz = (await h.rows("SELECT * FROM signups WHERE kind = 'business' AND email = 'info@bowling-destrike.be'"))[0];
    ok(`${label}: stored with company, contact, website and message`, biz?.company === "Bowling De Strike" && biz.name === "Piet Janssens" && biz.website === "https://www.bowling-destrike.be/" && /12 banen/.test(biz.message), biz);
    await page.screenshot({ path: path.join(SHOTS, `landing-${label}-bedrijf.png`) });
    ok(`${label}: no sideways scrolling after all this, and still no script errors`, (await sideways(page)) <= 0 && errors.length === 0, errors.slice(0, 4));
    await ctx.close();
  }

  console.log("\n[4b] Language: English unless a visitor picks another one, with one click at the bottom");
  {
    const { ctx, page, errors } = await open(browser, { width: 1280, height: 900 });
    await page.goto(`${h.BASE}/?utm_source=tiktok&utm_campaign=zomer`, { waitUntil: "domcontentloaded" });
    ok("the page starts in English", (await page.locator("html").getAttribute("lang")) === "en" && (await page.getByRole("heading", { level: 1 }).innerText()) === "VIBIN is still in the making.");
    const langs = page.getByRole("navigation", { name: "Language" });
    ok("four languages to choose from at the bottom, English marked", (await langs.getByRole("link").allInnerTexts()).join("|") === "English|Nederlands|Français|Deutsch" && (await langs.getByRole("link", { name: "English" }).getAttribute("aria-current")) === "true");
    await langs.getByRole("link", { name: "Nederlands" }).click();
    await page.getByRole("heading", { name: "VIBIN is nog in de maak." }).waitFor();
    ok("one click and the page is Dutch; the address keeps the advertisement", (await page.locator("html").getAttribute("lang")) === "nl" && /lang=nl/.test(page.url()) && /utm_source=tiktok/.test(page.url()), page.url());
    await page.getByRole("textbox", { name: "Je e-mailadres", exact: true }).fill("taal.nl@gmail.com");
    await page.getByRole("button", { name: "Hou me op de hoogte" }).click();
    await page.locator("#aanmelden .ok").waitFor({ timeout: 8000 });
    ok("the thank-you, the share block and the questions are Dutch too", /Je staat op de lijst!/.test(await page.locator("#aanmelden .ok").innerText()) && (await page.getByText("Doe je dit binnenkort met je groep?").isVisible()) && (await page.getByText("Twee korte vragen, als je wilt").isVisible()) && (await page.getByText("Spelletjes & escape rooms", { exact: true }).isVisible()));
    ok("the address bar is cleaned up but keeps the language (a reload stays Dutch)", /lang=nl/.test(page.url()) && !/aangemeld/.test(page.url()));
    const dutch = (await h.rows("SELECT language FROM signups WHERE email = 'taal.nl@gmail.com'"))[0];
    ok("the person is stored with their language (their welcome mail will be Dutch)", dutch?.language === "nl", dutch);
    await page.getByRole("navigation", { name: "Taal" }).getByRole("link", { name: "Deutsch" }).click();
    await page.getByRole("heading", { name: "VIBIN ist noch in Arbeit." }).waitFor();
    await page.getByRole("button", { name: "Halte mich auf dem Laufenden" }).waitFor();
    ok("German works the same way", (await page.locator("html").getAttribute("lang")) === "de");
    await page.getByRole("button", { name: "Halte mich auf dem Laufenden" }).click();
    ok("a mistake is explained in German", /scheint nicht zu stimmen/.test(await page.locator("#email-msg").innerText()));
    ok("no script errors", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
    // the thank-you state on a very small phone: nothing sticks out
    const small = await open(browser, { width: 320, height: 640, mobile: true });
    await small.page.goto(`${h.BASE}/?aangemeld=ok&soort=gebruiker&t=an-0123456789abcdef.0123456789abcdef0123456789abcdef&lang=fr`, { waitUntil: "domcontentloaded" });
    await small.page.getByText("Partager avec des amis").or(small.page.getByText("Partager sur WhatsApp")).first().waitFor().catch(() => {});
    ok("the thank-you with the share block and the questions fits a 320 px phone (French, the longest words)", (await sideways(small.page)) <= 0 && small.errors.length === 0, [await sideways(small.page), small.errors.slice(0, 2)]);
    await small.page.screenshot({ path: path.join(SHOTS, "landing-320-aangemeld-fr.png"), fullPage: true });
    await small.ctx.close();
  }

  console.log("\n[5] Every width from a small phone to a wide screen");
  {
    const { ctx, page, errors } = await open(browser, { width: 320, height: 700, mobile: true });
    for (const w of [320, 360, 390, 430, 600, 768, 900, 1024, 1280, 1920]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(BASE + "/", { waitUntil: "load" });
      await page.waitForTimeout(150);
      const over = await sideways(page);
      // the page hides sideways overflow (so it cannot scroll), which would also hide a button cut off at the edge: look at every box
      const cut = await page.evaluate(() => {
        const W = window.innerWidth;
        return [...document.querySelectorAll("body *")]
          .filter((el) => !el.closest("svg") && !el.closest(".hp") && !el.closest("template"))
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > W + 0.5 || r.left < -0.5); })
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`);
      });
      ok(`${w} px: nothing sticks out or is cut off at the edge`, over <= 0 && cut.length === 0, { over, cut });
      if ([320, 768, 1920].includes(w)) await page.screenshot({ path: path.join(SHOTS, `landing-breedte-${w}.png`) });
    }
    ok("no errors at any width", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  console.log("\n[6] Without JavaScript");
  {
    const { ctx, page, errors } = await open(browser, { width: 1280, height: 800, js: false });
    await page.goto(`${BASE}/?utm_source=tiktok&utm_campaign=zomer`, { waitUntil: "load" });
    await page.getByRole("textbox", { name: "Your email address", exact: true }).fill("zonder.js@example.com");
    await Promise.all([page.waitForURL(/aangemeld=ok/), page.getByRole("button", { name: "Keep me posted" }).click()]);
    ok("a plain form post works and comes back to a thank-you", /We'll let you know when there's something to see/.test(await page.locator("body").innerText()) && /soort=gebruiker/.test(page.url()));
    const row = (await h.rows("SELECT * FROM signups WHERE email = 'zonder.js@example.com'"))[0];
    ok("…with the advertisement carried in hidden fields", row?.utm_source === "tiktok" && row.utm_campaign === "zomer", row);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.getByRole("textbox", { name: "Your email address", exact: true }).fill("geen-adres");
    await Promise.all([page.waitForURL(/aangemeld=fout/), page.getByRole("button", { name: "Keep me posted" }).click()]);
    ok("a mistake comes back with a message next to the field", /doesn.t look right/.test(await page.locator("#aanmelden").innerText()) && (await page.locator("#email").count()) === 1);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.getByText("Are you a business or an organiser?").click(); // a plain <details>: opens without JavaScript
    await page.locator("#biz-company").fill("Zonder JS BV");
    await page.locator("#biz-email").fill("zonder-js@bedrijf.be");
    await Promise.all([page.waitForURL(/aangemeld=ok.*soort=bedrijf/), page.getByRole("button", { name: "Get in touch" }).click()]);
    ok("a company can write in without JavaScript too (and the folded part is open when it comes back)", /We've received your message/.test(await page.locator("#zakelijk").innerText()) && (await page.locator("#bedrijven").getAttribute("open")) !== null);
    ok("no errors", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  console.log("\n[7] Keyboard, structure and motion");
  {
    const { ctx, page } = await open(browser, { width: 1280, height: 800 });
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.keyboard.press("Tab");
    ok("the first Tab offers to skip to the content", (await page.evaluate(() => document.activeElement?.textContent)) === "Skip to content");
    await page.keyboard.press("Enter");
    await page.getByText("Are you a business or an organiser?").click();
    const names = await page.evaluate(() => [...document.querySelectorAll("input:not([type=hidden]):not([tabindex='-1']), textarea")].filter((e) => e.offsetParent).map((e) => !!(e.labels?.length || e.getAttribute("aria-label"))));
    ok("every visible field has a label", names.length >= 6 && names.every(Boolean), names);
    const levels = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3,h4")].map((e) => Number(e.tagName[1])));
    ok("there is one heading: the h1 (no cards, no feature headings)", levels.join("") === "1", levels.join(""));
    ok("the page has one main and one footer, and every section is inside main", (await page.getByRole("main").count()) === 1 && (await page.getByRole("contentinfo").count()) === 1 && (await page.evaluate(() => document.querySelectorAll("body > section").length)) === 0);
    ok("it has some life: the logo draws itself and its dot drops in, the big V's drift", await page.evaluate(() => {
      const name = (el) => getComputedStyle(el).animationName;
      return name(document.querySelector(".mark .s1")) === "draw" && name(document.querySelector(".mark .dot")) === "drop" && name(document.querySelector(".v1")) === "drift";
    }));
    await page.waitForTimeout(2200);
    ok("the logo moves once and then keeps still (no endless bobbing)", await page.evaluate(() => document.querySelector(".mark").getAnimations({ subtree: true }).every((a) => a.playState === "finished") && document.getAnimations().filter((a) => a.playState === "running").length <= 2));
    ok("the logo is as in the brand files: the light dot sits at the bottom of the V, where the two strokes meet", await page.evaluate(() => {
      const svg = document.querySelector(".mark").getBoundingClientRect(), dot = document.querySelector(".mark .dot").getBoundingClientRect();
      const x = (dot.left + dot.width / 2 - svg.left) / svg.width, y = (dot.top + dot.height / 2 - svg.top) / svg.height;
      return Math.abs(x - 24 / 48) < 0.02 && Math.abs(y - 40 / 48) < 0.02 && getComputedStyle(document.querySelector(".mark .dot")).fill === "rgb(247, 248, 252)";
    }));
    ok("the big V's in the background have their dot at the bottom of the V too", await page.evaluate(() => [...document.querySelectorAll(".bgv")].every((v) => { const c = v.querySelector("circle"); return !!c && c.getAttribute("cx") === "24" && c.getAttribute("cy") === "40" && c.getAttribute("r") === "4.2"; })));
    ok("no gradients, shadows or blur anywhere on the page (flat, in the brand colours)", await page.evaluate(() => [...document.querySelectorAll("body *")].every((el) => { const st = getComputedStyle(el); return !/gradient/.test(st.backgroundImage) && st.boxShadow === "none" && st.filter === "none" && st.backdropFilter === "none"; })));
    await page.getByRole("textbox", { name: "Your email address", exact: true }).fill("toets@example.com");
    await page.keyboard.press("Enter");
    await page.locator("#aanmelden .ok").waitFor({ timeout: 8000 });
    ok("Enter in the e-mail field signs up", (await h.rows("SELECT count(*) AS n FROM signups WHERE email = 'toets@example.com'"))[0].n == 1);
    await ctx.close();
  }

  console.log("\n[7b] For people who asked for less motion nothing moves");
  {
    const { ctx, page } = await open(browser, { width: 1280, height: 800, reduced: true });
    await page.goto(BASE + "/", { waitUntil: "load" });
    ok("no animation runs and nothing transitions", await page.evaluate(() => document.getAnimations().length === 0 && ["h1", ".mark", ".btn", ".bgv"].every((s) => { const st = getComputedStyle(document.querySelector(s)); return st.animationName === "none" && st.transitionDuration === "0s"; })));
    await page.getByRole("textbox", { name: "Your email address", exact: true }).fill("rustig@example.com");
    await page.getByRole("button", { name: "Keep me posted" }).click();
    await page.locator("#aanmelden .ok").waitFor({ timeout: 8000 });
    ok("signing up still works, without confetti", (await page.locator(".confetti").count()) === 0 && (await h.rows("SELECT count(*) AS n FROM signups WHERE email = 'rustig@example.com'"))[0].n == 1);
    await ctx.close();
  }

  console.log("\n[8] Privacy and the way back");
  {
    const { ctx, page, errors } = await open(browser, { width: 1280, height: 800 });
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await Promise.all([page.waitForURL(/\/privacy$/), page.locator("footer a[href='/privacy']").click()]);
    await page.locator("#root").getByText(/privacy/i).first().waitFor({ timeout: 10000 });
    ok("the privacy statement opens while the site is switched off", /privacy/i.test(await page.locator("#root").innerText()) && !(await page.locator("#root").innerText()).includes("Back shortly"));
    const legal = await page.locator("#root").innerText();
    ok("…and it covers the wait list and company enquiries", /Waiting list/.test(legal) && /Business enquiry/.test(legal));
    // the app reloads itself once when its service worker takes over (first visit): let that settle before looking at the page
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(SHOTS, "landing-privacy.png"), timeout: 15000 }).catch(() => {});
    await page.locator("a[href='/']").first().click();
    await page.locator("h1", { hasText: "still in the making" }).waitFor({ timeout: 10000 });
    ok("the way back from the privacy statement leads to the landing page", true);
    await page.goto(BASE + "/terms", { waitUntil: "networkidle" });
    await page.locator("#root").getByText(/terms|voorwaarden/i).first().waitFor({ timeout: 10000 });
    ok("the terms open as well", true);
    await page.goto(BASE + "/groups/abc", { waitUntil: "load" });
    ok("any other address shows the landing page", await page.locator("h1", { hasText: "still in the making" }).isVisible());
    ok("no errors", errors.filter((e) => !/503/.test(e)).length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  console.log("\n[9] The team's access code is out of the way but still there");
  {
    const { ctx, page } = await open(browser, { width: 1280, height: 800 });
    await page.goto(BASE + "/", { waitUntil: "load" });
    ok("it is closed at first (a visitor never sees it)", !(await page.getByPlaceholder("Access code").isVisible()));
    await page.getByText("Have an access code?").click();
    await page.getByPlaceholder("Access code").fill("fout-fout-fout");
    await Promise.all([page.waitForURL(/toegang=fout/), page.getByRole("button", { name: "Open" }).click()]);
    ok("a wrong code opens it again with a message", (await page.getByText("That code isn't right.").isVisible()) && (await page.getByPlaceholder("Access code").isVisible()));
    await ctx.close();
  }

  console.log("\n[10] The owner's Aanmeldingen page");
  for (const [label, width, height] of [["computer", 1366, 1000], ["telefoon", 390, 900]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, acceptDownloads: true });
    await ctx.addCookies(h.cookiesFor(owner));
    await adminInDutch(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(BASE + "/admin/signups", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Aanmeldingen" }).waitFor();
    await page.waitForTimeout(700);
    ok(`${label}: the numbers are there`, /\d/.test(await page.getByText("Op de wachtlijst", { exact: true }).locator("xpath=..").innerText()) && (await page.getByText("Bezoeken beginpagina").count()) === 1);
    ok(`${label}: no sideways scrolling`, (await sideways(page)) <= 0, await sideways(page));
    await page.screenshot({ path: path.join(SHOTS, `aanmeldingen-${label}.png`), fullPage: true });
    ok(`${label}: the visit from the advertisement shows up per source`, (await page.getByRole("row", { name: /instagram.*lancering/ }).count()) >= 1 || (await page.getByRole("row", { name: /tiktok.*zomer/ }).count()) >= 1);

    // search
    await page.getByRole("searchbox", { name: "Zoeken" }).fill("toets@");
    await page.waitForTimeout(700);
    ok(`${label}: search narrows the list`, (await page.getByRole("row").filter({ hasText: "toets@example.com" }).count()) === 1 && (await page.getByRole("row").filter({ hasText: "zonder.js@example.com" }).count()) === 0);
    await page.getByRole("searchbox", { name: "Zoeken" }).fill("");
    await page.waitForTimeout(500);

    // the link maker
    await page.getByLabel("Naam van de campagne").fill("Zomer Actie 2027!");
    const link = await page.getByLabel("De link voor je advertentie").inputValue();
    ok(`${label}: the ad link maker builds a tagged address`, /\/\?utm_source=instagram&utm_medium=advertentie&utm_campaign=zomer-actie-2027$/.test(link), link);

    // download
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Wachtlijst downloaden (CSV)" }).click()]);
    const csvPath = await dl.path();
    const csv = fs.readFileSync(csvPath, "utf8");
    ok(`${label}: the list downloads as a CSV for Excel`, /vibin-wachtlijst-\d{4}-\d{2}-\d{2}\.csv/.test(dl.suggestedFilename()) && csv.startsWith("\ufeff") && csv.includes("toets@example.com"), dl.suggestedFilename());

    // companies
    await page.getByRole("tab", { name: /Bedrijven/ }).click();
    await page.getByRole("listitem").filter({ hasText: "Bowling De Strike" }).waitFor();
    ok(`${label}: the companies that wrote in are listed with their message`, (await page.getByText("12 banen").count()) === 1 && (await page.getByRole("link", { name: "www.bowling-destrike.be", exact: true }).getAttribute("rel"))?.includes("noopener"));
    await page.screenshot({ path: path.join(SHOTS, `aanmeldingen-${label}-bedrijven.png`), fullPage: true });
    if (label === "computer") {
      await page.getByRole("button", { name: "Alle", exact: true }).click();
      const card = page.getByRole("listitem").filter({ hasText: "Zonder JS BV" });
      await card.getByRole("button", { name: "Markeer als afgehandeld" }).click();
      await card.getByText("Afgehandeld", { exact: true }).waitFor();
      ok("a request can be marked as dealt with", true);
      await page.getByRole("button", { name: "Nieuw", exact: true }).click();
      await page.waitForTimeout(600);
      ok("…and the filter 'nieuw' no longer shows it", (await page.getByRole("listitem").filter({ hasText: "Zonder JS BV" }).count()) === 0);
      await page.getByRole("button", { name: "Alle", exact: true }).click();

      // into Bedrijven & Partners
      await page.getByRole("listitem").filter({ hasText: "Bowling De Strike" }).getByRole("button", { name: "Zet in Bedrijven & Partners" }).click();
      await page.waitForURL(/\/admin\/partners\//, { timeout: 15000 });
      await page.getByText("Bowling De Strike").first().waitFor();
      const company = (await h.rows("SELECT * FROM partner_companies WHERE name = 'Bowling De Strike'"))[0];
      const contact = (await h.rows("SELECT * FROM partner_contacts WHERE email = 'info@bowling-destrike.be'"))[0];
      ok("a request becomes a company (status prospect) with its contact person and the message in the notes", company?.status === "prospect" && company.email === "info@bowling-destrike.be" && /12 banen/.test(company.notes) && contact?.is_primary == 1, company);
      ok("…and the request is marked as dealt with", (await h.rows("SELECT status FROM signups WHERE email = 'info@bowling-destrike.be'"))[0].status === "handled");

      // remove
      await page.goto(BASE + "/admin/signups", { waitUntil: "networkidle" });
      await page.getByRole("searchbox", { name: "Zoeken" }).fill("zonder.js@");
      await page.waitForTimeout(700);
      await page.getByRole("button", { name: /Verwijder zonder.js@example.com van de lijst/ }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Verwijderen" }).click();
      await page.getByText("Verwijderd.").waitFor();
      ok("a person can be removed from the list, after a confirmation", Number((await h.rows("SELECT count(*) AS n FROM signups WHERE email = 'zonder.js@example.com'"))[0].n) === 0);
    }
    ok(`${label}: no script errors on the page`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  console.log("\n[11] Wiping a whole list asks for a typed confirmation");
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies(h.cookiesFor(owner));
    await adminInDutch(ctx);
    const page = await ctx.newPage();
    await page.goto(BASE + "/admin/signups", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Aanmeldingen" }).waitFor();
    await page.getByRole("button", { name: "Alles wissen…" }).click();
    const dialog = page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Alles wissen", exact: true });
    ok("the button stays off until the word is typed", await confirm.isDisabled());
    await dialog.getByLabel("Typ WISSEN om te bevestigen").fill("wis");
    ok("…also with a wrong word", await confirm.isDisabled());
    await dialog.getByLabel("Typ WISSEN om te bevestigen").fill("wissen");
    ok("typing it (in any case) turns it on", await confirm.isEnabled());
    await confirm.click();
    await page.getByText(/aanmeldingen gewist/).waitFor({ timeout: 8000 });
    ok("the list is empty afterwards", Number((await h.rows("SELECT count(*) AS n FROM signups WHERE kind = 'user'"))[0].n) === 0);
    ok("the companies were not touched", Number((await h.rows("SELECT count(*) AS n FROM signups WHERE kind = 'business'"))[0].n) >= 1);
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
