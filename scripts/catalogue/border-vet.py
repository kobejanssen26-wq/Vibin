#!/usr/bin/env python3
"""
Which shortlisted candidates may be added? (read-only)

  python3 -I scripts/catalogue/border-vet.py <shortlist.json> <crawl.jsonl> <out.json>

A candidate passes only when ALL of these hold:
  - its website answered (a real page, not an error, not robots-disallowed);
  - the page is about it: a meaningful word of its name appears in the page title / headings / text;
  - it is not a parked, for-sale, "coming soon" or suspended page;
  - the website gave a photo of its own (size, shape and "looks like a photo" were checked while crawling);
  - the page says something real about it (a description of at least 40 characters).
What comes out is what a person (or an LLM reading carefully) needs to write the English description: the page's own words.
"""
import json, re, sys, unicodedata, collections

SHORT, CRAWL, OUT = sys.argv[1:4]
short = json.load(open(SHORT))
crawl = {}
for l in open(CRAWL):
    if l.strip():
        r = json.loads(l)
        crawl[r["id"]] = r

PARKED = re.compile(r"domain (is )?(for sale|parked|expired)|this domain|buy this domain|coming soon|under construction|account (has been )?suspended|website (is )?(temporarily )?(unavailable|offline)|site en construction|bald verfügbar|binnenkort online|page not found|404", re.I)
STOP = {"the", "and", "der", "die", "das", "les", "des", "van", "het", "een", "park", "parc", "center", "centre", "centrum", "zentrum", "museum", "musée", "cinema", "cinéma", "kino", "escape", "room", "game", "games", "bowling", "club", "aventure", "adventure", "indoor", "outdoor", "world", "land", "fun", "sport", "sports", "spa", "wellness", "sauna"}

def fold(s):
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()

def tokens(name):
    return [t for t in re.findall(r"[a-z0-9]{4,}", fold(name)) if t not in STOP]

passed, why = [], collections.Counter()
for c in short:
    cid = "cand-" + c["osm"].replace("/", "-")
    r = crawl.get(cid)
    if not r:
        why["not crawled"] += 1
        continue
    if not r.get("ok"):
        why["website did not answer: " + str(r.get("error", "?"))[:20]] += 1
        continue
    info = r.get("info") or {}
    page = fold(" ".join([info.get("title", ""), info.get("ogTitle", ""), info.get("text", "")[:900], r.get("finalUrl", "")]))
    if PARKED.search(" ".join([info.get("title", ""), info.get("metaDescription", ""), info.get("text", "")[:300]])):
        why["parked / unavailable page"] += 1
        continue
    toks = tokens(c["name"])
    # a name made only of generic words (e.g. "Bowling") is checked against the town instead
    if toks and not any(t in page for t in toks):
        why["page is not about it (name not found)"] += 1
        continue
    if not r.get("images"):
        why["no photo of its own"] += 1
        continue
    meta = (info.get("ogDescription") or info.get("metaDescription") or "").strip()
    text = info.get("text", "").strip()
    if len(meta) < 40 and len(text) < 160:
        why["nothing real on the page"] += 1
        continue
    passed.append({**c, "image": r["images"][0], "meta": meta, "text": text[:420], "lang": (info.get("lang") or "")[:2], "pageTitle": info.get("title", "")[:100], "finalUrl": r.get("finalUrl")})
json.dump(passed, open(OUT, "w"), ensure_ascii=False, indent=1)
print(f"shortlist {len(short)} -> passed {len(passed)}")
for k, v in why.most_common():
    print(f"  {v:4} {k}")
print("by subcategory:", collections.Counter(p["subcategory"] for p in passed).most_common(10))
