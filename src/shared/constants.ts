/** Values shared by the Worker API and the React client. Keep framework-free. */

export const ACTIVITY_CATEGORIES = [
  { id: "sport", label: "Sport", icon: "🏅" },
  { id: "adventure", label: "Adventure", icon: "🧗" },
  { id: "food_drinks", label: "Food & drink experiences", icon: "🍽️" },
  { id: "nightlife", label: "Nightlife", icon: "🌃" },
  { id: "creative", label: "Creative", icon: "🎨" },
  { id: "relaxation", label: "Relaxation", icon: "🧖" },
  { id: "culture", label: "Culture", icon: "🏛️" },
  { id: "nature", label: "Nature", icon: "🌲" },
  { id: "gaming", label: "Gaming", icon: "🎮" },
  { id: "entertainment", label: "Entertainment", icon: "🎬" },
  { id: "learning", label: "Learning", icon: "📚" },
  { id: "other", label: "Other", icon: "✨" },
] as const;

export type CategoryId = (typeof ACTIVITY_CATEGORIES)[number]["id"];

/**
 * Categories that are no longer offered: bars and clubs are not activities, and nothing is left under "Learning" or "Other". They stay valid
 * (old votes, saved filters and old admin edits keep working) but are not offered when picking a category for an activity or a group.
 */
export const RETIRED_CATEGORY_IDS: readonly string[] = ["nightlife", "learning", "other"];

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  ACTIVITY_CATEGORIES.map((c) => [c.id, c.label]),
);
export const CATEGORY_ICON: Record<string, string> = Object.fromEntries(
  ACTIVITY_CATEGORIES.map((c) => [c.id, c.icon]),
);

/**
 * Icon for the specific activity subcategory (§5 — "Tennis" beats "Sport"
 * as the primary card badge). Covers every subcategory the OSM importer and
 * admin activity form actually produce; unmapped values fall back to the
 * broad category icon rather than guessing a new emoji.
 */
export const SUBCATEGORY_ICON: Record<string, string> = {
  Bowling: "🎳",
  Climbing: "🧗",
  Bouldering: "🧗",
  Padel: "🎾",
  Squash: "🎾",
  Tennis: "🎾",
  "Ice skating": "⛸️",
  "Trampoline park": "🤸",
  Karting: "🏎️",
  "Mini-golf": "⛳",
  Golf: "⛳",
  "Laser game": "🔫",
  Paintball: "🔫",
  "Swimming pool": "🏊",
  "Water park": "🏊",
  "Sports centre": "🏅",
  Football: "⚽",
  Cinema: "🎬",
  Arcade: "🕹️",
  Theatre: "🎭",
  "Escape room": "🔐",
  "Theme park": "🎢",
  Karaoke: "🎤",
  "Events venue": "🎉",
  Museum: "🏛️",
  "Art gallery": "🖼️",
  "Cultural centre": "🏛️",
  Castle: "🏰",
  "Historic site": "🏛️",
  Planetarium: "🔭",
  Library: "📚",
  Zoo: "🦁",
  Aquarium: "🐠",
  "Botanical garden": "🌷",
  "Nature reserve": "🌲",
  Park: "🌳",
  Viewpoint: "🏞️",
  "Forest walk": "🌲",
  "Spa & sauna": "🧖",
  "Pottery workshop": "🎨",
  "Board games": "🎲",
  Club: "🎤",
  Bar: "🍹",
  Brewery: "🍺",
  Restaurant: "🍽️",
  Café: "☕",
  "Chocolate shop": "🍫",
  "Shopping centre": "🛍️",
  Market: "🛍️",
  // the clean subcategories of the catalogue (scripts/catalogue/taxonomy.py is the source; keep both in step)
  "Climbing & bouldering": "🧗",
  "Padel & racket sports": "🎾",
  "Trampoline & indoor sports": "🤸",
  "Swimming & water parks": "🏊",
  "Golf & footgolf": "⛳",
  "Football & team sports": "⚽",
  "Horse riding": "🐎",
  "Skiing & snow": "⛷️",
  "Adventure parks & high ropes": "🌳",
  "Paintball, airsoft & laser game": "🎯",
  "Axe throwing": "🪓",
  "Kayak, canoe & SUP": "🛶",
  "Cable parks & water sports": "🏄",
  "E-scooter & bike tours": "🛴",
  "Outdoor team activities": "🏕️",
  "Diving": "🤿",
  "Skydiving & flying": "🪂",
  "Escape rooms": "🔐",
  "VR & arcade": "🕹️",
  "Theatre & comedy": "🎭",
  "Theme parks": "🎢",
  "Indoor playgrounds": "🧸",
  "Family attractions": "🎡",
  "Pottery & ceramics": "🏺",
  "Art & craft workshops": "🎨",
  "Perfume & beauty workshops": "🌸",
  "Flower & plant workshops": "💐",
  "Brewery tours & beer": "🍺",
  "Wine tours & tastings": "🍷",
  "Distillery & spirits": "🥃",
  "Tastings & food tours": "🧀",
  "Cooking & baking workshops": "🧑‍🍳",
  "Dining experiences": "🍽️",
  "Private wellness": "🛁",
  "Museums": "🏛️",
  "Castles & abbeys": "🏰",
  "Historic sites & heritage": "🕰️",
  "Science & planetariums": "🔭",
  "Art galleries": "🖼️",
  "Tours & cruises": "🚤",
  "Zoos & animal parks": "🦁",
  "Animal experiences": "🦙",
  "Caves": "🦇",
  "Gardens & arboretums": "🌿",
  "Nature centres": "🌲",
};

