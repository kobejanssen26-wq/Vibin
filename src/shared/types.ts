/**
 * API response DTOs — the contract between the Worker and the React client.
 * These are hand-written (not inferred from Drizzle) so the wire format stays
 * stable and never leaks internal columns (e.g. password_hash, other members'
 * individual votes).
 */
import type {
  BudgetBand,
  CategoryId,
  DateMode,
  GroupStatus,
  PriceBand,
  TimeBand,
} from "./constants";

export interface PublicUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  initials: string;
}

export interface Me extends PublicUser {
  /** signed in through an invite link with only a first name */
  isGuest?: boolean;
  email: string;
  emailVerified: boolean;
  /** false for accounts made with a mailed code or Google: they confirm changes with a code instead */
  hasPassword?: boolean;
  role: "user" | "admin" | "developer" | "owner";
  age: number | null;
  locationLabel: string | null;
  bio: string | null;
}

export interface GroupMemberDTO extends PublicUser {
  role: "creator" | "member";
  status: "active" | "inactive" | "removed" | "left";
  joinedAt: number;
  isYou: boolean;
  isGuest?: boolean;
  /** cards swiped so far */
  swiped?: number;
  /** counts for "everyone agrees" (a guest only after a few swipes) */
  counts?: boolean;
  /** finished the round */
  done?: boolean;
  /** you blocked this person: you no longer see their messages (only set when true) */
  blockedByYou?: boolean;
  /** set when another member has the same first name: a colour of their own */
  tone?: number;
  /** organiser only: how they came in / what they use; null = unknown (before this was recorded) */
  joinedVia?: string | null;
  lastVia?: string | null;
}

export interface GroupSettingsDTO {
  categories: CategoryId[];
  allActivities: boolean;
  locationLabel: string | null;
  lat: number | null;
  lng: number | null;
  radiusKm: number;
  budgetBand: BudgetBand;
  /** The youngest person in the group (see YOUNGEST_AGE_OPTIONS); null = no age filter. */
  youngestAge: number | null;
  dateMode: DateMode;
  dateSpecific: number | null;
  timeBand: TimeBand;
  timeSpecific: string | null;
  /** derived: does the group already know when? (skips date-matching phase) */
  dateKnown: boolean;
  /** everyone chooses their own distance, start place and budget (the organiser's values are the default) */
  ownWishes: boolean;
  /** members see each other's yes and no on their profile */
  openChoices: boolean;
}

/** One member, as the others in the group see them. */
export interface MemberProfileDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  role: "creator" | "member";
  isGuest: boolean;
  isYou: boolean;
  joinedAt: number;
  /** cards judged in this group */
  swiped: number;
  /** what counts for them, when everyone chooses their own; else null */
  wishes: WishDTO | null;
  /** the organiser's choice (what counts for everyone when wishes are shared) */
  groupWishes: { locationLabel: string | null; radiusKm: number; budgetBand: BudgetBand };
  /** their yes and no can be seen (your own profile always) */
  open: boolean;
  liked: number;
  passed: number;
  /** only cards you judged yourself */
  choices: { activityId: string; title: string; category: CategoryId; value: ActivityVoteValue; matched: boolean }[];
  /** cards they judged that you haven't yet */
  hidden: number;
  /** they also chose before choices were visible; those stay private */
  olderPrivate: boolean;
}

/** What one member wants, when everyone chooses for themselves. */
export interface WishDTO {
  /** what counts for this member: what they chose, else the organiser's */
  locationLabel: string | null;
  radiusKm: number;
  budgetBand: BudgetBand;
  /** false: nothing of their own, they go with the organiser */
  own: boolean;
  /** only what they chose themselves; null = like the organiser */
  chosen: { locationLabel: string | null; radiusKm: number | null; budgetBand: BudgetBand | null };
}

