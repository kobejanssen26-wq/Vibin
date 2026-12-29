"""
The VIBIN catalogue taxonomy: a short, logical list of categories and subcategories (instead of 234 free-text subcategories),
and the rules that map what the catalogue has today onto it. One place, used by plan.py (the clean-up) and documented in docs/catalogue.md.

An ACTIVITY is something a group can DO together as a one-off outing: play, climb, race, visit, taste, make, relax. It is not a place to eat or
drink or dance (restaurants, cafés, bars, clubs), not a shop, not a club you must join (football club, fitness), not a hall for hire.
"""
import re

# category -> (label, icon); the labels shown in the app live in src/shared/constants.ts
CATEGORIES = {
    "sport": "Sport",
    "adventure": "Adventure",
    "gaming": "Games",
    "entertainment": "Entertainment",
    "creative": "Creative",
    "food_drinks": "Food & Drink experiences",
    "relaxation": "Relaxation",
    "culture": "Culture",
    "nature": "Nature",
}
RETIRED_CATEGORIES = ["nightlife", "learning", "other"]

# subcategory -> (category, icon)
SUBS = {
    # sport
    "Climbing & bouldering": ("sport", "🧗"),
    "Padel & racket sports": ("sport", "🎾"),
    "Trampoline & indoor sports": ("sport", "🤸"),
    "Karting": ("sport", "🏎️"),
    "Ice skating": ("sport", "⛸️"),
    "Swimming & water parks": ("sport", "🏊"),
    "Golf & footgolf": ("sport", "⛳"),
    "Football & team sports": ("sport", "⚽"),
    "Horse riding": ("sport", "🐎"),
    "Skiing & snow": ("sport", "⛷️"),
    # adventure
    "Adventure parks & high ropes": ("adventure", "🌳"),
    "Paintball, airsoft & laser game": ("adventure", "🎯"),
    "Axe throwing": ("adventure", "🪓"),
    "Kayak, canoe & SUP": ("adventure", "🛶"),
    "Cable parks & water sports": ("adventure", "🏄"),
    "E-scooter & bike tours": ("adventure", "🛴"),
    "Outdoor team activities": ("adventure", "🏕️"),
    "Diving": ("adventure", "🤿"),
    "Skydiving & flying": ("adventure", "🪂"),
    # gaming
    "Escape rooms": ("gaming", "🔐"),
    "Board games": ("gaming", "🎲"),
    "VR & arcade": ("gaming", "🕹️"),
    # entertainment
    "Cinema": ("entertainment", "🎬"),
    "Theatre & comedy": ("entertainment", "🎭"),
    "Theme parks": ("entertainment", "🎢"),
    "Indoor playgrounds": ("entertainment", "🧸"),
    "Bowling": ("entertainment", "🎳"),
    "Mini-golf": ("entertainment", "⛳"),
    "Karaoke": ("entertainment", "🎤"),
    "Family attractions": ("entertainment", "🎡"),
    # creative
    "Pottery & ceramics": ("creative", "🏺"),
    "Art & craft workshops": ("creative", "🎨"),
    "Perfume & beauty workshops": ("creative", "🌸"),
    "Flower & plant workshops": ("creative", "💐"),
    # food & drink experiences
    "Brewery tours & beer": ("food_drinks", "🍺"),
    "Wine tours & tastings": ("food_drinks", "🍷"),
    "Distillery & spirits": ("food_drinks", "🥃"),
    "Tastings & food tours": ("food_drinks", "🧀"),
    "Cooking & baking workshops": ("food_drinks", "🧑‍🍳"),
    "Dining experiences": ("food_drinks", "🍽️"),
    # relaxation
    "Spa & sauna": ("relaxation", "🧖"),
    "Private wellness": ("relaxation", "🛁"),
    # culture
    "Museums": ("culture", "🏛️"),
    "Castles & abbeys": ("culture", "🏰"),
    "Historic sites & heritage": ("culture", "🕰️"),
    "Science & planetariums": ("culture", "🔭"),
    "Art galleries": ("culture", "🖼️"),
    "Tours & cruises": ("culture", "🚤"),
    # nature
    "Zoos & animal parks": ("nature", "🦁"),
    "Animal experiences": ("nature", "🦙"),
    "Caves": ("nature", "🦇"),
    "Gardens & arboretums": ("nature", "🌿"),
    "Nature centres": ("nature", "🌲"),
}