/**
 * The clean subcategories of each category: a short, logical list instead of free text (source: scripts/catalogue/taxonomy.py, keep both in step).
 * The admin form offers exactly these; an old value that is not on the list is kept when somebody edits that activity.
 */
export const SUBCATEGORIES: Record<string, readonly string[]> = {
  sport: ["Climbing & bouldering", "Padel & racket sports", "Trampoline & indoor sports", "Karting", "Ice skating", "Swimming & water parks", "Golf & footgolf", "Football & team sports", "Horse riding", "Skiing & snow"],
  adventure: ["Adventure parks & high ropes", "Paintball, airsoft & laser game", "Axe throwing", "Kayak, canoe & SUP", "Cable parks & water sports", "E-scooter & bike tours", "Outdoor team activities", "Diving", "Skydiving & flying"],
  gaming: ["Escape rooms", "Board games", "VR & arcade"],
  entertainment: ["Cinema", "Theatre & comedy", "Theme parks", "Indoor playgrounds", "Bowling", "Mini-golf", "Karaoke", "Family attractions"],
  creative: ["Pottery & ceramics", "Art & craft workshops", "Perfume & beauty workshops", "Flower & plant workshops"],
  food_drinks: ["Brewery tours & beer", "Wine tours & tastings", "Distillery & spirits", "Tastings & food tours", "Cooking & baking workshops", "Dining experiences"],
  relaxation: ["Spa & sauna", "Private wellness"],
  culture: ["Museums", "Castles & abbeys", "Historic sites & heritage", "Science & planetariums", "Art galleries", "Tours & cruises"],
  nature: ["Zoos & animal parks", "Animal experiences", "Caves", "Gardens & arboretums", "Nature centres"],
};

export const BUDGET_BANDS = [
  { id: "any", label: "Any budget" },
  { id: "free", label: "Free" },
  { id: "0_10", label: "€0–10" },
  { id: "10_25", label: "€10–25" },
  { id: "25_50", label: "€25–50" },
  { id: "50_100", label: "€50–100" },
  { id: "100_plus", label: "€100+" },
] as const;

export type BudgetBand = (typeof BUDGET_BANDS)[number]["id"];

/** Price bands attached to an activity (no "any"). */
export type PriceBand = Exclude<BudgetBand, "any">;

export const RADIUS_OPTIONS_KM = [1, 2, 5, 10, 15, 25, 50, 100] as const;

/**
 * "Who's coming?": the age of the youngest person in a group. Only activities that person may take part in are shown (an activity with no
 * minimum age is for everybody). 3 means "under 6". Not choosing = no filter.
 */
export const YOUNGEST_AGE_OPTIONS = [3, 6, 12, 16, 18] as const;

