#!/usr/bin/env python3
"""
Turns the catalogue plan into SQL files that can be applied to production (and to a copy of it first, to check). Writes only into <outdir>.

  python3 -I scripts/catalogue/build-sql.py <local.db> <plan.json> <overrides.json> <additions.json> <outdir> [batch=2026-12]

  overrides.json  {"hide": {id: reason}, "keep": {id: note}, "category": {id: [category, subcategory]}, "description": {id: text}, "min_age": {id: n},
                   "rescue": {id: {"website": url, "image": {"url": ..., "source": ...}}}}
                  (hand decisions on top of plan.py: they win. A "rescue" is an activity that was dropped for lack of a website, whose website has been
                   found since: it is kept, gets the website and the photo of that site.)
  additions.json  vetted new activities (see add-border.py), each with a photo of its own and a real description

The files, applied in this order with `wrangler d1 execute vibin-db --remote --file=...`:
  01_backup.sql      every row that is about to change is copied into catalogue_cleanup_backup first (and its audit row): the way back
  02_hide.sql        what is not an activity / has no photo of its own / has no website: active = 0, with an audit row saying why (nothing is deleted)
  03_update.sql      the clean categories and subcategories, ages, photos found on the venues' own websites, descriptions
  04_additions.sql   new activities around the border
  05_categories.sql  the retired categories are switched off, the food label says what it is now
"""
import collections, json, os, re, sqlite3, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import taxonomy as T

DB, PLAN, OVR, ADD, OUT = sys.argv[1:6]
BATCH = sys.argv[6] if len(sys.argv) > 6 else "2026-12"
RULE = "catalogue_cleanup_" + BATCH.replace("-", "_")
os.makedirs(OUT, exist_ok=True)


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return repr(round(v, 6))
    return "'" + re.sub(r"\s+", " ", str(v)).strip().replace("'", "''") + "'"


def ids(xs):
    return ", ".join(lit(x) for x in xs)


def chunks(xs, n):
    for i in range(0, len(xs), n):
        yield xs[i : i + n]


REASON = {
    "no photo of its own": ("No photo of the venue itself could be found (its own website or Google), so it is not shown.", ["photo_missing"]),
    "no website": ("No website could be found to confirm it exists and to take a photo from.", ["website_missing"]),
    "website is dead": ("Its website no longer works.", ["website_dead"]),
    "nothing real to say about it": ("Nothing real is known about it yet (only an automatic placeholder).", ["description_bare"]),
    "gambling": ("A casino or betting place, not an outing for friends.", ["not_an_activity"]),
    "shop": ("A shop, not an activity.", ["not_an_activity"]),
    "club you must join": ("A club or association you have to join, not something to book for one outing.", ["not_an_activity"]),
    "municipal or hall": ("A municipal sports hall or open facility, not a bookable activity.", ["not_an_activity"]),
    "fitness or beauty": ("Fitness, yoga or beauty care, not a group outing.", ["not_an_activity"]),
    "hire hall or venue": ("An events or hire venue, not an activity.", ["not_an_activity"]),
    "restaurant, merchant or café, not an experience": ("A restaurant, café or wine merchant: VIBIN lists experiences (tours, tastings, workshops), not places to eat or buy.", ["not_an_activity"]),
    "no visit, tasting or workshop to book": ("Nothing to book (no tour, tasting or workshop): not an activity.", ["not_an_activity"]),
    "a game shop, not a place to play": ("A game shop, not a place where you can play.", ["not_an_activity"]),
    "a club for members, not a place to book": ("A club for members, not a place to book for one outing.", ["not_an_activity"]),
    "a swimming school or municipal pool": ("A swimming school or municipal pool, not a leisure outing.", ["not_an_activity"]),
    "not an activity (club, bar, market, event hall, …)": ("Not an activity a group can book as an outing (club, bar, market, event hall, …).", ["not_an_activity"]),
}

db = sqlite3.connect(DB)
db.row_factory = sqlite3.Row
rows = {r["id"]: dict(r) for r in db.execute("select * from activities")}
plan = {p["id"]: p for p in json.load(open(PLAN))}
ovr = json.load(open(OVR)) if os.path.exists(OVR) else {}
adds = json.load(open(ADD)) if os.path.exists(ADD) else []

hide, keep = {}, {}
for aid, p in plan.items():
    if aid not in rows:
        continue
    if aid in ovr.get("hide", {}):
        hide[aid] = ([ovr["hide"][aid]], ["manual"])
    elif p["keep"] or aid in ovr.get("keep", {}) or aid in ovr.get("rescue", {}):
        keep[aid] = p
    else:
        first = p["why"][0] if p["why"] else "not an activity (club, bar, market, event hall, …)"
        text, issues = REASON.get(first, (f"Not shown: {first}.", ["not_an_activity"]))
        hide[aid] = ([text], issues)

