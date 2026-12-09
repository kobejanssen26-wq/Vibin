/**
 * Admin File Manager API — mounted at /api/admin/cc/files behind withAdminSession + requireStaff() +
 * ccPermissionGate() (which admits `files.read` or `documents.read`). What a request may touch is decided HERE,
 * per path: the Documents folder (letters, contracts, policy texts) is governed by `documents.read/write`, every
 * other path by `files.read/write`. The two are independent — neither implies the other.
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
import {
  branchProblem,
  createFile,
  defaultBranchOf,
  DOCUMENTS_ROOT,
  ensureEditBranch,
  isDocumentPath,
  isOwnerOnlyWrite,
  isSensitivePath,
  listDir,
  MAX_EDIT_BYTES,
  newDocumentPath,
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

type Who = { get: <K extends keyof Vars>(k: K) => Vars[K] };
const isOwner = (c: Who) => c.get("adminRole") === "owner";
const holds = (c: Who, perm: string) => isOwner(c) || c.get("adminPerms").includes(perm as never);

/** May this person open `path`? The repository root is open to anyone with a files/documents permission (the
 *  listing is then filtered entry by entry); the Documents folder needs documents.read, anything else files.read. */
function canRead(c: Who, path: string): boolean {
  if (isOwner(c)) return true;
  if (path === "") return holds(c, "files.read") || holds(c, "documents.read");
  return isDocumentPath(path) ? holds(c, "documents.read") : holds(c, "files.read");
}

/** May this person change `path`? Documents: documents.write. Everything else: files.write, except the files
 *  that only the owner may change (server code, access control, build and deployment). */
function canWrite(c: Who, path: string): boolean {
  if (isOwner(c)) return true;
  if (isDocumentPath(path)) return holds(c, "documents.write");
  return holds(c, "files.write") && !isOwnerOnlyWrite(path);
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
    canWrite: holds(c, "files.write") || holds(c, "documents.write"),
    canReadFiles: holds(c, "files.read"),
    canReadDocuments: holds(c, "documents.read"),
    canCreateDocuments: holds(c, "documents.write"),
    documentsRoot: DOCUMENTS_ROOT,
    maxEditBytes: MAX_EDIT_BYTES,
  });
});

/* --------------------------------- list --------------------------------- */
app.get("/list", async (c) => {
  const cfg = configOr503(c.env);
  readBudget(c);
  const dir = vetPath(c.req.query("path") ?? "", true);
  if (!canRead(c, dir)) throw forbidden("You don't have access to that folder.");
  const view = await viewConfig(cfg); // the review branch, or the default branch until it exists
  const entries = await listDir(view.cfg, dir);
  return c.json({
    path: dir,
    branch: cfg.branch,
    branchExists: view.branchExists,
    viewing: view.cfg.branch,
    // Only what this person may open: the root of the repository shows the Documents folder to those who hold
    // documents.read, and hides it from those who only hold files.read (and the other way round).
    entries: entries
      .filter((e) => canRead(c, e.path))
      .map((e) => ({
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
  // Refused before GitHub is asked anything, so a forbidden path can't even be probed for existence.
  if (!canRead(c, path)) throw forbidden("You don't have access to that file.");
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
app.put("/write", async (c) => {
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
    const reason = isDocumentPath(path) ? "no_documents_write" : isOwnerOnlyWrite(path) ? "owner_only_file" : "no_files_write";
    await audit(c, { action: "files.write_denied", targetType: "file", targetId: path, meta: { reason } });
    throw forbidden(
      isDocumentPath(path)
        ? "You may view the documents but not change them."
        : isOwnerOnlyWrite(path)
          ? "Only the owner can change this file (server code, access control, build and deployment)."
          : "You don't have permission to change project files.",
    );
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

/* -------------------------------- create -------------------------------- */
/** Add a NEW document. Only inside the Documents folder, only text (.md / .txt / .html), never over an existing file. */
app.post("/create", async (c) => {
  const cfg = configOr503(c.env);
  const adminId = c.get("adminUserId")!;
  const body = await parseBody(
    c,
    z.object({
      path: z.string().min(1).max(300),
      content: z.string().max(MAX_EDIT_BYTES * 2),
      message: z.string().max(200).optional(),
    }),
  );
  const path = newDocumentPath(body.path);
  if (!path) {
    throw badRequest(
      "A new document goes in the Documents folder (documents/…), at most three levels deep, with a simple name that ends in .md, .txt or .html.",
    );
  }
  await rateLimit(c.env, "files-write", adminId, 60, 10 * 60); // shared with saving
  if (!canWrite(c, path)) {
    await audit(c, { action: "files.write_denied", targetType: "file", targetId: path, meta: { reason: "no_documents_write", op: "create" } });
    throw forbidden("You don't have permission to add documents.");
  }
  if (new TextEncoder().encode(body.content).length > MAX_EDIT_BYTES) {
    throw badRequest("That document is too large to create from the admin editor.");
  }
  await ensureEditBranch(cfg);
  const role = c.get("adminRole") ?? "developer";
  const firstLine = (body.message ?? "").split("\n")[0]!.replace(/[^\P{C}\t]/gu, "").trim().slice(0, 100);
  const message = `${firstLine || `Add ${path}`}\n\nAdded via the VIBIN admin File Manager (${role}, account ${adminId.slice(0, 8)}).`;
  const saved = await createFile(cfg, path, body.content, message);
  await audit(c, {
    action: "files.create",
    targetType: "file",
    targetId: path,
    meta: { branch: cfg.branch, bytes: body.content.length, commit: saved.commitSha },
  });
  return c.json({ ok: true, path, sha: saved.sha, branch: cfg.branch, commit: { sha: saved.commitSha, url: saved.commitUrl } }, 201);
});

export default app;
