#!/usr/bin/env node
/**
 * A venue's OWN photo, second pass with a real browser (read-only, polite).
 *
 * site-images.mjs reads the HTML a site sends. Many sites (Wix, Squarespace, Webflow, WordPress with lazy loading, single-page sites) only put their pictures in the
 * page once a browser has run it. This pass opens each such page like an ordinary visitor (one page per site, no clicking, no login, no form), lets it load,
 * and takes the big pictures it actually shows (Open Graph, <img>, CSS backgrounds, video posters), then validates them exactly like site-images.mjs.
 * robots.txt is honoured, a site that answers 403 is left alone (it said no), and nothing is written but <out.jsonl>.
 *
 *   node scripts/enrich/site-images-browser.mjs <in.json> <out.jsonl> [--concurrency N]
 *   in.json: [{ id, site, title, city }]
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [IN, OUT] = process.argv.slice(2, 4);
const args = process.argv.slice(4);
const CONCURRENCY = args.includes("--concurrency") ? Number(args[args.indexOf("--concurrency") + 1]) : 5;
const UA = "VIBINBot/1.0 (+https://vibin.be; catalogue accuracy check, contact via vibin.be/contact)";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const BAD = /(logo|icon|favicon|sprite|placeholder|default|blank|avatar|no-?image|cookie|loading|spinner|flag|payment|visa|mastercard|ideal|bancontact|paypal|trustpilot|tripadvisor|facebook|instagram|twitter|youtube|whatsapp|linkedin|badge|pixel|spacer|1x1|arrow|chevron|close|hamburger|search|rating|\bqr\b|marker|pin-|certif|partner|sponsor|award|wordmark)/i;

const rows = JSON.parse(fs.readFileSync(IN, "utf8")).filter((r) => r.site);
const done = new Set();
if (fs.existsSync(OUT)) for (const l of fs.readFileSync(OUT, "utf8").split("\n")) { try { done.add(JSON.parse(l).id); } catch { /* redo */ } }
const todo = rows.filter((r) => !done.has(r.id));
console.log(`to do: ${todo.length}`);

