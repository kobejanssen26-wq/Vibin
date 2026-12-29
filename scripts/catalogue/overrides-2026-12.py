#!/usr/bin/env python3
"""
The hand decisions of the December 2026 catalogue clean-up, on top of what plan.py decided by rule. Each line is a person's judgement after
reading the activity's own description; the reason is what the audit row will say. Read-only: writes <overrides.json>.

  python3 -I scripts/catalogue/overrides-2026-12.py <plan.json> <rescues.json> <overrides.json>
"""
import json, sys

PLAN, RESCUES, OUT = sys.argv[1:4]
plan = json.load(open(PLAN))
keep = {p["id"]: p for p in plan if p["keep"]}
rescues = json.load(open(RESCUES))

BAR = "A bar, club or music venue: VIBIN lists activities, not places to go out."
HALL = "A cultural centre or hall with a changing programme, not a standing activity."
HIDE = [  # (title starts with, reason)
    ("Jeu de Balle flea market", "A flea market, not an activity."),
    ("Royal Sport Nautique de Bruxelles", "A rowing club you have to join."),
    ("Vliegterrein Mach", "A model-aircraft club."),
    ("Cactus Club", BAR), ("The spirit of 66", BAR), ("Karaokebar 't Zotje", BAR), ("Piu Di Piu", BAR), ("Chinastraat", BAR), ("Club Sauvage", BAR), ("The Boots", BAR),
    ("Stelplaats", "A youth and club space, not a standing activity."),
    ("Salle Mathieu de Geer", HALL), ("Atrium57", HALL), ("ékla | art pour tous", HALL), ("UP – Circus", HALL), ("Maison poème", HALL),
    ("Kalleke Step", "A puppet theatre that stages a show only once or twice a year."),
    ("Sexy World", "An adult shop, not an activity."),
    ("RITCS", "A film school's own cinema, not a public activity."),
    ("EnjoyToday", "A meeting venue with holiday homes, not an activity."),
    ("Aquabikenergy Center", "A swimming school and pool for courses, not a leisure outing."),
    ("Art Forum", "A commercial gallery that sells and rents art."),
    ("Dans le Noir", "A restaurant: food outings are for a later VIBIN product."),
    ("De Ark Brussel", "Its website belongs to a care organisation and says nothing about visiting."),
    ("Klimmuur Renaat Muys", "Its website is for another climbing hall (Klimax in Puurs), not for this wall."),
]
# real descriptions for kept activities that only had the automatic placeholder: written from what the venue's own website says
DESCRIBE = [  # (title starts with, city starts with, English description)
    ("Rhino Boulder Gym", "Gent", "Bouldering gym in Ghent with varied, challenging routes for everyone and training facilities, in a relaxed atmosphere."),
    ("Kasteel van Gaasbeek", "Gaasbeek", "Castle with a museum and park in Gaasbeek, just outside Brussels, with temporary exhibitions; closed in winter, so check the opening dates."),
    ("Paleis op de Meir", "Antwerpen", "18th-century rococo palace in the commercial heart of Antwerp, once the home of well-known historical figures, open for visits."),
    ("Pathé", "Genk", "Cinema of the Pathé chain in Genk: see what is on, watch trailers and order tickets online."),
    ("Pathé", "Sint Niklaas", "Cinema of the Pathé chain in Sint-Niklaas: see what is on, watch trailers and order tickets online."),
    ("Pathé", "Maasmechelen", "Cinema of the Pathé chain in Maasmechelen: see what is on, watch trailers and order tickets online."),
    ("Caméo", "Namur", "Cinema in Namur, part of the Grignoux group of independent cinemas."),
    ("Mystery Bag Brussels", "Bruxelles", "City game that mixes a treasure hunt and an escape game, for teams of 2 to 6 players (families from 10 years) in Brussels."),
    ("Bomb Squad", "Bruxelles", "One-hour action game in Brussels for teams of 2 to 6 players: defuse a paint or foam bomb. Minimum age 7."),
    ("Sensas", "Saint Gilles", "Indoor adventure in Brussels where teams discover the power of their five senses: an alternative to classic escape games."),
    ("Schoolhoeve De Campagne", "Drongen", "City farm in Drongen run by the City of Ghent: meet the animals, the stables and the green surroundings."),
]
RECLASSIFY = [  # (title starts with, category, subcategory)
    ("Bowling Stones Wommelgem", "entertainment", "Bowling"),
    ("Familiebowling De Kaai", "entertainment", "Bowling"),
    ("Zwembad LAGO Pelt", "sport", "Swimming & water parks"),
    ("Vita Krokodiel", "sport", "Swimming & water parks"),
    ("Aquaplaza", "sport", "Swimming & water parks"),
    ("Koezio", "entertainment", "Family attractions"),
]

def find(prefix):
    """The one kept activity whose title starts with this, or None when the rules have already hidden it (no photo, no website, …)."""
    hits = [i for i, p in keep.items() if p["title"].startswith(prefix)]
    if len(hits) > 1:
        raise SystemExit(f"{prefix!r}: expected at most one kept activity, found {len(hits)}")
    return hits[0] if hits else None

ovr = {"hide": {}, "category": {}, "rescue": {}, "description": {}}
for prefix, reason in HIDE:
    if (aid := find(prefix)) is not None:
        ovr["hide"][aid] = reason
for prefix, cat, sub in RECLASSIFY:
    if (aid := find(prefix)) is not None:
        ovr["category"][aid] = [cat, sub]
for prefix, city, text in DESCRIBE:
    hits = [i for i, p in keep.items() if p["title"].startswith(prefix) and (p["city"] or "").startswith(city)]
    if len(hits) > 1:
        raise SystemExit(f"{prefix!r}/{city!r}: expected at most one kept activity, found {len(hits)}")
    if hits:
        ovr["description"][hits[0]] = text
for aid, r in rescues.items():
    ovr["rescue"][aid] = {"website": r["website"], "image": r["image"]}
    if r.get("description"):
        ovr["description"][aid] = r["description"]
json.dump(ovr, open(OUT, "w"), ensure_ascii=False, indent=1)
print(f"hide {len(ovr['hide'])}, reclassify {len(ovr['category'])}, rescue {len(ovr['rescue'])}, descriptions {len(ovr['description'])}")
