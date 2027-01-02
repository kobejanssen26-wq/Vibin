/**
 * VIBIN database schema (Cloudflare D1 / SQLite via Drizzle ORM).
 *
 * Conventions
 * -----------
 * - Primary keys are short opaque text ids (nanoid), generated in the app layer.
 * - Timestamps are unix epoch SECONDS stored as integers.
 * - JSON-ish columns store `text` and are parsed/serialised at the repo layer.
 * - Every foreign key uses ON DELETE CASCADE unless a soft-delete is required.
 *
 * Migrations are generated with `npm run db:generate` and applied with
 * `wrangler d1 migrations apply`. Never hand-edit a committed migration.
 */
import { sql } from "drizzle-orm";
import {
  blob,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const now = sql`(unixepoch())`;

/* -------------------------------------------------------------------------- */
/*  Identity & auth                                                          */
/* -------------------------------------------------------------------------- */

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    passwordHash: text("password_hash").notNull(),
    emailVerifiedAt: integer("email_verified_at"),
    /**
     * user  -> normal VIBIN member
     * admin -> catalogue / moderation access (legacy)
     * owner -> full Owner Command Center (single account, highest authority)
     * developer -> may enter /admin with the permissions in `developer_access`
     */
    role: text("role", { enum: ["user", "admin", "developer", "owner"] })
      .notNull()
      .default("user"),
    status: text("status", { enum: ["active", "suspended", "deleted"] })
      .notNull()
      .default("active"),
    /** 1 = votes through an invite link with only a first name: no usable e-mail address (…@gast.invalid) or password. */
    isGuest: integer("is_guest").notNull().default(0),
    /** An address a guest left behind to get their personal link / messages. Only mailed to once confirmed. */
    contactEmail: text("contact_email"),
    contactEmailVerifiedAt: integer("contact_email_verified_at"),
    /** Set when a guest made an account: when, and from where ("web" / "app"). */
    convertedAt: integer("converted_at"),
    convertedVia: text("converted_via"),
    /** Language they last used, for messages we send. */
    lang: text("lang"),
    /** When they ticked "I am at least 13 and accept the terms" (or started through an invite link), and which version of the texts that was (TERMS_VERSION). */
    termsAcceptedAt: integer("terms_accepted_at"),
    termsVersion: text("terms_version"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    emailUnq: uniqueIndex("users_email_normalized_unq").on(t.emailNormalized),
  }),
);

export const profiles = sqliteTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  avatarKey: text("avatar_key"), // R2 object key, nullable
  age: integer("age"),
  locationLabel: text("location_label"),
  bio: text("bio"),
  updatedAt: integer("updated_at").notNull().default(now),
});

/**
 * Developer access: one row per user with role='developer'. `permissions` is a JSON array of keys
 * from ADMIN_PERMISSIONS. Deleting the row (and resetting the role) removes the access.
 */
export const developerAccess = sqliteTable("developer_access", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  permissions: text("permissions").notNull().default("[]"),
  invitedBy: text("invited_by"),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

/**
 * Pending developer invitations. Only the SHA-256 hash of the invite token is stored; the link is
 * shown once to whoever created the invite. Single use, expires, revocable.
 */
export const developerInvites = sqliteTable(
  "developer_invites",
  {
    id: text("id").primaryKey(),
    emailNormalized: text("email_normalized").notNull(),
    tokenHash: text("token_hash").notNull(),
    permissions: text("permissions").notNull().default("[]"),
    invitedBy: text("invited_by").notNull(),
    expiresAt: integer("expires_at").notNull(),
    acceptedAt: integer("accepted_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    tokenUnq: uniqueIndex("developer_invites_token_unq").on(t.tokenHash),
    emailIdx: index("developer_invites_email_idx").on(t.emailNormalized),
  }),
);

/**
 * Single-use tokens for email verification and password reset.
 * Only the SHA-256 hash of the token is stored.
 */
export const emailTokens = sqliteTable(
  "email_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["verify", "reset"] }).notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    hashIdx: index("email_tokens_hash_idx").on(t.tokenHash),
    userIdx: index("email_tokens_user_idx").on(t.userId),
  }),
);

export const notificationPrefs = sqliteTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // JSON: { invites:bool, joins:bool, activityMatch:bool, dateVoting:bool,
  //         dateMatch:bool, upcoming:bool, messages:bool }
  channels: text("channels").notNull().default("{}"),
  updatedAt: integer("updated_at").notNull().default(now),
});

/**
 * A guest's personal link: a long random code (only its SHA-256 is stored) that signs them in again, later or in another browser.
 * `email` = the address this link was mailed to; opening it confirms that address.
 */
export const guestTokens = sqliteTable(
  "guest_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    email: text("email"),
    createdAt: integer("created_at").notNull().default(now),
    lastUsedAt: integer("last_used_at"),
  },
  (t) => ({
    hashUnq: uniqueIndex("guest_tokens_hash_unq").on(t.tokenHash),
    userIdx: index("guest_tokens_user_idx").on(t.userId),
  }),
);

/**
 * Short-lived things while someone is signing in: an e-mailed login code, the "almost there" step for a new account, the state of a Google
 * round trip, a passkey challenge. Rows are used once, expire within minutes and are swept by the 30-minute cron. Only hashes of codes and
 * keys are stored.
 */
export const authChallenges = sqliteTable(
  "auth_challenges",
  {
    /** "<kind>:<sha256 of the key>" */
    id: text("id").primaryKey(),
    secretHash: text("secret_hash"),
    /** small JSON */
    data: text("data"),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => ({ expiresIdx: index("auth_challenges_expires_idx").on(t.expiresAt) }),
);

/** "Continue with Google": which Google account belongs to which VIBIN account. */
export const userIdentities = sqliteTable(
  "user_identities",
  {
    provider: text("provider", { enum: ["google"] }).notNull(),
    /** the provider's own id for this person (Google's "sub") */
    subject: text("subject").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({ pk: primaryKey({ columns: [t.provider, t.subject] }), userIdx: index("user_identities_user_idx").on(t.userId) }),
);

/** Passkeys (Face ID, fingerprint, Windows Hello): the public half only, the private key never leaves the person's device. */
export const passkeys = sqliteTable(
  "passkeys",
  {
    /** credential id, base64url */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    /** JSON list ("internal", "hybrid", ...) */
    transports: text("transports"),
    /** "iPhone", "Windows", ... : so people recognise which is which */
    label: text("label").notNull(),
    createdAt: integer("created_at").notNull().default(now),
    lastUsedAt: integer("last_used_at"),
  },
  (t) => ({ userIdx: index("passkeys_user_idx").on(t.userId) }),
);

/** Two-step verification, for whoever turns it on (lib/two-step.ts). On = confirmedAt is set. */
export const twoStep = sqliteTable("two_step", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** the shared secret of the authenticator app, encrypted (lib/crypto-box.ts) */
  secretEnc: text("secret_enc").notNull(),
  /** null until the first code from the app was right */
  confirmedAt: integer("confirmed_at"),
  createdAt: integer("created_at").notNull().default(now),
});

/** Reserve codes for when the phone is gone: each works once, only its hash is kept. */
export const twoStepCodes = sqliteTable(
  "two_step_codes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: integer("used_at"),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.codeHash] }) }),
);

/* -------------------------------------------------------------------------- */
/*  Groups                                                                   */
/* -------------------------------------------------------------------------- */

export const groups = sqliteTable(
  "groups",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /**
     * configuring  -> settings not finalised
     * swiping      -> activity voting in progress
     * date_matching-> activity matched, voting on a date/time
     * planned      -> activity + date locked in
     * archived     -> done / hidden
     */
    status: text("status", {
      enum: ["configuring", "swiping", "date_matching", "planned", "archived"],
    })
      .notNull()
      .default("configuring"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    creatorIdx: index("groups_creator_idx").on(t.creatorId),
  }),
);

export const groupSettings = sqliteTable("group_settings", {
  groupId: text("group_id")
    .primaryKey()
    .references(() => groups.id, { onDelete: "cascade" }),
  // JSON array of category slugs; ignored when allActivities = 1
  categories: text("categories").notNull().default("[]"),
  allActivities: integer("all_activities").notNull().default(0),
  locationLabel: text("location_label"),
  lat: integer("lat"), // stored * 1e6 to keep integer precision
  lng: integer("lng"),
  radiusKm: integer("radius_km").notNull().default(25),
  /** The youngest person in the group (see YOUNGEST_AGE_OPTIONS in shared/constants.ts); null = no age filter. */
  youngestAge: integer("youngest_age"),
  budgetBand: text("budget_band", {
    enum: ["any", "free", "0_10", "10_25", "25_50", "50_100", "100_plus"],
  })
    .notNull()
    .default("any"),
  /**
   * known   -> dateSpecific / one of the presets resolves to a concrete date
   * unknown -> triggers the second (date) matching phase after an activity match
   */
  dateMode: text("date_mode", {
    enum: [
      "tonight",
      "tomorrow",
      "this_weekend",
      "this_week",
      "this_month",
      "vacation",
      "specific",
      "unknown",
    ],
  })
    .notNull()
    .default("unknown"),
  dateSpecific: integer("date_specific"), // epoch seconds, when dateMode = specific
  timeBand: text("time_band", {
    enum: ["morning", "afternoon", "evening", "night", "specific", "unknown"],
  })
    .notNull()
    .default("unknown"),
  timeSpecific: text("time_specific"), // "HH:MM"
  /** Cards per person per round (20 / 30 / 40). null = a group from before rounds: the stack never ends. */
  roundSize: integer("round_size"),
  rounds: integer("rounds").notNull().default(1),
  /** When voting should be done (optional). */
  deadlineAt: integer("deadline_at"),
  /** After the deadline without a match: the card with the most yes votes wins (otherwise: a final with the 3 closest). */
  majorityWins: integer("majority_wins").notNull().default(0),
  /** When the deadline was handled (final opened / winner picked). */
  finaleAt: integer("finale_at"),
  /** "We are N people": no match until this many members count. null = not set. */
  expectedMembers: integer("expected_members"),
  /**
   * 0 = the organiser chooses distance, start place and budget for everyone; 1 = everyone chooses their own
   * (group_members.wish_*). Who chose nothing goes with the organiser's settings above.
   */
  ownWishes: integer("own_wishes").notNull().default(0),
  /**
   * Members can see each other's yes and no on their profile, for choices made since this moment (and only for cards the viewer
   * judged themselves). null = choices stay private. New groups start with it on; the organiser can switch it off.
   */
  openChoicesSince: integer("open_choices_since"),
  /** "A surprise for somebody": this user can't see or join the group (plain id, no user FK). null = an ordinary group. */
  surpriseFor: text("surprise_for"),
  /** Bumped on every settings save. Votes are stamped with the generation
   *  active when cast (see activityVotes.filterGeneration) so undo/lastVoted
   *  can tell "this filter session" from "an earlier one" with an exact
   *  integer match instead of a same-second-prone timestamp comparison. */
  filterGeneration: integer("filter_generation").notNull().default(0),
  updatedAt: integer("updated_at").notNull().default(now),
});

