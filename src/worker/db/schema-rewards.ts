/**
 * Group deals, points & rewards, "who does what" and the rainy-day swap.
 *
 * Kept in its own file (drizzle.config.ts lists both) so it can grow without touching the main schema.
 * Nothing here is filled in by the app: deals and rewards are only ever created by staff in the admin,
 * after an agreement with the business.
 */
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { activities, groups, partnerCompanies, plans, users } from "./schema";

const now = sql`(unixepoch())`;

/** A deal a company agreed to, shown on one activity ("free nachos from 6 people"). */
export const deals = sqliteTable(
  "deals",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => partnerCompanies.id),
    /** A deleted (purged) activity is refused while a deal points at it: see routes/admin-swipe.ts. */
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id),
    title: text("title").notNull(),
    conditions: text("conditions").notNull().default(""),
    minPeople: integer("min_people").notNull().default(2),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    /** Total number of groups that may use it. Empty = no limit. */
    maxRedemptions: integer("max_redemptions"),
    /** What the company pays VIBIN, only used for the figures: nothing is billed automatically. */
    feeCents: integer("fee_cents"),
    feeBasis: text("fee_basis", { enum: ["group", "person"] }).notNull().default("group"),
    /** The company pays to have it shown: users see the word "Sponsored". */
    sponsored: integer("sponsored", { mode: "boolean" }).notNull().default(false),
    active: integer("active", { mode: "boolean" }).notNull().default(false),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    activityIdx: index("deals_activity_idx").on(t.activityId, t.active),
    companyIdx: index("deals_company_idx").on(t.companyId),
  }),
);

/** Something users can get with points. No company = a perk VIBIN hands out itself. */
export const rewards = sqliteTable(
  "rewards",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").references(() => partnerCompanies.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    cost: integer("cost").notNull(),
    stock: integer("stock"),
    perUser: integer("per_user").notNull().default(1),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    active: integer("active", { mode: "boolean" }).notNull().default(false),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => ({
    companyIdx: index("rewards_company_idx").on(t.companyId),
  }),
);

/** The secret link a company uses to confirm codes. Only the hash of its long random token is stored. */
export const venueAccess = sqliteTable(
  "venue_access",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => partnerCompanies.id),
    tokenHash: text("token_hash").notNull(),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(now),
    lastUsedAt: integer("last_used_at"),
    revokedAt: integer("revoked_at"),
  },
  (t) => ({
    tokenIdx: uniqueIndex("venue_access_token_idx").on(t.tokenHash),
    companyIdx: index("venue_access_company_idx").on(t.companyId),
  }),
);

/** One code: a group's deal or one person's reward, confirmed once by the company (or by staff). */
export const redemptions = sqliteTable(
  "redemptions",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["deal", "reward"] }).notNull(),
    dealId: text("deal_id").references(() => deals.id, { onDelete: "set null" }),
    rewardId: text("reward_id").references(() => rewards.id, { onDelete: "set null" }),
    companyId: text("company_id"),
    /** Kept as it was, so the history stays readable after a deal or reward changes. */
    title: text("title").notNull(),
    code: text("code").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    planId: text("plan_id").references(() => plans.id, { onDelete: "set null" }),
    groupName: text("group_name"),
    groupSize: integer("group_size"),
    /** How many people the company counted when confirming. */
    people: integer("people"),
    cost: integer("cost"),
    feeCents: integer("fee_cents"),
    channel: text("channel", { enum: ["web", "app"] }).notNull().default("web"),
    status: text("status", { enum: ["open", "confirmed", "cancelled", "expired"] })
      .notNull()
      .default("open"),
    expiresAt: integer("expires_at").notNull(),
    confirmedAt: integer("confirmed_at"),
    confirmedVia: text("confirmed_via", { enum: ["venue", "admin"] }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    codeIdx: uniqueIndex("redemptions_code_idx").on(t.code),
    userIdx: index("redemptions_user_idx").on(t.userId, t.createdAt),
    planIdx: index("redemptions_plan_idx").on(t.planId),
    dealIdx: index("redemptions_deal_idx").on(t.dealId, t.status),
    companyIdx: index("redemptions_company_idx").on(t.companyId, t.status, t.confirmedAt),
  }),
);

/** Every point ever earned or spent. The balance is the sum; the level looks at what was earned. */
export const pointsLedger = sqliteTable(
  "points_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    points: integer("points").notNull(),
    /** What caused it (a plan, a code): together with user and kind this can happen only once. */
    refId: text("ref_id").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    onceIdx: uniqueIndex("points_ledger_once_idx").on(t.userId, t.kind, t.refId),
    userIdx: index("points_ledger_user_idx").on(t.userId, t.createdAt),
    kindIdx: index("points_ledger_kind_idx").on(t.kind, t.createdAt),
  }),
);

/** "Yes, we went" on a plan. Two members saying it confirms the visit. */
export const planVisits = sqliteTable(
  "plan_visits",
  {
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.planId, t.userId] }),
  }),
);

/** Who books, who drives and who rides along. */
export const planRoles = sqliteTable(
  "plan_roles",
  {
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["book", "drive", "ride"] }).notNull(),
    /** Free seats a driver offers. */
    seats: integer("seats"),
    /** The driver a rider goes with. */
    driverId: text("driver_id"),
    /** When the booker ticked "booked". */
    doneAt: integer("done_at"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.planId, t.userId, t.role] }),
  }),
);

/** Rain forecast: who wants to swap to which indoor activity. The plan only changes when everybody agrees. */
export const planSwapVotes = sqliteTable(
  "plan_swap_votes",
  {
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.planId, t.userId] }),
  }),
);

/** "Make a day of it": places a member added to the plan, next to the matched activity. */
export const planAddons = sqliteTable(
  "plan_addons",
  {
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    /** plain id: the addition stays when an account goes */
    addedBy: text("added_by").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => ({ pk: primaryKey({ columns: [t.planId, t.activityId] }) }),
);
