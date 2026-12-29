#!/usr/bin/env node
/**
 * Country, town, street and postcode of a list of points, from Nominatim (OpenStreetMap), politely: one request a second, a real user agent.
 * Read-only. Only used for the shortlist of new activities, never for people.
 *
 *   node scripts/catalogue/geocode.mjs <in.json> <out.json>      in: [{osm, lat, lng, ...}]  out: the same plus {geo: {country, city, street, postcode}}
 */
import fs from "node:fs";
const [IN, OUT] = process.argv.slice(2, 4);
const rows = JSON.parse(fs.readFileSync(IN, "utf8"));
const done = fs.existsSync(OUT) ? new Map(JSON.parse(fs.readFileSync(OUT, "utf8")).map((r) => [r.osm, r])) : new Map();
const out = [];
let n = 0;
for (const r of rows) {
  if (done.get(r.osm)?.geo) { out.push(done.get(r.osm)); continue; }
  let geo = null;
  for (let attempt = 0; attempt < 3 && !geo; attempt++) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${r.lat}&lon=${r.lng}&zoom=18&addressdetails=1&accept-language=en`;
      const res = await fetch(url, { headers: { "user-agent": "VIBINBot/1.0 (+https://vibin.be; catalogue accuracy check)" }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429) { await new Promise((x) => setTimeout(x, 5000)); continue; }
      if (!res.ok) break;
      const a = (await res.json()).address ?? {};
      geo = {
        country: (a.country_code ?? "").toUpperCase(),
        city: a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? "",
        street: [a.road, a.house_number].filter(Boolean).join(" "),
        postcode: a.postcode ?? "",
      };
    } catch { /* retry */ }
    await new Promise((x) => setTimeout(x, 1100));
  }
  out.push({ ...r, geo });
  if (++n % 25 === 0) { console.log(`${n}/${rows.length}`); fs.writeFileSync(OUT, JSON.stringify(out)); }
  await new Promise((x) => setTimeout(x, 1100));
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log("done", out.length, "without address:", out.filter((r) => !r.geo).length);
