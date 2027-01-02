import { and, eq, inArray, ne } from "drizzle-orm";
import type { DB } from "../db/client";
import {
  groupMembers,
  groupSettings,
  matches,
  profiles,
  users,
} from "../db/schema";
import type { Group } from "../db/schema";
import type { GroupDTO, GroupMemberDTO, GroupSettingsDTO } from "@shared/types";
import { toGroupMemberDTO } from "./dto";
import { groupHasKnownDate } from "../engine/match";
import { swipeCounts } from "./members";
import { blockedIds } from "./blocks";
import { roundLimit } from "./rounds";
import { wishDTO } from "./wishes";
import type { CategoryId } from "@shared/constants";

export function settingsToDTO(
  s: typeof groupSettings.$inferSelect | undefined,
): GroupSettingsDTO | null {
  if (!s) return null;
  return {
    categories: JSON.parse(s.categories) as CategoryId[],
    allActivities: s.allActivities === 1,
    locationLabel: s.locationLabel,
    lat: s.lat != null ? s.lat / 1e6 : null,
    lng: s.lng != null ? s.lng / 1e6 : null,
    radiusKm: s.radiusKm,
    budgetBand: s.budgetBand,
    youngestAge: s.youngestAge ?? null,
    dateMode: s.dateMode,
    dateSpecific: s.dateSpecific,
    timeBand: s.timeBand,
    timeSpecific: s.timeSpecific,
    dateKnown: groupHasKnownDate(s.dateMode),
    ownWishes: s.ownWishes === 1,
    openChoices: s.openChoicesSince != null,
  };
}

export async function buildGroupDTO(
  db: DB,
  group: Group,
  currentUserId: string,
  appUrl: string,
): Promise<GroupDTO> {
  const memberRows = await db
    .select({
      m: groupMembers,
      displayName: profiles.displayName,
      avatarKey: profiles.avatarKey,
      isGuest: users.isGuest,
    })
    .from(groupMembers)
    .innerJoin(profiles, eq(profiles.userId, groupMembers.userId))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(
      and(
        eq(groupMembers.groupId, group.id),
        ne(groupMembers.status, "removed"),
        ne(groupMembers.status, "left"),
      ),
    );

  const isCreator = group.creatorId === currentUserId;
  const counts = await swipeCounts(db, group.id, memberRows.map((r) => r.m.userId));
  const blocked = new Set(await blockedIds(db, currentUserId));
  const members = memberRows
    .map((r) => ({
      ...toGroupMemberDTO(r.m, { displayName: r.displayName, avatarKey: r.avatarKey }, currentUserId),
      isGuest: r.isGuest === 1,
      swiped: counts.get(r.m.userId) ?? 0,
      counts: r.m.status === "active" && (r.isGuest !== 1 || r.m.countedAt != null),
      done: r.m.doneAt != null,
      ...(blocked.has(r.m.userId) ? { blockedByYou: true } : {}),
      // only the organiser sees how someone came in and what they use
      ...(isCreator ? { joinedVia: r.m.joinedVia ?? null, lastVia: r.m.lastVia ?? null } : {}),
    }))
    .sort((a, b) => (a.role === "creator" ? -1 : b.role === "creator" ? 1 : a.joinedAt - b.joinedAt));
  // two "Sara"s: each gets a colour of her own
  const seen = new Map<string, number>();
  for (const m of members as GroupMemberDTO[]) {
    const k = m.displayName.trim().toLowerCase();
    const n = seen.get(k) ?? 0;
    if (n > 0) m.tone = n;
    seen.set(k, n + 1);
  }
  const me = memberRows.find((r) => r.m.userId === currentUserId);
  const viewerIsGuest = me?.isGuest === 1;

  const settingsRow = await db.query.groupSettings.findFirst({
    where: eq(groupSettings.groupId, group.id),
  });
  const myWishes = settingsRow?.ownWishes === 1 && me ? wishDTO(settingsRow, me.m) : null;
  const surprised = settingsRow?.surpriseFor
    ? await db.query.profiles.findFirst({ where: eq(profiles.userId, settingsRow.surpriseFor), columns: { displayName: true } })
    : undefined;

  const invite = await db.query.groupInvites.findFirst({
    where: (i, { and: a, eq: e, isNull }) =>
      a(e(i.groupId, group.id), isNull(i.revokedAt)),
  });

  return {
    id: group.id,
    name: group.name,
    status: group.status,
    createdAt: group.createdAt,
    isCreator,
    memberCount: members.length,
    activeMemberCount: members.filter((m) => m.status === "active").length,
    settings: settingsToDTO(settingsRow),
    members,
    roundSize: settingsRow ? roundLimit(settingsRow) : null,
    roundStep: settingsRow?.roundSize ?? null,
    deadlineAt: settingsRow?.deadlineAt ?? null,
    majorityWins: settingsRow?.majorityWins === 1,
    finale: settingsRow?.finaleAt != null && group.status === "swiping",
    countingCount: members.filter((m) => m.counts).length,
    expectedMembers: settingsRow?.expectedMembers ?? null,
    myWishes,
    surprise: surprised ? { name: surprised.displayName } : null,
    // a guest can't invite others: sharing the link is the organiser's and the members' call
    inviteCode: viewerIsGuest ? null : (invite?.code ?? null),
    inviteUrl: invite && !viewerIsGuest ? `${appUrl}/join/${invite.code}` : null,
  };
}

export async function matchCountFor(db: DB, groupId: string): Promise<number> {
  const rows = await db
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(eq(matches.groupId, groupId), inArray(matches.status, ["activity_matched", "complete"])),
    );
  return rows.length;
}