R = lambda p: re.compile(p, re.I)
# first match wins; tried on the subcategory text first, then the title, then the description
RULES = [
    ("Escape rooms", R(r"escape|prison island|breakout|room escape")),
    ("Board games", R(r"board ?game|bordspel|gezelschapsspel|jeux de soci|game caf|spelcaf|games? cafe|tabletop")),
    ("VR & arcade", R(r"\bvr\b|virtual reality|arcade|sim ?racing|gaming bar|pinball|flipper|game centre|game center|gaming")),
    ("Adventure parks & high ropes", R(r"adventure park|high ropes|ropes? course|zip ?line|tree-?top|climbing (forest|park)|klimbos|accrobranche|swamp course|via ferrata|indoor climbing course")),
    ("Climbing & bouldering", R(r"bouldering|climbing|klim|boulder|escalade")),
    ("Trampoline & indoor sports", R(r"trampoline|sportainment|indoor sports?|ninja|parkour|jump")),
    ("Karting", R(r"\bkart|go-?cart|gokart")),
    ("Axe throwing", R(r"axe|bijl")),
    ("Paintball, airsoft & laser game", R(r"paintball|airsoft|laser ?game|lasergame|laser tag|nerf|gellyball|bubble (foot|soccer)|bumperball|archery tag")),
    ("Skydiving & flying", R(r"freefall|wind tunnel|skydiv|soufflerie|indoor sky")),
    ("Diving", R(r"\bdiving|duik|scuba")),
    ("Cable parks & water sports", R(r"cable park|cable ski|waterski|wakeboard|wakeskate|wave surf|surf|kitesurf|water sports|watersport")),
    ("Kayak, canoe & SUP", R(r"kayak|kajak|kano|canoe|\bsup\b|packraft|raft|waterfiets|paddle")),
    ("E-scooter & bike tours", R(r"e-?step|e-?scooter|e-?bike|bike|fiets|2cv|e-?car|segway|hoverboard|crazy-bike|oldtimer")),
    ("Outdoor team activities", R(r"team-?building|farm (team|games)|highland|obstacle|outdoor (activity|games|sports)|mountain kart|inflatable|survival|tough")),
    ("Ice skating", R(r"ice skating|ice rink|schaats|patinoire")),
    ("Skiing & snow", R(r"\bski|skipiste|snow")),
    ("Horse riding", R(r"horse|paard|equestrian|ponyclub|cheval|riding")),
    ("Golf & footgolf", R(r"footgolf|voetgolf|\bgolf")),
    ("Padel & racket sports", R(r"padel|tennis|squash|pickleball|badminton|table tennis")),
    ("Football & team sports", R(r"football|voetbal|five-a-side|5-a-side|futsal|basketball|volleyball|hockey")),
    ("Spa & sauna", R(r"sauna|\bspa\b|wellness|hammam|thermen|thermal|jacuzzi|hot tub|massage|relax")),
    ("Swimming & water parks", R(r"water ?park|aquapark|aqua park|swimming|zwembad|subtropical|recreatiebad|piscine|slides|glijbanen|swim|pool")),
    ("Mini-golf", R(r"mini-?golf|adventure golf|crazy golf|glowgolf|city golf|blacklight")),
    ("Bowling", R(r"bowling")),
    ("Karaoke", R(r"karaoke")),
    ("Cinema", R(r"cinema|cinéma|\bkino\b|\bfilm")),
    ("Theatre & comedy", R(r"theat|théât|comedy|stand-?up|cabaret|schouwburg")),
    ("Theme parks", R(r"theme park|attractiepark|amusement park|pretpark|parc d.attraction")),
    ("Indoor playgrounds", R(r"playground|speeltuin|speelparadijs|play farm|kids|kinder|sensory|speeldorp|funpark|fun park|jungle")),
    ("Zoos & animal parks", R(r"\bzoo\b|zoo &|safari|dierenpark|wildlife|aquarium|animal park|parc animalier")),
    ("Animal experiences", R(r"alpaca|llama|petting|donkey|ezel|farm (visit|tour)|boerderij|bird|deer")),
    ("Caves", R(r"\bcave|grotte|\bgrot\b|gouffre|show cave")),
    ("Gardens & arboretums", R(r"garden|botanic|arboretum|tuin|jardin")),
    ("Science & planetariums", R(r"planetarium|science (centre|center|museum)|observatory|discovery centre|water discovery")),
    ("Art galleries", R(r"art gallery|galerie|contemporary art|art museum|art collection")),
    ("Museums", R(r"museum|musée|musee|lego museum|exhibition")),
    ("Castles & abbeys", R(r"castle|kasteel|château|chateau|abbey|abdij|abbaye|\bfort\b|citadel")),
    ("Historic sites & heritage", R(r"historic|heritage|windmill|molen|monument|ruin|mining")),
    ("Tours & cruises", R(r"cruise|boat|city tour|walking tour|guided tour|train")),
    ("Brewery tours & beer", R(r"brewer|brouwerij|brasserie|\bbeer\b|bier ")),
    ("Wine tours & tastings", R(r"wine|wijn|vineyard|vigne|wijngoed|wijndomein|winery|degustatie")),
    ("Distillery & spirits", R(r"distill|\bgin\b|whisky|liqueur|jenever")),
    ("Dining experiences", R(r"dining in the dark|dans le noir|dinner (show|experience)")),
    ("Cooking & baking workshops", R(r"cooking|baking|waffle|praline|chocolate (making|workshop)|cheese-making|brewing atelier|bier brouwen|cooking class")),
    ("Tastings & food tours", R(r"cheese|kaas|coffee|koffie|syrup|stroop|tasting|proeverij|chocolate")),
    ("Pottery & ceramics", R(r"pottery|ceramic|aardewerk|klei|clay")),
    ("Perfume & beauty workshops", R(r"perfume|parfum|make-?up")),
    ("Flower & plant workshops", R(r"flower|bloem|bouquet|plant")),
    ("Art & craft workshops", R(r"paint|schilder|watercolour|stained glass|glas|leather|wool|felting|creative|workshop|atelier|craft")),
]

