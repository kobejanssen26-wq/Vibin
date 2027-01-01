/**
 * Which file serves which API route, so the developer overview can say "this happens in that file" with a link to the code.
 * index.ts calls registerRoutes() once everything is mounted; the list of routes itself is Hono's own, so it is always complete.
 * A module that is not listed there still shows up, just without a file.
 */
import { requiredFor, type Need } from "./admin-rbac";

export type Access = "public" | "signed-in" | "admin";

interface Route {
  method: string;
  path: string;
  handler: unknown;
}
export interface Routed {
  routes: Route[];
}
export interface ModuleRoutes {
  /** Repository path of the module, e.g. "src/worker/routes/groups.ts". */
  file: string;
  app: Routed;
  access: Access;
}
export interface ApiRoute {
  method: string;
  path: string;
  file: string | null;
  access: Access | null;
  /** Admin routes only: who may use it ("owner", "staff" or permission names). */
  need?: Need;
}

let root: Routed | null = null;
const owners = new Map<unknown, { file: string; access: Access }>();
/** Paths written straight into index.ts (no module). */
const inIndex = new Set<string>();

/** Hono wraps a handler when a mounted app has its own error handler, and keeps the original on the wrapper. */
const unwrap = (h: unknown): unknown => {
  let x = h as { __COMPOSED_HANDLER?: unknown } | null | undefined;
  while (x && x.__COMPOSED_HANDLER) x = x.__COMPOSED_HANDLER as typeof x;
  return x;
};

export function registerRoutes(app: Routed, modules: ModuleRoutes[], indexPaths: string[] = []): void {
  root = app;
  owners.clear();
  inIndex.clear();
  for (const m of modules) for (const r of m.app.routes) owners.set(unwrap(r.handler), { file: m.file, access: m.access });
  for (const p of indexPaths) inIndex.add(p);
}

export function listRoutes(): ApiRoute[] {
  const seen = new Map<string, ApiRoute>();
  for (const r of root?.routes ?? []) {
    if (r.method === "ALL" && (r.path.endsWith("*") || r.path === "/")) continue; // middleware, not an endpoint
    const owner = owners.get(unwrap(r.handler));
    const admin = r.path.startsWith("/api/admin/cc");
    const route: ApiRoute = {
      method: r.method,
      path: r.path,
      file: owner?.file ?? (inIndex.has(r.path) ? "src/worker/index.ts" : null),
      access: owner?.access ?? (admin ? "admin" : inIndex.has(r.path) ? "public" : null),
    };
    if (admin) route.need = requiredFor(r.path.slice("/api/admin/cc".length) || "/");
    seen.set(`${r.method} ${r.path}`, route); // a route with its own middleware is registered twice: the handler (last) wins
  }
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
