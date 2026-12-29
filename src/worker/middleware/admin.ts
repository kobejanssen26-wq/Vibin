import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER, isStaffRole } from "@shared/constants";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { users } from "../db/schema";
import { AppError, badRequest, forbidden, unauthorized } from "../lib/errors";
import { resolveAdminSession } from "../lib/admin-session";
import { allPermissions, loadPermissions, requiredFor, satisfies } from "../lib/admin-rbac";
import type { AdminPermission } from "@shared/constants";
import { audit } from "../lib/audit";
import { rateLimitLocal } from "../lib/ratelimit";
import { isBinaryUpload } from "./web-hardening";

type Ctx = { Bindings: Env; Variables: Vars };

/**
 * Resolve the Owner Command Center session (if any) onto the context and run a
 * double-submit CSRF check for mutating admin requests. Never throws for a
 * missing session — the gates below decide access.
 */
export const withAdminSession: MiddlewareHandler<Ctx> = async (c, next) => {
  c.set("adminUserId", null);
  c.set("adminSessionId", null);
  c.set("adminRole", null);
  c.set("adminPerms", []);

  // Admin endpoints only ever take JSON. Refusing every other body type means a cross-site <form>
  // (which can only send form-encoded / text/plain bodies, without a CORS pre-flight) can never submit
  // to them — that closes login-CSRF and session-swap tricks on the endpoints that have no session yet.
  const m = c.req.method.toUpperCase();
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
    const hasBody = (c.req.header("content-length") ?? "0") !== "0" || !!c.req.header("transfer-encoding");
    // The File Manager upload and the Excel import are the only admin writes whose body is the file itself. A cross-site page still
    // cannot send them: `application/octet-stream` plus the custom CSRF header both force a CORS pre-flight, which this server never allows.
    const upload = m === "PUT" && isBinaryUpload(new URL(c.req.url).pathname) && /^application\/octet-stream\s*(;|$)/i.test(c.req.header("content-type") ?? "");
    if (hasBody && !upload && !/^application\/json\s*(;|$)/i.test(c.req.header("content-type") ?? "")) {
      throw new AppError(415, "unsupported_media_type", "Expected a JSON body (content-type: application/json).");
    }
  }

  const session = await resolveAdminSession(c);
  if (session) {
    c.set("adminUserId", session.userId);
    c.set("adminSessionId", session.hash);

    const method = c.req.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      const header = c.req.header(ADMIN_CSRF_HEADER);
      const cookie = getCookie(c, ADMIN_CSRF_COOKIE);
      if (!header || !cookie || header !== cookie) {
        throw forbidden("Invalid or missing admin CSRF token. Reload and retry.");
      }
    }
  }
  await next();
};

/**
 * Full Owner Command Center gate. Requires:
 *  - a live admin session
 *  - the MFA step completed on that session
 *  - the account still has role='owner' and status='active'
 * Enforced independently on every request — not derived from the URL or the UI.
 */
export function requireOwner(): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    const adminUserId = c.get("adminUserId");
    const adminSessionId = c.get("adminSessionId");
    if (!adminUserId || !adminSessionId) throw unauthorized("Admin sign-in required.");

    const session = await resolveAdminSession(c);
    if (!session || session.hash !== adminSessionId) {
      throw unauthorized("Admin session is no longer valid.");
    }
    if (!session.mfaVerifiedAt) {
      throw forbidden("Two-factor verification required.");
    }

    const db = createDb(c.env);
    const user = await db.query.users.findFirst({
      where: eq(users.id, adminUserId),
      columns: { role: true, status: true },
    });
    if (user?.role !== "owner" || user.status !== "active") {
      throw forbidden("Owner access required.");
    }
    c.set("adminRole", "owner");
    c.set("adminPerms", allPermissions());
    await next();
  };
}

/**
 * Staff gate: like requireOwner() (live admin session, MFA done, account active, re-checked on
 * every request) but also lets an `admin` or `developer` through. Sets `adminRole` and `adminPerms`
 * on the context; the owner holds every permission, the others only the ones in `developer_access`.
 * Which areas they may touch is decided per path by ccPermissionGate().
 */
