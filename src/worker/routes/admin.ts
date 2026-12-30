import { Hono } from "hono";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { captureChange } from "../lib/undo";
import {
  activities,
  activityCategories,
  groups,
  messages,
  providers,
  reports,
  users,
} from "../db/schema";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, notFound } from "../lib/errors";
import { ACTIVITY_CATEGORIES } from "@shared/constants";
import { activityInput, scaleLatLng, withoutOwnerOnlyFields } from "../lib/activity-input";
import { allowedStatus, essentialFieldsChanged, QUALITY_RULE } from "../lib/activity-quality";
import { assessInput, findLookalikes, insertAdminActivity } from "../lib/activity-create";
import { audit } from "../lib/audit";
import { notifyUsers } from "../lib/notify";
import { REMOVED_MESSAGE, messageRemovedNotice, reportDecidedNotice } from "../lib/moderation";
import { hideReview } from "../lib/review-moderation";
import { pageParam } from "../lib/query";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

/* ------------------------------- stats ------------------------------- */
app.get("/stats", async (c) => {
  const db = createDb(c.env);
  const count = async (t: Parameters<typeof db.select>[0] extends never ? never : any) =>
    (await db.select({ n: sql<number>`count(*)` }).from(t)).at(0)?.n ?? 0;
  return c.json({
    users: await count(users),
    groups: await count(groups),
    activities: await count(activities),
    openReports: (
      await db
        .select({ n: sql<number>`count(*)` })
        .from(reports)
        .where(eq(reports.status, "open"))
    ).at(0)?.n ?? 0,
  });
});

/* ------------------------------- users ------------------------------- */
app.get("/users", async (c) => {
  const db = createDb(c.env);
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(200);
  return c.json({ users: rows });
});

/* ------------------------------ groups ------------------------------- */
app.get("/groups", async (c) => {
  const db = createDb(c.env);
  const rows = await db
    .select()
    .from(groups)
    .orderBy(desc(groups.createdAt))
    .limit(200);
  return c.json({ groups: rows });
});

/* ---------------------------- categories ---------------------------- */
app.get("/categories", async (c) => {
  const db = createDb(c.env);
  const rows = await db
    .select()
    .from(activityCategories)
    .orderBy(activityCategories.sort);
  return c.json({ categories: rows.length ? rows : ACTIVITY_CATEGORIES });
});

/**
 * Rename or activate/deactivate an EXISTING category (§13). The category id
 * set itself stays fixed here: icon/colour lookups for these ids are
 * duplicated across several swipe-UI components (SwipeCard, ActivityExpanded,
 * PlanView, …), so adding a brand-new id needs matching entries added in each
 * of those — a larger, separate change. Renaming/reordering/deactivating the
 * 12 that exist needs none of that and is fully safe.
 */
app.patch("/categories/:id", async (c) => {
  const db = createDb(c.env);
  const id = c.req.param("id");
  const body = await parseBody(
    c,
    z.object({
      label: z.string().trim().min(1).max(60).optional(),
      active: z.boolean().optional(),
    }),
  );
  const existing = await db.query.activityCategories.findFirst({
    where: eq(activityCategories.id, id),
  });
  if (!existing) throw notFound("Category not found.");
  // Deactivating only hides the category from the filter picker for new
  // selections — existing activities keep their categoryId untouched, so
  // there's no orphaning risk to guard against here (unlike a hard delete).
  const { undo } = await captureChange(c.env, "activity_categories", id, async () => {
    await db
      .update(activityCategories)
      .set({
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.active !== undefined ? { active: body.active ? 1 : 0 } : {}),
      })
      .where(eq(activityCategories.id, id));
  });
  await audit(c, { action: "category.update", targetType: "category", targetId: id, label: existing.label, undo, meta: { fields: Object.keys(body) } });
  return c.json({ ok: true });
});

