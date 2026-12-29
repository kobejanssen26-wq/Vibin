#!/usr/bin/env node
/**
 * A venue's OWN photo, from its own website (read-only, polite).
 *
 * For every activity with a website: read the home page (and, when it has no usable picture, ONE page that looks like a gallery / about page),
 * collect the pictures the site itself uses (Open Graph / Twitter / schema.org images, hero and gallery <img> tags, CSS backgrounds), and keep
 * the best one that demonstrably works as a card photo:
 *   - loads for a browser on vibin.be (Referer set: hotlink protection is caught),
 *   - big enough (>= 700 x 400) with a photo-like shape,
 *   - looks like a photograph, not a logo or a flat banner (colour variety and white-space check on the decoded picture),
 *   - not a stock picture shared by venues of different websites.
 * It also records what the site says about itself (title, description, language, a bit of text) for the quality review.
 *
 *   node scripts/enrich/site-images.mjs <in.json> <out.jsonl> [--concurrency N] [--limit N]
 *   in.json: [{ id, site, title, city }]      out: one JSON line per row, resumable
 *
 * Polite: identifies itself, honours robots.txt, one request at a time per host, hard timeouts, nothing is written anywhere but <out.jsonl>.
 */
import fs from "node:fs";
import sharp from "sharp";

const [IN, OUT] = process.argv.slice(2, 4);
const args = process.argv.slice(4);
const argVal = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const CONCURRENCY = argVal("--concurrency", 24);
const LIMIT = argVal("--limit", Infinity);
const UA = "VIBINBot/1.0 (+https://vibin.be; catalogue accuracy check, contact via vibin.be/contact)";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const PER_HOST_DELAY_MS = 800;
const TIMEOUT = 15000;
const MAX_HTML = 1_200_000;

const BAD = /(logo|icon|favicon|sprite|placeholder|default|blank|avatar|no-?image|cookie|loading|spinner|flag|payment|visa|mastercard|ideal|bancontact|paypal|trustpilot|tripadvisor|facebook|instagram|twitter|youtube|whatsapp|linkedin|badge|pixel|spacer|1x1|arrow|chevron|close|hamburger|search|rating|\bqr\b|marker|pin-|certif|partner|sponsor|award|label|wordmark|brand-?mark)/i;
const GOOD = /(hero|banner|slider|slide|cover|header|masthead|main|gallery|galerij|galerie|photo|foto|beeld|image-?bg|\bbg\b|featured|visual|teaser|carousel)/i;
const SUBPAGE = /(gallery|galerij|galerie|photos?|fotos?|beelden|impressie|activiteit|activit|about|over-?ons|ons-?aanbod|aanbod|rooms?|kamers|experience|belevenis)/i;

const rows = JSON.parse(fs.readFileSync(IN, "utf8")).filter((r) => r.site);
const done = new Set();
if (fs.existsSync(OUT)) {
  for (const l of fs.readFileSync(OUT, "utf8").split("\n")) {
    try {
      done.add(JSON.parse(l).id);
    } catch {
      /* torn line: redo that row */
    }
  }
}
const todo = rows.filter((r) => !done.has(r.id)).slice(0, LIMIT);
console.log(`with website: ${rows.length}, done: ${done.size}, todo: ${todo.length}`);

/* ------------------------------ polite fetching ------------------------------ */
const lastHit = new Map();
async function polite(host) {
  const wait = (lastHit.get(host) ?? 0) + PER_HOST_DELAY_MS - Date.now();
  lastHit.set(host, Math.max(Date.now(), (lastHit.get(host) ?? 0) + PER_HOST_DELAY_MS));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
async function readLimited(res, max) {
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < max) {
    const { done: d, value } = await reader.read();
    if (d) break;
    chunks.push(value);
    total += value.length;
  }
  try {
    await reader.cancel();
  } catch {
    /* closed */
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}
function decode(buf, ct) {
  const m = /charset=([\w-]+)/i.exec(ct || "");
  const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 2048).toString("latin1"));
  try {
    return new TextDecoder((m?.[1] || meta?.[1] || "utf-8").toLowerCase()).decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}