export function requireStaff(): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    const adminUserId = c.get("adminUserId");
    const adminSessionId = c.get("adminSessionId");
    if (!adminUserId || !adminSessionId) throw unauthorized("Admin sign-in required.");

    const session = await resolveAdminSession(c);
    if (!session || session.hash !== adminSessionId) {
      throw unauthorized("Admin session is no longer valid.");
    }
    if (!session.mfaVerifiedAt) {
      throw forbidden("Two-factor verification required.");
    }

    const db = createDb(c.env);
    const user = await db.query.users.findFirst({
      where: eq(users.id, adminUserId),
      columns: { role: true, status: true },
    });
    if (!user || user.status !== "active" || !isStaffRole(user.role)) {
      throw forbidden("Admin access required.");
    }
    c.set("adminRole", user.role);
    c.set(
      "adminPerms",
      user.role === "owner" ? allPermissions() : await loadPermissions(c.env, adminUserId),
    );
    await next();
  };
}

/**
 * A refused request is worth a line in the audit trail: someone probing for areas they were not given is exactly
 * what you want to be able to see afterwards. Capped per account so a script hammering a forbidden path can't
 * fill the log (and the audit write can never break the request).
 */
async function auditDenied(c: Context<Ctx>, path: string, need: string | readonly string[]): Promise<void> {
  try {
    rateLimitLocal("rbac-denied-log", c.get("adminUserId") ?? "anon", 20, 60 * 60, c.env);
  } catch {
    return; // already logged plenty for this account this hour
  }
  await audit(c, {
    action: "rbac.denied",
    actorType: c.get("adminRole") === "owner" ? "owner" : "admin",
    actorId: c.get("adminUserId") ?? null,
    meta: { method: c.req.method, path: path.slice(0, 120), needs: typeof need === "string" ? need : [...need] },
  });
}

/**
 * Path-based permission gate for the Command Center API (mounted right after requireStaff()).
 * The owner passes everything. A developer passes only the areas whose permission they hold;
 * every path that is not explicitly mapped (see lib/admin-rbac.ts) is owner-only.
 */
export function ccPermissionGate(): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    if (c.get("adminRole") === "owner") return next();
    // No admin API path ever contains a percent-escape (ids are plain alphanumerics). Refusing them for
    // non-owners removes the whole class of "the gate saw %73hared-emails, the router saw shared-emails".
    if (new URL(c.req.url).pathname.includes("%")) throw badRequest("That path is not valid.");
    // c.req.path is exactly the path the router matches on, so the gate and the handler can never disagree.
    const rel = c.req.path.replace(/^\/api\/admin\/cc/, "") || "/";
    const need = requiredFor(rel);
    if (!satisfies(c.get("adminPerms"), need)) {
      await auditDenied(c, rel, need);
      throw forbidden("You don't have access to this section.");
    }
    return next();
  };
}

/**
 * Safety net for "every action is traceable": a change in the admin that succeeded and wrote no line of its own in the audit trail (the route has no
 * audit() call yet) gets a plain one: who, when, which route. Never the request body. Previews and "seen" marks are not changes.
 * Mounted after the permission gate, so a refused request is only logged as the refusal it is.
 */
export function traceChanges(): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    await next();
    const method = c.req.method;
    if (method === "GET" || method === "HEAD" || method === "OPTIONS" || c.get("audited") || c.res.status >= 400) return;
    const path = c.req.path.replace(/^\/api\/admin\/cc/, "") || "/";
    if (/\/(seen|preview|check)$/.test(path)) return;
    await audit(c, {
      action: "admin.request",
      targetType: "route",
      meta: { method, path: path.replace(/\/[A-Za-z0-9_-]{12,}(?=\/|$)/g, "/:id").slice(0, 120) },
    });
  };
}

/** Extra per-route check, e.g. `requirePermission("files.write")` on a save endpoint. */
export function requirePermission(perm: AdminPermission): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    if (c.get("adminRole") !== "owner" && !c.get("adminPerms").includes(perm)) {
      throw forbidden("You don't have permission for this action.");
    }
    return next();
  };
}

/**
 * Gate for the MFA step only: a live admin session whose account is a valid
 * staff account (owner, admin or developer), but MFA not yet completed on it.
 */
export function requirePendingAdmin(): MiddlewareHandler<Ctx> {
  return async (c, next) => {
    const adminUserId = c.get("adminUserId");
    if (!adminUserId) throw unauthorized("Admin sign-in required.");
    const db = createDb(c.env);
    const user = await db.query.users.findFirst({
      where: eq(users.id, adminUserId),
      columns: { role: true, status: true },
    });
    if (!user || user.status !== "active" || !isStaffRole(user.role)) {
      throw forbidden("Admin access required.");
    }
    await next();
  };
}