/** Reorder categories: body is the full list of ids in the desired order. */
app.post("/categories/reorder", async (c) => {
  const db = createDb(c.env);
  const { ids } = await parseBody(c, z.object({ ids: z.array(z.string()).min(1).max(60) }));
  const existing = await db.select({ id: activityCategories.id }).from(activityCategories);
  const known = new Set(existing.map((r) => r.id));
  if (ids.length !== known.size || !ids.every((id) => known.has(id))) {
    throw badRequest("The id list must contain exactly the existing categories, once each.");
  }
  for (let i = 0; i < ids.length; i++) {
    await db.update(activityCategories).set({ sort: i }).where(eq(activityCategories.id, ids[i]!));
  }
  return c.json({ ok: true });
});

/* ----------------------------- providers ---------------------------- */
app.get("/providers", async (c) => {
  const db = createDb(c.env);
  return c.json({ providers: await db.select().from(providers) });
});

app.patch("/providers/:id", async (c) => {
  const db = createDb(c.env);
  const body = await parseBody(c, z.object({ enabled: z.boolean() }));
  await db
    .update(providers)
    .set({ enabled: body.enabled ? 1 : 0 })
    .where(eq(providers.id, c.req.param("id")));
  return c.json({ ok: true });
});

/* ---------------------------- activities --------------------------- */

app.get("/activities", async (c) => {
  const db = createDb(c.env);
  const status = new URL(c.req.url).searchParams.get("status");
  const rows = await db
    .select()
    .from(activities)
    .where(
      status && ["verified", "needs_review", "outdated", "inactive"].includes(status)
        ? eq(activities.status, status as never)
        : undefined,
    )
    .orderBy(desc(activities.updatedAt))
    .limit(1000);
  return c.json({ activities: rows });
});

app.post("/activities", async (c) => {
  // ?force=1 / ?allowExcluded=1 are the OWNER's overrides of the quality rules and of their own Swipe
  // Manager deletions; revenue fields are the owner's too. Anyone else's request just doesn't carry them.
  const isOwner = c.get("adminRole") === "owner";
  const parsed = await parseBody(c, activityInput);
  const body = isOwner ? parsed : withoutOwnerOnlyFields(parsed);
  const verdict = assessInput(body);
  const url = new URL(c.req.url);
  if (verdict.outcome === "exclude" && verdict.confidence !== "low" && !(isOwner && url.searchParams.get("force") === "1")) {
    throw badRequest(`${verdict.reason} ${QUALITY_RULE} (regel: ${verdict.rule}; voeg ?force=1 toe om als eigenaar toch toe te voegen.)`);
  }
  // The owner's earlier "delete" in the Swipe Manager must never be undone by a form submit.
  const { deleted } = await findLookalikes(c.env, body);
  if (deleted.length && !(isOwner && url.searchParams.get("allowExcluded") === "1")) {
    throw conflict("Een gelijkaardige activiteit heb je eerder verwijderd (Swipe Manager). Herstel die, of voeg toch toe met ?allowExcluded=1.", { code: "previously_deleted", deleted });
  }
  const { id } = await insertAdminActivity(c.env, body, verdict);
  await audit(c, { action: "activity.create", targetType: "activity", targetId: id });
  return c.json({ id }, 201);
});

/** True when the owner deleted this activity in the Swipe Manager (only the Swipe Manager may bring it back). */
async function ownerDeleted(env: Env, id: string): Promise<boolean> {
  const r = await env.DB.prepare(`SELECT 1 AS x FROM owner_activity_decisions WHERE activity_id = ?1 AND decision = 'delete'`).bind(id).first();
  return !!r;
}
const DELETED_MSG = "Deze activiteit is door de eigenaar verwijderd. Herstel hem eerst in de Swipe Manager.";