export const groupMembers = sqliteTable(
  "group_members",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["creator", "member"] })
      .notNull()
      .default("member"),
    /**
     * active   -> counts toward unanimous match
     * inactive -> temporarily excluded from the match requirement
     * removed  -> kicked by creator
     * left     -> voluntarily left
     */
    status: text("status", {
      enum: ["active", "inactive", "removed", "left"],
    })
      .notNull()
      .default("active"),
    joinedAt: integer("joined_at").notNull().default(now),
    /** "guest" / "web" / "app" (see MEMBER_CHANNELS); null = joined before this was recorded. */
    joinedVia: text("joined_via"),
    /** What they used last. */
    lastVia: text("last_via"),
    lastActiveAt: integer("last_active_at"),
    firstSwipeAt: integer("first_swipe_at"),
    /** Guests only: when they reached enough swipes to count for "everyone agrees". */
    countedAt: integer("counted_at"),
    /** When they finished their round of cards. */
    doneAt: integer("done_at"),
    /* Their own choice when the group lets everyone choose (group_settings.own_wishes). null = same as the organiser. */
    wishLat: integer("wish_lat"), // * 1e6, like group_settings
    wishLng: integer("wish_lng"),
    wishPlace: text("wish_place"),
    wishRadiusKm: integer("wish_radius_km"),
    wishBudget: text("wish_budget", { enum: ["any", "free", "0_10", "10_25", "25_50", "50_100", "100_plus"] }),
  },
  (t) => ({
    memberUnq: uniqueIndex("group_members_group_user_unq").on(
      t.groupId,
      t.userId,
    ),
    groupIdx: index("group_members_group_idx").on(t.groupId),
    userIdx: index("group_members_user_idx").on(t.userId),
  }),
);

export const groupInvites = sqliteTable(
  "group_invites",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    maxUses: integer("max_uses"), // null = unlimited
    uses: integer("uses").notNull().default(0),
    expiresAt: integer("expires_at"), // null = never
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    codeUnq: uniqueIndex("group_invites_code_unq").on(t.code),
    groupIdx: index("group_invites_group_idx").on(t.groupId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Activities & providers                                                   */
/* -------------------------------------------------------------------------- */

export const providers = sqliteTable("providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", {
    enum: ["seed", "event_api", "booking_api", "local_business", "dataset"],
  })
    .notNull()
    .default("seed"),
  enabled: integer("enabled").notNull().default(1),
  /** Owner CRM pipeline status (internal). */
  crmStatus: text("crm_status", {
    enum: [
      "not_contacted",
      "contacted",
      "interested",
      "partner",
      "not_interested",
      "follow_up",
      "needs_review",
      "outdated",
      "inactive",
    ],
  })
    .notNull()
    .default("not_contacted"),
  config: text("config").notNull().default("{}"),
  createdAt: integer("created_at").notNull().default(now),
});

/**
 * Quality audit verdict per activity (see lib/activity-quality.ts). Hiding is
 * reversible: `previousActive` / `previousStatus` hold what the row looked like
 * before the audit hid it, so a wrongly excluded activity can be restored with
 * its id, favourites, matches and statistics intact.
 */
export const activityAudits = sqliteTable(
  "activity_audits",
  {
    activityId: text("activity_id")
      .primaryKey()
      .references(() => activities.id, { onDelete: "cascade" }),
    outcome: text("outcome", {
      enum: ["approved", "fix_data", "manual", "exclude", "duplicate", "closed"],
    }).notNull(),
    /** Machine id of the rule that decided, or "owner" for a manual decision. */
    rule: text("rule").notNull(),
    reason: text("reason").notNull(),
    confidence: text("confidence", { enum: ["high", "medium", "low"] }).notNull(),
    /** JSON array of data gaps: photo_generic, description_bare, website_unreliable, … */
    issues: text("issues").notNull().default("[]"),
    duplicateOf: text("duplicate_of"),
    /** 1 = this audit hid the activity (active=0). */
    hidden: integer("hidden").notNull().default(0),
    previousActive: integer("previous_active"),
    previousStatus: text("previous_status"),
    /** What the verdict is based on: "rules" (+ website crawl) or an owner decision. */
    source: text("source").notNull().default("rules"),
    decidedBy: text("decided_by"),
    auditedAt: integer("audited_at").notNull().default(now),
  },
  (t) => ({
    outcomeIdx: index("activity_audits_outcome_idx").on(t.outcome),
    ruleIdx: index("activity_audits_rule_idx").on(t.rule),
  }),
);

export const activityCategories = sqliteTable("activity_categories", {
  id: text("id").primaryKey(), // slug: "sport", "food_drinks", ...
  label: text("label").notNull(),
  icon: text("icon").notNull().default("✨"),
  sort: integer("sort").notNull().default(0),
  // inactive categories stay valid on existing activities/votes but are
  // hidden from the swipe-filter chip list for new selections.
  active: integer("active").notNull().default(1),
});

export const activities = sqliteTable(
  "activities",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id")
      .notNull()
      .references(() => providers.id),
    externalId: text("external_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    // User-facing copy written/verified by the enrichment pipeline (§28) —
    // null for the ~6000 not-yet-enriched rows, which fall back to a
    // display-layer cleanup of `description` (see dto.ts) rather than
    // showing the raw import text. Never regenerated from a guess.
    shortDescription: text("short_description"),
    fullDescription: text("full_description"),
    descriptionSource: text("description_source"),
    descriptionCheckedAt: integer("description_checked_at"),
    categoryId: text("category_id")
      .notNull()
      .references(() => activityCategories.id),
    subcategory: text("subcategory"),

    // provider / venue
    provider: text("provider"), // human-readable venue/organiser name
    providerWebsite: text("provider_website"),

    // location
    locationLabel: text("location_label").notNull(),
    address: text("address"),
    city: text("city"),
    country: text("country").notNull().default("BE"),
    lat: integer("lat"), // * 1e6
    lng: integer("lng"),

    // pricing
    priceCents: integer("price_cents"), // amount in the unit given by priceType
    priceType: text("price_type", {
      enum: ["per_person", "per_group", "from_per_person", "free", "varies"],
    })
      .notNull()
      .default("per_person"),
    priceBand: text("price_band", {
      enum: ["free", "0_10", "10_25", "25_50", "50_100", "100_plus"],
    }).notNull(),
    currency: text("currency").notNull().default("EUR"),
    // Researched price range + provenance (§10-14) — separate from the
    // single priceCents above so a genuine "€10-20 p.p." range never has to
    // be collapsed into one misleading number. null until the enrichment
    // pipeline actually checks a source; never guessed.
    priceMinCents: integer("price_min_cents"),
    priceMaxCents: integer("price_max_cents"),
    priceUnitNote: text("price_unit_note"), // e.g. "per court / hour", "per game"
    priceConfidence: text("price_confidence", {
      enum: ["exact", "estimate", "unknown"],
    }),
    priceSourceUrl: text("price_source_url"),
    priceCheckedAt: integer("price_checked_at"),

    // logistics
    durationMin: integer("duration_min"),
    minParticipants: integer("min_participants"),
    maxParticipants: integer("max_participants"),
    minAge: integer("min_age"),
    indoorOutdoor: text("indoor_outdoor", {
      enum: ["indoor", "outdoor", "both"],
    }),
    accessibility: text("accessibility"),
    openingHours: text("opening_hours").notNull().default("{}"), // JSON
    /** Set only on the card of a live event (see events/mirror.ts): the moments it can be visited and the last end. */
    eventSessions: text("event_sessions"),
    eventEndsAt: integer("event_ends_at"),

    // links
    websiteUrl: text("website_url"),
    bookingUrl: text("booking_url"),
    ticketUrl: text("ticket_url"),

    // monetization (§4/§46) — what VIBIN can honestly say about this outbound
    // link. "outbound_tracking" means "we measure the click", nothing more —
    // it is NOT a claim of commission. Every affiliate/commission field stays
    // null until a real, contractually-agreed deal exists; never populate
    // these from a guess.
    monetizationType: text("monetization_type", {
      enum: [
        "none",
        "outbound_tracking",
        "affiliate",
        "direct_partner",
        "booking_partner",
      ],
    })
      .notNull()
      .default("none"),
    affiliateUrl: text("affiliate_url"),
    affiliateNetwork: text("affiliate_network"),
    affiliatePartnerId: text("affiliate_partner_id"),
    commissionType: text("commission_type", {
      enum: ["none", "percentage", "fixed"],
    })
      .notNull()
      .default("none"),
    commissionRate: real("commission_rate"), // % (0-100) or fixed-amount units, per commissionType
    commissionCurrency: text("commission_currency"),
    commissionStatus: text("commission_status", {
      enum: ["none", "pending", "active", "paused", "ended"],
    })
      .notNull()
      .default("none"),

    // media
    imageUrl: text("image_url"),
    imageSource: text("image_source"), // e.g. "Unsplash", "provider"
    imageAttribution: text("image_attribution"), // e.g. "Photo: Jane Doe / Unsplash"
    // true when imageUrl is a shared category/subcategory stock fallback
    // (no venue-specific photo exists) rather than a photo of this exact
    // place — lets the image-quality audit surface "generic" reuse honestly
    // instead of admins mistaking it for a data bug.
    imageIsGeneric: integer("image_is_generic").notNull().default(0),
    // 0 (broken) - 5 (official/authorized, venue-specific) per §22. Null
    // means "not yet assessed" — distinct from 0, which means "checked and
    // broken".
    imageQualityScore: integer("image_quality_score"),
    tags: text("tags").notNull().default("[]"), // JSON array

    // provenance & verification (§14, §27)
    source: text("source").notNull().default("seed"),
    sourceUrl: text("source_url"),
    lastVerifiedAt: integer("last_verified_at"),
    status: text("status", {
      enum: ["verified", "needs_review", "outdated", "inactive"],
    })
      .notNull()
      .default("needs_review"),
    // Which specific aspects still need a human look (§39/§59), e.g.
    // '["price","image"]' — lets Admin surface *what* is weak instead of
    // one blanket "needs review" flag. JSON array of strings; "[]" means
    // nothing specific is flagged (still may be the default needs_review
    // status for a never-enriched row).
    needsReviewFields: text("needs_review_fields").notNull().default("[]"),
    // What the automated check of the venue's own website found (see
    // scripts/enrich/). The URL itself is never deleted — a "dead"/"parked"
    // site is just not offered to users as a link — so a wrong verdict is
    // reversible by flipping this column. null = never checked.
    webStatus: text("web_status", {
      enum: ["alive", "dead", "parked", "closed_signal", "blocked", "unknown"],
    }),
    webCheckedAt: integer("web_checked_at"),

    active: integer("active").notNull().default(1),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    catIdx: index("activities_category_idx").on(t.categoryId),
    eventIdx: index("activities_event_ends_at_idx").on(t.eventEndsAt),
    activeIdx: index("activities_active_idx").on(t.active),
    statusIdx: index("activities_status_idx").on(t.status),
    cityIdx: index("activities_city_idx").on(t.city),
    monetizationIdx: index("activities_monetization_idx").on(t.monetizationType),
    extUnq: uniqueIndex("activities_provider_external_unq").on(
      t.providerId,
      t.externalId,
    ),
  }),
);

