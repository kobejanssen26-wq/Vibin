/**
 * Points, group deals, weather and "who does what": the numbers and shapes that the server and the browser share.
 * Deals and rewards themselves are never in the code: staff create them in the admin after agreeing them with the company.
 */

/** What earns points. The amounts can be changed by the owner in the admin; these are the starting values. */
export const POINT_KINDS = ["visit", "deal", "review", "vote_on_time"] as const;
export type PointKind = (typeof POINT_KINDS)[number];
/** What a person can earn today (shown on the points page). "review" joins this list once reviews exist. */
export const EARNABLE_KINDS: PointKind[] = ["visit", "deal", "vote_on_time"];
export const DEFAULT_POINT_RULES: Record<PointKind, number> = { visit: 30, deal: 50, review: 10, vote_on_time: 5 };
export type PointRules = Record<PointKind, number>;

/** Levels look at everything ever earned, so spending points never lowers a level. */
export const LEVELS = [
  { id: "newcomer", min: 0 },
  { id: "goer", min: 50 },
  { id: "planner", min: 150 },
  { id: "legend", min: 300 },
] as const;
export type LevelId = (typeof LEVELS)[number]["id"];

export function levelFor(earned: number): { id: LevelId; next: { id: LevelId; min: number } | null } {
  let i = 0;
  while (i + 1 < LEVELS.length && earned >= LEVELS[i + 1]!.min) i++;
  const next = LEVELS[i + 1];
  return { id: LEVELS[i]!.id, next: next ? { id: next.id, min: next.min } : null };
}

/** A group's deal code is good for the visit itself; a reward code can wait a while. */
export const DEAL_CODE_HOURS = 12;
export const REWARD_CODE_DAYS = 30;
/** This many members have to say "we went" before the visit counts. */
export const VISIT_CONFIRMATIONS = 2;
export const VISIT_WINDOW_DAYS = 14;
export const MAX_DRIVER_SEATS = 8;

/** Codes are 8 characters from an alphabet without look-alikes, shown as XXXX-XXXX. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 8;
export const formatCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;
export const normalizeCode = (input: string): string => input.toUpperCase().replace(/[^0-9A-Z]/g, "");

export type CodeStatus = "open" | "confirmed" | "cancelled" | "expired";

export interface CodeDTO {
  id: string;
  kind: "deal" | "reward";
  title: string;
  companyName: string | null;
  code: string;
  status: CodeStatus;
  cost: number | null;
  createdAt: number;
  expiresAt: number;
  confirmedAt: number | null;
}

export interface DealDTO {
  id: string;
  activityId: string;
  title: string;
  conditions: string;
  minPeople: number;
  companyName: string;
  sponsored: boolean;
  endsAt: number | null;
}

export interface PlanDealDTO extends DealDTO {
  groupSize: number;
  /** People still needed before the group may use it. */
  missing: number;
  soldOut: boolean;
  usedAt: number | null;
  /** The group's open code, if one was made. */
  code: CodeDTO | null;
}

export interface PlanPerson {
  userId: string;
  name: string;
}

export interface PlanRolesDTO {
  booker: (PlanPerson & { booked: boolean }) | null;
  drivers: (PlanPerson & { seats: number; riders: PlanPerson[] })[];
}

export interface PlanVisitDTO {
  /** The plan's day has passed (and not too long ago): members can say "we went". */
  open: boolean;
  confirmedByMe: boolean;
  count: number;
  needed: number;
}

export interface PlanExtrasDTO {
  me: string;
  inviteCode: string | null;
  deals: PlanDealDTO[];
  roles: PlanRolesDTO;
  visit: PlanVisitDTO;
}

export type WeatherIcon = "sun" | "partly" | "cloud" | "fog" | "rain" | "snow" | "thunder";

export interface WeatherDTO {
  /** "ok" = a forecast; "later" = too far ahead; "none" = no place or no forecast available. */
  state: "ok" | "later" | "none";
  icon: WeatherIcon | null;
  tempC: number | null;
  /** Real rain (or snow) is expected around that time. */
  wet: boolean;
}