app.put("/activities/:id", async (c) => {
  const db = createDb(c.env);
  const isOwner = c.get("adminRole") === "owner";
  const parsed = await parseBody(c, activityInput.partial());
  const body = isOwner ? parsed : withoutOwnerOnlyFields(parsed);
  const existing = await db.query.activities.findFirst({
    where: eq(activities.id, c.req.param("id")),
  });
  if (!existing) throw notFound();
  if (body.active === true && (await ownerDeleted(c.env, existing.id))) throw conflict(DELETED_MSG, { code: "deleted" });
  const now = Math.floor(Date.now() / 1000);
  // Changing what identifies the venue voids an earlier verification (re-verify explicitly afterwards).
  const changed = essentialFieldsChanged(
    { title: existing.title, provider: existing.provider, address: existing.address, city: existing.city, lat: existing.lat, lng: existing.lng, website_url: existing.websiteUrl },
    { title: body.title, provider: body.provider, address: body.address, city: body.city, lat: scaleLatLng(body.lat), lng: scaleLatLng(body.lng), website_url: body.websiteUrl },
  );
  const demote = changed.length > 0 && existing.status === "verified" && !(isOwner && new URL(c.req.url).searchParams.get("reverified") === "1");
  if (demote) body.status = "needs_review";
  else if (body.status === "verified") {
    body.status = allowedStatus("verified", { websiteUrl: body.websiteUrl ?? existing.websiteUrl, address: body.address ?? existing.address, city: body.city ?? existing.city }) as typeof body.status;
  }
  const { undo } = await captureChange(c.env, "activities", existing.id, async () => {
    await db
      .update(activities)
      .set({
        ...body,
        lat: scaleLatLng(body.lat),
        lng: scaleLatLng(body.lng),
        tags: body.tags ? JSON.stringify(body.tags) : undefined,
        openingHours: body.openingHours ? JSON.stringify(body.openingHours) : undefined,
        active: body.active == null ? undefined : body.active ? 1 : 0,
        // marking an activity "verified" stamps the verification date
        lastVerifiedAt: body.status === "verified" ? now : demote ? null : undefined,
        updatedAt: now,
      })
      .where(eq(activities.id, c.req.param("id")));
  });
  await audit(c, { action: "activity.update", targetType: "activity", targetId: existing.id, label: existing.title, undo, meta: { fields: Object.keys(body) } });
  return c.json({ ok: true, ...(demote ? { demoted: changed, note: "De verificatie is vervallen omdat gegevens van de locatie zijn gewijzigd." } : {}) });
});

/** Quick "I checked this and it's still current" action (§27). */
app.post("/activities/:id/verify", async (c) => {
  const db = createDb(c.env);
  if (await ownerDeleted(c.env, c.req.param("id"))) throw conflict(DELETED_MSG, { code: "deleted" });
  const now = Math.floor(Date.now() / 1000);
  const id = c.req.param("id");
  const title = (await db.query.activities.findFirst({ where: eq(activities.id, id), columns: { title: true } }))?.title;
  const { undo } = await captureChange(c.env, "activities", id, async () => {
    await db.update(activities).set({ status: "verified", lastVerifiedAt: now, updatedAt: now }).where(eq(activities.id, id));
  });
  if (title !== undefined) await audit(c, { action: "activity.verify", targetType: "activity", targetId: id, label: title, undo });
  return c.json({ ok: true, lastVerifiedAt: now });
});

app.delete("/activities/:id", async (c) => {
  const db = createDb(c.env);
  const id = c.req.param("id");
  const title = (await db.query.activities.findFirst({ where: eq(activities.id, id), columns: { title: true } }))?.title;
  const { undo } = await captureChange(c.env, "activities", id, async () => {
    await db.update(activities).set({ active: 0, status: "inactive", updatedAt: Math.floor(Date.now() / 1000) }).where(eq(activities.id, id));
  });
  if (title !== undefined) await audit(c, { action: "activity.delete", targetType: "activity", targetId: id, label: title, undo });
  return c.json({ ok: true, note: "Soft-deleted (deactivated)." });
});

