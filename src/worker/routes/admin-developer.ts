/**
 * Admin → Developer: how VIBIN is put together. The whole database (structure, relations and a read-only look at the rows, with
 * secrets never shown — see lib/db-explore.ts) and the website's and server's files and routes.
 *
 * Mounted at /api/admin/cc/developer. These paths are not in the permission table (lib/admin-rbac.ts) on purpose: anything not
 * listed there is the OWNER's alone. Everything here only reads.
 */
import { Hono, type Context } from "hono";
import type { Env, Vars } from "../env";
import { AppError, badRequest, notFound } from "../lib/errors";
import { countRows, GROUP_ORDER, readRows, readStructure } from "../lib/db-explore";
import { listRoutes } from "../lib/route-map";
import { parsePages, type PageEntry } from "../lib/page-map";
import { defaultBranchOf, listTree, readFile, repoConfig } from "../lib/repo-files";
import { rateLimitLocal } from "../lib/ratelimit";
import { offsetParam } from "../lib/query";
import { TABLE_NOTES } from "./admin-sysinfo";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const budget = (c: Context<Ctx>) => rateLimitLocal("developer", c.get("adminUserId") ?? "anon", 300, 5 * 60, c.env);

/* ------------------------------- the database ------------------------------ */

app.get("/database", async (c) => {
  budget(c);
  const tables = await readStructure(c.env);
  const counts = await countRows(c.env, tables.map((t) => t.name));
  const probe = await c.env.DB.prepare("SELECT 1").run();
  let migrations = 0;
  try {
    migrations = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM d1_migrations").first<{ n: number }>())?.n ?? 0;
  } catch {
    /* the bookkeeping table is named differently on some Wrangler versions */
  }
  return c.json({
    sizeBytes: typeof probe.meta?.size_after === "number" ? probe.meta.size_after : null,
    migrations,
    groups: GROUP_ORDER,
    tables: tables.map((t) => ({ ...t, rows: counts.get(t.name) ?? 0, note: TABLE_NOTES[t.name] ?? null })),
  });
});

app.get("/database/:table", async (c) => {
  budget(c);
  const name = c.req.param("table");
  const table = /^[A-Za-z0-9_]+$/.test(name) ? (await readStructure(c.env, name))[0] : undefined;
  if (!table) throw notFound("Die tabel bestaat niet.");
  const limit = Number(c.req.query("limit") ?? 25);
  try {
    const result = await readRows(c.env, table, {
      offset: offsetParam(c.req.query("offset")),
      limit: Number.isFinite(limit) ? limit : 25,
      q: c.req.query("q"),
      column: c.req.query("column"),
      value: c.req.query("value"),
    });
    return c.json({ table: table.name, ...result });
  } catch (e) {
    if (e instanceof RangeError) throw badRequest("Op die kolom kun je niet filteren.");
    throw e;
  }
});

/* ------------------------------ the code ------------------------------ */

const ROUTER_FILES = { site: "src/client/App.tsx", admin: "src/client/admin/AdminApp.tsx" } as const;

app.get("/code", async (c) => {
  budget(c);
  const routes = listRoutes();
  const cfg = repoConfig(c.env);
  const empty = { configured: false, problem: null as string | null, branch: null, repoUrl: null, files: [], truncated: false, sitePages: [] as PageEntry[], adminPages: [] as PageEntry[], routes };
  if (!cfg) return c.json(empty);
  try {
    // the live branch: this is what is on vibin.be (the File Manager may show the review branch instead)
    const branch = await defaultBranchOf(cfg);
    const live = { ...cfg, branch };
    const { files, truncated } = await listTree(live);
    const known = new Set(files.map((f) => f.path));
    const read = async (path: string) => {
      if (!known.has(path)) return null;
      const f = await readFile(live, path);
      return f.kind === "text" ? f.content : null;
    };
    const [site, admin] = await Promise.all([read(ROUTER_FILES.site), read(ROUTER_FILES.admin)]);
    return c.json({
      configured: true,
      problem: null,
      branch,
      repoUrl: cfg.base === "https://api.github.com" ? `https://github.com/${cfg.repo}` : null,
      files,
      truncated,
      sitePages: site ? parsePages(site, ROUTER_FILES.site, known) : [],
      adminPages: admin ? parsePages(admin, ROUTER_FILES.admin, known, "/admin") : [],
      routes,
    });
  } catch (e) {
    // GitHub trouble: the server routes are still worth showing
    if (e instanceof AppError) return c.json({ ...empty, problem: e.message });
    throw e;
  }
});

export default app;
