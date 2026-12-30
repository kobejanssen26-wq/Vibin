/** The deals that run right now, so the swipe cards can show them. */
import { Hono } from "hono";
import type { DealDTO } from "@shared/rewards";
import type { Env, Vars } from "../env";
import { countsSql, liveSql } from "../lib/codes";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.get("/active", async (c) => {
  const now = Math.floor(Date.now() / 1000);
  const rows = (
    await c.env.DB.prepare(
      `SELECT d.id, d.activity_id, d.title, d.conditions, d.min_people, d.ends_at, d.sponsored, p.name AS company_name
         FROM deals d
         JOIN partner_companies p ON p.id = d.company_id
         JOIN activities a ON a.id = d.activity_id AND a.active = 1
        WHERE ${liveSql("d", "?1")}
          AND (d.max_redemptions IS NULL OR (SELECT COUNT(*) FROM redemptions WHERE deal_id = d.id AND ${countsSql("?1")}) < d.max_redemptions)
        ORDER BY d.created_at LIMIT 200`,
    )
      .bind(now)
      .all<{ id: string; activity_id: string; title: string; conditions: string; min_people: number; ends_at: number | null; sponsored: number; company_name: string }>()
  ).results;
  const deals: DealDTO[] = rows.map((d) => ({
    id: d.id,
    activityId: d.activity_id,
    title: d.title,
    conditions: d.conditions,
    minPeople: d.min_people,
    companyName: d.company_name,
    sponsored: !!d.sponsored,
    endsAt: d.ends_at,
  }));
  return c.json({ deals });
});

export default app;
