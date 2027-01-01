/**
 * "Everyone chooses their own": each member has a start place, a distance and a budget. The group then only sees what fits
 * EVERYBODY (inside every member's circle and within the lowest budget). Who chose nothing goes with the organiser's settings
 * (group_settings), which are also the organiser's own wishes. What may be shown is decided in engine/deck.ts.
 */
import { and, eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { groupMembers, profiles, type GroupSettings } from "../db/schema";
import type { BudgetBand } from "@shared/constants";
import type { DistanceDTO, WishDTO } from "@shared/types";
import { haversineKm } from "./geo";

export interface Wish {
  userId: string;
  name: string;
  /** degrees * 1e6; null = no place set */
  lat: number | null;
  lng: number | null;
  place: string | null;
  radiusKm: number;
  budgetBand: BudgetBand;
  /** false: nothing of their own, they go with the organiser */
  own: boolean;
}

type Defaults = Pick<GroupSettings, "lat" | "lng" | "locationLabel" | "radiusKm" | "budgetBand">;
type Chosen = Pick<typeof groupMembers.$inferSelect, "wishLat" | "wishLng" | "wishPlace" | "wishRadiusKm" | "wishBudget">;

/** What one member wants: what they chose, else the organiser's choice. */
export function wishOf(s: Defaults, m: Chosen): Omit<Wish, "userId" | "name"> {
  const ownPlace = m.wishLat != null && m.wishLng != null;
  return {
    lat: ownPlace ? m.wishLat : s.lat,
    lng: ownPlace ? m.wishLng : s.lng,
    place: ownPlace ? m.wishPlace : s.locationLabel,
    radiusKm: m.wishRadiusKm ?? s.radiusKm,
    budgetBand: (m.wishBudget ?? s.budgetBand) as BudgetBand,
    own: ownPlace || m.wishRadiusKm != null || m.wishBudget != null,
  };
}

/** Everybody who counts for the group (active members) with what they want. */
export async function loadWishes(db: DB, settings: GroupSettings): Promise<Wish[]> {
  const rows = await db
    .select({ m: groupMembers, name: profiles.displayName })
    .from(groupMembers)
    .innerJoin(profiles, eq(profiles.userId, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, settings.groupId), eq(groupMembers.status, "active")));
  return rows.map((r) => ({ userId: r.m.userId, name: r.name, ...wishOf(settings, r.m) }));
}

/** Their own choices cleared (they left, or their account was made anonymous). */
export const NO_WISHES = { wishLat: null, wishLng: null, wishPlace: null, wishRadiusKm: null, wishBudget: null } as const;

export function wishDTO(s: Defaults, m: Chosen): WishDTO {
  const w = wishOf(s, m);
  return {
    locationLabel: w.place,
    radiusKm: w.radiusKm,
    budgetBand: w.budgetBand,
    own: w.own,
    chosen: {
      locationLabel: m.wishLat != null && m.wishLng != null ? m.wishPlace : null,
      radiusKm: m.wishRadiusKm,
      budgetBand: (m.wishBudget as BudgetBand | null) ?? null,
    },
  };
}

/** How far a place is for every member that has a start place: the viewer first, then the others by name. */
export function distancesTo(wishes: Wish[], at: { lat: number | null; lng: number | null }, viewerId: string): DistanceDTO[] {
  if (at.lat == null || at.lng == null) return [];
  const lat = at.lat / 1e6;
  const lng = at.lng / 1e6;
  return wishes
    .filter((w) => w.lat != null && w.lng != null)
    .map((w) => ({ name: w.name, km: Math.round(haversineKm(w.lat! / 1e6, w.lng! / 1e6, lat, lng) * 10) / 10, you: w.userId === viewerId }))
    .sort((a, b) => (a.you !== b.you ? (a.you ? -1 : 1) : a.name.localeCompare(b.name)));
}