export const activityImages = sqliteTable(
  "activity_images",
  {
    id: text("id").primaryKey(),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    sort: integer("sort").notNull().default(0),
  },
  (t) => ({
    actIdx: index("activity_images_activity_idx").on(t.activityId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Live events (temporary happenings) & their ingestion sources             */
/* -------------------------------------------------------------------------- */

/**
 * A configured feed that events are ingested from. `manual` is admin-entered and
 * always available; the API/feed kinds stay `enabled = 0` until an operator adds
 * credentials/config (see src/worker/events/sources). `config` is opaque JSON
 * interpreted by that source's adapter (endpoint, apiKeyRef, filters, region…).
 */
export const eventSources = sqliteTable(
  "event_sources",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    kind: text("kind", {
      enum: [
        "manual",
        "sports_api",
        "ticket_feed",
        "city_calendar",
        "uitdatabank",
        "ticketmaster",
        "ics",
        "rss",
      ],
    })
      .notNull()
      .default("manual"),
    enabled: integer("enabled").notNull().default(0),
    /** how trustworthy this source is — drives the default verification_status */
    trust: text("trust", { enum: ["official", "trusted", "third_party"] })
      .notNull()
      .default("third_party"),
    config: text("config").notNull().default("{}"),
    /** minutes between automatic syncs */
    syncEveryMin: integer("sync_every_min").notNull().default(720),
    lastRunAt: integer("last_run_at"),
    nextRunAt: integer("next_run_at"),
    /** JSON: { ok, added, updated, skipped, errors, message } from the last run */
    lastResult: text("last_result"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    enabledIdx: index("event_sources_enabled_idx").on(t.enabled),
    dueIdx: index("event_sources_next_run_idx").on(t.nextRunAt),
  }),
);

export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").references(() => eventSources.id, {
      onDelete: "set null",
    }),
    /** the source's own id for this event (for stable re-sync) */
    externalId: text("external_id"),
    /** normalised name+day+city hash — cross-source de-duplication key */
    dedupeHash: text("dedupe_hash").notNull(),

    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** activity-category slug ("culture", "music", …) for filtering parity */
    categoryId: text("category_id").references(() => activityCategories.id),
    kind: text("kind", {
      enum: [
        "sports",
        "music",
        "culture",
        "market",
        "festival",
        "seasonal",
        "food",
        "family",
        "community",
        "nightlife",
        "other",
      ],
    })
      .notNull()
      .default("other"),
    subcategory: text("subcategory"),

    // where
    venueName: text("venue_name"),
    address: text("address"),
    city: text("city"),
    country: text("country").notNull().default("BE"),
    lat: integer("lat"), // * 1e6
    lng: integer("lng"),

    // when (unix seconds, Europe/Brussels)
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at"),
    allDay: integer("all_day").notNull().default(0),
    /** JSON [[start,end],…] (epoch seconds): the moments it can be visited. Null = one block startsAt..endsAt. */
    sessions: text("sessions"),
    minAge: integer("min_age"),
    timezone: text("timezone").notNull().default("Europe/Brussels"),
    /** How many days before startsAt this event becomes discoverable — a
     *  major festival might want 90, a small local market only 7. Null uses
     *  the platform default (see DEFAULT_VISIBILITY_WINDOW_DAYS). */
    visibilityWindowDays: integer("visibility_window_days"),

    status: text("status", {
      enum: [
        "upcoming",
        "live",
        "completed",
        "cancelled",
        "postponed",
        "sold_out",
        "unknown",
      ],
    })
      .notNull()
      .default("upcoming"),

    // pricing (best-effort; null = unknown, never invented)
    priceType: text("price_type", {
      enum: ["free", "paid", "varies", "unknown"],
    })
      .notNull()
      .default("unknown"),
    priceMinCents: integer("price_min_cents"),
    priceMaxCents: integer("price_max_cents"),
    currency: text("currency").notNull().default("EUR"),

    // links & media
    url: text("url"),
    ticketUrl: text("ticket_url"),
    imageUrl: text("image_url"),
    imageSource: text("image_source"),
    imageAttribution: text("image_attribution"),
    tags: text("tags").notNull().default("[]"),

    // provenance & sync
    source: text("source").notNull().default("manual"),
    sourceUrl: text("source_url"),
    verificationStatus: text("verification_status", {
      enum: ["verified", "needs_review", "unverified", "archived"],
    })
      .notNull()
      .default("needs_review"),
    /** admin-touched fields are frozen against source overwrites (JSON array) */
    lockedFields: text("locked_fields").notNull().default("[]"),
    lastSyncedAt: integer("last_synced_at"),
    nextSyncAt: integer("next_sync_at"),

    active: integer("active").notNull().default(1),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    startsIdx: index("events_starts_at_idx").on(t.startsAt),
    statusIdx: index("events_status_idx").on(t.status),
    cityIdx: index("events_city_idx").on(t.city),
    kindIdx: index("events_kind_idx").on(t.kind),
    activeIdx: index("events_active_idx").on(t.active),
    dedupeIdx: index("events_dedupe_idx").on(t.dedupeHash),
    srcExtUnq: uniqueIndex("events_source_external_unq").on(
      t.sourceId,
      t.externalId,
    ),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Swipe deck & activity votes                                              */
/* -------------------------------------------------------------------------- */

/**
 * The ordered deck of activities a group is swiping through. Materialised once
 * when swiping starts so ordering + undo are deterministic and new members see
 * the same deck.
 */
export const groupActivityPool = sqliteTable(
  "group_activity_pool",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
    addedAt: integer("added_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.groupId, t.activityId] }),
    sortIdx: index("group_activity_pool_sort_idx").on(t.groupId, t.sort),
  }),
);

export const activityVotes = sqliteTable(
  "activity_votes",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    value: text("value", { enum: ["like", "nope", "superlike"] }).notNull(),
    /** groupSettings.filterGeneration at the moment this vote was cast — the
     *  undo/lastVoted boundary compares this instead of a timestamp, since a
     *  vote and a filter change can land in the same unix second (seen live:
     *  both timestamps identical), which made a >= timestamp comparison
     *  occasionally let undo reach into the previous filter session. An
     *  integer generation number can't tie like that. */
    filterGeneration: integer("filter_generation").notNull().default(0),
    via: text("via"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    voteUnq: uniqueIndex("activity_votes_group_activity_user_unq").on(
      t.groupId,
      t.activityId,
      t.userId,
    ),
    groupActivityIdx: index("activity_votes_group_activity_idx").on(
      t.groupId,
      t.activityId,
    ),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Matches, date matching & plans                                           */
/* -------------------------------------------------------------------------- */

export const matches = sqliteTable(
  "matches",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    /**
     * activity_matched -> everyone liked the activity; date still open
     * complete         -> activity + date both locked
     * cancelled        -> group abandoned this match
     */
    status: text("status", {
      enum: ["activity_matched", "complete", "cancelled"],
    })
      .notNull()
      .default("activity_matched"),
    chosenDateOptionId: text("chosen_date_option_id"),
    startsAt: integer("starts_at"), // resolved concrete datetime (epoch seconds)
    matchedAt: integer("matched_at").notNull().default(now),
    completedAt: integer("completed_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    groupIdx: index("matches_group_idx").on(t.groupId),
    groupActivityUnq: uniqueIndex("matches_group_activity_unq").on(
      t.groupId,
      t.activityId,
    ),
  }),
);

export const dateOptions = sqliteTable(
  "date_options",
  {
    id: text("id").primaryKey(),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    startsAt: integer("starts_at").notNull(), // epoch seconds
    label: text("label").notNull(),
    sort: integer("sort").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    matchIdx: index("date_options_match_idx").on(t.matchId),
  }),
);