/* ------------------------------ reports ---------------------------- */
app.get("/reports", async (c) => {
  const url = new URL(c.req.url);
  const page = pageParam(url.searchParams.get("page"));
  const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize")) || 25));
  const status = url.searchParams.get("status");
  const targetType = url.searchParams.get("targetType");

  const where: string[] = [];
  const args: unknown[] = [];
  if (status && ["open", "reviewing", "resolved", "dismissed"].includes(status)) {
    where.push(`r.status = ?${args.length + 1}`);
    args.push(status);
  }
  if (targetType && ["activity", "group", "member", "message", "review"].includes(targetType)) {
    where.push(`r.target_type = ?${args.length + 1}`);
    args.push(targetType);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const offset = (page - 1) * pageSize;

  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.reporter_id AS reporterId, r.target_type AS targetType, r.target_id AS targetId,
            r.reason, r.detail, r.status, r.resolver_id AS resolverId,
            r.created_at AS createdAt, r.resolved_at AS resolvedAt,
            u.email AS reporterEmail
     FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
     ${whereSql}
     ORDER BY r.created_at DESC
     LIMIT ${pageSize} OFFSET ${offset}`,
  )
    .bind(...(args as never[]))
    .all();
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM reports r ${whereSql}`)
    .bind(...(args as never[]))
    .first<{ n: number }>();

  return c.json({
    rows: rows.results,
    total: total?.n ?? 0,
    page,
    pageSize,
    pageCount: Math.ceil((total?.n ?? 0) / pageSize) || 1,
  });
});

/** Best-effort human-readable snapshot of what was reported — never invented,
 *  just a lookup; a target that no longer exists (deleted since) shows "—". */
async function resolveReportTarget(
  c: { env: Env },
  targetType: string,
  targetId: string,
): Promise<Record<string, unknown> | null> {
  const db = createDb(c.env);
  if (targetType === "activity") {
    const a = await db.query.activities.findFirst({
      where: eq(activities.id, targetId),
      columns: { id: true, title: true, city: true, status: true },
    });
    return a ?? null;
  }
  if (targetType === "group") {
    const g = await db.query.groups.findFirst({
      where: eq(groups.id, targetId),
      columns: { id: true, name: true, status: true },
    });
    return g ?? null;
  }
  if (targetType === "member") {
    const u = await db.query.users.findFirst({
      where: eq(users.id, targetId),
      columns: { id: true, email: true, status: true },
    });
    return u ?? null;
  }
  if (targetType === "message") {
    const row = await c.env.DB.prepare(
      `SELECT id, group_id AS groupId, user_id AS authorId, body, created_at AS createdAt FROM messages WHERE id = ?1`,
    )
      .bind(targetId)
      .first();
    return row ?? null;
  }
  if (targetType === "review") {
    const row = await c.env.DB.prepare(
      `SELECT id, group_id AS groupId, user_id AS authorId, comment AS sentence, hidden, created_at AS createdAt FROM reviews WHERE id = ?1`,
    )
      .bind(targetId)
      .first();
    return row ?? null;
  }
  return null;
}

app.get("/reports/:id", async (c) => {
  const db = createDb(c.env);
  const report = await db.query.reports.findFirst({ where: eq(reports.id, c.req.param("id")) });
  if (!report) throw notFound("Report not found.");
  const [reporter, resolver, target] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, report.reporterId), columns: { id: true, email: true } }),
    report.resolverId
      ? db.query.users.findFirst({ where: eq(users.id, report.resolverId!), columns: { id: true, email: true } })
      : Promise.resolve(null),
    resolveReportTarget(c, report.targetType, report.targetId),
  ]);
  return c.json({ report, reporter, resolver, target });
});