/* ------------------------------- live events ------------------------------ */

export const EVENT_KIND_META = [
  { id: "sports", label: "Sport", icon: "⚽" },
  { id: "music", label: "Music", icon: "🎵" },
  { id: "culture", label: "Culture", icon: "🎭" },
  { id: "market", label: "Market", icon: "🛍️" },
  { id: "festival", label: "Festival", icon: "🎪" },
  { id: "seasonal", label: "Seasonal", icon: "🎄" },
  { id: "food", label: "Food & Drink", icon: "🍽️" },
  { id: "family", label: "Family", icon: "🧸" },
  { id: "community", label: "Local", icon: "📣" },
  { id: "nightlife", label: "Nightlife", icon: "🌃" },
  { id: "other", label: "Other", icon: "✨" },
] as const;

export const EVENT_KINDS = EVENT_KIND_META.map((k) => k.id);
export type EventKindId = (typeof EVENT_KIND_META)[number]["id"];

export const EVENT_KIND_LABEL: Record<string, string> = Object.fromEntries(
  EVENT_KIND_META.map((k) => [k.id, k.label]),
);
export const EVENT_KIND_ICON: Record<string, string> = Object.fromEntries(
  EVENT_KIND_META.map((k) => [k.id, k.icon]),
);

export const EVENT_STATUSES = [
  "upcoming",
  "live",
  "completed",
  "cancelled",
  "postponed",
  "sold_out",
  "unknown",
] as const;

export const DATE_MODES = [
  { id: "tonight", label: "Tonight", known: true },
  { id: "tomorrow", label: "Tomorrow", known: true },
  { id: "this_weekend", label: "This weekend", known: true },
  { id: "this_week", label: "This week", known: true },
  { id: "this_month", label: "This month", known: true },
  { id: "vacation", label: "During vacation", known: true },
  { id: "specific", label: "Specific date", known: true },
  { id: "unknown", label: "We don't know yet", known: false },
] as const;

export type DateMode = (typeof DATE_MODES)[number]["id"];

export const TIME_BANDS = [
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
  { id: "night", label: "Night" },
  { id: "specific", label: "Specific time" },
  { id: "unknown", label: "Not sure yet" },
] as const;

export type TimeBand = (typeof TIME_BANDS)[number]["id"];

export const GROUP_STATUSES = [
  "configuring",
  "swiping",
  "date_matching",
  "planned",
  "archived",
] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

export const INVITE_CODE_LENGTH = 8;
// Session lifetime is a configurable, sliding inactivity window, not a fixed
// constant — see worker/lib/session-config.ts (SESSION_INACTIVITY_DAYS env
// var, default 14 days from last activity).
export const SESSION_COOKIE = "vibin_session";
export const CSRF_COOKIE = "vibin_csrf";
export const CSRF_HEADER = "x-vibin-csrf";

/**
 * Native (iOS / Android) clients can't rely on a cookie jar and have no
 * cross-site attack surface, so they authenticate with a bearer token instead:
 * `Authorization: Bearer <token>` where the token IS the KV session id. They
 * send `X-Vibin-Client: mobile` on every request; the server then accepts the
 * bearer header and skips the double-submit CSRF check (there is no ambient
 * credential to forge). The web app is unchanged — it never sends this header.
 */
export const CLIENT_HEADER = "x-vibin-client";
export const CLIENT_MOBILE = "mobile";

/* Owner Command Center — a separate, shorter-lived privileged session. */
export const ADMIN_SESSION_COOKIE = "vibin_admin";
export const ADMIN_CSRF_COOKIE = "vibin_admin_csrf";
export const ADMIN_CSRF_HEADER = "x-vibin-admin-csrf";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
export const ADMIN_MFA_GRACE_SECONDS = 60 * 10; // re-auth window for reveal actions

/**
 * Which version of the terms and privacy statement a person agreed to at sign-up (kept next to the date shown on the legal pages: "Last updated").
 * Change it together with that date, whenever the texts change in a way people should agree to again.
 */
export const TERMS_VERSION = "2027-01-02";