/* -------------------------------- costs -------------------------------- */
/** Somebody in the group's ledger. `name` is null when their account is gone. */
export interface CostPersonDTO {
  id: string;
  name: string | null;
  avatarUrl: string | null;
  /** still gets back (+) or still owes (−), in cents */
  netCents: number;
  /** they filled in a bank account, so a payment QR can be made */
  hasPayout: boolean;
  isYou: boolean;
  /** in the group now (can be chosen for a new expense) */
  current: boolean;
}

export interface ExpenseDTO {
  id: string;
  title: string;
  amountCents: number;
  paidBy: string;
  sharedWith: string[];
  yourShareCents: number;
  createdAt: number;
  canDelete: boolean;
}

export interface PaymentDTO {
  id: string;
  from: string;
  to: string;
  amountCents: number;
  createdAt: number;
  canDelete: boolean;
}

/** Where to send money: only for people you owe, and your own. */
export interface PayoutDTO {
  holderName: string;
  iban: string;
}

export interface CostsDTO {
  groupName: string;
  totalCents: number;
  expenses: ExpenseDTO[];
  payments: PaymentDTO[];
  people: CostPersonDTO[];
  /** what settles everything, fewest-looking payments */
  transfers: { from: string; to: string; amountCents: number }[];
  payees: Record<string, PayoutDTO>;
  isCreator: boolean;
}

/* -------------------------------- a day out -------------------------------- */
/** A place near the plan: suggested, or added by a member. */
export interface DayOutItemDTO {
  activity: ActivityDTO;
  /** from the matched activity, not from anybody's home */
  km: number;
  /** who added it (only for added ones; null when that account is gone) */
  addedBy: string | null;
  canRemove: boolean;
}

export interface DayOutDTO {
  added: DayOutItemDTO[];
  suggestions: DayOutItemDTO[];
}

/** How far a place is for one member. */
export interface DistanceDTO {
  name: string;
  km: number;
  you: boolean;
}

export interface GroupDTO {
  /** A surprise for somebody who is not in this group and can't join it (their name); null or missing: an ordinary group. */
  surprise?: { name: string } | null;
  id: string;
  name: string;
  status: GroupStatus;
  createdAt: number;
  isCreator: boolean;
  memberCount: number;
  activeMemberCount: number;
  settings: GroupSettingsDTO | null;
  members: GroupMemberDTO[];
  /** cards per person in the current round(s); null = a group without rounds */
  roundSize?: number | null;
  /** cards per round as chosen by the organiser */
  roundStep?: number | null;
  deadlineAt?: number | null;
  majorityWins?: boolean;
  /** the deadline passed without a match: the final is open */
  finale?: boolean;
  /** members that count for a match right now */
  countingCount?: number;
  /** "we are with N": no match before this many count */
  expectedMembers?: number | null;
  /** your wishes, when everyone chooses their own */
  myWishes?: WishDTO | null;
  inviteCode: string | null;
  inviteUrl: string | null;
}

export interface GroupSummaryDTO {
  id: string;
  name: string;
  status: GroupStatus;
  memberCount: number;
  activeMemberCount: number;
  dateKnown: boolean;
  /** progress on the current card, if swiping */
  progress: { voted: number; total: number } | null;
  matchCount: number;
  upcomingPlan: PlanDTO | null;
  lastActivityAt: number;
}

export type PriceType = "per_person" | "per_group" | "from_per_person" | "free" | "varies";
export type IndoorOutdoor = "indoor" | "outdoor" | "both" | null;
export type ActivityStatus = "verified" | "needs_review" | "outdated" | "inactive";