# ---------- 01 backup ----------
touched = sorted(set(hide) | set(keep))
with open(f"{OUT}/01_backup.sql", "w", encoding="utf8") as f:
    f.write(f"-- A copy of every row this clean-up can change (batch {BATCH}), and its audit row: the way back (see scripts/catalogue/revert.sql).\n")
    for part in chunks(touched, 120):
        f.write(
            "INSERT OR IGNORE INTO catalogue_cleanup_backup (activity_id, batch, before_json, audit_json)\n"
            f"SELECT a.id, {lit(BATCH)},\n"
            "  json_object('active', a.active, 'status', a.status, 'category_id', a.category_id, 'subcategory', a.subcategory, 'min_age', a.min_age,\n"
            "              'image_url', a.image_url, 'image_source', a.image_source, 'image_attribution', a.image_attribution, 'image_is_generic', a.image_is_generic,\n"
            "              'short_description', a.short_description, 'description_source', a.description_source, 'website_url', a.website_url, 'provider_website', a.provider_website,\n"
            "              'web_status', a.web_status, 'web_checked_at', a.web_checked_at, 'updated_at', a.updated_at),\n"
            "  (SELECT json_object('outcome', x.outcome, 'rule', x.rule, 'reason', x.reason, 'confidence', x.confidence, 'issues', x.issues, 'duplicate_of', x.duplicate_of,\n"
            "                      'hidden', x.hidden, 'previous_active', x.previous_active, 'previous_status', x.previous_status, 'source', x.source, 'decided_by', x.decided_by,\n"
            "                      'audited_at', x.audited_at) FROM activity_audits x WHERE x.activity_id = a.id)\n"
            f"FROM activities a WHERE a.id IN ({ids(part)});\n"
        )

# ---------- 02 hide ----------
with open(f"{OUT}/02_hide.sql", "w", encoding="utf8") as f:
    f.write("-- Hidden, not deleted: active = 0, and an audit row that says why. Put back with scripts/catalogue/revert.sql or Admin -> Catalogue quality.\n")
    hidden_ids = sorted(hide)
    for part in chunks(hidden_ids, 150):
        f.write(f"UPDATE activities SET active = 0, updated_at = unixepoch() WHERE id IN ({ids(part)});\n")
    for aid in hidden_ids:
        reasons, issues = hide[aid]
        r = rows[aid]
        f.write(
            "INSERT OR REPLACE INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at) "
            f"VALUES ({lit(aid)}, 'exclude', {lit(RULE)}, {lit(' '.join(reasons))}, 'high', {lit(json.dumps(issues))}, NULL, 1, {lit(r['active'])}, {lit(r['status'])}, 'rules', NULL, unixepoch());\n"
        )

# ---------- 03 update ----------
by_cat = collections.defaultdict(list)
by_age = collections.defaultdict(list)
photos, descs, rescues = [], [], []
for aid, p in keep.items():
    r = rows[aid]
    cat, sub = (ovr.get("category", {}).get(aid) or [p["category"], p["subcategory"]])
    if sub not in T.SUBS:
        raise SystemExit(f"{aid}: unknown subcategory {sub!r}")
    if (r["category_id"], r["subcategory"]) != (cat, sub):
        by_cat[(cat, sub)].append(aid)
    if r["min_age"] is None:
        age = ovr.get("min_age", {}).get(aid, T.defaults_for(sub, r["title"])["min_age"])
        if age is not None:
            by_age[age].append(aid)
    elif aid in ovr.get("min_age", {}):
        by_age[ovr["min_age"][aid]].append(aid)
    if aid not in ovr.get("rescue", {}) and p.get("image") and (r["image_is_generic"] or not r["image_url"]):
        url, _w, _h, source = p["image"]
        photos.append((aid, url, source))
    if aid in ovr.get("description", {}):
        descs.append((aid, ovr["description"][aid]))
    if aid in ovr.get("rescue", {}):
        rescues.append((aid, ovr["rescue"][aid]))
