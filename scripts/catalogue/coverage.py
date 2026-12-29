#!/usr/bin/env python3
"""
How well do the kept activities cover Belgium within a radius? (read-only)

  python3 -I scripts/catalogue/coverage.py <local.db> <plan.json> [radius_km=90] [additions.json]

Every Belgian locality of src/worker/lib/be-places.ts (about 2,700) is treated as a possible home. For each one: how many kept activities, and of how
many of the nine categories, lie within the radius. Prints the weakest places, so a gap shows up as a name and a number, not a feeling.
"""
import json, math, os, re, sqlite3, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import taxonomy as T

DB, PLAN = sys.argv[1:3]
R = float(sys.argv[3]) if len(sys.argv) > 3 else 90.0
HERE = os.path.dirname(os.path.abspath(__file__))
places_ts = open(os.path.join(HERE, "..", "..", "src", "worker", "lib", "be-places.ts"), encoding="utf8").read()
block = re.search(r"const PLACE_DATA = `(.*?)`", places_ts, re.S).group(1)
places = []
for line in block.strip().splitlines():
    name, ll = line.split(":", 1)
    lat, lng = (float(x) for x in ll.split(","))
    places.append((name, lat, lng))

plan = json.load(open(PLAN))
keep = {p["id"]: p for p in plan if p["keep"]}
db = sqlite3.connect(DB)
pts = []
for r in db.execute("select id, lat, lng, country from activities"):
    if r[0] in keep and r[1] is not None:
        # lat/lng may be stored scaled (x1e6) in this schema
        lat, lng = r[1], r[2]
        if abs(lat) > 1000:
            lat, lng = lat / 1e6, lng / 1e6
        pts.append((lat, lng, keep[r[0]]["category"], r[3]))

# optional: new activities that are about to be added (each with lat, lng and subcategory); rescues of existing rows are not counted twice
if len(sys.argv) > 4:
    extra = json.load(open(sys.argv[4]))
    have_ids = set(keep)
    n_new = 0
    for e in extra:
        if e.get("existing") in have_ids:
            continue
        pts.append((e["lat"], e["lng"], T.SUBS[e["subcategory"]][0], e.get("country")))
        n_new += 1
    print(f"(with {n_new} additions)")

def hav(a, b, c, d):
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

rows = []
for name, la, lo in places:
    n = 0
    cats = collections.Counter()
    for (a, b, cat, _c) in pts:
        if abs(a - la) > R / 111 + 0.1:
            continue
        if hav(la, lo, a, b) <= R:
            n += 1
            cats[cat] += 1
    rows.append((n, len(cats), name, la, lo, cats))
rows.sort()
ns = [r[0] for r in rows]
print(f"activities with a position: {len(pts)}; localities: {len(places)}; radius {R:g} km")
print("count within radius: min %d  p5 %d  median %d  max %d" % (ns[0], ns[len(ns) // 20], ns[len(ns) // 2], ns[-1]))
print("localities with fewer than 20 within the radius:", sum(1 for n in ns if n < 20), " fewer than 40:", sum(1 for n in ns if n < 40))
print("weakest places:")
for n, nc, name, la, lo, cats in rows[:15]:
    print(f"  {n:4} activities, {nc} categories   {name} ({la:.2f},{lo:.2f})")
missing = collections.Counter()
for n, nc, name, la, lo, cats in rows:
    for c in ("sport", "adventure", "gaming", "entertainment", "creative", "relaxation", "culture", "nature", "food_drinks"):
        if cats[c] == 0:
            missing[c] += 1
print("localities with NO activity of the category within the radius:", dict(missing))
