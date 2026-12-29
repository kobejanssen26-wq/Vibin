#!/usr/bin/env node
/**
 * Candidate activities in the countries around Belgium (the band that lies within 90 km of the Belgian border), from OpenStreetMap through an
 * Overpass mirror. Read-only. Only things with a website are asked for (no website = nothing to check, no photo of its own to find).
 *
 *   node scripts/catalogue/fetch-border.mjs <out.json>
 *
 * The band around Belgium is cut into tiles of about 100 x 80 km (tiles too far from any Belgian town are skipped) and each tile is asked for the
 * same list of tags. Every element comes back with: osm id, tags and a centre point. The country is NOT asked here (the "area" filter makes
 * Overpass crawl); it is looked up later, for the shortlist only. What it IS (the canonical subcategory) comes from the tags below; whether it
 * is worth listing is decided later (website alive, a photo of its own, a real description, not a club).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = process.argv[2];
const MIRRORS = ["https://overpass.kumi.systems/api/interpreter", "https://overpass.openstreetmap.fr/api/interpreter"];
const here = path.dirname(fileURLToPath(import.meta.url));
const placesTs = fs.readFileSync(path.join(here, "..", "..", "src", "worker", "lib", "be-places.ts"), "utf8");
const PLACES = [...placesTs.match(/const PLACE_DATA = `([\s\S]*?)`/)[1].trim().split("\n")].map((l) => l.split(":")[1].split(",").map(Number));
const km = (a, b, c, d) => {
  const p = Math.PI / 180;
  const x = Math.sin(((c - a) * p) / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(((d - b) * p) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};
const W = `[~"^(contact:)?website$"~"."]`; // has a website
const UNION = `
  nwr["tourism"="zoo"]${W};
  nwr["tourism"="aquarium"]${W};
  nwr["tourism"="theme_park"]${W};
  nwr["leisure"="water_park"]${W};
  nwr["leisure"="bowling_alley"]${W};
  nwr["leisure"="miniature_golf"]${W};
  nwr["leisure"="escape_game"]${W};
  nwr["leisure"="trampoline_park"]${W};
  nwr["leisure"="amusement_arcade"]${W};
  nwr["leisure"="indoor_play"]${W};
  nwr["leisure"="ice_rink"]${W};
  nwr["leisure"="sauna"]${W};
  nwr["sport"="climbing"]["leisure"~"sports_centre|fitness_centre"]${W};
  nwr["sport"="climbing"]["amenity"!~"."]["tourism"!~"."]${W};
  nwr["sport"="karting"]${W};
  nwr["sport"~"laser_tag|paintball|airsoft"]${W};
  nwr["amenity"="cinema"]${W};
  nwr["amenity"="planetarium"]${W};
  nwr["tourism"="museum"]["wikidata"]${W};
  nwr["tourism"="attraction"]["wikidata"]${W};
  nwr["historic"="castle"]["wikidata"]${W};
  nwr["natural"="cave_entrance"]["tourism"]${W};
  nwr["tourism"="attraction"]["name"~"klimbos|klimpark|accrobranche|forêt aventure|parc aventure|high ropes|hochseilgarten|kletterwald|adventure park|escape|lasergame|laser game|karting|indoor|trampolin",i]${W};
`;

// tiles of 0.9 x 1.2 degrees over the band; a tile is used when its centre is within 130 km of a Belgian town
const TILES = [];
for (let s = 48.8; s < 52.3; s += 0.9) {
  for (let w = 1.5; w < 7.7; w += 1.2) {
    const [cs, cw] = [s + 0.45, w + 0.6];
    if (PLACES.some(([la, lo]) => Math.abs(la - cs) < 1.5 && km(cs, cw, la, lo) <= 130)) TILES.push([s, w, Math.min(s + 0.9, 52.3), Math.min(w + 1.2, 7.7)]);
  }
}

const query = ([s, w, n, e]) => `[out:json][timeout:120][bbox:${s.toFixed(3)},${w.toFixed(3)},${n.toFixed(3)},${e.toFixed(3)}];\n(${UNION});\nout center tags;`;

async function run(tile) {
  const body = new URLSearchParams({ data: query(tile) });
  let lastErr = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const mirror = MIRRORS[attempt % MIRRORS.length];
    try {
      const res = await fetch(mirror, { method: "POST", body, headers: { "user-agent": "VIBINBot/1.0 (+https://vibin.be; catalogue coverage)" }, signal: AbortSignal.timeout(150_000) });
      if (!res.ok) { lastErr = `${mirror} -> ${res.status}`; await new Promise((r) => setTimeout(r, 6000 * (attempt + 1))); continue; }
      const json = await res.json();
      // Overpass answers 200 with an empty list and a "remark" when it ran out of time or memory: that is a failure, not "nothing found"
      if (json.remark && /error|timed out|out of memory/i.test(json.remark)) { lastErr = `${mirror}: ${String(json.remark).slice(0, 80)}`; await new Promise((r) => setTimeout(r, 6000 * (attempt + 1))); continue; }
      return (json.elements ?? []).map((el) => ({ osm: `${el.type}/${el.id}`, lat: el.lat ?? el.center?.lat, lng: el.lon ?? el.center?.lon, tags: el.tags ?? {} })).filter((x) => x.lat != null && x.tags.name);
    } catch (e) {
      lastErr = `${mirror}: ${String(e?.message ?? e).slice(0, 80)}`;
      await new Promise((r) => setTimeout(r, 6000 * (attempt + 1)));
    }
  }
  throw new Error(`tile ${tile.map((x) => x.toFixed(1)).join(",")}: ${lastErr}`);
}

const all = [];
const seen = new Set();
console.log(`tiles: ${TILES.length}`);
let i = 0;
for (const tile of TILES) {
  let got;
  try { got = await run(tile); } catch (e) { console.log(`FAILED ${e.message}`); continue; }
  let n = 0;
  for (const x of got) if (!seen.has(x.osm)) { seen.add(x.osm); all.push(x); n++; }
  console.log(`${++i}/${TILES.length} tile ${tile.map((x) => x.toFixed(1)).join(",")}: ${n}`);
  fs.writeFileSync(OUT, JSON.stringify(all));
}
console.log("total", all.length);
