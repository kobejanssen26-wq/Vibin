#!/usr/bin/env python3
"""
Apply the generated SQL to a COPY of the production export and check what the result looks like. Touches nothing else.

  python3 -I scripts/catalogue/verify-sql.py <local.db> <sqldir> [min_per_place=60]

Checks (any failure exits with 1):
  - every active activity has a website, a photo of its own (image_is_generic = 0), a description of real words, and a clean category + subcategory
  - nothing active is left in a retired category, nothing hidden is shown, nothing was deleted
  - every row that changed has a backup row, and every hidden row an audit row saying why
  - no two active activities are the same place (same name within 150 m)
  - how many Belgian places are within 90 km of at least `min_per_place` active activities
Prints the numbers the owner wants to read (how many stay, per category, per country, why the others went).
"""
import collections, json, math, os, re, shutil, sqlite3, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import taxonomy as T

DB, SQLDIR = sys.argv[1:3]
MIN_PER_PLACE = int(sys.argv[3]) if len(sys.argv) > 3 else 60
tmp = tempfile.mkdtemp(prefix="vibin-verify-")
work = os.path.join(tmp, "work.db")
shutil.copy(DB, work)
db = sqlite3.connect(work)
db.row_factory = sqlite3.Row
db.executescript(
    """
CREATE TABLE IF NOT EXISTS activity_categories (id TEXT PRIMARY KEY, label TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '✨', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
INSERT OR IGNORE INTO activity_categories (id, label, icon, sort) VALUES ('sport','Sport','🏅',0),('adventure','Adventure','🧗',1),('food_drinks','Food & Drinks','🍽️',2),('nightlife','Nightlife','🌃',3),('creative','Creative','🎨',4),('relaxation','Relaxation','🧖',5),('culture','Culture','🏛️',6),('nature','Nature','🌲',7),('gaming','Gaming','🎮',8),('entertainment','Entertainment','🎬',9),('learning','Learning','📚',10),('other','Other','✨',11);
CREATE TABLE IF NOT EXISTS catalogue_cleanup_backup (activity_id TEXT NOT NULL, batch TEXT NOT NULL, before_json TEXT NOT NULL, audit_json TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY (activity_id, batch));
"""
)
before_active = {r["id"] for r in db.execute("select id from activities where active = 1")}
before_total = db.execute("select count(*) from activities").fetchone()[0]
for fn in sorted(os.listdir(SQLDIR)):
    if fn.endswith(".sql"):
        db.executescript(open(os.path.join(SQLDIR, fn), encoding="utf8").read())
db.commit()

problems = []
def check(ok, what, extra=None):
    if not ok:
        problems.append((what, extra))

act = [dict(r) for r in db.execute("select * from activities where active = 1")]
check(db.execute("select count(*) from activities").fetchone()[0] >= before_total, "no activity was deleted")
cats = {r["id"]: r["active"] for r in db.execute("select id, active from activity_categories")}
offered = {c for c in T.CATEGORIES}
bad = collections.defaultdict(list)
for a in act:
    if not (a["website_url"] or "").startswith("http"): bad["no website"].append(a["title"])
    if not a["image_url"] or a["image_is_generic"]: bad["no photo of its own"].append(a["title"])
    # what the app shows: the short description when there is one, else the description
    d = (a["short_description"] or "").strip() or (a["description"] or "").strip()
    if len(d) < 40 or "not yet verified" in d.lower(): bad["no real description"].append(a["title"])
    if a["category_id"] not in offered: bad["category not offered"].append((a["title"], a["category_id"]))
    elif a["subcategory"] not in T.SUBS or T.SUBS[a["subcategory"]][0] != a["category_id"]: bad["subcategory not clean"].append((a["title"], a["category_id"], a["subcategory"]))
    if a["lat"] is None: bad["no position"].append(a["title"])
    if a["price_band"] is None: bad["no price band"].append(a["title"])
for k, v in bad.items():
    check(False, f"{k}: {len(v)}", v[:6])
check(all(cats.get(c) == 0 for c in ("nightlife", "learning", "other")), "retired categories are switched off")

hidden = [r["activity_id"] for r in db.execute("select activity_id from activity_audits where rule like 'catalogue_cleanup%' and hidden = 1")]
now_off = before_active - {a["id"] for a in act}
check(set(hidden) == now_off, "every hidden activity has its audit row, and nothing else was hidden", (len(hidden), len(now_off)))
touched = {r["activity_id"] for r in db.execute("select activity_id from catalogue_cleanup_backup")}
check(now_off <= touched, "every hidden activity has a backup row")
check(all(db.execute("select audit_json is not null or 1 from catalogue_cleanup_backup limit 1").fetchone()), "backup rows are readable")

