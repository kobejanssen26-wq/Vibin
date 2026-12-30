/**
 * Codes for group deals and rewards, and the secret link a company confirms them with.
 *
 * Security, in short:
 *  - A code is 8 random characters from 31 (about 850 billion combinations), works once, expires, and can only be checked by the
 *    company it belongs to (which has to hold its secret link). Guessing is rate limited on top of that.
 *  - A company link carries a 256 bit random token. Only its SHA-256 hash is stored; a new link cancels the old one.
 */
import { CODE_ALPHABET, CODE_LENGTH, DEAL_CODE_HOURS, REWARD_CODE_DAYS, type CodeDTO, type CodeStatus } from "@shared/rewards";
import type { Env } from "../env";
import { AppError, conflict, notFound } from "./errors";
import { newId } from "./id";
import { sha256Hex } from "./password";
import { awardPoints, refundStatement } from "./points";

const nowSec = () => Math.floor(Date.now() / 1000);

export function newCode(): string {
  const limit = 256 - (256 % CODE_ALPHABET.length); // throw away the uneven tail so every character is equally likely
  let out = "";
  while (out.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) {
      if (byte < limit && out.length < CODE_LENGTH) out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    }
  }
  return out;
}

export function newVenueToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const tokenHash = (token: string) => sha256Hex(`vibin-zaak:${token}`);

/** A deal or reward is offered right now: switched on and inside its dates. `?N` = the current time. */
export const liveSql = (alias: string, p: string) =>
  `${alias}.active = 1 AND (${alias}.starts_at IS NULL OR ${alias}.starts_at <= ${p}) AND (${alias}.ends_at IS NULL OR ${alias}.ends_at >= ${p})`;

/** A code still counts (towards stock and limits) while it is confirmed, or open and not yet expired. `a` = a table alias with a dot. */
export const countsSql = (p: string, a = "") => `(${a}status = 'confirmed' OR (${a}status = 'open' AND ${a}expires_at > ${p}))`;

export interface RedemptionRow {
  id: string;
  kind: "deal" | "reward";
  deal_id: string | null;
  reward_id: string | null;
  company_id: string | null;
  title: string;
  code: string;
  user_id: string | null;
  group_id: string | null;
  plan_id: string | null;
  group_name: string | null;
  group_size: number | null;
  people: number | null;
  cost: number | null;
  fee_cents: number | null;
  channel: "web" | "app";
  status: CodeStatus;
  expires_at: number;
  confirmed_at: number | null;
  confirmed_via: "venue" | "admin" | null;
  created_at: number;
  company_name?: string | null;
}

/** An open code whose time is up is shown (and treated) as expired even before it is tidied up. */
export const statusOf = (r: Pick<RedemptionRow, "status" | "expires_at">, now = nowSec()): CodeStatus =>
  r.status === "open" && r.expires_at <= now ? "expired" : r.status;

export function codeDTO(r: RedemptionRow, now = nowSec()): CodeDTO {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    companyName: r.company_name ?? null,
    code: r.code,
    status: statusOf(r, now),
    cost: r.cost,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    confirmedAt: r.confirmed_at,
  };
}

/** Same rule as the match itself (lib/access.ts): active members, and guests only once they have swiped enough. `m`, `u` = aliases. */
export const COUNTING = "m.status = 'active' AND (u.is_guest = 0 OR m.counted_at IS NOT NULL)";