export const dateVotes = sqliteTable(
  "date_votes",
  {
    id: text("id").primaryKey(),
    dateOptionId: text("date_option_id")
      .notNull()
      .references(() => dateOptions.id, { onDelete: "cascade" }),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    value: text("value", { enum: ["yes", "no", "maybe"] }).notNull(),
    via: text("via"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    voteUnq: uniqueIndex("date_votes_option_user_unq").on(
      t.dateOptionId,
      t.userId,
    ),
    matchIdx: index("date_votes_match_idx").on(t.matchId),
  }),
);

export const plans = sqliteTable(
  "plans",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    startsAt: integer("starts_at"), // null when the group locked activity-only
    locationLabel: text("location_label").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    groupIdx: index("plans_group_idx").on(t.groupId),
    matchUnq: uniqueIndex("plans_match_unq").on(t.matchId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Chat, notifications, moderation                                          */
/* -------------------------------------------------------------------------- */

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }), // null = system
    kind: text("kind", { enum: ["text", "system"] })
      .notNull()
      .default("text"),
    body: text("body").notNull(),
    meta: text("meta").notNull().default("{}"), // JSON for system-message payloads
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    groupIdx: index("messages_group_created_idx").on(t.groupId, t.createdAt),
  }),
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    data: text("data").notNull().default("{}"), // JSON, e.g. { groupId, matchId }
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    userIdx: index("notifications_user_created_idx").on(t.userId, t.createdAt),
  }),
);

/**
 * Push notification device tokens for the iOS / Android apps. One row per
 * (device, user). `token` is an Expo push token; `platform` records where it
 * came from so analytics and troubleshooting can split by OS. Removed on
 * logout, on 401, and when Expo reports it as unregistered.
 */
export const pushTokens = sqliteTable(
  "push_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    platform: text("platform", { enum: ["ios", "android", "web"] }).notNull(),
    deviceName: text("device_name"),
    createdAt: integer("created_at").notNull().default(now),
    lastSeenAt: integer("last_seen_at").notNull().default(now),
  },
  (t) => ({
    tokenUnq: uniqueIndex("push_tokens_token_unq").on(t.token),
    userIdx: index("push_tokens_user_idx").on(t.userId),
  }),
);

export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type", {
      enum: ["activity", "group", "member", "message", "review"],
    }).notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason", {
      enum: ["inappropriate", "harassment", "spam", "incorrect_info", "other"],
    }).notNull(),
    detail: text("detail").notNull().default(""),
    status: text("status", { enum: ["open", "reviewing", "resolved", "dismissed"] })
      .notNull()
      .default("open"),
    resolverId: text("resolver_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
    resolvedAt: integer("resolved_at"),
    // internal moderator notes — never shown to the reporter or reported user
    notes: text("notes"),
  },
  (t) => ({
    statusIdx: index("reports_status_idx").on(t.status),
  }),
);

/**
 * "Block": somebody a person no longer wants to read in the group chat or among the "how was it" sentences. One-way and private (the blocked
 * person is not told). Blocking never changes the group itself: that person still counts for matches, and the organiser can remove them.
 */
export const userBlocks = sqliteTable(
  "user_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.blockerId, t.blockedId] }),
    blockedIdx: index("user_blocks_blocked_idx").on(t.blockedId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Splitting costs                                                           */
/* -------------------------------------------------------------------------- */

/**
 * What somebody paid for the group, to be shared among some members. Amounts in euro cents. The people are kept as plain ids
 * (no foreign key): the ledger has to stay whole when an account is deleted.
 */
export const groupExpenses = sqliteTable(
  "group_expenses",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    createdBy: text("created_by").notNull(),
    paidBy: text("paid_by").notNull(),
    title: text("title").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({ byGroup: index("group_expenses_group_idx").on(t.groupId, t.createdAt) }),
);

/** Each person's part of one expense; the parts add up to the amount. */
export const groupExpenseShares = sqliteTable(
  "group_expense_shares",
  {
    expenseId: text("expense_id")
      .notNull()
      .references(() => groupExpenses.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    shareCents: integer("share_cents").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.expenseId, t.userId] }) }),
);

/** "I paid you back": noted by hand, VIBIN moves no money. */
export const groupPayments = sqliteTable(
  "group_payments",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    fromUser: text("from_user").notNull(),
    toUser: text("to_user").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({ byGroup: index("group_payments_group_idx").on(t.groupId) }),
);

/** Where a person wants to be paid back: the IBAN is encrypted, and only shown to group members who owe them. */
export const payoutAccounts = sqliteTable("payout_accounts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  holderName: text("holder_name").notNull(),
  ibanEnc: text("iban_enc").notNull(),
  updatedAt: integer("updated_at").notNull().default(now),
});

/* -------------------------------------------------------------------------- */
/*  Help / support desk                                                       */
/* -------------------------------------------------------------------------- */

/**
 * A support conversation. The first message is the user's own question;
 * an AI reply (if ANTHROPIC_API_KEY is configured — see lib/support-ai.ts)
 * is appended as its own message, same thread, never a separate system.
 * `aiResolved` is only ever set true by the AI explicitly saying it's
 * confident in its answer — anything else stays "open" for a human.
 */
export const supportTickets = sqliteTable(
  "support_tickets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    category: text("category", {
      enum: ["account", "groups", "swiping", "activities", "bug", "other"],
    })
      .notNull()
      .default("other"),
    priority: text("priority", { enum: ["low", "normal", "high"] })
      .notNull()
      .default("normal"),
    status: text("status", { enum: ["open", "pending", "resolved", "closed"] })
      .notNull()
      .default("open"),
    // true only when the AI answered and explicitly reported high confidence;
    // false/null means a human should look at this (no key configured, AI was
    // unsure, or nothing has answered yet).
    aiResolved: integer("ai_resolved"),
    assignedTo: text("assigned_to").references(() => users.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    userIdx: index("support_tickets_user_idx").on(t.userId),
    statusIdx: index("support_tickets_status_idx").on(t.status),
  }),
);

export const supportMessages = sqliteTable(
  "support_messages",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorType: text("author_type", { enum: ["user", "ai", "admin", "system"] }).notNull(),
    authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    // admin-only internal note — never sent to or shown to the ticket's user
    internal: integer("internal").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    ticketIdx: index("support_messages_ticket_idx").on(t.ticketId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Owner Command Center — admin identity, sessions, MFA, recovery            */
/* -------------------------------------------------------------------------- */

/**
 * DB-backed sessions for the Owner Command Center. Separate from the normal
 * app session (which lives in KV): holding a `vibin_session` cookie never
 * grants admin access — you must additionally hold a live `vibin_admin`
 * session whose owner still has role='owner'. Only the SHA-256 hash of the
 * session id is stored; the raw id lives only in the HttpOnly cookie.
 */
export const adminSessions = sqliteTable(
  "admin_sessions",
  {
    id: text("id").primaryKey(), // sha256(rawSessionId)
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mfaVerifiedAt: integer("mfa_verified_at"), // null until the MFA step passes
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: integer("created_at").notNull().default(now),
    lastSeenAt: integer("last_seen_at").notNull().default(now),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => ({
    userIdx: index("admin_sessions_user_idx").on(t.userId),
    expiresIdx: index("admin_sessions_expires_idx").on(t.expiresAt),
  }),
);

/**
 * TOTP (RFC 6238) enrolment for an owner. The base32 secret is stored
 * AES-256-GCM encrypted with the server-side ENCRYPTION_KEY — never plaintext,
 * never sent to the frontend after enrolment.
 */
export const adminTotp = sqliteTable("admin_totp", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secretEnc: text("secret_enc").notNull(), // base64(iv||ciphertext||tag)
  confirmedAt: integer("confirmed_at"), // null until the first code is verified
  createdAt: integer("created_at").notNull().default(now),
});

export const adminRecoveryCodes = sqliteTable(
  "admin_recovery_codes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(), // sha256(code) — code shown once
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    userIdx: index("admin_recovery_codes_user_idx").on(t.userId),
    hashIdx: index("admin_recovery_codes_hash_idx").on(t.codeHash),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Owner Command Center — audit, analytics, config                          */
/* -------------------------------------------------------------------------- */

/**
 * Append-only audit trail for every privileged action. Rows are kept even when
 * the target object is deleted. `meta` is small JSON and MUST NEVER contain a
 * secret value — record "credential X viewed", never the credential.
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorType: text("actor_type", { enum: ["owner", "admin", "system"] })
      .notNull()
      .default("owner"),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(), // e.g. "admin.login", "credential.viewed"
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: text("meta").notNull().default("{}"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    createdIdx: index("audit_log_created_idx").on(t.createdAt),
    actorIdx: index("audit_log_actor_idx").on(t.actorId),
    actionIdx: index("audit_log_action_idx").on(t.action),
  }),
);

/**
 * Structured product analytics. One row per meaningful event. Foreign keys are
 * ON DELETE SET NULL so historical funnels survive user/activity deletion.
 * `dedupeKey` (when set) is unique — makes retried/reloaded client events
 * idempotent.
 */
export const analyticsEvents = sqliteTable(
  "analytics_events",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    groupId: text("group_id").references(() => groups.id, {
      onDelete: "set null",
    }),
    activityId: text("activity_id").references(() => activities.id, {
      onDelete: "set null",
    }),
    props: text("props").notNull().default("{}"), // small JSON
    dedupeKey: text("dedupe_key"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    nameCreatedIdx: index("analytics_events_name_created_idx").on(
      t.name,
      t.createdAt,
    ),
    activityNameIdx: index("analytics_events_activity_name_idx").on(
      t.activityId,
      t.name,
    ),
    groupIdx: index("analytics_events_group_idx").on(t.groupId),
    userIdx: index("analytics_events_user_idx").on(t.userId),
    createdIdx: index("analytics_events_created_idx").on(t.createdAt),
    dedupeUnq: uniqueIndex("analytics_events_dedupe_unq").on(t.dedupeKey),
  }),
);

/** Server-evaluated feature flags. Never used for authorization. */
export const featureFlags = sqliteTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
  description: text("description").notNull().default(""),
  updatedAt: integer("updated_at").notNull().default(now),
  updatedBy: text("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
});

/**
 * Single-row key/value store for owner-controlled runtime config:
 * `owner_setup_completed_at`, `maintenance_mode`, `maintenance_message`, …
 */
export const systemSettings = sqliteTable("system_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
  updatedAt: integer("updated_at").notNull().default(now),
  updatedBy: text("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
});

/* -------------------------------------------------------------------------- */
/*  Owner Command Center — provider CRM                                       */
/* -------------------------------------------------------------------------- */

/**
 * Business contact details for an activity provider, kept where legitimately
 * obtained. Business information only — not unrelated personal data.
 */
export const providerContacts = sqliteTable(
  "provider_contacts",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    businessName: text("business_name"),
    email: text("email"),
    phone: text("phone"),
    website: text("website"),
    contactPage: text("contact_page"),
    address: text("address"),
    contactPerson: text("contact_person"),
    role: text("role"),
    preferredMethod: text("preferred_method"), // "email" | "phone" | "form" | ...
    notes: text("notes").notNull().default(""),
    nextFollowUpAt: integer("next_follow_up_at"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    providerIdx: index("provider_contacts_provider_idx").on(t.providerId),
  }),
);