const robotsCache = new Map();
async function robotsAllows(origin, pathname) {
  if (!robotsCache.has(origin)) {
    const rules = [];
    try {
      const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const txt = (await res.text()).slice(0, 60000);
        let applies = false, seen = false;
        for (const raw of txt.split(/\r?\n/)) {
          const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(raw.replace(/#.*/, "").trim());
          if (!m) continue;
          const k = m[1].toLowerCase(), v = m[2].trim();
          if (k === "user-agent") { const us = v === "*" || /vibinbot/i.test(v); if (!seen || !applies) applies = us; seen = true; }
          else if (applies && v) rules.push({ allow: k === "allow", path: v });
        }
      }
    } catch { /* unreachable robots.txt */ }
    robotsCache.set(origin, rules);
  }
  let best = null;
  for (const r of robotsCache.get(origin)) {
    const pat = r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    if (!new RegExp(`^${pat}`).test(pathname)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

// (kept for reference: the picture's size now comes from sharp, which also reads AVIF, for every format)
function headerDims(buf) {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const f = buf.toString("ascii", 12, 16);
    if (f === "VP8X") return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (f === "VP8 ") return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (f === "VP8L") { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
async function looksLikePhoto(buf) {
  try {
    const { data } = await sharp(buf, { failOn: "none" }).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const colours = new Set(); let white = 0, sum = 0, sumSq = 0; const px = data.length / 3;
    for (let i = 0; i < data.length; i += 3) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      colours.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      if (r > 238 && g > 238 && b > 238) white++;
      const l = 0.3 * r + 0.59 * g + 0.11 * b; sum += l; sumSq += l * l;
    }
    const mean = sum / px, sd = Math.sqrt(Math.max(0, sumSq / px - mean * mean));
    return colours.size >= 40 && white / px < 0.6 && sd > 22;
  } catch { return false; }
}
async function checkImage(url) {
  let res;
  try { res = await fetch(url, { headers: { "user-agent": BROWSER_UA, referer: "https://vibin.be/", accept: "image/avif,image/webp,image/*" }, redirect: "follow", signal: AbortSignal.timeout(15000) }); } catch { return null; }
  const ct = res.headers.get("content-type") || "";
  if (!res.ok || !/image\/(jpeg|png|webp|avif)/i.test(ct)) return null;
  const len = Number(res.headers.get("content-length") || 0);
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  while (n < 3_000_000) { const { done: d, value } = await reader.read(); if (d) break; chunks.push(value); n += value.length; }
  try { await reader.cancel(); } catch { /* done */ }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  let d = null;
  try {
    const m = await sharp(buf, { failOn: "none" }).metadata();
    if (m.width && m.height) d = { w: m.width, h: m.height };
  } catch { d = headerDims(buf); }
  if (!d || d.w < 640 || d.h < 360) return null;
  const ar = d.w / d.h;
  if (ar < 0.9 || ar > 2.4) return null;
  if ((len || buf.length) < 30_000) return null;
  if (!(await looksLikePhoto(buf))) return null;
  return { url: res.url, w: d.w, h: d.h, bytes: len || buf.length };
}

const out = fs.createWriteStream(OUT, { flags: "a" });
const browser = await chromium.launch();
let finished = 0;
const queue = [...todo];
async function worker() {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 1440, height: 900 }, locale: "en-BE" });
  while (queue.length) {
    const r = queue.shift();
    const rec = { id: r.id, site: r.site, ok: false, images: [] };
    const page = await ctx.newPage();
    try {
      const u = new URL(/^https?:\/\//i.test(r.site) ? r.site : `https://${r.site}`);
      if (!(await robotsAllows(u.origin, u.pathname || "/"))) { rec.error = "robots-disallow"; }
      else {
        const resp = await page.goto(u.toString(), { waitUntil: "domcontentloaded", timeout: 25000 });
        if (resp && resp.status() >= 400) rec.error = `http-${resp.status()}`;
        else {
          await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
          await page.evaluate(() => window.scrollBy(0, 900)).catch(() => {});
          await page.waitForTimeout(800);
          rec.finalUrl = page.url();
          const found = await page.evaluate(() => {
            const abs = (s) => { try { return new URL(s, location.href).toString(); } catch { return null; } };
            const list = [];
            const meta = (n) => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content;
            for (const k of ["og:image", "twitter:image"]) { const v = meta(k); if (v) list.push({ url: abs(v), area: 9e6, from: k }); }
            for (const el of document.querySelectorAll("img")) {
              const r = el.getBoundingClientRect();
              if (el.closest("header, nav, footer")) continue;
              const src = el.currentSrc || el.src || el.getAttribute("data-src") || el.getAttribute("data-lazy-src");
              // judged by what is on screen (naturalWidth is corrected for srcset and can be far below the real file); the real size is checked on download
              if (!src || src.startsWith("data:") || r.width < 220 || r.height < 140) continue;
              list.push({ url: abs(src), area: r.width * r.height, from: "img", alt: el.alt || "", cls: String(el.className || "") });
            }
            for (const el of document.querySelectorAll("*")) {
              const bg = getComputedStyle(el).backgroundImage;
              if (!bg || bg === "none" || !/url\(/.test(bg)) continue;
              const r = el.getBoundingClientRect();
              if (r.width < 500 || r.height < 250 || el.closest("footer, nav")) continue;
              const m = /url\(["']?([^"')]+)["']?\)/.exec(bg);
              if (m) list.push({ url: abs(m[1]), area: r.width * r.height, from: "css-bg" });
            }
            for (const v of document.querySelectorAll("video[poster]")) list.push({ url: abs(v.poster), area: 5e5, from: "poster" });
            const info = {
              title: (document.title || "").slice(0, 160),
              ogTitle: (meta("og:title") || "").slice(0, 160),
              metaDescription: (meta("description") || "").slice(0, 400),
              ogDescription: (meta("og:description") || "").slice(0, 400),
              lang: document.documentElement.lang || "",
              text: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 900),
            };
            return { list: list.filter((x) => x.url && /^https?:/.test(x.url)), info };
          });
          rec.info = found.info;
          const seen = new Set();
          const cands = found.list.filter((c) => !BAD.test(decodeURIComponent(c.url.split("?")[0]).toLowerCase().split("/").slice(-2).join("/")) && !/\.(svg|gif|ico)(\?|$)/i.test(c.url.split("#")[0]) && !/format=svg/i.test(c.url) && !seen.has(c.url) && seen.add(c.url)).sort((a, b) => b.area - a.area).slice(0, 10);
          rec.ok = true;
          rec.candidates = cands.length;
          for (const c of cands) {
            const ok = await checkImage(c.url);
            if (ok) { rec.images.push({ ...ok, from: c.from }); if (rec.images.length >= 2) break; }
          }
        }
      }
    } catch (e) { rec.error = String(e?.message || e).slice(0, 80); }
    await page.close().catch(() => {});
    out.write(JSON.stringify(rec) + "\n");
    if (++finished % 20 === 0) console.log(`${finished}/${todo.length}`);
    await new Promise((res) => setTimeout(res, 600));
  }
  await ctx.close();
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
await browser.close();
out.end();
console.log("done");