export const activeMemberCount = async (env: Env, groupId: string): Promise<number> =>
  (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ?1 AND ${COUNTING}`)
      .bind(groupId)
      .first<{ n: number }>()
  )?.n ?? 0;

export async function redemptionById(env: Env, id: string): Promise<RedemptionRow | null> {
  return env.DB.prepare(
    "SELECT r.*, p.name AS company_name FROM redemptions r LEFT JOIN partner_companies p ON p.id = r.company_id WHERE r.id = ?1",
  )
    .bind(id)
    .first<RedemptionRow>();
}

/**
 * The code a group shows at the company. One per deal and plan: every member sees the same one. Asking again returns the open
 * (or already used) code instead of making a new one.
 */
export async function createDealCode(
  env: Env,
  opts: { planId: string; dealId: string; userId: string; channel: "web" | "app" },
): Promise<RedemptionRow> {
  const now = nowSec();
  const deal = await env.DB.prepare(
    `SELECT d.id, d.title, d.company_id, d.min_people, d.max_redemptions, p.group_id, g.name AS group_name
       FROM deals d
       JOIN plans p ON p.id = ?2 AND p.activity_id = d.activity_id
       JOIN groups g ON g.id = p.group_id
      WHERE d.id = ?1 AND ${liveSql("d", "?3")}`,
  )
    .bind(opts.dealId, opts.planId, now)
    .first<{ id: string; title: string; company_id: string; min_people: number; max_redemptions: number | null; group_id: string; group_name: string }>();
  if (!deal) throw notFound("This deal isn't available for this plan.");

  const existing = () =>
    env.DB.prepare(
      `SELECT r.*, c.name AS company_name FROM redemptions r LEFT JOIN partner_companies c ON c.id = r.company_id
        WHERE r.deal_id = ?1 AND r.plan_id = ?2 AND ${countsSql("?3", "r.")}
        ORDER BY r.created_at DESC LIMIT 1`,
    )
      .bind(opts.dealId, opts.planId, now)
      .first<RedemptionRow>();
  const found = await existing();
  if (found) return found;

  const size = await activeMemberCount(env, deal.group_id);
  if (size < deal.min_people) throw conflict("Your group is still too small for this deal.");

  const id = newId();
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO redemptions
         (id, kind, deal_id, company_id, title, code, user_id, group_id, plan_id, group_name, group_size, channel, status, expires_at, created_at)
       SELECT ?1, 'deal', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'open', ?12, ?13
        WHERE NOT EXISTS (SELECT 1 FROM redemptions WHERE deal_id = ?2 AND plan_id = ?8 AND ${countsSql("?13")})
          AND (?14 IS NULL OR (SELECT COUNT(*) FROM redemptions WHERE deal_id = ?2 AND ${countsSql("?13")}) < ?14)`,
    )
      .bind(id, deal.id, deal.company_id, deal.title, newCode(), opts.userId, deal.group_id, opts.planId, deal.group_name, size, opts.channel, now + DEAL_CODE_HOURS * 3600, now, deal.max_redemptions)
      .run();
    if (res.meta.changes > 0) return (await redemptionById(env, id))!;
    const raced = await existing(); // another member tapped at the same moment
    if (raced) return raced;
    // otherwise: the deal is used up, or (practically never) the random code already existed: try another
  }
  throw conflict("This deal is used up.");
}

/** Marks a person's expired open codes and gives reward points back. */
/** The same for everybody (cron): expired codes are closed, and a reward's points go back even when its owner never opens the app. */
export async function settleAllExpired(env: Env, now = nowSec()): Promise<void> {
  const rows = (
    await env.DB.prepare("SELECT id, kind, cost, user_id FROM redemptions WHERE status = 'open' AND expires_at <= ?1 LIMIT 100")
      .bind(now)
      .all<{ id: string; kind: string; cost: number | null; user_id: string | null }>()
  ).results;
  for (const r of rows) {
    const mark = env.DB.prepare("UPDATE redemptions SET status = 'expired' WHERE id = ?1 AND status = 'open'").bind(r.id);
    if (r.kind === "reward" && r.user_id) await env.DB.batch([mark, refundStatement(env, r.user_id, r.id, r.cost ?? 0, now)]);
    else await mark.run();
  }
}

export async function settleExpired(env: Env, userId: string): Promise<void> {
  const now = nowSec();
  const rows = (
    await env.DB.prepare("SELECT id, kind, cost FROM redemptions WHERE user_id = ?1 AND status = 'open' AND expires_at <= ?2 LIMIT 50")
      .bind(userId, now)
      .all<{ id: string; kind: string; cost: number | null }>()
  ).results;
  for (const r of rows) {
    const mark = env.DB.prepare("UPDATE redemptions SET status = 'expired' WHERE id = ?1 AND status = 'open'").bind(r.id);
    if (r.kind === "reward") await env.DB.batch([mark, refundStatement(env, userId, r.id, r.cost ?? 0, now)]);
    else await mark.run();
  }
}