/** A logged interaction with a provider — never auto-fabricated. */
export const providerCommunications = sqliteTable(
  "provider_communications",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    contactId: text("contact_id").references(() => providerContacts.id, {
      onDelete: "set null",
    }),
    kind: text("kind", {
      enum: ["email", "call", "meeting", "note", "other"],
    })
      .notNull()
      .default("note"),
    occurredAt: integer("occurred_at").notNull().default(now),
    subject: text("subject").notNull().default(""),
    status: text("status").notNull().default(""), // free text: "sent", "replied", …
    notes: text("notes").notNull().default(""),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    providerIdx: index("provider_comms_provider_idx").on(t.providerId),
  }),
);

/**
 * Evidence-based research record per activity (one row, replaced by each newer run).
 * It never holds a guess: every verified claim carries the source URL and the date it
 * was checked; anything that could not be verified is stored as such.
 *
 *   evidence    JSON [{field, found, verified, sourceUrl, checkedAt, status, note}]
 *               status: verified | likely | unverified | conflict | not_found | invalid
 *   sources     JSON [{url, kind, checkedAt}]   kind: official | organisation | register | external
 *   corrections JSON [{field, from, to, sourceUrl, confidence}]  (applied = corrections_applied)
 */
export const activityResearch = sqliteTable(
  "activity_research",
  {
    activityId: text("activity_id")
      .primaryKey()
      .references(() => activities.id, { onDelete: "cascade" }),
    /** Same vocabulary as activity_audits.outcome (approved | fix_data | manual | exclude | duplicate | closed). */
    verdict: text("verdict").notNull(),
    /** Does the venue / activity exist right now? confirmed | unconfirmed | closed | unknown */
    existence: text("existence").notNull().default("unknown"),
    /** Fit for VIBIN: fit | not_fit | unclear */
    suitability: text("suitability").notNull().default("unclear"),
    /** crawl = own-website fact check by script, agent = web research, owner = manual. */
    method: text("method").notNull(),
    evidence: text("evidence").notNull().default("[]"),
    sources: text("sources").notNull().default("[]"),
    corrections: text("corrections").notNull().default("[]"),
    correctionsApplied: integer("corrections_applied").notNull().default(0),
    duplicateOf: text("duplicate_of"),
    /** Why the verdict was reached (short, factual) and what stays uncertain. */
    note: text("note").notNull().default(""),
    runId: text("run_id"),
    researchedAt: integer("researched_at").notNull().default(now),
  },
  (t) => ({
    verdictIdx: index("activity_research_verdict_idx").on(t.verdict),
    methodIdx: index("activity_research_method_idx").on(t.method),
  }),
);

/**
 * Explicit, evidenced link between an activity and a contact address. Before this table the
 * link was implicit (same website domain), so one address could silently cover several
 * locations. `scope` says what the address is for; `status` says how well that is proven.
 */
export const activityContactLinks = sqliteTable(
  "activity_contact_links",
  {
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => outreachContacts.id, { onDelete: "cascade" }),
    /** activity (this activity only) | location (this venue) | organisation (the whole organisation) */
    scope: text("scope").notNull().default("organisation"),
    /** verified | likely | unverified | conflict | invalid */
    status: text("status").notNull().default("unverified"),
    /** domain (same website) | page (found on the activity's own page) | manual */
    linkSource: text("link_source").notNull().default("domain"),
    evidenceUrl: text("evidence_url"),
    note: text("note"),
    checkedAt: integer("checked_at"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.activityId, t.contactId] }),
    contactIdx: index("activity_contact_links_contact_idx").on(t.contactId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Owner Swipe Manager — the owner's own verdict on every activity           */
/* -------------------------------------------------------------------------- */

/**
 * The owner's decision per activity. One row per activity (never deleted, so the
 * `version` only ever goes up and a stale screen can always be detected).
 *   keep   — may stay in VIBIN (says nothing about whether its data is verified)
 *   delete — must be gone from all of VIBIN; every import/audit/research process skips it
 *   later  — skipped for now, no verdict
 *   none   — decision undone, back to "not reviewed yet"
 *   purged — emptied from the trash: the activity row is GONE for good; this row stays as a tombstone
 *            (title_key/url_key + a small JSON snapshot in `note`) so nothing can quietly re-add it
 * Deleting is a soft state (activities.active=0, status='inactive'): the row, its id and every
 * relation (votes, matches, plans, statistics) stay intact. `prev_*` is the visible state to
 * return to when the activity is restored. `title_key`/`url_key` let an import recognise a
 * deleted venue that comes back under a new id.
 *
 * No foreign key on purpose: the verdict must outlive the row, so that a permanently deleted
 * activity that the seed or an import adds again is still recognised. An orphan row is harmless.
 */
export const ownerActivityDecisions = sqliteTable(
  "owner_activity_decisions",
  {
    activityId: text("activity_id").primaryKey(),
    decision: text("decision", { enum: ["keep", "delete", "later", "none", "purged"] }).notNull(),
    /** Optimistic-lock counter: a change is only accepted when the caller saw the current version. */
    version: integer("version").notNull().default(1),
    prevActive: integer("prev_active"),
    prevStatus: text("prev_status"),
    titleKey: text("title_key"),
    urlKey: text("url_key"),
    /** The owner asked for this activity to be researched (again). */
    reresearch: integer("reresearch").notNull().default(0),
    note: text("note"),
    decidedBy: text("decided_by"),
    decidedAt: integer("decided_at").notNull().default(now),
  },
  (t) => ({
    decisionIdx: index("owner_activity_decisions_decision_idx").on(t.decision),
    titleKeyIdx: index("owner_activity_decisions_title_key_idx").on(t.titleKey),
    urlKeyIdx: index("owner_activity_decisions_url_key_idx").on(t.urlKey),
  }),
);

/**
 * Append-only log of every owner decision. No foreign key on purpose: the log must outlive
 * anything. `prev_*` + `prev_audit` hold the exact state before the change so "undo" restores
 * it precisely.
 */
export const ownerDecisionLog = sqliteTable(
  "owner_decision_log",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    activityId: text("activity_id").notNull(),
    /** decide | restore | undo | create | reresearch */
    kind: text("kind").notNull(),
    fromDecision: text("from_decision"),
    toDecision: text("to_decision"),
    /** The version of the decision row AFTER this change. */
    version: integer("version").notNull(),
    /** The activity's active/status before the change. */
    prevActive: integer("prev_active"),
    prevStatus: text("prev_status"),
    /** The decision row's own restore target (prev_active/prev_status) before the change. */
    prevDecActive: integer("prev_dec_active"),
    prevDecStatus: text("prev_dec_status"),
    /** JSON of the activity_audits row before the change (null = there was none). */
    prevAudit: text("prev_audit"),
    undone: integer("undone").notNull().default(0),
    note: text("note"),
    decidedBy: text("decided_by"),
    decidedAt: integer("decided_at").notNull().default(now),
  },
  (t) => ({
    activityIdx: index("owner_decision_log_activity_idx").on(t.activityId, t.seq),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Owner Command Center — provider outreach                                  */
/* -------------------------------------------------------------------------- */

/**
 * One row per organisation, keyed by the registrable domain of its own website,
 * so a business with eight activities is contacted once, not eight times. The
 * existing `providers` table only holds 2 data *sources*, so it cannot serve as
 * the organisation entity. Activities keep pointing at `activities.id`.
 */
export const outreachOrgs = sqliteTable(
  "outreach_orgs",
  {
    id: text("id").primaryKey(),
    domain: text("domain").notNull(),
    name: text("name").notNull(),
    websiteUrl: text("website_url").notNull(),
    activityCount: integer("activity_count").notNull().default(0),
    /** Result of the public-website contact check. */
    discoveryStatus: text("discovery_status", {
      enum: ["pending", "found", "none", "error", "skipped"],
    })
      .notNull()
      .default("pending"),
    discoveryNote: text("discovery_note"),
    discoveredAt: integer("discovered_at"),
    /** Excluded from outreach by the owner (or by a recorded objection). */
    excluded: integer("excluded").notNull().default(0),
    excludedReason: text("excluded_reason"),
    /** Why a human should look before anything is sent (null = nothing flagged). */
    reviewFlag: text("review_flag"),
    /** How sure we are that every activity on this domain belongs to ONE organisation. */
    groupConfidence: text("group_confidence", {
      enum: ["unchecked", "high", "medium", "low"],
    })
      .notNull()
      .default("unchecked"),
    groupSource: text("group_source"),
    groupNote: text("group_note"),
    /** The owner confirmed (or corrected) the grouping; assessment never overwrites it. */
    groupConfirmed: integer("group_confirmed").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    domainUnq: uniqueIndex("outreach_orgs_domain_unq").on(t.domain),
    discoveryIdx: index("outreach_orgs_discovery_idx").on(t.discoveryStatus),
    excludedIdx: index("outreach_orgs_excluded_idx").on(t.excluded),
  }),
);

export const outreachOrgActivities = sqliteTable(
  "outreach_org_activities",
  {
    orgId: text("org_id")
      .notNull()
      .references(() => outreachOrgs.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    confidence: text("confidence", { enum: ["high", "medium", "low"] }).notNull().default("high"),
    /** Why the link exists: derived from the website domain, or linked by hand. */
    source: text("source", { enum: ["domain", "manual"] }).notNull().default("domain"),
    /** Part of the activities named in the mail (the owner can untick). */
    included: integer("included").notNull().default(1),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.orgId, t.activityId] }),
    activityIdx: index("outreach_org_activities_activity_idx").on(t.activityId),
  }),
);

