/**
 * Numbers for the Command Center about how people take part: per member of one group, and over all groups.
 * Ids, counts and times only; no IP addresses or device data exist to show.
 */
import type { Env } from "../env";

export type Channel = "guest" | "web" | "app" | "unknown";
export const CHANNELS: Channel[] = ["guest", "web", "app", "unknown"];
const channel = (v: string | null | undefined): Channel => (v === "guest" || v === "web" || v === "app" ? v : "unknown");
const zero = (): Record<Channel, number> => ({ guest: 0, web: 0, app: 0, unknown: 0 });

export interface MemberStats {
  groupId: string;
  userId: string;
  status: string;
  isGuest: boolean;
  joinedVia: Channel;
  lastVia: Channel;
  joinedAt: number;
  firstSwipeAt: number | null;
  lastActiveAt: number | null;
  counts: boolean;
  countedAt: number | null;
  doneAt: number | null;
  swipes: Record<Channel, number>;
  dateVotes: number;
  convertedAt: number | null;
  convertedVia: string | null;
  notifications: number;
  /** e-mails and web push messages actually sent */
  reminders: number;
  messagesSent: number;
}

/** Per member, for one group (`groupId`) or for every group. */
export async function memberStats(env: Env, groupId: string | null, limit = 50_000): Promise<MemberStats[]> {
  const bind = (sql: string) => (groupId ? env.DB.prepare(sql).bind(groupId) : env.DB.prepare(sql));
  const only = (col: string) => (groupId ? `WHERE ${col} = ?1` : "");
  const [members, swipes, dates, notes, sent] = await Promise.all([
    bind(
      `SELECT gm.group_id AS groupId, gm.user_id AS userId, gm.status, u.is_guest AS isGuest, gm.joined_via AS joinedVia, gm.last_via AS lastVia,
              gm.joined_at AS joinedAt, gm.first_swipe_at AS firstSwipeAt, gm.last_active_at AS lastActiveAt, gm.counted_at AS countedAt,
              gm.done_at AS doneAt, u.converted_at AS convertedAt, u.converted_via AS convertedVia
         FROM group_members gm JOIN users u ON u.id = gm.user_id ${only("gm.group_id")} ORDER BY gm.joined_at LIMIT ${limit}`,
    ).all<Record<string, never>>(),
    bind(`SELECT group_id AS g, user_id AS u, via, COUNT(*) AS n FROM activity_votes ${only("group_id")} GROUP BY group_id, user_id, via`).all<{ g: string; u: string; via: string | null; n: number }>(),
    bind(
      `SELECT m.group_id AS g, d.user_id AS u, COUNT(*) AS n FROM date_votes d JOIN matches m ON m.id = d.match_id ${only("m.group_id")} GROUP BY m.group_id, d.user_id`,
    ).all<{ g: string; u: string; n: number }>(),
    bind(
      `SELECT json_extract(data, '$.groupId') AS g, user_id AS u, COUNT(*) AS n FROM notifications
        ${groupId ? "WHERE json_extract(data, '$.groupId') = ?1" : ""} GROUP BY g, u`,
    ).all<{ g: string; u: string; n: number }>(),
    bind(
      `SELECT group_id AS g, user_id AS u, SUM(kind = 'deadline') AS reminders, COUNT(*) AS n FROM outbox
        WHERE sent_at IS NOT NULL ${groupId ? "AND group_id = ?1" : ""} GROUP BY group_id, user_id`,
    ).all<{ g: string; u: string; reminders: number; n: number }>(),
  ]);
  const key = (g: string, u: string) => `${g}|${u}`;
  const swipeMap = new Map<string, Record<Channel, number>>();
  for (const r of swipes.results) {
    const e = swipeMap.get(key(r.g, r.u)) ?? zero();
    e[channel(r.via)] += r.n;
    swipeMap.set(key(r.g, r.u), e);
  }
  const dateMap = new Map(dates.results.map((r) => [key(r.g, r.u), r.n]));
  const noteMap = new Map(notes.results.map((r) => [key(r.g, r.u), r.n]));
  const sentMap = new Map(sent.results.map((r) => [key(r.g, r.u), r]));
  return (members.results as unknown as (Omit<MemberStats, "reminders" | "messagesSent" | "swipes" | "isGuest" | "counts" | "joinedVia" | "lastVia"> & { isGuest: number; joinedVia: string | null; lastVia: string | null })[]).map((m) => ({
    ...m,
    isGuest: m.isGuest === 1,
    joinedVia: channel(m.joinedVia),
    lastVia: channel(m.lastVia),
    counts: m.status === "active" && (m.isGuest !== 1 || m.countedAt != null),
    swipes: swipeMap.get(key(m.groupId, m.userId)) ?? zero(),
    dateVotes: dateMap.get(key(m.groupId, m.userId)) ?? 0,
    notifications: noteMap.get(key(m.groupId, m.userId)) ?? 0,
    reminders: sentMap.get(key(m.groupId, m.userId))?.reminders ?? 0,
    messagesSent: sentMap.get(key(m.groupId, m.userId))?.n ?? 0,
  }));
}