app.patch("/reports/:id", async (c) => {
  const db = createDb(c.env);
  const body = await parseBody(
    c,
    z.object({
      status: z.enum(["open", "reviewing", "resolved", "dismissed"]).optional(),
      notes: z.string().max(2000).nullable().optional(),
    }),
  );
  if (Object.keys(body).length === 0) throw badRequest("Nothing to update.");
  const current = await db.query.reports.findFirst({ where: eq(reports.id, c.req.param("id")) });
  if (!current) throw notFound("Report not found.");
  await db
    .update(reports)
    .set({
      ...(body.status ? { status: body.status } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
      ...(body.status && (body.status === "resolved" || body.status === "dismissed")
        ? { resolverId: c.get("adminUserId"), resolvedAt: Math.floor(Date.now() / 1000) }
        : body.status
          ? { resolverId: null, resolvedAt: null }
          : {}),
    })
    .where(eq(reports.id, current.id));
  // the person who reported hears the decision (and a changed decision), with how to disagree
  if ((body.status === "resolved" || body.status === "dismissed") && body.status !== current.status) {
    await notifyUsers(db, [current.reporterId], reportDecidedNotice(body.status));
  }
  return c.json({ ok: true });
});

/**
 * Take a reported chat message offline. The text is replaced (also in the notifications that carried its first words), the original stays in the
 * audit trail, the author gets a statement of reasons and the person who reported hears the decision.
 */
app.post("/reports/:id/remove-message", async (c) => {
  const db = createDb(c.env);
  const report = await db.query.reports.findFirst({ where: eq(reports.id, c.req.param("id")) });
  if (!report) throw notFound("Report not found.");
  if (report.targetType !== "message") throw badRequest("Only a reported chat message can be removed here.");
  const message = await db.query.messages.findFirst({ where: eq(messages.id, report.targetId) });
  if (!message || message.kind !== "text") throw notFound("Message not found (it may be gone already).");
  if (message.body === REMOVED_MESSAGE) throw badRequest("This message was already removed.");

  await db
    .update(messages)
    .set({ body: REMOVED_MESSAGE, meta: JSON.stringify({ removed: true }) })
    .where(eq(messages.id, message.id));
  await c.env.DB.prepare(`UPDATE notifications SET body = ?1 WHERE kind = 'message' AND json_extract(data, '$.messageId') = ?2`)
    .bind(REMOVED_MESSAGE, message.id)
    .run();
  await db
    .update(reports)
    .set({ status: "resolved", resolverId: c.get("adminUserId"), resolvedAt: Math.floor(Date.now() / 1000) })
    .where(eq(reports.id, report.id));
  await audit(c, {
    action: "message.removed",
    targetType: "message",
    targetId: message.id,
    meta: { reportId: report.id, reason: report.reason, removedText: message.body },
  });
  if (message.userId) await notifyUsers(db, [message.userId], messageRemovedNotice(report.reason, message.body));
  if (report.status !== "resolved") await notifyUsers(db, [report.reporterId], reportDecidedNotice("resolved"));
  return c.json({ ok: true });
});

/** Hide a reported sentence after an activity ("How was it?"): its author gets the reason, the person who reported hears the decision. */
app.post("/reports/:id/hide-review", async (c) => {
  const db = createDb(c.env);
  const report = await db.query.reports.findFirst({ where: eq(reports.id, c.req.param("id")) });
  if (!report) throw notFound("Report not found.");
  if (report.targetType !== "review") throw badRequest("Only a reported sentence can be hidden here.");
  if (!(await hideReview(c, report.targetId, report.reason))) throw badRequest("This sentence was already hidden.");
  await db
    .update(reports)
    .set({ status: "resolved", resolverId: c.get("adminUserId"), resolvedAt: Math.floor(Date.now() / 1000) })
    .where(eq(reports.id, report.id));
  if (report.status !== "resolved") await notifyUsers(db, [report.reporterId], reportDecidedNotice("resolved"));
  return c.json({ ok: true });
});

export default app;