export interface ActivityDTO {
  id: string;
  title: string;
  /** set on a live event: the only moments it can be visited, soonest first ([start, end] in epoch seconds; 00:00 = time not given) */
  event: { sessions: [number, number][]; endsAt: number } | null;
  /** short, card-length copy (~25-55 words) */
  description: string;
  /** longer copy for the expanded/match view — falls back to `description`
   *  when no separately-written full description exists */
  fullDescription: string;
  /** set when the description text is adapted from a CC BY-SA source (Wikipedia):
   *  the licence requires the credit to be shown next to the text */
  descriptionCredit: { label: string; url: string } | null;
  category: CategoryId;
  subcategory: string | null;
  categoryLabel: string;
  categoryIcon: string;
  // provider / source
  provider: string | null;
  providerWebsite: string | null;
  // location
  locationLabel: string;
  address: string | null;
  city: string | null;
  country: string;
  lat: number | null;
  lng: number | null;
  /** straight-line km from the group's chosen point, when one is set */
  distanceKm: number | null;
  // pricing
  priceCents: number | null;
  priceType: PriceType;
  priceBand: PriceBand;
  priceLabel: string;
  /** true when priceLabel is a category/estimate-level figure, not a
   *  venue-verified exact price — UI should show it as an approximation */
  priceIsEstimate: boolean;
  currency: string;
  // logistics
  durationMin: number | null;
  minParticipants: number | null;
  maxParticipants: number | null;
  minAge: number | null;
  indoorOutdoor: IndoorOutdoor;
  accessibility: string | null;
  openingHours: Record<string, string>;
  // links
  websiteUrl: string | null;
  bookingUrl: string | null;
  ticketUrl: string | null;
  // media
  imageUrl: string | null;
  images: string[];
  /** where imageUrl came from, e.g. "Wikimedia Commons" | "Unsplash" | "provider" */
  imageSource: string | null;
  /** author + licence credit for imageUrl — shown as a caption when required */
  imageAttribution: string | null;
  /** The photo's source page (with its licence), when it is known. */
  imageCreditUrl?: string | null;
  tags: string[];
  // provenance
  source: string;
  sourceUrl: string | null;
  lastVerifiedAt: number | null;
  status: ActivityStatus;
  /** what VIBIN can honestly say about outbound clicks — never implies a deal */
  monetizationType:
    | "none"
    | "outbound_tracking"
    | "affiliate"
    | "direct_partner"
    | "booking_partner";
  /** activity info only — NOT a live-availability guarantee */
  availabilityNote: string;
}

/* --------------------------------- events -------------------------------- */

export type EventKind =
  | "sports"
  | "music"
  | "culture"
  | "market"
  | "festival"
  | "seasonal"
  | "food"
  | "family"
  | "community"
  | "nightlife"
  | "other";

export type EventStatus =
  | "upcoming"
  | "live"
  | "completed"
  | "cancelled"
  | "postponed"
  | "sold_out"
  | "unknown";

export type EventPriceType = "free" | "paid" | "varies" | "unknown";
export type EventVerification = "verified" | "needs_review" | "unverified" | "archived";

export interface EventDTO {
  id: string;
  title: string;
  description: string;
  kind: EventKind;
  category: CategoryId | null;
  subcategory: string | null;
  // where
  venueName: string | null;
  address: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  // when
  startsAt: number;
  endsAt: number | null;
  allDay: boolean;
  timezone: string;
  /** human countdown, e.g. "Tonight 20:00", "In 3 days", "Live now" */
  whenLabel: string;
  status: EventStatus;
  // price (never invented — null means unknown)
  priceType: EventPriceType;
  priceMinCents: number | null;
  priceMaxCents: number | null;
  currency: string;
  priceLabel: string;
  // links & media
  url: string | null;
  ticketUrl: string | null;
  imageUrl: string | null;
  imageSource: string | null;
  imageAttribution: string | null;
  tags: string[];
  // provenance
  source: string;
  sourceUrl: string | null;
  verificationStatus: EventVerification;
  lastSyncedAt: number | null;
  /** events are third-party info — always shown with a freshness caveat */
  freshnessNote: string;
}

export type ActivityVoteValue = "like" | "nope" | "superlike";

export interface SwipeCardDTO {
  activity: ActivityDTO;
  /** this user's existing vote on this card, if any (for undo / re-entry) */
  yourVote: ActivityVoteValue | null;
  position: number;
  deckSize: number;
  /** how far it is per member, when everyone chooses their own start place */
  distances?: DistanceDTO[];
}