export const swipeTotal = (m: MemberStats) => CHANNELS.reduce((n, c) => n + m.swipes[c], 0);

/** Totals per channel for a list of members. */
export function channelTotals(list: MemberStats[]) {
  const joined = zero();
  const current = zero();
  const swipes = zero();
  for (const m of list) {
    joined[m.joinedVia]++;
    current[m.lastVia]++;
    for (const c of CHANNELS) swipes[c] += m.swipes[c];
  }
  return { joined, current, swipes };
}

export interface GroupRow {
  groupId: string;
  status: string;
  createdAt: number;
  members: number;
  guests: number;
  counting: number;
  swipes: number;
  matches: number;
  plans: number;
}

export async function groupRows(env: Env, members: MemberStats[]): Promise<GroupRow[]> {
  const rows = await env.DB.prepare(
    `SELECT g.id AS groupId, g.status, g.created_at AS createdAt,
            (SELECT COUNT(*) FROM matches m WHERE m.group_id = g.id) AS matches,
            (SELECT COUNT(*) FROM plans p WHERE p.group_id = g.id) AS plans
       FROM groups g ORDER BY g.created_at DESC LIMIT 20000`,
  ).all<{ groupId: string; status: string; createdAt: number; matches: number; plans: number }>();
  const byGroup = new Map<string, MemberStats[]>();
  for (const m of members) byGroup.set(m.groupId, [...(byGroup.get(m.groupId) ?? []), m]);
  return rows.results.map((g) => {
    const list = (byGroup.get(g.groupId) ?? []).filter((m) => m.status === "active" || m.status === "inactive");
    return {
      ...g,
      members: list.length,
      guests: list.filter((m) => m.joinedVia === "guest").length,
      counting: list.filter((m) => m.counts).length,
      swipes: (byGroup.get(g.groupId) ?? []).reduce((n, m) => n + swipeTotal(m), 0),
    };
  });
}

/** Where people drop off: link opened → name → enough swipes → round finished → account. */
export async function guestFunnel(env: Env) {
  const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n ?? 0;
  const [opened, joined, counted, finished, accounts] = await Promise.all([
    count("SELECT COUNT(*) AS n FROM analytics_events WHERE name = 'invite_link_opened'"),
    count("SELECT COUNT(DISTINCT user_id) AS n FROM analytics_events WHERE name = 'guest_joined'"),
    count("SELECT COUNT(DISTINCT user_id) AS n FROM analytics_events WHERE name = 'guest_counted'"),
    count("SELECT COUNT(DISTINCT user_id) AS n FROM analytics_events WHERE name = 'round_finished' AND json_extract(props, '$.via') = 'guest'"),
    count("SELECT COUNT(*) AS n FROM analytics_events WHERE name = 'guest_converted'"),
  ]);
  return { opened, joined, counted, finished, accounts };
}

export async function overview(env: Env) {
  const members = await memberStats(env, null);
  const groups = await groupRows(env, members);
  const started = groups.filter((g) => g.swipes > 0);
  const summary = (list: GroupRow[]) => ({
    groups: list.length,
    withMatch: list.filter((g) => g.matches > 0).length,
    matches: list.reduce((n, g) => n + g.matches, 0),
  });
  const average = (list: MemberStats[]) => (list.length ? Math.round((list.reduce((n, m) => n + swipeTotal(m), 0) / list.length) * 10) / 10 : 0);
  return {
    channels: channelTotals(members),
    funnel: await guestFunnel(env),
    averageSwipes: {
      all: average(members),
      guest: average(members.filter((m) => m.joinedVia === "guest")),
      web: average(members.filter((m) => m.joinedVia === "web")),
      app: average(members.filter((m) => m.joinedVia === "app")),
    },
    withGuests: summary(started.filter((g) => g.guests > 0)),
    withoutGuests: summary(started.filter((g) => g.guests === 0)),
  };
}