/** A candidate e-mail address with its provenance. Never invented or guessed. */
export const outreachContacts = sqliteTable(
  "outreach_contacts",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => outreachOrgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(), // lower-cased
    kind: text("kind", { enum: ["generic", "personal", "unknown"] })
      .notNull()
      .default("unknown"),
    sourceType: text("source_type", {
      enum: ["website_mailto", "website_text", "manual", "csv"],
    }).notNull(),
    sourceUrl: text("source_url"),
    /** The address' domain equals (or is a subdomain of) the website's domain. */
    domainMatches: integer("domain_matches").notNull().default(0),
    /** null = MX not looked up yet, 1 = domain accepts mail, 0 = it does not. */
    mxOk: integer("mx_ok"),
    verification: text("verification", {
      enum: ["unverified", "checked", "uncertain"],
    })
      .notNull()
      .default("unverified"),
    isPrimary: integer("is_primary").notNull().default(0),
    /** What the mailbox is for (info@ → general, reservaties@ → reservations …). */
    role: text("role").notNull().default("unknown"),
    /** How well the address itself is proven: verified | likely | unverified | invalid | not_found | conflict. */
    evidenceStatus: text("evidence_status").notNull().default("unverified"),
    evidenceUrl: text("evidence_url"),
    evidenceNote: text("evidence_note"),
    evidenceCheckedAt: integer("evidence_checked_at"),
    /** Set when this address belongs to ONE activity only (then only that one is named). */
    activityId: text("activity_id"),
    note: text("note"),
    foundAt: integer("found_at").notNull().default(now),
    checkedAt: integer("checked_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    orgEmailUnq: uniqueIndex("outreach_contacts_org_email_unq").on(t.orgId, t.email),
    emailIdx: index("outreach_contacts_email_idx").on(t.email),
  }),
);

export const outreachCampaigns = sqliteTable("outreach_campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status", {
    enum: ["running", "paused", "done", "cancelled"],
  })
    .notNull()
    .default("running"),
  /** true = test campaign: only ever goes to the configured test inbox. */
  testMode: integer("test_mode").notNull().default(1),
  total: integer("total").notNull().default(0),
  createdBy: text("created_by"),
  createdAt: integer("created_at").notNull().default(now),
  finishedAt: integer("finished_at"),
});

/**
 * Every outreach e-mail (draft → approved → queued → sent / failed). The body
 * actually sent is stored here. `approvedHash` pins the approval to the exact
 * recipient + subject + body the owner looked at.
 */
export const outreachMessages = sqliteTable(
  "outreach_messages",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => outreachOrgs.id, { onDelete: "cascade" }),
    contactId: text("contact_id").references(() => outreachContacts.id, {
      onDelete: "set null",
    }),
    campaignId: text("campaign_id").references(() => outreachCampaigns.id, {
      onDelete: "set null",
    }),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    status: text("status", {
      enum: ["draft", "approved", "queued", "sending", "sent", "failed", "cancelled"],
    })
      .notNull()
      .default("draft"),
    /** 1 = produced in test mode: sent to the test inbox / dry-run, never real. */
    testMode: integer("test_mode").notNull().default(0),
    approvedBy: text("approved_by"),
    approvedAt: integer("approved_at"),
    approvedHash: text("approved_hash"),
    queuedAt: integer("queued_at"),
    sentAt: integer("sent_at"),
    attempts: integer("attempts").notNull().default(0),
    /** Provider's id for the accepted message (or "dry-run" / "mock"). */
    providerMessageId: text("provider_message_id"),
    providerResult: text("provider_result"),
    error: text("error"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    orgIdx: index("outreach_messages_org_idx").on(t.orgId),
    statusIdx: index("outreach_messages_status_idx").on(t.status),
    campaignIdx: index("outreach_messages_campaign_idx").on(t.campaignId),
    // At most one non-cancelled message per contact per mode: a double click or a
    // network retry can never create (and so never send) a second copy.
    onePerContact: uniqueIndex("outreach_messages_one_per_contact")
      .on(t.contactId, t.testMode)
      .where(sql`status != 'cancelled' AND status != 'failed' AND contact_id IS NOT NULL`),
  }),
);

/** Which activities a message named, frozen at draft time (the body text is frozen with it). */
export const outreachMessageActivities = sqliteTable(
  "outreach_message_activities",
  {
    messageId: text("message_id")
      .notNull()
      .references(() => outreachMessages.id, { onDelete: "cascade" }),
    activityId: text("activity_id").notNull(),
    title: text("title").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.messageId, t.activityId] }),
    activityIdx: index("outreach_message_activities_activity_idx").on(t.activityId),
  }),
);

/** Do-not-contact list: a single address or a whole domain. */
export const outreachSuppressions = sqliteTable(
  "outreach_suppressions",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["email", "domain"] }).notNull(),
    value: text("value").notNull(), // lower-cased
    reason: text("reason", {
      enum: ["opt_out", "bounce", "complaint", "manual", "legal"],
    }).notNull(),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    valueUnq: uniqueIndex("outreach_suppressions_unq").on(t.kind, t.value),
  }),
);

/** Replies, notes and objections attached to an organisation (manual log). */
export const outreachEvents = sqliteTable(
  "outreach_events",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => outreachOrgs.id, { onDelete: "cascade" }),
    messageId: text("message_id").references(() => outreachMessages.id, {
      onDelete: "set null",
    }),
    kind: text("kind", {
      enum: ["reply", "note", "opt_out", "bounce", "complaint", "excluded", "contact_edited"],
    }).notNull(),
    body: text("body").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    orgIdx: index("outreach_events_org_idx").on(t.orgId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Owner Command Center — encrypted credential vault                        */
/* -------------------------------------------------------------------------- */

/**
 * Project-related secrets the owner has legitimate reason to keep (provider
 * portal logins, dev-service keys, test accounts). The secret is stored
 * AES-256-GCM encrypted with the server-side ENCRYPTION_KEY — the ciphertext
 * lives here, the key never does. Only `reveal` (with a fresh password
 * re-auth) ever decrypts, and every touch is logged.
 */
export const credentials = sqliteTable(
  "credentials",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    provider: text("provider"),
    category: text("category", {
      enum: [
        "activity_provider",
        "development",
        "services",
        "test_account",
        "other",
      ],
    })
      .notNull()
      .default("other"),
    username: text("username"),
    email: text("email"),
    url: text("url"),
    notes: text("notes").notNull().default(""),
    secretEnc: text("secret_enc").notNull(), // base64(iv||ciphertext||tag)
    tags: text("tags").notNull().default("[]"), // JSON array
    ownerId: text("owner_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
    lastAccessedAt: integer("last_accessed_at"),
  },
  (t) => ({
    categoryIdx: index("credentials_category_idx").on(t.category),
  }),
);

/** Every create / view / update / delete / export of a credential. Never the
 *  secret value itself. */
export const credentialAccessLog = sqliteTable(
  "credential_access_log",
  {
    id: text("id").primaryKey(),
    credentialId: text("credential_id").notNull(),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action", {
      enum: ["viewed", "created", "updated", "deleted", "exported"],
    }).notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    credIdx: index("credential_access_log_cred_idx").on(t.credentialId),
    createdIdx: index("credential_access_log_created_idx").on(t.createdAt),
  }),
);

/* -------------------------------------------------------------------------- */
/*  VIBIN File Manager — private documents (contracts, invoices, logos, ...)  */
/* -------------------------------------------------------------------------- */

/**
 * A folder in the document store. `area` says who may open it (see lib/doc-store.ts: general / company / contracts /
 * finance need the matching permission, owner is the owner's alone) and is inherited by every sub-folder.
 * Folders the app keeps itself (the standard tree, a company's dossier) carry a `systemKey`: they cannot be
 * renamed, moved or removed. Removal is a soft delete (`deletedAt`) so the trash can bring things back.
 */
