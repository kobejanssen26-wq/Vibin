#!/usr/bin/env python3
"""
From the raw OpenStreetMap candidates around Belgium to an ORDERED shortlist that fills the thin places first (read-only).

  python3 -I scripts/catalogue/border-select.py <local.db> <plan.json> <border-raw.json> <out.json> [target=100] [max=400]

1. keep what lies within 90 km of a Belgian locality (be-places.ts) with a name and a website (Belgium included: a place that is in the catalogue but
   was dropped for lack of a website is a RESCUE: OpenStreetMap may know its website by now);
2. say what it is (a canonical subcategory, from the OpenStreetMap tags), and drop what is no activity (casinos, clubs, schools, associations);
3. pick greedily: the candidate that helps the most Belgian places that still have fewer than <target> activities within 90 km goes first.
The shortlist is then checked one by one (website alive, a photo of its own, a real description) before anything is added.
"""
import json, math, os, re, sqlite3, sys, collections
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import taxonomy as T

DB, PLAN, RAW, OUT = sys.argv[1:5]
TARGET = int(sys.argv[5]) if len(sys.argv) > 5 else 100
MAXN = int(sys.argv[6]) if len(sys.argv) > 6 else 400
R = 90.0

src = open(os.path.join(HERE, "..", "..", "src", "worker", "lib", "be-places.ts"), encoding="utf8").read()
block = re.search(r"const PLACE_DATA = `(.*?)`", src, re.S).group(1)
places = [(l.split(":")[0], *map(float, l.split(":")[1].split(","))) for l in block.strip().splitlines()]

def hav(a, b, c, d):
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

# --- current coverage (kept activities of the plan) ---
keep = {p["id"] for p in json.load(open(PLAN)) if p["keep"]}
cur = []
for r in sqlite3.connect(DB).execute("select id, lat, lng from activities"):
    if r[0] in keep and r[1] is not None:
        a, b = (r[1] / 1e6, r[2] / 1e6) if abs(r[1]) > 1000 else (r[1], r[2])
        cur.append((a, b))
# existing rows by their OpenStreetMap id (external_id "osm-<kind>-<n|w|r><id>"), and the ones the plan keeps
existing, kept_pts = {}, []
for r in sqlite3.connect(DB).execute("select id, external_id, title, lat, lng from activities"):
    m = re.match(r"osm-.*-([nwr])(\d+)$", r[1] or "")
    if m:
        existing[{"n": "node", "w": "way", "r": "relation"}[m.group(1)] + "/" + m.group(2)] = r[0]
    if r[0] in keep and r[3] is not None:
        a, b = (r[3] / 1e6, r[4] / 1e6) if abs(r[3]) > 1000 else (r[3], r[4])
        kept_pts.append((a, b, re.sub(r"\W+", "", (r[2] or "").lower())))
have = []
for name, la, lo in places:
    have.append(sum(1 for a, b in cur if abs(a - la) < 1.0 and hav(la, lo, a, b) <= R))
print("places below target before:", sum(1 for h in have if h < TARGET), "of", len(places), " (target", TARGET, ")")

# --- what is it ---
NOT = re.compile(r"\b(casino|spielhalle|spielothek|spielautomat|wettb[uü]ro|paris sportifs|pmu|loterie|lotto|e\.?v\.?|verein|association|asbl|vzw|club|schule|school|ecole|école|universit|kindergarten|crèche|b[uü]ro|ferienwohnung|hotel|camping|reisemobil|gasthof|pension)\b", re.I)
def sub_of(t):
    tour, leis, sport, am = t.get("tourism"), t.get("leisure"), t.get("sport", ""), t.get("amenity")
    if tour in ("zoo", "aquarium"): return "Zoos & animal parks"
    if tour == "theme_park": return "Theme parks"
    if leis == "water_park": return "Swimming & water parks"
    if leis == "bowling_alley": return "Bowling"
    if leis == "miniature_golf": return "Mini-golf"
    if leis == "escape_game": return "Escape rooms"
    if leis == "trampoline_park": return "Trampoline & indoor sports"
    if leis == "amusement_arcade": return "VR & arcade"
    if leis == "indoor_play": return "Indoor playgrounds"
    if leis == "ice_rink": return "Ice skating"
    if leis == "sauna": return "Spa & sauna"
    if "climbing" in sport: return "Climbing & bouldering"
    if "karting" in sport: return "Karting"
    if re.search(r"laser_tag|paintball|airsoft", sport): return "Paintball, airsoft & laser game"
    if am == "cinema": return "Cinema"
    if am == "planetarium": return "Science & planetariums"
    if tour == "museum": return "Museums"
    if t.get("historic") == "castle": return "Castles & abbeys"
    if t.get("natural") == "cave_entrance": return "Caves"
    if tour == "attraction":
        s = T.classify(None, t.get("name", ""), "")
        return s if s else "Family attractions"
    return None

