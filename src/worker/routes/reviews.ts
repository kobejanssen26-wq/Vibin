/** "How was it?" — the members' side. */
import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { activities, plans, profiles, reviews } from "../db/schema";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, notFound } from "../lib/errors";
import { requireGroupMember } from "../lib/access";
import { newId } from "../lib/id";
import { censor } from "../lib/profanity";
import { rateLimit } from "../lib/ratelimit";
import { track } from "../lib/analytics";
import { channelOf } from "../lib/members";
import { blockedIds } from "../lib/blocks";
import { activityRating, isOpenForReview, wasThere } from "../lib/reviews";
import { awardPoints } from "../lib/points";
import { confirmVisit } from "../lib/visits";
import { REVIEW_LABELS } from "@shared/constants";
import type { GroupReviewsDTO } from "@shared/types";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

/* What still needs my answer, and what the group thought of earlier plans. */
app.get("/groups/:id/reviews", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const { membership } = await requireGroupMember(db, groupId, uid(c));
  const [planRows, answers] = await Promise.all([
    db
      .select({ id: plans.id, startsAt: plans.startsAt, title: activities.title })
      .from(plans)
      .innerJoin(activities, eq(activities.id, plans.activityId))
      .where(eq(plans.groupId, groupId))
      .orderBy(desc(plans.startsAt)),
    db
      .select({ r: reviews, name: profiles.displayName })
      .from(reviews)
      .innerJoin(profiles, eq(profiles.userId, reviews.userId))
      .where(eq(reviews.groupId, groupId)),
  ]);
  const mine = new Set(answers.filter((a) => a.r.userId === uid(c)).map((a) => a.r.planId));
  const blocked = new Set(await blockedIds(db, uid(c)));
  const dto: GroupReviewsDTO = {
    ask: planRows.filter((p) => !mine.has(p.id) && isOpenForReview(p.startsAt) && wasThere(membership.joinedAt, p.startsAt)).map((p) => ({ planId: p.id, title: p.title, startsAt: p.startsAt! })),
    past: planRows
      .map((p) => {
        const list = answers.filter((a) => a.r.planId === p.id);
        return {
          planId: p.id,
          title: p.title,
          up: list.filter((a) => a.r.thumb === "up").length,
          down: list.filter((a) => a.r.thumb === "down").length,
          comments: list.filter((a) => a.r.comment && !a.r.hidden && !blocked.has(a.r.userId)).map((a) => ({ id: a.r.id, name: a.name, text: a.r.comment!, mine: a.r.userId === uid(c) })),
        };
      })
      .filter((p) => p.up + p.down + p.comments.length > 0),
  };
  return c.json(dto);
});

app.post("/plans/:planId/review", async (c) => {
  const db = createDb(c.env);
  const plan = await db.query.plans.findFirst({ where: eq(plans.id, c.req.param("planId")) });
  if (!plan) throw notFound("Plan not found.");
  const { membership } = await requireGroupMember(db, plan.groupId, uid(c));
  if (!wasThere(membership.joinedAt, plan.startsAt)) throw badRequest("You can only answer this in the two weeks after the plan.");
  await rateLimit(c.env, "review", uid(c), 30, 3600);
  const body = await parseBody(
    c,
    z.object({
      outcome: z.enum(["yes", "no", "moved"]),
      thumb: z.enum(["up", "down"]).nullable().optional(),
      labels: z.array(z.enum(REVIEW_LABELS)).max(REVIEW_LABELS.length).optional(),
      comment: z.string().trim().max(140).nullable().optional(),
    }),
  );
  if (!isOpenForReview(plan.startsAt)) throw badRequest("You can only answer this in the two weeks after the plan.");
  const went = body.outcome === "yes";
  const comment = went && body.comment ? censor(body.comment.replace(/\s+/g, " ")).clean : null;
  const made = await db
    .insert(reviews)
    .values({
      id: newId(),
      planId: plan.id,
      groupId: plan.groupId,
      activityId: plan.activityId,
      userId: uid(c),
      outcome: body.outcome,
      thumb: went ? (body.thumb ?? null) : null,
      labels: JSON.stringify(went ? [...new Set(body.labels ?? [])] : []),
      comment,
      via: channelOf(c),
    })
    .onConflictDoNothing()
    .returning({ id: reviews.id });
  if (made.length === 0) throw conflict("You already answered this.");
  track(c, "review_answered", {
    userId: uid(c),
    groupId: plan.groupId,
    activityId: plan.activityId,
    props: { outcome: body.outcome, thumb: body.thumb ?? "", via: channelOf(c) },
  });
  // points: for the answer itself, and for the visit once a second member also went. Never a reason to lose the answer.
  let earned = 0;
  if (went) {
    try {
      const visit = await confirmVisit(c.env, { id: plan.id, groupId: plan.groupId }, uid(c));
      if (visit.counts) track(c, "visit_confirmed", { userId: uid(c), groupId: plan.groupId, activityId: plan.activityId, dedupeKey: `visit:${plan.id}` });
      earned = visit.earned + (await awardPoints(c.env, uid(c), "review", plan.id));
    } catch (e) {
      console.error("review points", e);
    }
  }
  return c.json({ ok: true, earned }, 201);
});

app.get("/activities/:id/rating", async (c) => c.json({ rating: await activityRating(createDb(c.env), c.req.param("id")) }));

export default app;