with open(f"{OUT}/03_update.sql", "w", encoding="utf8") as f:
    f.write("-- The clean categories and subcategories, ages where none is known, photos of the venues' own websites, descriptions.\n")
    for (cat, sub), part in sorted(by_cat.items()):
        for c in chunks(part, 150):
            f.write(f"UPDATE activities SET category_id = {lit(cat)}, subcategory = {lit(sub)}, updated_at = unixepoch() WHERE id IN ({ids(c)});\n")
    for age, part in sorted(by_age.items()):
        for c in chunks(part, 150):
            f.write(f"UPDATE activities SET min_age = {age}, updated_at = unixepoch() WHERE id IN ({ids(c)});\n")
    for aid, rc in rescues:
        img = rc["image"]
        f.write(
            f"UPDATE activities SET website_url = {lit(rc['website'])}, provider_website = COALESCE(provider_website, {lit(rc['website'])}), web_status = 'alive', web_checked_at = unixepoch(), "
            f"image_url = {lit(img['url'])}, image_source = {lit(img['source'])}, image_attribution = NULL, image_is_generic = 0, updated_at = unixepoch() WHERE id = {lit(aid)};\n"
        )
    for aid, url, source in photos:
        f.write(f"UPDATE activities SET image_url = {lit(url)}, image_source = {lit(source)}, image_attribution = NULL, image_is_generic = 0, updated_at = unixepoch() WHERE id = {lit(aid)};\n")
    for aid, text in descs:
        f.write(f"UPDATE activities SET short_description = {lit(text)}, description_source = 'website summary 2026-12 (manual, source-validated)', description_checked_at = unixepoch(), updated_at = unixepoch() WHERE id = {lit(aid)};\n")

# ---------- 04 additions ----------
COLS = ("id, provider_id, external_id, title, description, short_description, category_id, subcategory, provider, provider_website, location_label, address, city, country, lat, lng, "
        "price_type, price_band, currency, min_age, indoor_outdoor, opening_hours, website_url, image_url, image_source, image_attribution, image_is_generic, tags, source, source_url, "
        "last_verified_at, status, web_status, web_checked_at, active, monetization_type, commission_type, commission_status, description_source, description_checked_at, created_at, updated_at")
with open(f"{OUT}/04_additions.sql", "w", encoding="utf8") as f:
    f.write("-- New activities in the countries around Belgium (within 90 km of the border): each has a website that answered, a photo from that website and a real description.\n")
    for a in adds:
        d = T.defaults_for(a["subcategory"], a["name"])
        cat = T.SUBS[a["subcategory"]][0]
        address = ", ".join(x for x in [a.get("street"), " ".join(x for x in [a.get("postcode"), a.get("city")] if x)] if x)
        status = "verified" if a.get("website") and a.get("city") and (a.get("street") or a.get("postcode")) else "needs_review"
        vals = [
            "act_bd-" + a["osm"].replace("/", "-"), "prov_osm", "bd-" + a["osm"].replace("/", "-"), a["name"], a["description"], a["description"], cat, a["subcategory"], a["name"], a["website"],
            f"{a['name']}, {a.get('city') or a['country']}", address or None, a.get("city") or None, a["country"], round(a["lat"] * 1e6), round(a["lng"] * 1e6),
            "varies", d["price_band"], "EUR", a.get("min_age", d["min_age"]), d["indoor_outdoor"], "{}", a["website"], a["image"]["url"], a["image"]["source"], None, 0,
            json.dumps(d["tags"]), "osm", "https://www.openstreetmap.org/" + a["osm"], None, status, "alive", None, 1, "outbound_tracking", "none", "none",
            "website summary 2026-12 (manual, source-validated)", None, None, None,
        ]
        vals_sql = [lit(v) for v in vals]
        # the four time columns are "now"
        for i, name in enumerate(COLS.replace("\n", " ").split(", ")):
            if name in ("last_verified_at", "web_checked_at", "description_checked_at", "created_at", "updated_at"):
                vals_sql[i] = "unixepoch()"
        f.write(f"INSERT OR IGNORE INTO activities ({COLS}) VALUES ({', '.join(vals_sql)});\n")

# ---------- 05 categories ----------
with open(f"{OUT}/05_categories.sql", "w", encoding="utf8") as f:
    f.write("-- Nightlife, Learning and Other are retired (bars and clubs are not activities; nothing is left in them). They stay valid for old votes and saved filters.\n")
    f.write("UPDATE activity_categories SET active = 0 WHERE id IN ('nightlife', 'learning', 'other');\n")
    f.write("UPDATE activity_categories SET label = 'Food & drink experiences' WHERE id = 'food_drinks';\n")

print(f"rescued: {len(rescues)}  hidden: {len(hide)}  kept: {len(keep)}  category changes: {sum(len(v) for v in by_cat.values())}  ages filled: {sum(len(v) for v in by_age.values())}  new photos: {len(photos)}  descriptions: {len(descs)}  additions: {len(adds)}")
for fn in sorted(os.listdir(OUT)):
    print(f"  {fn}: {os.path.getsize(os.path.join(OUT, fn)) // 1024} KB")