export const docFolders = sqliteTable(
  "doc_folders",
  {
    id: text("id").primaryKey(),
    /** null = the top folder ("VIBIN"). No foreign key: the tree is kept consistent by the app, never cascaded away. */
    parentId: text("parent_id"),
    /** The parent's id, or "" for the top folder — lets (parent, name) be unique in one plain index. */
    parentKey: text("parent_key").notNull().default(""),
    name: text("name").notNull(),
    /** Lower-cased name: two names that differ only by case are the same name. */
    nameKey: text("name_key").notNull(),
    area: text("area", { enum: ["general", "company", "contracts", "finance", "owner"] })
      .notNull()
      .default("general"),
    /** Set on the folders of a company's dossier, so files can never end up in another company's folder. */
    companyId: text("company_id"),
    systemKey: text("system_key"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    deletedAt: integer("deleted_at"),
    deletedBy: text("deleted_by"),
  },
  (t) => ({
    nameUnq: uniqueIndex("doc_folders_name_unq")
      .on(t.parentKey, t.nameKey)
      .where(sql`${t.deletedAt} is null`),
    parentIdx: index("doc_folders_parent_idx").on(t.parentId),
    companyIdx: index("doc_folders_company_idx").on(t.companyId),
  }),
);

/** One stored file. The bytes live in `doc_file_chunks`; a file only exists for readers once `complete` = 1. */
export const docFiles = sqliteTable(
  "doc_files",
  {
    id: text("id").primaryKey(),
    folderId: text("folder_id")
      .notNull()
      .references(() => docFolders.id),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(),
    ext: text("ext").notNull().default(""),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    /** SHA-256 of the whole file (hex), taken when it was uploaded: proof that a backup / download is intact. */
    sha256: text("sha256").notNull(),
    /** Copied from the folder at upload: ties the file to one company, whatever folder it is moved to later. */
    companyId: text("company_id"),
    /** Optional link to the thing the file belongs to (a contract, an invoice, a payment). */
    linkType: text("link_type"),
    linkId: text("link_id"),
    note: text("note").notNull().default(""),
    uploadedBy: text("uploaded_by"),
    complete: integer("complete").notNull().default(0),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
    deletedAt: integer("deleted_at"),
    deletedBy: text("deleted_by"),
  },
  (t) => ({
    nameUnq: uniqueIndex("doc_files_name_unq")
      .on(t.folderId, t.nameKey)
      .where(sql`${t.deletedAt} is null`),
    companyIdx: index("doc_files_company_idx").on(t.companyId),
    linkIdx: index("doc_files_link_idx").on(t.linkType, t.linkId),
    createdIdx: index("doc_files_created_idx").on(t.createdAt),
  }),
);

/** The bytes of a file, in pieces below D1's 2 MB row limit. */
export const docFileChunks = sqliteTable(
  "doc_file_chunks",
  {
    fileId: text("file_id")
      .notNull()
      .references(() => docFiles.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.fileId, t.seq] }),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Databasebeheer — what was changed in the data, and how to take it back    */
/* -------------------------------------------------------------------------- */

/**
 * One change to the data made from Databasebeheer: a single edit, or an Excel import. An import first exists as a
 * "previewed" set (what WOULD change, nothing written yet); confirming applies it, and an applied set can be undone.
 * The old and new values of every touched row are kept in `db_changes`, which is what makes "undo" possible.
 */
export const dbChangeSets = sqliteTable(
  "db_change_sets",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["edit", "import"] }).notNull(),
    tableName: text("table_name").notNull(),
    status: text("status", { enum: ["previewed", "applied", "undone", "discarded", "failed"] }).notNull(),
    fileName: text("file_name"),
    /** SHA-256 of the uploaded Excel file: the same file cannot be applied twice. */
    fileSha256: text("file_sha256"),
    /** JSON: counts, warnings and the first rows that were refused. */
    summary: text("summary").notNull().default("{}"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    appliedAt: integer("applied_at"),
    undoneAt: integer("undone_at"),
    undoneBy: text("undone_by"),
    error: text("error"),
  },
  (t) => ({
    tableIdx: index("db_change_sets_table_idx").on(t.tableName, t.createdAt),
    shaIdx: index("db_change_sets_sha_idx").on(t.tableName, t.fileSha256),
  }),
);

export const dbChanges = sqliteTable(
  "db_changes",
  {
    setId: text("set_id")
      .notNull()
      .references(() => dbChangeSets.id, { onDelete: "cascade" }),
    rowId: text("row_id").notNull(),
    /** JSON object: only the columns that change, with the value they have NOW. */
    oldJson: text("old_json").notNull(),
    /** JSON object: the same columns with the value they get. */
    newJson: text("new_json").notNull(),
    /** 1 = changed in VIBIN after the Excel file was made: listed, but never applied. */
    conflict: integer("conflict").notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.setId, t.rowId] }),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Bedrijven & Partners, contracten, financiële administratie               */
/* -------------------------------------------------------------------------- */

/**
 * A company VIBIN works (or wants to work) with. Not the same as `outreach_orgs` (one row per website found while
 * looking for providers): a partner company is a real business relationship with a profile, contact persons, contracts and
 * a document dossier. `outreachOrgId` optionally points back to the outreach record it was taken over from, so the
 * existing company data is reused instead of typed again.
 */
export const partnerCompanies = sqliteTable(
  "partner_companies",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    enterpriseNumber: text("enterprise_number"),
    vatNumber: text("vat_number"),
    street: text("street"),
    postalCode: text("postal_code"),
    city: text("city"),
    country: text("country").notNull().default("BE"),
    website: text("website"),
    email: text("email"),
    phone: text("phone"),
    locationCount: integer("location_count"),
    status: text("status", { enum: ["prospect", "in_talks", "active", "paused", "ended"] })
      .notNull()
      .default("prospect"),
    notes: text("notes").notNull().default(""),
    outreachOrgId: text("outreach_org_id"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
    /** Archived companies are hidden from the lists but never deleted (their contracts and files must stay). */
    archivedAt: integer("archived_at"),
  },
  (t) => ({
    nameIdx: index("partner_companies_name_idx").on(t.name),
    statusIdx: index("partner_companies_status_idx").on(t.status),
    numberIdx: index("partner_companies_number_idx").on(t.enterpriseNumber),
    orgIdx: index("partner_companies_org_idx").on(t.outreachOrgId),
  }),
);

export const partnerContacts = sqliteTable(
  "partner_contacts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => partnerCompanies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: text("role"),
    email: text("email"),
    phone: text("phone"),
    isPrimary: integer("is_primary").notNull().default(0),
    note: text("note"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    companyIdx: index("partner_contacts_company_idx").on(t.companyId),
  }),
);

/**
 * A contract with one company. The agreed terms live in `terms` (JSON, validated on the server) and every saved state of
 * them is kept as an immutable row in `contract_versions`; the generated PDF / Word files of each version are stored in the
 * company's dossier (doc_files). Nothing here is legal advice: the wording comes from the owner's own templates and is marked
 * "not legally checked" until the owner records a legal review.
 */
export const contracts = sqliteTable(
  "contracts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => partnerCompanies.id),
    title: text("title").notNull(),
    kind: text("kind", { enum: ["commission", "fixed", "affiliate", "other"] }).notNull(),
    status: text("status", {
      enum: ["draft", "pending_approval", "sent", "signed", "active", "expired", "terminated"],
    })
      .notNull()
      .default("draft"),
    /** The terms of the CURRENT version (a copy of contract_versions.terms of `currentVersion`). */
    terms: text("terms").notNull().default("{}"),
    templateVersion: text("template_version").notNull(),
    currentVersion: integer("current_version").notNull().default(1),
    /** YYYY-MM-DD */
    startDate: text("start_date"),
    endDate: text("end_date"),
    legalReviewedAt: integer("legal_reviewed_at"),
    legalReviewedBy: text("legal_reviewed_by"),
    approvedAt: integer("approved_at"),
    approvedBy: text("approved_by"),
    sentAt: integer("sent_at"),
    signedAt: integer("signed_at"),
    terminatedAt: integer("terminated_at"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    companyIdx: index("contracts_company_idx").on(t.companyId),
    statusIdx: index("contracts_status_idx").on(t.status),
  }),
);

export const contractVersions = sqliteTable(
  "contract_versions",
  {
    id: text("id").primaryKey(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    terms: text("terms").notNull(),
    /** The full contract text as generated (plain text), kept so a version can always be read as it was. */
    bodyText: text("body_text").notNull(),
    /** SHA-256 of bodyText: proves the text of a version was not altered afterwards. */
    contentSha256: text("content_sha256").notNull(),
    pdfFileId: text("pdf_file_id"),
    docxFileId: text("docx_file_id"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    versionUnq: uniqueIndex("contract_versions_unq").on(t.contractId, t.version),
  }),
);

/** The history of a contract: created, new version, every status change, legal review. */
export const contractEvents = sqliteTable(
  "contract_events",
  {
    id: text("id").primaryKey(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    note: text("note"),
    actorId: text("actor_id"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    contractIdx: index("contract_events_contract_idx").on(t.contractId, t.createdAt),
  }),
);

/**
 * Financial administration per company: invoices VIBIN issued (or will issue), payments received against them and credit
 * notes. Administration ONLY: nothing here pays, sends or collects anything. What is still open on an invoice is computed
 * from the payments linked to it, never typed in, so the numbers cannot drift apart.
 */
export const financeEntries = sqliteTable(
  "finance_entries",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => partnerCompanies.id),
    contractId: text("contract_id"),
    kind: text("kind", { enum: ["invoice", "payment", "credit_note"] }).notNull(),
    /** The invoice / credit note number as on the document (free text), or a payment reference. */
    reference: text("reference"),
    description: text("description").notNull().default(""),
    /** Always positive; the kind says which way it counts. */
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    /** YYYY-MM-DD: invoice date / payment date */
    entryDate: text("entry_date").notNull(),
    dueDate: text("due_date"),
    /** A payment points to the invoice it settles (optional: an unallocated payment is allowed). */
    relatedEntryId: text("related_entry_id"),
    method: text("method"),
    /** The invoice document in the dossier, if one was added. */
    fileId: text("file_id"),
    cancelledAt: integer("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    companyIdx: index("finance_entries_company_idx").on(t.companyId, t.entryDate),
    relatedIdx: index("finance_entries_related_idx").on(t.relatedEntryId),
    contractIdx: index("finance_entries_contract_idx").on(t.contractId),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Inferred types                                                           */
/* -------------------------------------------------------------------------- */

export type User = typeof users.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type Group = typeof groups.$inferSelect;
export type GroupSettings = typeof groupSettings.$inferSelect;
export type GroupMember = typeof groupMembers.$inferSelect;
export type GroupInvite = typeof groupInvites.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type ActivityCategory = typeof activityCategories.$inferSelect;
export type ActivityVote = typeof activityVotes.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type DateOption = typeof dateOptions.$inferSelect;
export type DateVote = typeof dateVotes.$inferSelect;
export type Plan = typeof plans.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Report = typeof reports.$inferSelect;
export type Provider = typeof providers.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type EventSourceRow = typeof eventSources.$inferSelect;
export type AdminSession = typeof adminSessions.$inferSelect;
export type AdminTotp = typeof adminTotp.$inferSelect;
export type AdminRecoveryCode = typeof adminRecoveryCodes.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type AnalyticsEvent = typeof analyticsEvents.$inferSelect;
export type FeatureFlag = typeof featureFlags.$inferSelect;
export type SystemSetting = typeof systemSettings.$inferSelect;
export type DocFolder = typeof docFolders.$inferSelect;
export type DocFile = typeof docFiles.$inferSelect;
export type DbChangeSet = typeof dbChangeSets.$inferSelect;
export type PartnerCompany = typeof partnerCompanies.$inferSelect;
export type Contract = typeof contracts.$inferSelect;
export type FinanceEntry = typeof financeEntries.$inferSelect;

/* -------------------------------------------------------------------------- */
/* Back-ups (Fase 9): snapshots of the tables, sealed under ENCRYPTION_KEY.    */
/* -------------------------------------------------------------------------- */

/** One back-up: when, what kind, whether it worked and what is in it (the manifest has no data and no secrets). */
export const backupSnapshots = sqliteTable(
  "backup_snapshots",
  {
    id: text("id").primaryKey(),
    /** Where the back-up was first made (stays the same when it is imported on another copy of the site). */
    uid: text("uid").notNull(),
    /** daily (automatic) | manual | pre_restore | imported */
    kind: text("kind").notNull(),
    /** running | ok | failed */
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    finishedAt: integer("finished_at"),
    createdBy: text("created_by"),
    manifest: text("manifest"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    error: text("error"),
    verifiedAt: integer("verified_at"),
    verifyOk: integer("verify_ok"),
    note: text("note"),
  },
  (t) => ({
    createdIdx: index("backup_snapshots_created_idx").on(t.createdAt),
    uidIdx: index("backup_snapshots_uid_idx").on(t.uid),
  }),
);

/** The rows of one table in one back-up, in sealed blocks below D1's 2 MB row limit. */
export const backupParts = sqliteTable(
  "backup_parts",
  {
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => backupSnapshots.id, { onDelete: "cascade" }),
    tableName: text("table_name").notNull(),
    part: integer("part").notNull(),
    rows: integer("rows").notNull(),
    sha256: text("sha256").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.snapshotId, t.tableName, t.part] }),
  }),
);