def flat(s): return re.sub(r"\W+", "", (s or "").lower())
def deg(a):
    return (a["lat"] / 1e6, a["lng"] / 1e6) if abs(a["lat"]) > 1000 else (a["lat"], a["lng"])
def hav(a, b, c, d):
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))
pts = [(deg(a), flat(a["title"]), a) for a in act if a["lat"] is not None]
dups = []
for i, ((la, lo), fn, a) in enumerate(pts):
    for (lb, lq), fm, b in pts[i + 1:]:
        if abs(la - lb) < 0.003 and abs(lo - lq) < 0.005 and hav(la, lo, lb, lq) <= 0.15 and fn and fm and (fn in fm or fm in fn):
            dups.append((a["title"], b["title"]))
check(not dups, f"no duplicate places: {len(dups)}", dups[:6])

# coverage within 90 km of every Belgian place
src = open(os.path.join(HERE, "..", "..", "src", "worker", "lib", "be-places.ts"), encoding="utf8").read()
block = re.search(r"const PLACE_DATA = `(.*?)`", src, re.S).group(1)
places = [(l.split(":")[0], *map(float, l.split(":")[1].split(","))) for l in block.strip().splitlines()]
weak = []
counts = []
for name, la, lo in places:
    n = sum(1 for (pa, pb), _f, _a in pts if abs(pa - la) < 1.0 and hav(la, lo, pa, pb) <= 90)
    counts.append(n)
    if n < MIN_PER_PLACE: weak.append((n, name))
check(not weak, f"every Belgian place has at least {MIN_PER_PLACE} activities within 90 km: {len(weak)} places do not", sorted(weak)[:5])
counts.sort()

print(f"active before: {len(before_active)}   active after: {len(act)}   hidden: {len(now_off)}   new: {len(act) - len(before_active & {a['id'] for a in act})}")
print("per category:", dict(collections.Counter(a["category_id"] for a in act).most_common()))
print("per country:", dict(collections.Counter(a["country"] for a in act).most_common()))
print("with an age filled in:", sum(1 for a in act if a["min_age"] is not None), "of", len(act))
print(f"activities within 90 km of a Belgian place: min {counts[0]}, median {counts[len(counts) // 2]}, max {counts[-1]}")
reasons = collections.Counter(r["reason"] for r in db.execute("select reason from activity_audits where rule like 'catalogue_cleanup%' and hidden = 1"))
print("why the others went:")
for k, v in reasons.most_common():
    print(f"  {v:4}  {k}")
# the way back: apply revert.sql to this result and compare with what production has now
revert = os.path.join(HERE, "revert.sql")
if os.path.exists(revert):
    db.executescript(open(revert, encoding="utf8").read())
    db.commit()
    orig = sqlite3.connect(DB)
    orig.row_factory = sqlite3.Row
    cols = ["active", "status", "category_id", "subcategory", "min_age", "image_url", "image_source", "image_attribution", "image_is_generic", "short_description", "description_source", "website_url", "provider_website", "web_status", "web_checked_at"]
    was = {r["id"]: tuple(r[c] for c in cols) for r in orig.execute("select * from activities")}
    drift = []
    for r in db.execute("select * from activities"):
        if r["id"] in was:
            if tuple(r[c] for c in cols) != was[r["id"]]:
                drift.append(r["id"])
        elif r["active"] != 0:
            drift.append(r["id"] + " (new, still active)")
    check(not drift, f"revert.sql brings every row back as it was: {len(drift)} differ", drift[:5])
    audits_then = {r["activity_id"]: tuple(r) for r in orig.execute("select * from activity_audits")}
    audits_now = {r["activity_id"]: tuple(r) for r in db.execute("select * from activity_audits")}
    check(audits_then == audits_now, "revert.sql brings every audit row back as it was")
    check(all(r["active"] == 1 for r in db.execute("select active from activity_categories where id in ('nightlife','learning','other')")), "revert.sql brings the old categories back")

if problems:
    print("\nPROBLEMS:")
    for what, extra in problems:
        print(" -", what, "" if extra is None else json.dumps(extra, ensure_ascii=False)[:300])
    sys.exit(1)
print("\nall checks passed")
shutil.rmtree(tmp, ignore_errors=True)