def classify(subcategory, title, description):
    """(canonical subcategory or None). Tries the subcategory first (most specific), then the title, then the description."""
    for text in (subcategory or "", title or "", (description or "")[:300]):
        if not text.strip():
            continue
        for sub, rx in RULES:
            if rx.search(text):
                return sub
    return None


# --------------------------------------------------------------------------------------------------------------------------------
# What a place of each kind is, until somebody knows better: the youngest age that may take part, a price band (the budget filter needs one),
# indoor or outdoor, and the tags the ranking uses. Used for new activities, and to fill an age in where the catalogue has none.
# min_age None = no minimum. These are CAUTIOUS: a place's own rules always win (the crawl or an owner edit can change the number).
# --------------------------------------------------------------------------------------------------------------------------------
DEFAULTS = {
    #                                      min_age, price,   indoor,    tags
    "Climbing & bouldering":               (6,  "10_25", "indoor",  ["Active", "Adventurous", "Social"]),
    "Padel & racket sports":               (None, "10_25", "both",  ["Active", "Competitive", "Social"]),
    "Trampoline & indoor sports":          (4,  "10_25", "indoor",  ["Active", "Social", "For groups"]),
    "Karting":                             (8,  "25_50", "indoor",  ["Competitive", "Active", "For groups"]),
    "Ice skating":                         (None, "0_10", "indoor", ["Active", "Social"]),
    "Swimming & water parks":              (None, "10_25", "indoor", ["Active", "Water", "Social"]),
    "Golf & footgolf":                     (None, "10_25", "outdoor", ["Active", "Calm", "Social"]),
    "Football & team sports":              (None, "10_25", "both",  ["Active", "Competitive", "For groups"]),
    "Horse riding":                        (6,  "25_50", "outdoor", ["Active", "Outdoorsy"]),
    "Skiing & snow":                       (6,  "25_50", "indoor",  ["Active", "Adventurous"]),
    "Adventure parks & high ropes":        (6,  "25_50", "outdoor", ["Adventurous", "Active", "For groups"]),
    "Paintball, airsoft & laser game":     (8,  "10_25", "both",    ["Competitive", "Active", "For groups"]),
    "Axe throwing":                        (16, "25_50", "indoor",  ["Competitive", "Social", "For groups"]),
    "Kayak, canoe & SUP":                  (8,  "25_50", "outdoor", ["Water", "Active", "Outdoorsy"]),
    "Cable parks & water sports":          (8,  "25_50", "outdoor", ["Water", "Active", "Adventurous"]),
    "E-scooter & bike tours":              (12, "25_50", "outdoor", ["Active", "Adventurous", "Outdoorsy"]),
    "Outdoor team activities":             (8,  "25_50", "outdoor", ["Competitive", "Active", "For groups"]),
    "Diving":                              (12, "50_100", "both",   ["Water", "Adventurous"]),
    "Skydiving & flying":                  (16, "100_plus", "outdoor", ["Adventurous", "Premium"]),
    "Escape rooms":                        (12, "25_50", "indoor",  ["Escape", "Social", "For groups"]),
    "Board games":                         (None, "0_10", "indoor", ["Social", "Calm", "For groups"]),
    "VR & arcade":                         (8,  "10_25", "indoor",  ["Competitive", "Social", "VR"]),
    "Cinema":                              (None, "10_25", "indoor", ["Social", "Calm"]),
    "Theatre & comedy":                    (None, "10_25", "indoor", ["Social", "Cultural"]),
    "Theme parks":                         (None, "25_50", "outdoor", ["Active", "Social", "For groups"]),
    "Indoor playgrounds":                  (None, "10_25", "indoor", ["Active", "Social", "For groups"]),
    "Bowling":                             (None, "10_25", "indoor", ["Competitive", "Social", "For groups"]),
    "Mini-golf":                           (None, "0_10", "both",   ["Competitive", "Social", "Budget"]),
    "Karaoke":                             (16, "10_25", "indoor",  ["Social", "For groups"]),
    "Family attractions":                  (None, "10_25", "both",  ["Social", "For groups"]),
    "Pottery & ceramics":                  (8,  "25_50", "indoor",  ["Creative", "Workshop", "Calm"]),
    "Art & craft workshops":               (8,  "25_50", "indoor",  ["Creative", "Workshop", "Social"]),
    "Perfume & beauty workshops":          (12, "25_50", "indoor",  ["Creative", "Workshop"]),
    "Flower & plant workshops":            (None, "25_50", "indoor", ["Creative", "Workshop", "Calm"]),
    "Brewery tours & beer":                (16, "10_25", "indoor",  ["Food experience", "Social", "Cultural"]),
    "Wine tours & tastings":               (16, "10_25", "both",    ["Food experience", "Relaxing", "Social"]),
    "Distillery & spirits":                (18, "10_25", "indoor",  ["Food experience", "Social"]),
    "Tastings & food tours":               (None, "25_50", "both",  ["Food experience", "Social"]),
    "Cooking & baking workshops":          (None, "50_100", "indoor", ["Food experience", "Workshop", "Social"]),
    "Dining experiences":                  (None, "50_100", "indoor", ["Food experience", "Social"]),
    "Spa & sauna":                         (16, "25_50", "indoor",  ["Relaxing", "Calm"]),
    "Private wellness":                    (16, "50_100", "indoor", ["Relaxing", "Calm", "Premium"]),
    "Museums":                             (None, "10_25", "indoor", ["Educational", "Cultural", "Calm"]),
    "Castles & abbeys":                    (None, "10_25", "both",  ["Cultural", "Educational"]),
    "Historic sites & heritage":           (None, "0_10", "both",   ["Cultural", "Educational"]),
    "Science & planetariums":              (None, "10_25", "indoor", ["Educational", "Cultural"]),
    "Art galleries":                       (None, "0_10", "indoor", ["Cultural", "Calm"]),
    "Tours & cruises":                     (None, "10_25", "outdoor", ["Relaxing", "Cultural"]),
    "Zoos & animal parks":                 (None, "25_50", "outdoor", ["Outdoorsy", "Educational", "For groups"]),
    "Animal experiences":                  (None, "10_25", "outdoor", ["Outdoorsy", "Calm"]),
    "Caves":                               (6,  "10_25", "indoor",  ["Adventurous", "Educational"]),
    "Gardens & arboretums":                (None, "0_10", "outdoor", ["Calm", "Outdoorsy", "Relaxing"]),
    "Nature centres":                      (None, "0_10", "both",   ["Outdoorsy", "Educational", "Calm"]),
}
assert set(DEFAULTS) == set(SUBS), (set(SUBS) ^ set(DEFAULTS))


def defaults_for(sub: str, title: str = "") -> dict:
    """min_age, price_band, indoor_outdoor and tags for a place of this kind. The title can sharpen the age (paintball 12+, airsoft 14+, VR 10+)."""
    age, price, where, tags = DEFAULTS[sub]
    t = (title or "").lower()
    if sub == "Paintball, airsoft & laser game":
        age = 14 if "airsoft" in t else 12 if "paintball" in t else 6 if "laser" in t else age
    if sub == "VR & arcade" and re.search(r"\bvr\b|virtual", t):
        age = 10
    if sub == "Theatre & comedy" and re.search(r"stand-?up|comedy", t):
        age = 16
    if sub == "Karaoke" and not re.search(r"\bbar\b|club|lounge", t):
        age = None
    return {"min_age": age, "price_band": price, "indoor_outdoor": where, "tags": list(tags)}