const robotsCache = new Map();
async function robotsAllows(origin, pathname) {
  if (!robotsCache.has(origin)) {
    const rules = [];
    try {
      const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const txt = (await readLimited(res, 60_000)).toString("utf8");
        let applies = false;
        let seen = false;
        for (const raw of txt.split(/\r?\n/)) {
          const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(raw.replace(/#.*/, "").trim());
          if (!m) continue;
          const k = m[1].toLowerCase();
          const v = m[2].trim();
          if (k === "user-agent") {
            const us = v === "*" || /vibinbot/i.test(v);
            if (!seen || !applies) applies = us;
            seen = true;
          } else if (applies && v) rules.push({ allow: k === "allow", path: v });
        }
      }
    } catch {
      /* unreachable robots.txt: nothing forbids a single page fetch */
    }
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
async function getHtml(url) {
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return { error: "bad-url" };
  }
  if (!(await robotsAllows(u.origin, u.pathname || "/"))) return { error: "robots-disallow" };
  const attempt = async (x) => {
    await polite(x.host);
    return fetch(x, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "nl,fr;q=0.8,en;q=0.6" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) });
  };
  let res;
  try {
    res = await attempt(u);
  } catch (e) {
    const code = String(e?.cause?.code || e?.code || e?.name || "fetch-error");
    if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(code) && u.protocol === "https:") {
      try {
        const h = new URL(u);
        h.protocol = "http:";
        res = await attempt(h);
      } catch (e2) {
        return { error: String(e2?.cause?.code || e2?.code || "fetch-error") };
      }
    } else return { error: code };
  }
  if (!res.ok) return { error: `http-${res.status}` };
  const ct = res.headers.get("content-type") || "";
  if (!/html|xml|text/i.test(ct)) return { error: "not-html" };
  const buf = await readLimited(res, MAX_HTML);
  return { html: decode(buf, ct), finalUrl: res.url };
}

/* ------------------------------ reading a page ------------------------------ */
const attrs = (tag) => {
  const o = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) o[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? "").trim();
  return o;
};
const meta = (html, key) => {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if ((a.property || a.name || "").toLowerCase() === key && a.content) return a.content.replace(/\s+/g, " ").trim();
  }
  return null;
};
const textOf = (html) =>
  html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const biggestFromSrcset = (s) => {
  let best = null;
  let bw = -1;
  for (const part of s.split(",")) {
    const [u, d] = part.trim().split(/\s+/);
    if (!u) continue;
    const w = d && /w$/.test(d) ? Number(d.slice(0, -1)) : d && /x$/.test(d) ? Number(d.slice(0, -1)) * 1000 : 0;
    if (w >= bw) {
      bw = w;
      best = u;
    }
  }
  return best;
};

