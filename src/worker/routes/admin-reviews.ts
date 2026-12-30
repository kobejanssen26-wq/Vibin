/**
 * Command Center: every "How was it?" answer, how many plans really happen, and hiding an unfit sentence (owner only).
 */
import { Hono } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { audit } from "../lib/audit";
import { notFound } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { CSV_BOM, toCsvLine } from "../lib/csv";
import { hideReview } from "../lib/review-moderation";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const ROWS = `SELECT r.id, r.created_at AS createdAt, r.group_id AS groupId, g.name AS groupName, a.title, p.starts_at AS startsAt,
       pr.display_name AS name, r.outcome, r.thumb, r.labels, r.comment, r.hidden, r.via
  FROM reviews r JOIN plans p ON p.id = r.plan_id JOIN activities a ON a.id = r.activity_id
  JOIN groups g ON g.id = r.group_id LEFT JOIN profiles pr ON pr.user_id = r.user_id
 ORDER BY r.created_at DESC`;

interface Row {
  id: string; createdAt: number; groupId: string; groupName: string; title: string; startsAt: number | null;
  name: string | null; outcome: string; thumb: string | null; labels: string; comment: string | null; hidden: number; via: string | null;
}

app.get("/reviews", async (c) => {
  const [rows, plans] = await Promise.all([
    c.env.DB.prepare(`${ROWS} LIMIT 500`).all<Row>(),
    // one verdict per past plan: most answers win
    c.env.DB.prepare(
      `SELECT COUNT(*) AS past,
              SUM(yes > 0 AND yes >= no AND yes >= moved) AS happened,
              SUM(no > 0 AND no > yes AND no >= moved) AS cancelled,
              SUM(moved > 0 AND moved > yes AND moved > no) AS moved,
              SUM(yes + no + moved = 0) AS unanswered
         FROM (SELECT p.id,
                      (SELECT COUNT(*) FROM reviews r WHERE r.plan_id = p.id AND r.outcome = 'yes') AS yes,
                      (SELECT COUNT(*) FROM reviews r WHERE r.plan_id = p.id AND r.outcome = 'no') AS no,
                      (SELECT COUNT(*) FROM reviews r WHERE r.plan_id = p.id AND r.outcome = 'moved') AS moved
                 FROM plans p WHERE p.starts_at IS NOT NULL AND p.starts_at < unixepoch())`,
    ).first<{ past: number; happened: number | null; cancelled: number | null; moved: number | null; unanswered: number | null }>(),
  ]);
  return c.json({
    plans: { past: plans?.past ?? 0, happened: plans?.happened ?? 0, cancelled: plans?.cancelled ?? 0, moved: plans?.moved ?? 0, unanswered: plans?.unanswered ?? 0 },
    rows: rows.results.map((r) => ({ ...r, labels: JSON.parse(r.labels) as string[], hidden: r.hidden === 1 })),
  });
});

app.post("/reviews/:id/hidden", async (c) => {
  const { hidden } = await parseBody(c, z.object({ hidden: z.boolean() }));
  const id = c.req.param("id");
  if (!(await c.env.DB.prepare("SELECT id FROM reviews WHERE id = ?1").bind(id).first())) throw notFound("Answer not found.");
  // hiding tells the author why and how to disagree
  if (hidden) await hideReview(c, id, "other");
  else {
    await c.env.DB.prepare("UPDATE reviews SET hidden = 0 WHERE id = ?1").bind(id).run();
    await audit(c, { action: "review.shown", targetType: "review", targetId: id });
  }
  return c.json({ ok: true });
});

app.get("/reviews/export", async (c) => {
  const rows = (await c.env.DB.prepare(`${ROWS} LIMIT 20000`).all<Row>()).results;
  const day = (s: number | null) => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") : "");
  const lines = [toCsvLine(["beantwoord", "groep", "activiteit", "plandatum", "geweest", "duim", "labels", "zin", "verborgen", "via"])];
  for (const r of rows) lines.push(toCsvLine([day(r.createdAt), r.groupId, r.title, day(r.startsAt), r.outcome, r.thumb, (JSON.parse(r.labels) as string[]).join(" "), r.comment, r.hidden ? "ja" : "nee", r.via]));
  await audit(c, { action: "reviews.export", targetType: "analytics", meta: { rows: rows.length } });
  return new Response(CSV_BOM + lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="vibin-hoe-was-het-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
});

export default app;