export interface SwipeStateDTO {
  groupId: string;
  status: GroupStatus;
  /** activities materialised into the shared pool so far (grows in batches) */
  deckSize: number;
  /** cards still awaiting this user's vote, in order */
  queue: SwipeCardDTO[];
  /** most recent card this user voted on (for undo) */
  lastVoted: SwipeCardDTO | null;
  /** collective progress on the frontmost undecided card */
  currentProgress: { voted: number; total: number } | null;
  newMatch: MatchDTO | null;
  /** more eligible activities exist — the client can pull another batch */
  hasMore: boolean;
  /** how many cards this user has already voted on (for a dynamic progress label) */
  swipedByYou: number;
  /** cards in this round; null = a group without rounds */
  roundSize?: number | null;
  /** the filters this deck was built from — shown as chips, editable mid-swipe */
  filters: GroupSettingsDTO | null;
  /** whether this member may change the group's filters (creator only) */
  canChangeFilters: boolean;
  /** everyone chooses their own wishes; `filters` then shows yours */
  ownWishes?: boolean;
  myWishes?: WishDTO | null;
  /** the organiser's choice: what "like the organiser" means */
  wishDefaults?: { locationLabel: string | null; radiusKm: number; budgetBand: BudgetBand } | null;
  /** everyone chooses their own, and nothing at all fits everybody */
  nothingFits?: boolean;
  /** true only when the queue is empty AND the backend has nothing more */
  finished: boolean;
}

export interface MatchDTO {
  id: string;
  groupId: string;
  status: "activity_matched" | "complete" | "cancelled";
  activity: ActivityDTO;
  members: PublicUser[];
  startsAt: number | null;
  needsDateMatch: boolean;
  matchedAt: number;
}

/**
 * How confident VIBIN actually is that a specific date/time works — never
 * collapsed into a bare "available" unless a real booking/ticketing source
 * confirmed it. VIBIN currently has no live booking-API integration for any
 * provider, so CONFIRMED_AVAILABLE / ALTERNATIVE_AVAILABLE / SOLD_OUT /
 * BOOKING_NOT_SUPPORTED are modelled for when such an integration exists,
 * but are never produced today — only OPENING_HOURS_ONLY and UNKNOWN are.
 * A time already confirmed *closed* is never offered as an option at all
 * (filtered before it reaches the client), so CONFIRMED_UNAVAILABLE isn't
 * a status a shown option can carry either.
 */
export type AvailabilityStatus =
  | "confirmed_available"
  | "confirmed_unavailable"
  | "alternative_available"
  | "opening_hours_only"
  | "unknown"
  | "booking_not_supported"
  | "sold_out";

export interface DateOptionDTO {
  id: string;
  startsAt: number;
  label: string;
  yourVote: "yes" | "no" | "maybe" | null;
  tally: { yes: number; no: number; maybe: number; notVoted: number };
  unanimous: boolean;
  availabilityStatus: AvailabilityStatus;
}

export interface DateMatchStateDTO {
  matchId: string;
  activity: ActivityDTO;
  status: "pending" | "no_consensus" | "matched";
  options: DateOptionDTO[];
  chosenOptionId: string | null;
  members: PublicUser[];
}

export interface PlanDTO {
  id: string;
  groupId: string;
  groupName: string;
  activity: ActivityDTO;
  startsAt: number | null;
  locationLabel: string;
  members: PublicUser[];
  calendar: {
    googleUrl: string;
    icsUrl: string;
  };
  createdAt: number;
  /** honest status for the plan's actual startsAt — see AvailabilityStatus */
  availabilityStatus: AvailabilityStatus;
}

export interface MessageDTO {
  id: string;
  kind: "text" | "system";
  body: string;
  meta: Record<string, unknown>;
  author: PublicUser | null;
  createdAt: number;
  isYou: boolean;
}

export interface NotificationDTO {
  id: string;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read: boolean;
  createdAt: number;
}

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

/** "How was it?" for one group. */
export interface GroupReviewsDTO {
  /** plans still waiting for my answer */
  ask: { planId: string; title: string; startsAt: number }[];
  past: { planId: string; title: string; up: number; down: number; comments: { id: string; name: string; text: string; mine: boolean }[] }[];
}
