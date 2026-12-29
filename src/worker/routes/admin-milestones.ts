/**
 * Milestones in the admin. Two routers:
 *   /api/admin/cc/milestones       every person who works in the admin (owner, administrators, developers): what was reached, and the celebrations they have not seen
 *   /api/admin/cc/milestone-rules  the OWNER only (not listed in lib/admin-rbac.ts, so owner-only by default): the numbers, the thresholds, and changing them
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { audit } from "../lib/audit";
import { badRequest } from "../lib/errors";
import { checkSometimes, markSeen, milestonesFor, resetRules, ruleOverview, saveRules, validateRules } from "../lib/milestones";

type Ctx = { Bindings: Env; Variables: Vars };

export const milestoneRoutes = new Hono<Ctx>();
milestoneRoutes.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

milestoneRoutes.get("/", async (c) => {
  const me = c.get("adminUserId") ?? "";
  try {
    await checkSometimes(c.env);
  } catch (e) {
    console.error("milestone check failed", e instanceof Error ? e.message : String(e));
  }
  const all = await milestonesFor(c.env, me);
  return c.json({ unseen: all.filter((m) => m.unseen), recent: all.slice(0, 12) });
});

milestoneRoutes.post("/seen", async (c) => {
  await markSeen(c.env, c.get("adminUserId") ?? "");
  return c.json({ ok: true });
});

export const milestoneRuleRoutes = new Hono<Ctx>();
milestoneRuleRoutes.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

milestoneRuleRoutes.get("/", async (c) => c.json({ metrics: await ruleOverview(c.env) }));

milestoneRuleRoutes.put("/", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("Send JSON.");
  }
  const actor = c.get("adminUserId") ?? null;
  if (body && typeof body === "object" && (body as { reset?: unknown }).reset === true) {
    await resetRules(c.env, actor);
    await audit(c, { action: "milestones.rules_reset", targetType: "settings" });
  } else {
    const checked = validateRules((body as { rules?: unknown } | null)?.rules);
    if (!checked.ok) throw badRequest(checked.error);
    await saveRules(c.env, checked.rules, actor);
    await audit(c, { action: "milestones.rules_changed", targetType: "settings", meta: { metrics: Object.keys(checked.rules) } });
  }
  return c.json({ metrics: await ruleOverview(c.env) });
});
