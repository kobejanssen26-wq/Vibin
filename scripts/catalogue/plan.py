#!/usr/bin/env python3
"""
The catalogue clean-up PLAN (read-only: it only reads the working copy and the website crawl, and writes plan.json).

  python3 -I scripts/catalogue/plan.py <local.db> <site-out.jsonl> <plan.json>

For every active activity: its place in the clean taxonomy (taxonomy.py), whether it stays, and why not when it goes:
  - not an activity: casinos, shops, clubs you must join, municipal halls, restaurants/cafes/bars/clubs, fitness, beauty, hire halls
  - no usable website (dead / parked / none)
  - no photo of its own (neither a validated one already, nor one found on its own website)
  - nothing real to say about it (only the "from OpenStreetMap, not verified" placeholder and no description on its own site)
Nothing is deleted anywhere: the plan only says what stays visible. The apply step hides the rest softly (active = 0), which is reversible.
"""
import json, os, re, sqlite3, sys, collections, urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import taxonomy as T

DB, CRAWL, OUT = sys.argv[1:4]
c = sqlite3.connect(DB)
c.row_factory = sqlite3.Row
acts = [dict(r) for r in c.execute("select * from activities")]
# CRAWL may be several files, comma-separated (the plain-HTML pass first, then the browser passes): a later file only adds what an earlier one did not find
crawl = {}
for path in CRAWL.split(","):
    for l in open(path):
        if not l.strip():
            continue
        r = json.loads(l)
        old = crawl.get(r["id"])
        if old is None:
            crawl[r["id"]] = r
        elif not old.get("images") and r.get("images"):
            old["images"] = r["images"]
            old["finalUrl"] = old.get("finalUrl") or r.get("finalUrl")
        elif not old.get("ok") and r.get("ok"):
            old.update({k: v for k, v in r.items() if k != "images"})

PLACEHOLDER = re.compile(r"from openstreetmap\s*[—–-]\s*not yet verified", re.I)
R = lambda p: re.compile(p, re.I)

# what is not an activity, per rule (text = title + description of the venue)
NOT = [
    ("gambling", R(r"\bcasino\b|gambling|slot machines?|\bslots\b|bookmaker|betting|lottery|loterij|golden palace|circus casino|madison")),
    ("shop", R(r"\b(web)?shop\b|\bstore\b|boutique|winkel|retailer|seller of|\bsells\b|stocking|stocks |hobby shop")),
    ("club you must join", R(r"(football|tennis|badminton|rowing|archery|dog training|model (car|aircraft)|ski|cycling|athletics|judo|karate|gymnastics|kayak|canoe)\s+(club|academy)\b|affiliated with|federation|youth (section|academy)|interclub|members register|club for model")),
    ("municipal or hall", R(r"municipal sports|local sports and cultural|multi-purpose track|sports clubs and the municipal|open-access sports park")),
    ("fitness or beauty", R(r"fitness club|fitness centre|training machines|beauty institute|hair removal|facial treatments|yoga|pilates|dance (and movement )?studio")),
    ("hire hall or venue", R(r"events? venue|hall for hire|meeting rooms?\b.*(rent|hire)|banquet|wedding venue|party venue|can be rented|for meetings")),
]
# for food and drink: a visit, a tour, a tasting or a workshop makes it an experience; a restaurant, café, merchant or shop does not
EXPERIENCE = R(r"\b(tour|visit|tasting|workshop|brew your own|degustat|proeverij|rondleiding|guided|cupping|masterclass|learn to|make your own|vineyard visit|distillery visit)\b")
EATERY = R(r"café-restaurant|cafe-restaurant|restaurant|bistro|brasserie with|bar and terrace|wine bar|wine merchant|wijnhandel|wine shop|webshop|sales points|farm-based bistro|beer and comedy cafe|tavern")
# board games: a game café (play on site) is an activity, a shop is not
GAMECAFE = R(r"caf[eé]|bar à jeux|play (on site|here|games)|on site|entry fee|library of games|demo cabinet|event calendar|per-person|venue with")

def text_of(a):
    return f"{a['title']} | {a.get('short_description') or a.get('description') or ''}"

def meta_text(a):
    cr = crawl.get(a["id"]) or {}
    return " ".join(x for x in (cr.get("metaDescription"), cr.get("ogTitle"), cr.get("title")) if x)

shared = collections.Counter()
for r in crawl.values():
    for im in r.get("images", []) or []:
        shared[(im["url"], urllib.parse.urlsplit(r.get("finalUrl") or "").netloc.replace("www.", "").split(".")[-2:].__str__())] += 0
# a picture used by several venues of DIFFERENT sites is a stock picture, not a picture of the place
by_url = collections.defaultdict(set)
for r in crawl.values():
    for im in r.get("images", []) or []:
        dom = ".".join(urllib.parse.urlsplit(r.get("finalUrl") or "").netloc.replace("www.", "").split(".")[-2:])
        by_url[im["url"]].add(dom)