export interface RainAlternative {
  id: string;
  title: string;
  city: string | null;
  imageUrl: string | null;
  priceLabel: string;
  /** How many members liked it while swiping. */
  likes: number;
  /** Members who chose to swap to it. */
  votes: number;
}

export interface PlanWeatherDTO {
  weather: WeatherDTO;
  outdoor: boolean;
  /** Somebody already booked: nothing is suggested, the plan stays. */
  booked: boolean;
  alternatives: RainAlternative[];
  myChoice: string | null;
  /** How many members have to choose the same one. */
  needed: number;
}

export interface PointsDTO {
  balance: number;
  earned: number;
  level: LevelId;
  next: { id: LevelId; min: number } | null;
  rules: PointRules;
  history: { id: string; kind: string; points: number; title: string | null; createdAt: number }[];
  rewards: {
    id: string;
    title: string;
    description: string;
    cost: number;
    companyName: string | null;
    soldOut: boolean;
    /** Already taken as often as one person may. */
    taken: boolean;
  }[];
  codes: CodeDTO[];
}

/** What the company sees after entering a code. */
export interface VenueCodeDTO {
  id: string;
  kind: "deal" | "reward";
  title: string;
  conditions: string;
  code: string;
  status: CodeStatus;
  groupName: string | null;
  groupSize: number | null;
  minPeople: number | null;
  personName: string | null;
  createdAt: number;
  expiresAt: number;
  confirmedAt: number | null;
}

export interface VenueHomeDTO {
  companyName: string;
  deals: { id: string; title: string; minPeople: number; activityTitle: string }[];
  rewards: { id: string; title: string; cost: number }[];
  recent: { id: string; title: string; code: string; people: number | null; groupName: string | null; confirmedAt: number }[];
  monthGroups: number;
  monthPeople: number;
}

/* -------------------------------- admin ------------------------------- */

export interface AdminDeal {
  id: string;
  companyId: string;
  companyName: string;
  activityId: string;
  activityTitle: string;
  activityCity: string | null;
  title: string;
  conditions: string;
  minPeople: number;
  startsAt: number | null;
  endsAt: number | null;
  maxRedemptions: number | null;
  feeCents: number | null;
  feeBasis: "group" | "person";
  sponsored: boolean;
  active: boolean;
  createdAt: number;
  /** Figures since the deal was made. */
  seenByPeople: number;
  matchedGroups: number;
  invites: number;
  codes: number;
  confirmed: number;
  people: number;
  billedCents: number;
}

export interface AdminReward {
  id: string;
  companyId: string | null;
  companyName: string | null;
  title: string;
  description: string;
  cost: number;
  stock: number | null;
  perUser: number;
  startsAt: number | null;
  endsAt: number | null;
  active: boolean;
  createdAt: number;
  taken: number;
  used: number;
}

export interface AdminVenue {
  companyId: string;
  companyName: string;
  linkCreatedAt: number | null;
  linkLastUsedAt: number | null;
}

export interface AdminDealsOverview {
  deals: AdminDeal[];
  rewards: AdminReward[];
  venues: AdminVenue[];
  rules: PointRules;
  can: { write: boolean; rules: boolean };
}

export interface AdminDealsStats {
  points: { earned: number; spent: number; byKind: { kind: string; points: number; times: number }[] };
  visits: number;
  dealsUsed: number;
  dealPeople: number;
  billedCents: number;
  rewardsTaken: number;
  plansWithBooker: number;
  plansBooked: number;
  drivers: number;
  riders: number;
  rainSwaps: number;
  invitesFromDeals: number;
  perMonth: { month: string; companyId: string | null; companyName: string | null; groups: number; people: number; billedCents: number }[];
}

export interface AdminRedemption {
  id: string;
  kind: "deal" | "reward";
  title: string;
  companyName: string | null;
  code: string;
  status: CodeStatus;
  groupName: string | null;
  groupSize: number | null;
  people: number | null;
  personName: string | null;
  channel: "web" | "app";
  billedCents: number | null;
  createdAt: number;
  confirmedAt: number | null;
  confirmedVia: "venue" | "admin" | null;
}