/* -------------------------------------------------------------------------- */
/*  Public landing page ("binnenkort" screen): sign-ups and visit counts      */
/* -------------------------------------------------------------------------- */

/**
 * Someone who signed up on the public landing page: a person who wants to hear when VIBIN opens (`user`), or a company that wants to be
 * contacted (`business`). Kept apart from `users` on purpose: these people have no account. One row per (kind, e-mail address): signing
 * up twice changes nothing. The utm_* columns say which advertisement or link brought the person; `consent_version` says which notice
 * was shown next to the form. Only the owner sees this table (Admin → Aanmeldingen).
 */
export const signups = sqliteTable(
  "signups",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["user", "business"] }).notNull(),
    /** Lower-cased and trimmed. */
    email: text("email").notNull(),
    name: text("name"),
    company: text("company"),
    website: text("website"),
    message: text("message"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    /** Host name of the site the visitor came from (e.g. l.instagram.com), never a full address. */
    referrer: text("referrer"),
    consentVersion: text("consent_version").notNull(),
    /** Companies only: `new` until the owner marks the request as dealt with. */
    status: text("status", { enum: ["new", "handled"] }).notNull().default("new"),
    handledAt: integer("handled_at"),
    /** People only: when the welcome mail was accepted by the mail provider. Null = not sent yet (also for everyone who signed up before the mail existed). */
    welcomeSentAt: integer("welcome_sent_at"),
    /** Set while a send is under way, so two runs (the sign-up itself and the 30-minute cron) never mail the same person twice. */
    welcomeClaimedAt: integer("welcome_claimed_at"),
    /** How many times a send was started for this person (1 = sent at the first try). */
    welcomeAttempts: integer("welcome_attempts").notNull().default(0),
    welcomeError: text("welcome_error"),
    /** The person removed themselves with the link in the mail. The row stays as a "do not mail" note; it is not counted as on the list. */
    unsubscribedAt: integer("unsubscribed_at"),
    /** The language the person used on the page (en, nl, fr, de): the welcome mail comes in the same language. */
    language: text("language").notNull().default("en"),
    /** People only, optional: what they would like to do with friends (a JSON array of keys, see lib/landing-i18n.ts) and the one activity they want to see. */
    interests: text("interests"),
    wish: text("wish"),
    answeredAt: integer("answered_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    kindEmailUq: uniqueIndex("signups_kind_email_uq").on(t.kind, t.email),
    createdIdx: index("signups_created_idx").on(t.createdAt),
    kindCreatedIdx: index("signups_kind_created_idx").on(t.kind, t.createdAt),
  }),
);

/** Visits to the landing page per day and per advertisement (utm source + campaign): counts only, no person, no cookie, no address. */
export const landingDaily = sqliteTable(
  "landing_daily",
  {
    /** UTC day, YYYY-MM-DD. */
    day: text("day").notNull(),
    source: text("source").notNull().default(""),
    campaign: text("campaign").notNull().default(""),
    views: integer("views").notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.day, t.source, t.campaign] }),
  }),
);

/**
 * A milestone that was reached: 100 people on the wait list, 1,000 visits, … (see lib/milestones.ts). One row per metric and threshold, ever.
 * `silent` rows were already reached when the first check ran (the feature did not exist yet): they are history, not something to celebrate.
 */
export const milestones = sqliteTable(
  "milestones",
  {
    id: text("id").primaryKey(),
    metric: text("metric").notNull(),
    threshold: integer("threshold").notNull(),
    /** The value when it was noticed (above the threshold when the check ran late). */
    value: integer("value").notNull(),
    silent: integer("silent").notNull().default(0),
    reachedAt: integer("reached_at").notNull().default(now),
  },
  (t) => ({
    metricThresholdUq: uniqueIndex("milestones_metric_threshold_uq").on(t.metric, t.threshold),
    reachedIdx: index("milestones_reached_idx").on(t.reachedAt),
  }),
);

/** Who has already seen the celebration of a milestone (each person in the admin gets it once). */
export const milestoneSeen = sqliteTable(
  "milestone_seen",
  {
    userId: text("user_id").notNull(),
    milestoneId: text("milestone_id").notNull(),
    seenAt: integer("seen_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.milestoneId] }),
  }),
);

/**
 * A change in the audit log that has been put back (see lib/undo.ts). Kept next to the audit log, never inside it: the log itself is never rewritten.
 * The primary key is what makes two clicks (or two people) unable to put the same change back twice.
 */
export const auditUndo = sqliteTable("audit_undo", {
  auditId: text("audit_id").primaryKey(),
  undoneBy: text("undone_by").references(() => users.id, { onDelete: "set null" }),
  undoneAt: integer("undone_at").notNull().default(now),
});

/**
 * A copy of every activity row that a catalogue clean-up changed (hidden, re-categorised, new photo), taken in SQL right before the change, with its audit
 * row: the way back (scripts/catalogue/revert.sql). One row per activity and batch. See docs/catalogue.md.
 */
export const catalogueCleanupBackup = sqliteTable(
  "catalogue_cleanup_backup",
  {
    activityId: text("activity_id").notNull(),
    batch: text("batch").notNull(),
    /** JSON of the columns that were changed, as they were. */
    beforeJson: text("before_json").notNull(),
    /** JSON of the activity's audit row as it was (null when it had none). */
    auditJson: text("audit_json"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.activityId, t.batch] }),
  }),
);

/**
 * Messages to send by e-mail or web push (match, near-match, deadline, plan, the day after). Also the record of what was sent.
 * `dedupeKey` is unique, so the same reminder can never go out twice.
 */
export const outbox = sqliteTable(
  "outbox",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupId: text("group_id").references(() => groups.id, { onDelete: "cascade" }),
    channel: text("channel", { enum: ["mail", "push"] }).notNull(),
    kind: text("kind", { enum: ["match", "near", "deadline", "plan", "after"] }).notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    data: text("data").notNull().default("{}"),
    /** not useful any more after this moment */
    expiresAt: integer("expires_at"),
    claimedAt: integer("claimed_at"),
    sentAt: integer("sent_at"),
    skippedAt: integer("skipped_at"),
    skipReason: text("skip_reason"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    dedupeUnq: uniqueIndex("outbox_dedupe_unq").on(t.dedupeKey),
    openIdx: index("outbox_open_idx").on(t.sentAt, t.skippedAt),
    userIdx: index("outbox_user_idx").on(t.userId, t.sentAt),
    groupIdx: index("outbox_group_idx").on(t.groupId),
  }),
);

/** Browsers that asked for notifications (Web Push). */
export const webPushSubs = sqliteTable(
  "web_push_subs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    endpointUnq: uniqueIndex("web_push_subs_endpoint_unq").on(t.endpoint),
    userIdx: index("web_push_subs_user_idx").on(t.userId),
  }),
);

/** "Did you go?" the morning after a plan: one answer per person per plan. Only groups with a plan for an activity can judge it. */
export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    outcome: text("outcome", { enum: ["yes", "no", "moved"] }).notNull(),
    thumb: text("thumb", { enum: ["up", "down"] }),
    labels: text("labels").notNull().default("[]"),
    comment: text("comment"),
    /** the owner hid the sentence */
    hidden: integer("hidden").notNull().default(0),
    via: text("via"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    oneUnq: uniqueIndex("reviews_plan_user_unq").on(t.planId, t.userId),
    activityIdx: index("reviews_activity_idx").on(t.activityId),
    groupIdx: index("reviews_group_idx").on(t.groupId),
  }),
);
