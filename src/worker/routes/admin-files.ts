/**
 * Admin File Manager API — mounted at /api/admin/cc/files behind withAdminSession + requireStaff() +
 * ccPermissionGate() (`files.read` for everything here, `files.write` for saving).
 *
 * The "project directory" is the GitHub repository (Workers have no filesystem). Every path is
 * validated on the server: clean relative paths only (no `..`, no absolute paths, no encoded tricks),
 * and sensitive files (.env, .dev.vars, keys, credentials, .git, node_modules …) are invisible and
 * can be neither read nor written. Saving only updates an EXISTING, small TEXT file (checked here, not
 * just in the UI), needs the file's current sha (so a stale editor can't overwrite newer work), and
 * becomes a commit on the REVIEW branch (default `admin-edits`) — never on the live branch, because a
 * push to the live branch is deployed. The owner reviews and merges that branch on GitHub.
 * The GitHub token stays on the server. Responses are never cached.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, forbidden, AppError } from "../lib/errors";
import { rateLimit, rateLimitLocal } from "../lib/ratelimit";
import { audit } from "../lib/audit";
import { requirePermission } from "../middleware/admin";
import {
  branchProblem,
  defaultBranchOf,
  ensureEditBranch,
  isOwnerOnlyWrite,
  isSensitivePath,
  listDir,
  MAX_EDIT_BYTES,
  normalizeRepoPath,
  readFile,
  repoConfig,
  reviewUrl,
  viewConfig,
  writeFile,
  type RepoConfig,
} from "../lib/repo-files";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

function configOr503(env: Env): RepoConfig {
  const cfg = repoConfig(env);
  if (!cfg) {
    throw new AppError(
      503,
      "not_configured",
      "The File Manager is not connected to the repository yet. Set the GITHUB_TOKEN secret and the GITHUB_REPO variable (see docs/developer-access.md).",
    );
  }
  const problem = branchProblem(cfg);
  if (problem) throw new AppError(503, "live_branch", problem);
  return cfg;
}

/** Listing/reading each cost GitHub API calls on a shared token: keep one account from hammering them. */
function readBudget(c: Context<Ctx>) {
  if (c.env.APP_ENV === "development") return; // local tests browse a lot, quickly
  rateLimitLocal("files-read", c.get("adminUserId") ?? "anon", 120, 10 * 60);
}

/** Clean + vet a path from the browser. `allowRoot` lets "" (the repository root) through. */
function vetPath(raw: unknown, allowRoot: boolean): string {
  const p = normalizeRepoPath(raw);
  if (p === null) throw badRequest("That path is not valid.");
  if (p === "" && !allowRoot) throw badRequest("A file path is required.");
  if (p !== "" && isSensitivePath(p)) throw forbidden("That file is protected and cannot be accessed.");
  return p;
}

function canWrite(c: { get: <K extends keyof Vars>(k: K) => Vars[K] }, path: string): boolean {
  if (c.get("adminRole") === "owner") return true;
  return c.get("adminPerms").includes("files.write") && !isOwnerOnlyWrite(path);
}

/* -------------------------------- config -------------------------------- */
app.get("/config", async (c) => {
  const cfg = repoConfig(c.env);
  const problem = cfg ? branchProblem(cfg) : null;
  const ok = !!cfg && !problem;
  // The "review your edits" link is only useful to the owner, who is the one who merges.
  let review: string | null = null;
  if (ok && c.get("adminRole") === "owner") {
    try {
      review = reviewUrl(cfg, await defaultBranchOf(cfg));
    } catch {
      review = null;
    }
  }
  return c.json({
    configured: ok,
    problem,
    repo: cfg?.repo ?? null,
    branch: cfg?.branch ?? null,
    reviewUrl: review,
    canWrite: c.get("adminRole") === "owner" || c.get("adminPerms").includes("files.write"),
    maxEditBytes: MAX_EDIT_BYTES,
  });
});