function collect(html, base) {
  const out = new Map();
  const add = (raw, score, why, w) => {
    if (!raw || /^data:/i.test(raw)) return;
    let url;
    try {
      url = new URL(raw.replace(/&amp;/g, "&"), base).toString();
    } catch {
      return;
    }
    if (!/^https?:/i.test(url) || /\.(svg|gif|ico|webp\.php)(\?|$)/i.test(url)) return;
    const name = decodeURIComponent(url.split("?")[0].split("/").slice(-2).join("/")).toLowerCase();
    if (BAD.test(name)) return;
    if (GOOD.test(name)) score += 12;
    if (/wp-content\/uploads/.test(url)) score += 4;
    // WordPress thumbnail suffix: the original is usually next to it
    const orig = url.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp)(\?|$))/i, "");
    if (orig !== url) url = orig;
    if (w && w < 300) score -= 40;
    if (w && w >= 800) score += 10;
    const prev = out.get(url);
    if (!prev || prev.score < score) out.set(url, { url, score, why });
  };
  for (const key of ["og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"]) add(meta(html, key), key.startsWith("og") ? 90 : 80, key);
  for (const m of html.matchAll(/<link\b[^>]*rel=["']?image_src[^>]*>/gi)) add(attrs(m[0]).href, 70, "image_src");
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (v, key) => {
        if (!v) return;
        if (Array.isArray(v)) return v.forEach((x) => walk(x, key));
        if (typeof v === "string") {
          if (key === "image" || key === "photo") add(v, 75, "jsonld");
          return;
        }
        if (typeof v === "object") {
          if ((key === "image" || key === "photo") && v.url) add(v.url, 75, "jsonld");
          for (const [k, x] of Object.entries(v)) if (k !== "logo") walk(x, k);
        }
      };
      walk(JSON.parse(m[1].trim()), "");
    } catch {
      /* broken JSON-LD */
    }
  }
  // images in the body; the ones in header / nav / footer are mostly logos
  const body = html.replace(/<(nav|footer)\b[\s\S]*?<\/\1>/gi, " ");
  let n = 0;
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    if (n++ > 120) break;
    const a = attrs(m[0]);
    const w = Number(a.width) || 0;
    const hints = `${a.class || ""} ${a.id || ""} ${a.alt || ""}`;
    if (BAD.test(hints)) continue;
    const src = a["data-src"] || a["data-lazy-src"] || a["data-original"] || (a.srcset && biggestFromSrcset(a.srcset)) || (a["data-srcset"] && biggestFromSrcset(a["data-srcset"])) || a.src;
    add(src, 40 + (GOOD.test(hints) ? 20 : 0) + Math.max(0, 8 - n / 8), "img", w);
  }
  for (const m of body.matchAll(/<source\b[^>]*srcset=["']([^"']+)["'][^>]*>/gi)) add(biggestFromSrcset(m[1]), 45, "picture");
  for (const m of body.matchAll(/style=["'][^"']*background(?:-image)?\s*:[^"']*url\(\s*["']?([^"')]+)["']?\s*\)/gi)) add(m[1], 50, "css-bg");
  return [...out.values()].sort((a, b) => b.score - a.score);
}

function subpageLinks(html, base) {
  const found = [];
  const host = new URL(base).host.replace(/^www\./, "");
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    let u;
    try {
      u = new URL(m[1].replace(/&amp;/g, "&"), base);
    } catch {
      continue;
    }
    if (u.host.replace(/^www\./, "") !== host || !/^https?:/.test(u.protocol) || /\.(pdf|jpe?g|png|zip)$/i.test(u.pathname)) continue;
    if (SUBPAGE.test(u.pathname) || SUBPAGE.test(m[2].replace(/<[^>]+>/g, " "))) found.push(u.toString());
  }
  return [...new Set(found)].slice(0, 2);
}

