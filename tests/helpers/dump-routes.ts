/**
 * Prints every route the Worker registers (method + full path) as JSON, together with what the permission table says
 * the route needs. Used by tests/security-probes.mjs to sweep ALL routes instead of a hand-written list, so a route that is
 * added later is automatically part of the "nobody gets in without signing in / without the right permission" checks.
 *
 *   npx tsx --tsconfig tsconfig.worker.json tests/helpers/dump-routes.ts
 */
import { SmartRouter } from "hono/router/smart-router";
import { requiredFor } from "../../src/worker/lib/admin-rbac";

const seen = new Map<object, Array<[string, string]>>();
const original = SmartRouter.prototype.add;
SmartRouter.prototype.add = function (this: object, method: string, path: string, handler: unknown) {
  const list = seen.get(this) ?? [];
  seen.set(this, list);
  list.push([method, path]);
  return (original as (...a: unknown[]) => unknown).call(this, method, path, handler);
} as typeof original;

await import("../../src/worker/index");

// the main app's router is the one that holds the whole /api tree
const all = [...seen.values()].sort((a, b) => b.length - a.length)[0] ?? [];
const routes = new Map<string, { method: string; path: string; need?: unknown }>();
for (const [method, path] of all) {
  if (method === "ALL" && (path.endsWith("*") || path === "/")) continue; // middleware, not an endpoint
  const key = `${method} ${path}`;
  const rel = path.replace(/^\/api\/admin\/cc/, "") || "/";
  routes.set(key, { method, path, ...(path.startsWith("/api/admin/cc") ? { need: requiredFor(rel) } : {}) });
}
console.log(JSON.stringify([...routes.values()].sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method))));