/* --------------------------------- list --------------------------------- */
app.get("/list", async (c) => {
  const cfg = configOr503(c.env);
  readBudget(c);
  const dir = vetPath(c.req.query("path") ?? "", true);
  const view = await viewConfig(cfg); // the review branch, or the default branch until it exists
  const entries = await listDir(view.cfg, dir);
  return c.json({
    path: dir,
    branch: cfg.branch,
    branchExists: view.branchExists,
    viewing: view.cfg.branch,
    entries: entries.map((e) => ({
      ...e,
      ownerOnly: e.type === "file" && isOwnerOnlyWrite(e.path),
    })),
  });
});

/* --------------------------------- read --------------------------------- */
app.get("/read", async (c) => {
  const cfg = configOr503(c.env);
  readBudget(c);
  const path = vetPath(c.req.query("path"), false);
  const view = await viewConfig(cfg);
  const file = await readFile(view.cfg, path);
  const name = path.split("/").pop() ?? path;
  const ownerOnly = isOwnerOnlyWrite(path);
  return c.json({
    path,
    name,
    kind: file.kind,
    sha: file.sha,
    size: file.size,
    content: file.kind === "text" ? file.content : null,
    ownerOnly,
    canEdit: file.kind === "text" && canWrite(c, path),
    branch: cfg.branch,
    branchExists: view.branchExists,
    viewing: view.cfg.branch,
  });
});

/* --------------------------------- write -------------------------------- */
app.put("/write", requirePermission("files.write"), async (c) => {
  const cfg = configOr503(c.env);
  const adminId = c.get("adminUserId")!;
  const body = await parseBody(
    c,
    z.object({
      path: z.string().min(1).max(300),
      content: z.string().max(MAX_EDIT_BYTES * 2),
      sha: z.string().regex(/^[0-9a-f]{40}$/i, "Missing or invalid file version."),
      message: z.string().max(200).optional(),
    }),
  );
  const path = vetPath(body.path, false);
  // Rate limit first, so denied attempts can't be used to flood the audit log either.
  await rateLimit(c.env, "files-write", adminId, 60, 10 * 60);
  if (!canWrite(c, path)) {
    await audit(c, { action: "files.write_denied", targetType: "file", targetId: path, meta: { reason: "owner_only_file" } });
    throw forbidden("Only the owner can change this file (server code, access control, build and deployment).");
  }
  if (new TextEncoder().encode(body.content).length > MAX_EDIT_BYTES) {
    throw badRequest("That file is too large to save from the admin editor.");
  }

  // Everything below is enforced HERE, not just in the editor: the file must exist, be a small text file
  // and still be at the version the editor opened. The first save creates the review branch.
  await ensureEditBranch(cfg);
  const current = await readFile(cfg, path); // 404 when it doesn't exist: this can't create files
  if (current.kind !== "text") {
    throw badRequest("Only text files up to 400 KB can be edited here (not binary or very large files).");
  }
  if (current.sha.toLowerCase() !== body.sha.toLowerCase()) {
    throw conflict("That file changed since you opened it. Reload it and re-apply your edit.");
  }

  const role = c.get("adminRole") ?? "developer";
  const firstLine = (body.message ?? "").split("\n")[0]!.replace(/[^\P{C}\t]/gu, "").trim().slice(0, 100);
  // No e-mail address in git history: the audit log maps this account id to the person.
  const message = `${firstLine || `Update ${path}`}\n\nEdited via the VIBIN admin File Manager (${role}, account ${adminId.slice(0, 8)}).`;
  const saved = await writeFile(cfg, path, body.content, current.sha, message);

  await audit(c, {
    action: "files.write",
    targetType: "file",
    targetId: path,
    meta: { branch: cfg.branch, bytes: body.content.length, commit: saved.commitSha },
  });
  return c.json({ ok: true, sha: saved.sha, branch: cfg.branch, commit: { sha: saved.commitSha, url: saved.commitUrl } });
});

export default app;