/** Takes points and makes a reward code, in one step: it either does both or neither. */
export async function redeemReward(
  env: Env,
  opts: { rewardId: string; userId: string; channel: "web" | "app" },
): Promise<RedemptionRow> {
  await settleExpired(env, opts.userId);
  const now = nowSec();
  const reward = await env.DB.prepare(
    `SELECT r.id, r.title, r.cost, r.stock, r.per_user, r.company_id FROM rewards r WHERE r.id = ?1 AND ${liveSql("r", "?2")}`,
  )
    .bind(opts.rewardId, now)
    .first<{ id: string; title: string; cost: number; stock: number | null; per_user: number; company_id: string | null }>();
  if (!reward) throw notFound("This reward isn't available any more.");

  for (let attempt = 0; attempt < 3; attempt++) {
    const id = newId();
    const [spent] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO points_ledger (id, user_id, kind, points, ref_id, created_at)
         SELECT ?1, ?2, 'reward', ?3, ?4, ?5
          WHERE (SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE user_id = ?2) >= ?6
            AND (?7 IS NULL OR (SELECT COUNT(*) FROM redemptions WHERE reward_id = ?8 AND ${countsSql("?5")}) < ?7)
            AND (SELECT COUNT(*) FROM redemptions WHERE reward_id = ?8 AND user_id = ?2 AND ${countsSql("?5")}) < ?9`,
      ).bind(newId(), opts.userId, -reward.cost, id, now, reward.cost, reward.stock, reward.id, reward.per_user),
      env.DB.prepare(
        `INSERT OR IGNORE INTO redemptions (id, kind, reward_id, company_id, title, code, user_id, cost, channel, status, expires_at, created_at)
         SELECT ?1, 'reward', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'open', ?9, ?10
          WHERE EXISTS (SELECT 1 FROM points_ledger WHERE user_id = ?6 AND kind = 'reward' AND ref_id = ?1)`,
      ).bind(id, reward.id, reward.company_id, reward.title, newCode(), opts.userId, reward.cost, opts.channel, now + REWARD_CODE_DAYS * 86400, now),
    ]);
    if (!spent || spent.meta.changes === 0) break;
    const row = await redemptionById(env, id);
    if (row) return row;
    // the random code already existed (practically never): give the points back and try once more
    await refundStatement(env, opts.userId, id, reward.cost, now).run();
  }
  throw await whyNot(env, reward, opts.userId);
}

async function whyNot(
  env: Env,
  reward: { id: string; cost: number; stock: number | null; per_user: number },
  userId: string,
): Promise<AppError> {
  const now = nowSec();
  const row = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE user_id = ?1) AS balance,
            (SELECT COUNT(*) FROM redemptions WHERE reward_id = ?2 AND ${countsSql("?3")}) AS used,
            (SELECT COUNT(*) FROM redemptions WHERE reward_id = ?2 AND user_id = ?1 AND ${countsSql("?3")}) AS mine`,
  )
    .bind(userId, reward.id, now)
    .first<{ balance: number; used: number; mine: number }>();
  if ((row?.mine ?? 0) >= reward.per_user) return conflict("You already took this reward.");
  if (reward.stock != null && (row?.used ?? 0) >= reward.stock) return conflict("This reward is sold out.");
  if ((row?.balance ?? 0) < reward.cost) return conflict("You don't have enough points yet.");
  return conflict("This reward could not be taken. Try again.");
}

/** A reward code its owner changes their mind about: points back. */
export async function cancelRewardCode(env: Env, id: string, userId: string): Promise<void> {
  const now = nowSec();
  const row = await env.DB.prepare("SELECT cost FROM redemptions WHERE id = ?1 AND user_id = ?2 AND kind = 'reward' AND status = 'open'")
    .bind(id, userId)
    .first<{ cost: number | null }>();
  if (!row) throw notFound("That code can't be cancelled.");
  await env.DB.batch([
    env.DB.prepare("UPDATE redemptions SET status = 'cancelled' WHERE id = ?1 AND status = 'open'").bind(id),
    refundStatement(env, userId, id, row.cost ?? 0, now),
  ]);
}

/**
 * Confirms a code: by the company it belongs to (`companyId`), or by staff (no company check). `people` is what the company
 * counted. A confirmed deal gives every active member of the group their points.
 */
export async function confirmCode(
  env: Env,
  row: RedemptionRow,
  opts: { people: number; via: "venue" | "admin" },
): Promise<{ row: RedemptionRow; rewardedUsers: string[] }> {
  const now = nowSec();
  const status = statusOf(row, now);
  if (status === "confirmed") throw conflict("This code was already used.");
  if (status !== "open") throw conflict("This code has expired or was cancelled.");

  let fee: number | null = null;
  if (row.kind === "deal" && row.deal_id) {
    const d = await env.DB.prepare("SELECT fee_cents, fee_basis FROM deals WHERE id = ?1").bind(row.deal_id).first<{ fee_cents: number | null; fee_basis: string }>();
    if (d?.fee_cents != null) fee = d.fee_basis === "person" ? d.fee_cents * opts.people : d.fee_cents;
  }
  const res = await env.DB.prepare(
    `UPDATE redemptions SET status = 'confirmed', confirmed_at = ?2, confirmed_via = ?3, people = ?4, fee_cents = ?5
      WHERE id = ?1 AND status = 'open' AND expires_at > ?2`,
  )
    .bind(row.id, now, opts.via, opts.people, fee)
    .run();
  if (res.meta.changes === 0) throw conflict("This code was already used.");

  const rewardedUsers: string[] = [];
  if (row.kind === "deal" && row.group_id) {
    const members = (
      await env.DB.prepare(`SELECT m.user_id FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ?1 AND ${COUNTING}`)
        .bind(row.group_id)
        .all<{ user_id: string }>()
    ).results;
    for (const m of members) if ((await awardPoints(env, m.user_id, "deal", row.id, now)) > 0) rewardedUsers.push(m.user_id);
  }
  return { row: (await redemptionById(env, row.id))!, rewardedUsers };
}