export const LIMITS = {
  groupName: { min: 2, max: 60 },
  displayName: { min: 2, max: 40 },
  password: { min: 10, max: 200 },
  message: { min: 1, max: 2000 },
  bio: { max: 280 },
  maxActiveMembers: 20,
  deckSize: 40,
} as const;

/* -------------------------------------------------------------------------- */
/* Guests (vote through an invite link with only a first name)                */
/* -------------------------------------------------------------------------- */

/** A guest only counts for "everyone agrees" after this many swipes. */
export const GUEST_MIN_SWIPES = 5;
/**
 * "Almost a match": how many yes votes a card needs among n members who count, while not everyone said yes.
 * Never for two people (one yes would name the other).
 */
export const nearThreshold = (n: number): number | null => (n < 3 ? null : Math.ceil((3 * n) / 5));
export const NEAR_MAX = 5;
/** Unused guests are anonymised after this many days. */
export const GUEST_KEEP_DAYS = 30;
/** Fake address domain of guests: ".invalid" can never receive mail. */
export const GUEST_EMAIL_DOMAIN = "gast.invalid";
/** How someone came in / what they use: invite link with a name only, account in a browser, the app. */
export const MEMBER_CHANNELS = ["guest", "web", "app"] as const;
export type MemberChannel = (typeof MEMBER_CHANNELS)[number];

/* -------------------------------------------------------------------------- */
/* Developer access (role-based access control for the admin panel)           */
/* -------------------------------------------------------------------------- */

/**
 * Permissions the owner can grant to a developer. The owner implicitly holds all of them and
 * additionally owns everything not listed here (users, settings, vault, outreach, swipe manager,
 * analytics …) — those areas are never reachable by a developer. Enforced on the server.
 */
export const ADMIN_PERMISSIONS = [
  { key: "catalogue", label: "Catalogue", description: "Activities, categories, CSV import, data quality. Revenue terms and the owner's quality audit stay with the owner." },
  { key: "support", label: "Support & reports", description: "Help-desk tickets and user reports." },
  { key: "events", label: "Live events", description: "Live events and ingestion sources." },
  { key: "files.read", label: "Files: view", description: "Browse and open project files in the File Manager. Which files depends on their role (see File access)." },
  { key: "files.write", label: "Files: edit", description: "Save changes to project files (to the review branch). Which files depends on their role (see File access)." },
  { key: "documents.read", label: "Documents: view", description: "Open the Documents folder: letters, contracts and policy texts. Separate from the project files; the role decides which documents." },
  { key: "documents.write", label: "Documents: edit", description: "Edit documents and add new ones in the Documents folder (as far as their role reaches)." },
  { key: "storage.read", label: "Document storage: view", description: "Open the VIBIN File Manager (private documents: contracts, invoices, logos, Excel files). Contract and finance folders also need their own permission below." },
  { key: "storage.write", label: "Document storage: edit", description: "Upload, rename, move and delete (to the trash) files and folders in the document storage." },
  { key: "partners.read", label: "Companies: view", description: "See company profiles and their dossiers (Companies & Partners)." },
  { key: "partners.write", label: "Companies: edit", description: "Add and change companies, contact persons and notes." },
  { key: "contracts.read", label: "Contracts: view", description: "Open and download contracts and the contract folders." },
  { key: "contracts.write", label: "Contracts: create & edit", description: "Create contracts with the Contract Creator, change drafts and move them through the statuses (the owner approves)." },
  { key: "finance.read", label: "Finance: view", description: "See agreed commissions, amounts, invoices and payments, and the finance folders." },
  { key: "finance.write", label: "Finance: edit", description: "Record invoices and payments (administration only: nothing is paid or sent from VIBIN)." },
  { key: "team.manage", label: "Manage developers", description: "Invite and remove other developers (never the owner)." },
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]["key"];

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = ADMIN_PERMISSIONS.map((p) => p.key);

/** Pre-selected when inviting someone. File editing and team management are opt-in. */
export const DEFAULT_DEVELOPER_PERMISSIONS: AdminPermission[] = ["catalogue", "support", "events", "files.read"];

/** Areas that have a view and an edit permission: editing always includes viewing. */
export const PERMISSION_AREAS = ["files", "documents", "storage", "partners", "contracts", "finance"] as const;

