#!/usr/bin/env python3
"""
Put the vetted, geocoded, described candidates together into what build-sql.py needs. Read-only.

  python3 -I scripts/catalogue/add-border.py <local.db> <geocoded.json> <desc.json> <additions.json> <rescues.json> [plan.json]

  geocoded.json  candidates that passed border-vet.py, each with {geo: {country, city, street, postcode}}
  desc.json      {"new": {osm: {description, subcategory, name}}, "rescued": {existing_id: description}}  (written by hand from the sites' own words)

A picture that appears on venues in different towns (a chain's brand picture) or on a stock site is not a picture of the venue itself: the candidates
that carry it are dropped (when plan.json is given, the pictures the existing activities will keep count as well).

A candidate that turns out to be an activity we already have (same place within 250 m, same name) is not added twice: when that row is not kept
yet it becomes a RESCUE (it gets the website and the photo), otherwise it is skipped.
"""
import json, os, re, sqlite3, sys
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import taxonomy as T

DB, GEO, DESC, OUT_ADD, OUT_RES = sys.argv[1:6]
PLAN = sys.argv[6] if len(sys.argv) > 6 else None
ALLOWED = {"BE", "NL", "DE", "LU", "FR"}
geo = json.load(open(GEO))
desc = json.load(open(DESC))
db = sqlite3.connect(DB)
db.row_factory = sqlite3.Row
rows = [dict(r) for r in db.execute("select id, title, lat, lng, active from activities")]

def flat(s):
    return re.sub(r"\W+", "", (s or "").lower())

def km(a, b, c, d):
    import math
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

def existing_near(c):
    fn = flat(c["name"])
    for r in rows:
        if r["lat"] is None:
            continue
        la, lo = (r["lat"] / 1e6, r["lng"] / 1e6) if abs(r["lat"]) > 1000 else (r["lat"], r["lng"])
        if abs(la - c["lat"]) < 0.004 and abs(lo - c["lng"]) < 0.006 and km(la, lo, c["lat"], c["lng"]) <= 0.25:
            fr = flat(r["title"])
            if fr and fn and (fr in fn or fn in fr):
                return r["id"]
    return None

def host(u):
    return urlsplit(u).netloc.replace("www.", "")

adds, rescues, skipped = [], {}, []
for c in geo:
    g = c.get("geo") or {}
    img = c["image"]
    image = {"url": img["url"], "source": f"Official website ({host(c['finalUrl'] or c['website'])})"}
    if c["existing"]:
        d = desc["rescued"].get(c["existing"])
        rescues[c["existing"]] = {"website": c["website"], "image": image, **({"description": d} if d else {})}
        continue
    info = desc["new"].get(c["osm"])
    if not info:
        skipped.append((c["name"], "not accepted"))
        continue
    if g.get("country") not in ALLOWED:
        skipped.append((c["name"], f"country {g.get('country')!r}"))
        continue
    dup = existing_near(c)
    if dup:
        rescues[dup] = {"website": c["website"], "image": image, "description": info["description"]}
        continue
    sub = info["subcategory"]
    assert sub in T.SUBS, sub
    adds.append({
        "osm": c["osm"], "name": info["name"], "subcategory": sub, "website": c["website"], "description": info["description"], "lat": c["lat"], "lng": c["lng"],
        "country": g["country"], "city": c.get("city") or g.get("city") or "", "street": c.get("street") or g.get("street") or "", "postcode": c.get("postcode") or g.get("postcode") or "",
        "image": image, "existing": None,
    })
# ---- the "picture of the venue itself" rule, across everything that is about to be shown ----
STOCK = re.compile(r"pexels|unsplash|shutterstock|istockphoto|depositphotos|adobestock|stock[-_ ]?photo|pixabay|freepik|gettyimages", re.I)
def town(s):
    return re.sub(r"\W+", "", (s or "").lower())
users = {}  # picture url -> [(label, town)]
if PLAN:
    existing_url = {r["id"]: r for r in db.execute("select id, city, image_url, image_is_generic from activities")}
    for p in json.load(open(PLAN)):
        r = existing_url.get(p["id"])
        if r is None or not p["keep"]:
            continue
        url = r["image_url"] if (r["image_url"] and not r["image_is_generic"]) else (p["image"][0] if p.get("image") else None)
        if url:
            users.setdefault(url, []).append((p["title"], town(r["city"])))
for a in adds:
    users.setdefault(a["image"]["url"], []).append((a["name"], town(a["city"])))
city_of_existing = {r["id"]: r["city"] for r in db.execute("select id, city from activities")}
for aid, rc in rescues.items():
    users.setdefault(rc["image"]["url"], []).append((aid, town(city_of_existing.get(aid))))
bad_urls = {u for u, v in users.items() if STOCK.search(u) or len({t for _n, t in v}) > 1}
dropped = [a["name"] for a in adds if a["image"]["url"] in bad_urls]
adds = [a for a in adds if a["image"]["url"] not in bad_urls]
dropped += [aid for aid, rc in rescues.items() if rc["image"]["url"] in bad_urls]
rescues = {aid: rc for aid, rc in rescues.items() if rc["image"]["url"] not in bad_urls}
if dropped:
    print(f"dropped, the picture is a stock or chain picture ({len(dropped)}):", "; ".join(dropped[:20]))

json.dump(adds, open(OUT_ADD, "w"), ensure_ascii=False, indent=1)
json.dump(rescues, open(OUT_RES, "w"), ensure_ascii=False, indent=1)
print(f"new activities: {len(adds)}  rescues: {len(rescues)}  skipped: {len(skipped)}")
for n, why in skipped[:15]:
    print("  skipped:", n, "-", why)
import collections
print("by country:", dict(collections.Counter(a["country"] for a in adds)))