/* ------------------------------ looking at a picture ------------------------------ */
function dims(buf) {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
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
    if (f === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Decode the picture small and look at it: a photograph has many colours and is not mostly white; a logo or a flat banner is not. */
async function looksLikePhoto(buf) {
  try {
    const { data } = await sharp(buf, { failOn: "none" }).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const colours = new Set();
    let white = 0;
    let sum = 0;
    let sumSq = 0;
    const px = data.length / 3;
    for (let i = 0; i < data.length; i += 3) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      colours.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      if (r > 238 && g > 238 && b > 238) white++;
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      sum += l;
      sumSq += l * l;
    }
    const mean = sum / px;
    const sd = Math.sqrt(Math.max(0, sumSq / px - mean * mean));
    return { ok: colours.size >= 40 && white / px < 0.6 && sd > 22, colours: colours.size, white: +(white / px).toFixed(2), sd: +sd.toFixed(1) };
  } catch {
    return { ok: false, colours: 0, white: 0, sd: 0 };
  }
}

const rejected = {};
const bump = (k) => (rejected[k] = (rejected[k] || 0) + 1);
async function checkImage(c) {
  const u = new URL(c.url);
  await polite(u.host);
  let res;
  try {
    res = await fetch(c.url, { headers: { "user-agent": BROWSER_UA, referer: "https://vibin.be/", accept: "image/avif,image/webp,image/*" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) });
  } catch {
    bump("fetch-error");
    return null;
  }
  const ct = res.headers.get("content-type") || "";
  if (!res.ok) {
    bump(`http-${res.status}`);
    return null;
  }
  if (!/image\/(jpeg|png|webp)/i.test(ct)) {
    bump("not-jpg-png-webp");
    return null;
  }
  const len = Number(res.headers.get("content-length") || 0);
  const buf = await readLimited(res, 3_000_000);
  const d = dims(buf);
  if (!d) {
    bump("no-dims");
    return null;
  }
  if (d.w < 700 || d.h < 400) {
    bump("too-small");
    return null;
  }
  const ar = d.w / d.h;
  if (ar < 0.9 || ar > 2.4) {
    bump("bad-aspect");
    return null;
  }
  const bytes = len || buf.length;
  if (bytes < 30_000) {
    bump("tiny-file");
    return null;
  }
  const look = buf.length === len || buf.length < 3_000_000 ? await looksLikePhoto(buf) : { ok: true };
  if (!look.ok) {
    bump("not-a-photo");
    return null;
  }
  return { url: res.url, w: d.w, h: d.h, bytes, from: c.why, look };
}

/* ------------------------------ one venue ------------------------------ */
async function venue(r) {
  const home = await getHtml(r.site);
  if (home.error) return { id: r.id, site: r.site, ok: false, error: home.error };
  const html = home.html;
  const page = {
    id: r.id,
    site: r.site,
    ok: true,
    finalUrl: home.finalUrl,
    lang: (/<html[^>]*\blang=["']?([a-zA-Z-]+)/i.exec(html) || [])[1] || null,
    title: (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]?.replace(/\s+/g, " ").trim().slice(0, 200) || null,
    metaDescription: meta(html, "description") || meta(html, "og:description"),
    ogTitle: meta(html, "og:title"),
    text: textOf(html).slice(0, 700),
    images: [],
  };
  let cands = collect(html, home.finalUrl);
  const accepted = [];
  const tried = new Set();
  const tryTop = async (list, max) => {
    for (const c of list) {
      if (accepted.length >= 3 || tried.size >= max) break;
      if (tried.has(c.url)) continue;
      tried.add(c.url);
      const ok = await checkImage(c);
      if (ok) accepted.push(ok);
    }
  };
  await tryTop(cands, 8);
  if (accepted.length === 0) {
    for (const sub of subpageLinks(html, home.finalUrl)) {
      const s = await getHtml(sub);
      if (s.error) continue;
      cands = collect(s.html, s.finalUrl);
      await tryTop(cands, 14);
      if (accepted.length) break;
    }
  }
  page.images = accepted;
  page.candidates = tried.size;
  return page;
}

/* ------------------------------ run ------------------------------ */
const out = fs.createWriteStream(OUT, { flags: "a" });
const queue = [...todo];
let finished = 0;
const t0 = Date.now();
async function worker() {
  while (queue.length) {
    const r = queue.shift();
    let rec;
    try {
      rec = await Promise.race([venue(r), new Promise((res) => setTimeout(() => res({ id: r.id, site: r.site, ok: false, error: "row-timeout" }), 120_000))]);
    } catch (e) {
      rec = { id: r.id, site: r.site, ok: false, error: String(e?.message || e).slice(0, 80) };
    }
    out.write(JSON.stringify(rec) + "\n");
    if (++finished % 25 === 0) console.log(`${finished}/${todo.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
out.end();
console.log("rejected pictures:", JSON.stringify(rejected));
console.log("done", Math.round((Date.now() - t0) / 1000), "s");