def best_image(a):
    """(url, width, height, source) of a picture of this very place, or None."""
    if not a.get("image_is_generic") and a.get("image_url"):
        return (a["image_url"], None, None, a.get("image_source") or "provider")
    cr = crawl.get(a["id"]) or {}
    for im in cr.get("images", []) or []:
        if len(by_url[im["url"]]) > 1:
            continue
        host = urllib.parse.urlsplit(cr.get("finalUrl") or "").netloc.replace("www.", "")
        return (im["url"], im["w"], im["h"], f"Official website ({host})")
    return None

plan = []
for a in acts:
    sub = T.classify(a.get("subcategory"), a["title"], a.get("short_description") or a.get("description"))
    why = []
    txt = text_of(a) + " " + meta_text(a)
    placeholder_only = bool(PLACEHOLDER.search(a.get("description") or "")) and not (a.get("short_description") or "").strip()
    if sub is None:
        why.append("not an activity (club, bar, market, event hall, …)")
    else:
        cat, _ = T.SUBS[sub]
        for name, rx in NOT:
            if rx.search(text_of(a)) and not (name == "shop" and cat in ("creative", "food_drinks")):
                # a shop word inside a real venue description ("with a golf shop") is fine for sports and leisure
                if name == "shop" and cat not in ("gaming",):
                    continue
                why.append(name)
                break
        if cat == "food_drinks" and sub != "Dining experiences":
            if EATERY.search(text_of(a)) and not re.search(r"\btours?\b|guided|rondleiding", text_of(a), re.I):
                why.append("restaurant, merchant or café, not an experience")
            elif not EXPERIENCE.search(text_of(a) + " " + meta_text(a)):
                why.append("no visit, tasting or workshop to book")
        if sub == "Board games" and not GAMECAFE.search(text_of(a)):
            why.append("a game shop, not a place to play")
        if sub in ("Padel & racket sports", "Football & team sports"):
            if re.search(r"\bclub\b|academy|founded in|members|lessons|school", text_of(a), re.I) and not re.search(r"book|reserv|pay-to-play|public|playtomic|open to non-members|open around the clock", text_of(a), re.I):
                why.append("a club for members, not a place to book")
        if sub == "Swimming & water parks" and re.search(r"municipal|swim school|lessons for|aquagym|baby swimming|lap|sports agency", text_of(a), re.I) and not re.search(r"slide|wave|water park|subtropical|play|fun", text_of(a), re.I):
            why.append("a swimming school or municipal pool")
    if a.get("web_status") in ("dead", "parked", "closed_signal"):
        why.append(f"website is {a['web_status']}")
    site = a.get("website_url") or a.get("provider_website") or a.get("booking_url")
    if not site:
        why.append("no website")
    cr = crawl.get(a["id"]) or {}
    img = best_image(a)
    if site and not img:
        why.append("no photo of its own")
    if not site and not img:
        pass
    if placeholder_only and not (cr.get("metaDescription") or "").strip():
        why.append("nothing real to say about it")
    plan.append({
        "id": a["id"], "title": a["title"], "city": a.get("city"), "old": [a["category_id"], a.get("subcategory")],
        "category": T.SUBS[sub][0] if sub else None, "subcategory": sub, "keep": not why, "why": why,
        "image": list(img) if img else None, "source": a.get("source"), "placeholder": placeholder_only,
        "meta": (cr.get("metaDescription") or "")[:300], "lang": cr.get("lang"), "site": site,
    })

# A picture is only a picture of THE PLACE when it is not stock and not shared with a sister location elsewhere. A chain's brand picture (the same file on the
# pages of its venues in different towns) and anything from a stock site is not the venue itself: those venues lose the photo (and so stay hidden).
STOCK = re.compile(r"pexels|unsplash|shutterstock|istockphoto|depositphotos|adobestock|stock[-_ ]?photo|pixabay|freepik|gettyimages", re.I)
def city_of(p):
    return re.sub(r"\W+", "", (p.get("city") or "").lower())
by_url = collections.defaultdict(list)
for p in plan:
    if p["image"]:
        by_url[p["image"][0]].append(p)
for url, ps in by_url.items():
    cities = {city_of(p) for p in ps}
    reason = None
    if STOCK.search(url):
        reason = "stock picture"
    elif len(cities) > 1:
        reason = "same picture on venues in different towns"
    if reason:
        for p in ps:
            p["image"] = None
            if p["keep"]:
                p["keep"] = False
                p["why"] = ["no photo of its own"]
            p["imageNote"] = reason

json.dump(plan, open(OUT, "w"), ensure_ascii=False, indent=1)
keep = [p for p in plan if p["keep"]]
print(f"active now: {len(plan)}   stays: {len(keep)}   goes: {len(plan) - len(keep)}")
cnt = collections.Counter()
for p in plan:
    for w in p["why"][:1]:
        cnt[w] += 1
print("first reason to go:")
for w, n in cnt.most_common():
    print(f"  {n:4} {w}")
print("stays per subcategory:")
for s, n in collections.Counter(p["subcategory"] for p in keep).most_common():
    print(f"  {n:4} {s}")
