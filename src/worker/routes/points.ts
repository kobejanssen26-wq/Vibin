/** A person's own points: balance, level, what they can get with them and the codes they took. */
import { Hono } from "hono";
import { levelFor, type CodeDTO, type PointsDTO } from "@shared/rewards";
import type { Env, Vars } from "../env";
import { track } from "../lib/analytics";
import { cancelRewardCode, codeDTO, countsSql, liveSql, redeemReward, settleExpired, type RedemptionRow } from "../lib/codes";
import { pointRules, pointTotals } from "../lib/points";
import { rateLimit } from "../lib/ratelimit";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

async function pointsOf(env: Env, userId: string): Promise<PointsDTO> {
  await settleExpired(env, userId);
  const now = Math.floor(Date.now() / 1000);
  const [totals, rules] = await Promise.all([pointTotals(env, userId), pointRules(env)]);
  const [history, rewards, codes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT l.id, l.kind, l.points, l.created_at, COALESCE(r.title, a.title) AS title
         FROM points_ledger l
         LEFT JOIN redemptions r ON r.id = l.ref_id
         LEFT JOIN plans p ON p.id = l.ref_id
         LEFT JOIN activities a ON a.id = p.activity_id
        WHERE l.user_id = ?1 ORDER BY l.created_at DESC, l.id LIMIT 30`,
    ).bind(userId),
    env.DB.prepare(
      `SELECT w.id, w.title, w.description, w.cost, w.stock, w.per_user, c.name AS company_name,
              (SELECT COUNT(*) FROM redemptions WHERE reward_id = w.id AND ${countsSql("?2")}) AS used,
              (SELECT COUNT(*) FROM redemptions WHERE reward_id = w.id AND user_id = ?1 AND ${countsSql("?2")}) AS mine
         FROM rewards w LEFT JOIN partner_companies c ON c.id = w.company_id
        WHERE ${liveSql("w", "?2")} ORDER BY w.cost, w.title LIMIT 50`,
    ).bind(userId, now),
    env.DB.prepare(
      `SELECT r.*, c.name AS company_name FROM redemptions r LEFT JOIN partner_companies c ON c.id = r.company_id
        WHERE r.user_id = ?1 AND r.kind = 'reward' AND r.status <> 'cancelled' ORDER BY r.created_at DESC LIMIT 20`,
    ).bind(userId),
  ]);
  const level = levelFor(totals.earned);
  return {
    balance: totals.balance,
    earned: totals.earned,
    level: level.id,
    next: level.next,
    rules,
    history: (history!.results as { id: string; kind: string; points: number; title: string | null; created_at: number }[]).map((h) => ({
      id: h.id,
      kind: h.kind,
      points: h.points,
      title: h.title,
      createdAt: h.created_at,
    })),
    rewards: (rewards!.results as { id: string; title: string; description: string; cost: number; stock: number | null; per_user: number; company_name: string | null; used: number; mine: number }[]).map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      cost: r.cost,
      companyName: r.company_name,
      soldOut: r.stock != null && r.used >= r.stock,
      taken: r.mine >= r.per_user,
    })),
    codes: (codes!.results as unknown as RedemptionRow[]).map((r): CodeDTO => codeDTO(r, now)),
  };
}

app.get("/", async (c) => c.json(await pointsOf(c.env, uid(c))));

app.post("/rewards/:id/redeem", async (c) => {
  await rateLimit(c.env, "reward-redeem", uid(c), 20, 3600);
  const row = await redeemReward(c.env, {
    rewardId: c.req.param("id"),
    userId: uid(c),
    channel: c.req.header("x-vibin-client") === "mobile" ? "app" : "web",
  });
  track(c, "reward_redeemed", { userId: uid(c), props: { rewardId: row.reward_id ?? "", cost: row.cost ?? 0 }, dedupeKey: `reward:${row.id}` });
  return c.json({ code: codeDTO(row), points: await pointsOf(c.env, uid(c)) });
});

app.post("/codes/:id/cancel", async (c) => {
  await cancelRewardCode(c.env, c.req.param("id"), uid(c));
  return c.json({ points: await pointsOf(c.env, uid(c)) });
});

export default app;