/** Keep only known permission keys; every `<area>.write` implies `<area>.read`. Order is stable. */
export function normalizePermissions(input: unknown): AdminPermission[] {
  const raw = Array.isArray(input) ? input : [];
  const set = new Set<string>(raw.filter((x): x is string => typeof x === "string"));
  for (const area of PERMISSION_AREAS) if (set.has(`${area}.write`)) set.add(`${area}.read`);
  return ALL_ADMIN_PERMISSIONS.filter((p) => set.has(p));
}

/**
 * Roles that may sign in to the admin panel. `owner` holds everything; `admin` ("beheerder") and
 * `developer` are delegated roles whose reach is the per-person permission list. Every other account
 * has role `user`. The owner assigns roles per account (Users → account → Role).
 */
export const ADMIN_STAFF_ROLES = ["owner", "admin", "developer"] as const;
export type StaffRole = (typeof ADMIN_STAFF_ROLES)[number];

/** Staff roles whose reach is limited by permissions (everything except the owner). */
export const DELEGATED_ROLES = ["admin", "developer"] as const;
export type DelegatedRole = (typeof DELEGATED_ROLES)[number];

export const isStaffRole = (role: unknown): role is StaffRole => ADMIN_STAFF_ROLES.includes(role as StaffRole);
export const isDelegatedRole = (role: unknown): role is DelegatedRole => DELEGATED_ROLES.includes(role as DelegatedRole);

export const ROLE_LABELS = { user: "User", admin: "Admin", developer: "Developer", owner: "Owner" } as const;

/* -------------------------------------------------------------------------- */
/* File access levels (which role may open / change which files)              */
/* -------------------------------------------------------------------------- */

/**
 * Every file or folder of the project has an access LEVEL = the least-privileged role that may use it:
 *   1  only the owner            (the most important files: login, rights, database, deployment, the admin panel)
 *   2  owner + beheerder (admin) (important, but not the keys to the kingdom)
 *   3  owner + beheerder + developer
 * A person's own rank is owner 1, admin 2, developer 3; they may use a file when their rank is <= its level, so the
 * owner always reaches everything and a developer only the level-3 files. "Open" and "change" have their own level
 * (you can't change what you can't open). The rules per path live in the Worker (lib/file-access.ts); the owner
 * adjusts them on the "File access" page, except the locked ones that keep the owner on top.
 */
export const FILE_LEVELS = [
  // `label` is Dutch and speaks to the owner ("ik") on the File access page; `who` is neutral English for everybody
  // else (the File Manager shows who may change the open file).
  { level: 1, role: "owner", label: "Alleen ik (eigenaar)", who: "Owner only", short: "Eigenaar" },
  { level: 2, role: "admin", label: "Ik + beheerders", who: "Owner + administrators", short: "Beheerder" },
  { level: 3, role: "developer", label: "Ik + beheerders + developers", who: "Owner + administrators + developers", short: "Developer" },
] as const;

export type FileLevel = 1 | 2 | 3;

/** owner 1, admin 2, developer 3; anything else gets no file access at all (4). */
export function fileRank(role: unknown): number {
  return role === "owner" ? 1 : role === "admin" ? 2 : role === "developer" ? 3 : 4;
}

/** Permissions pre-ticked when an account gets the role; the owner can change them per person. */
export const ROLE_PRESETS: Record<DelegatedRole, AdminPermission[]> = {
  admin: ["catalogue", "support", "events"],
  developer: DEFAULT_DEVELOPER_PERMISSIONS,
};

/* -------------------------------------------------------------------------- */
/* "How was it?"                                                              */
/* -------------------------------------------------------------------------- */

export const REVIEW_LABELS = ["fun", "good_value", "friendly", "again", "crowded", "expensive", "boring", "hard_to_reach"] as const;
export type ReviewLabel = (typeof REVIEW_LABELS)[number];
/** "8 of 9 groups liked this" is only shown from this many groups. */
export const RATING_MIN_GROUPS = 5;
/** How long after the plan the question stays open. */
export const REVIEW_OPEN_DAYS = 14;