def norm_site(t):
    u = (t.get("website") or t.get("contact:website") or "").strip()
    if not u: return None
    if not re.match(r"^https?://", u, re.I): u = "https://" + u
    try:
        p = urlsplit(u)
        if not p.netloc or "." not in p.netloc: return None
        if re.search(r"(facebook|instagram|tripadvisor|booking\.com|google\.|wikipedia|youtube|linktr\.ee|yelp|airbnb)", p.netloc, re.I): return None
        return u
    except Exception:
        return None

raw = json.load(open(RAW))
cands, seen = [], set()
for x in raw:
    t = x["tags"]
    site = norm_site(t)
    if not site: continue
    name = t.get("name", "").strip()
    if not name or NOT.search(name): continue
    if t.get("gambling") == "yes": continue
    sub = sub_of(t)
    if not sub or sub not in T.SUBS: continue
    # inside the 90 km band?
    la, lo = x["lat"], x["lng"]
    near = min((hav(la, lo, pa, pb) for _n, pa, pb in places if abs(pa - la) < 1.2 and abs(pb - lo) < 1.8), default=999)
    if near > R: continue
    key = (re.sub(r"\W+", "", name.lower()), round(la, 3), round(lo, 3))
    if key in seen: continue
    seen.add(key)
    ex = existing.get(x["osm"])
    if ex and ex in keep: continue  # already in the catalogue and kept
    if not ex:
        flat = re.sub(r"\W+", "", name.lower())
        if any(abs(a - la) < 0.002 and abs(b - lo) < 0.003 and (flat in n or n in flat) for a, b, n in kept_pts if n and flat): continue  # the same place under another id
    cands.append({
        "osm": x["osm"], "existing": ex, "lat": la, "lng": lo, "name": name, "website": site, "subcategory": sub, "category": T.SUBS[sub][0],
        "city": t.get("addr:city") or t.get("addr:village") or t.get("addr:town") or "", "street": ((t.get("addr:street") or "") + " " + (t.get("addr:housenumber") or "")).strip(),
        "postcode": t.get("addr:postcode", ""), "opening_hours": t.get("opening_hours", ""), "wikidata": t.get("wikidata", ""), "distToBE": round(near, 1),
        "phone": t.get("phone") or t.get("contact:phone") or "",
    })
print("candidates in the band with a website:", len(cands), " of which rescues of dropped rows:", sum(1 for c in cands if c["existing"]))
print(" by subcategory:", collections.Counter(c["subcategory"] for c in cands).most_common(12))

if os.environ.get("DUMP_ALL"):  # every candidate in the band, before the greedy pick (for looking at what else there is)
    json.dump(cands, open(os.environ["DUMP_ALL"], "w"), ensure_ascii=False)

# --- which Belgian places does each candidate help ---
idx = []
for c in cands:
    near = [i for i, (_n, pa, pb) in enumerate(places) if abs(pa - c["lat"]) < 1.2 and abs(pb - c["lng"]) < 1.8 and hav(c["lat"], c["lng"], pa, pb) <= R]
    idx.append(near)
chosen = [i for i, c in enumerate(cands) if c["existing"]]  # every rescue is looked at (cheap), whatever it adds to the coverage
for i in chosen:
    for j in idx[i]: have[j] += 1
alive = set(range(len(cands))) - set(chosen)
while len(chosen) < MAXN and alive:
    best, bs = None, 0.0
    for i in alive:
        s = sum(max(0, TARGET - have[j]) for j in idx[i])
        s *= 1.4 if cands[i]["wikidata"] else 1.0
        if s > bs: best, bs = i, s
    if best is None or bs <= 0: break
    chosen.append(best)
    alive.discard(best)
    for j in idx[best]: have[j] += 1
print("shortlist:", len(chosen), "| places still below target after adding them all:", sum(1 for h in have if h < TARGET))
out = [dict(cands[i], helps=len(idx[i])) for i in chosen]
json.dump(out, open(OUT, "w"), ensure_ascii=False, indent=1)
print(" by subcategory:", collections.Counter(c["subcategory"] for c in out).most_common(8))
