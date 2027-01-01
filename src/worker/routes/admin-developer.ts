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
import { countFiltered, countRows, exportRows, GROUP_ORDER, readRows, readStructure } from "../lib/db-explore";
import { csvRow, excelValue, exportValue } from "../lib/db-export";
import { buildXlsx } from "../lib/xlsx";
import { CSV_BOM } from "../lib/csv";
import { audit } from "../lib/audit";
import { liveState } from "../lib/live-state";
import { listRoutes } from "../lib/route-map";
import { parsePages, type PageEntry } from "../lib/page-map";
import { compareSince, defaultBranchOf, listCommits, listRuns, listTree, readFile, repoConfig, type RepoCommit, type RepoRun } from "../lib/repo-files";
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

/** The table named in the address; only names the database itself knows. */
async function tableOf(c: Context<Ctx>) {
  const name = c.req.param("table") ?? "";
  const table = /^[A-Za-z0-9_]+$/.test(name) ? (await readStructure(c.env, name))[0] : undefined;
  if (!table) throw notFound("Die tabel bestaat niet.");
  return table;
}

app.get("/database/:table", async (c) => {
  budget(c);
  const table = await tableOf(c);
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

/* ------------------------------ download ------------------------------ */

/** Excel is built in memory: larger tables are for CSV, which is sent in portions. */
const EXCEL_MAX_ROWS = 20_000;

app.get("/database/:table/export", async (c) => {
  rateLimitLocal("developer-export", c.get("adminUserId") ?? "anon", 30, 5 * 60, c.env);
  const table = await tableOf(c);
  const format = c.req.query("format") === "xlsx" ? "xlsx" : "csv";
  const query = { q: c.req.query("q"), column: c.req.query("column"), value: c.req.query("value") };
  let total: number;
  try {
    total = await countFiltered(c.env, table, query);
  } catch (e) {
    if (e instanceof RangeError) throw badRequest("Op die kolom kun je niet filteren.");
    throw e;
  }
  if (format === "xlsx" && total > EXCEL_MAX_ROWS) throw badRequest("Deze tabel is te groot voor Excel. Kies CSV.");
  await audit(c, { action: "developer.export", targetType: "table", targetId: table.name, meta: { format, rows: total, filtered: !!(query.q || query.column) } });

  const names = table.columns.map((x) => x.name);
  const headers = {
    "Content-Disposition": `attachment; filename="vibin-${table.name}-${new Date().toISOString().slice(0, 10)}.${format}"`,
    "Cache-Control": "no-store",
  };

  if (format === "xlsx") {
    const rows: (string | number | null)[][] = [];
    for await (const batch of exportRows(c.env, table, query)) {
      for (const row of batch) rows.push(row.map((cell, i) => excelValue(exportValue(names[i]!, cell))));
    }
    const file = buildXlsx({ data: { name: table.name, columns: names.map((header) => ({ header, width: 20 })), rows } });
    return new Response(file, { headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
  }

  const encoder = new TextEncoder();
  const source = exportRows(c.env, table, query);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`${CSV_BOM}${csvRow(names)}\r\n`));
    },
    async pull(controller) {
      const next = await source.next();
      if (next.done) return controller.close();
      controller.enqueue(encoder.encode(next.value.map((row) => `${csvRow(row.map((cell, i) => exportValue(names[i]!, cell)))}\r\n`).join("")));
    },
  });
  return new Response(body, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
});

/* ------------------------------ what is live ------------------------------ */

app.get("/live", async (c) => {
  budget(c);
  const deployed = c.env.CF_VERSION_METADATA?.timestamp ? Date.parse(c.env.CF_VERSION_METADATA.timestamp) : NaN;
  const live = { sha: c.env.DEPLOY_SHA?.trim() || null, since: Number.isFinite(deployed) ? Math.floor(deployed / 1000) : null };
  const cfg = repoConfig(c.env);
  const empty = { live, configured: false, problem: null as string | null, repoUrl: null as string | null, state: "unknown", head: null as RepoCommit | null, current: null as RepoCommit | null, waiting: null as RepoCommit[] | null, runs: null as RepoRun[] | null, recent: [] as RepoCommit[] };
  if (!cfg) return c.json(empty);
  try {
    const branch = await defaultBranchOf(cfg);
    const [recent, runs] = await Promise.all([listCommits(cfg, branch, 25), listRuns(cfg, branch, 8)]);
    const head = recent[0] ?? null;
    const waiting = live.sha && head && live.sha !== head.sha ? await compareSince(cfg, live.sha, branch) : live.sha && head ? [] : null;
    return c.json({
      ...empty,
      configured: true,
      repoUrl: cfg.base === "https://api.github.com" ? `https://github.com/${cfg.repo}` : null,
      head,
      current: live.sha ? (recent.find((x) => x.sha === live.sha) ?? null) : null,
      waiting,
      runs,
      recent: recent.slice(0, 10),
      state: liveState({ liveSha: live.sha, head, runs, now: Math.floor(Date.now() / 1000) }),
    });
  } catch (e) {
    // GitHub trouble: what is live is still worth showing
    if (e instanceof AppError) return c.json({ ...empty, configured: true, problem: e.message });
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
