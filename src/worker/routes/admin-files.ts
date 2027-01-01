/**
 * Admin File Manager API — mounted at /api/admin/cc/files behind withAdminSession + requireStaff() +
 * ccPermissionGate() (which admits `files.read` or `documents.read`). What a request may touch is decided HERE,
 * per path, and a request must clear TWO gates:
 *   1. the person's permission for the area — the Documents folder is governed by `documents.read/write`, every other
 *      path by `files.read/write` (the two are independent), and
 *   2. the file's access LEVEL for their role (lib/file-access.ts): level 1 = only the owner (login, rights, database,
 *      deployment, the admin panel), level 2 = + beheerders, level 3 = + developers. The owner adjusts the levels on the
 *      "File access" page (`/access`, owner only); a few areas are locked at level 1 and can never be loosened.
 *
 * The "project directory" is the GitHub repository (Workers have no filesystem). Every path is
 * validated on the server: clean relative paths only (no `..`, no absolute paths, no encoded tricks),
 * and sensitive files (.env, .dev.vars, keys, credentials, .git, node_modules …) are invisible and
 * can be neither read nor written — by anybody, the owner included. Saving only updates an EXISTING, small TEXT
 * file (checked here, not just in the UI), needs the file's current sha (so a stale editor can't overwrite newer
 * work), and becomes a commit on the REVIEW branch (default `admin-edits`) — never on the live branch, because a
 * push to the live branch is deployed. The owner reviews and merges that branch on GitHub.
 * The GitHub token stays on the server. Responses are never cached.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { FILE_LEVELS, type FileLevel } from "@shared/constants";
import type { Env, Vars } from "../env";
import { parseBody } from "../lib/validate";
import { badRequest, conflict, forbidden, AppError } from "../lib/errors";
import { rateLimit, rateLimitLocal } from "../lib/ratelimit";
import { audit } from "../lib/audit";
import { getSetting, setSetting, SETTINGS } from "../lib/system-settings";
import {
  canChange as levelAllowsChange,
  canOpen as levelAllowsOpen,
  canSeeFolder as levelAllowsFolder,
  describeRules,
  explainPath,
  MAX_CUSTOM_RULES,
  parseStoredRules,
  resolveFileLevels,
  serializeRules,
  validateCustomRules,
  type CustomRule,
} from "../lib/file-access";
import {
  branchProblem,
  createFile,
  defaultBranchOf,
  DOCUMENTS_ROOT,
  ensureEditBranch,
  isDocumentPath,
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

/* ------------------------------ who may do what ------------------------------ */

/** The owner's own file-access rules (one small read per request, never cached: a tightened rule applies at once). */
async function loadRules(env: Env): Promise<CustomRule[]> {
  return parseStoredRules(await getSetting(env, SETTINGS.fileAccessRules));
}

/** Everything a request needs to decide: who is asking and which adjustments the owner made. */
interface Access {
  c: Who;
  role: string;
  rules: CustomRule[];
}
async function accessFor(c: Context<Ctx>): Promise<Access> {
  return { c, role: c.get("adminRole") ?? "", rules: await loadRules(c.env) };
}

/** The permission that covers a path: the Documents folder has its own, everything else is a project file. */
const permFor = (path: string, kind: "read" | "write") => `${isDocumentPath(path) ? "documents" : "files"}.${kind}`;

/** May this person open FILE `path`? Their permission for the area AND the file's level for their role must agree. */
function canOpenFile(a: Access, path: string): boolean {
  return holds(a.c, permFor(path, "read")) && levelAllowsOpen(a.role, path, a.rules);
}

/**
 * May this person LOOK INTO folder `dir`? The repository root is open to anyone holding a files/documents
 * permission (the listing is then filtered entry by entry). Any other folder needs the area's permission and must
 * either be open to their role itself or contain something that is (so a developer sees src → client → pages, but
 * never src/worker).
 */
function canListFolder(a: Access, dir: string): boolean {
  if (dir === "") return holds(a.c, "files.read") || holds(a.c, "documents.read");
  return holds(a.c, permFor(dir, "read")) && levelAllowsFolder(a.role, dir, a.rules);
}

/** May this person change `path`? Their write permission for the area AND the level for changing it. */
function canChangeFile(a: Access, path: string): boolean {
  return holds(a.c, permFor(path, "write")) && levelAllowsChange(a.role, path, a.rules);
}

const CHANGE_MESSAGE: Record<FileLevel, string> = {
  1: "Only the owner can change this file.",
  2: "Only the owner and administrators (beheerders) can change this file.",
  3: "Only the owner, administrators and developers can change this file.",
};

/** Why `path` can't be changed by this person, as a machine reason (audit log) and a human sentence (the response). */
function whyNotChange(a: Access, path: string): { reason: string; need: FileLevel; message: string } {
  const need = resolveFileLevels(path, a.rules).write;
  if (!levelAllowsChange(a.role, path, a.rules)) return { reason: "file_level", need, message: CHANGE_MESSAGE[need] };
  const docs = isDocumentPath(path);
  return {
    reason: docs ? "no_documents_write" : "no_files_write",
    need,
    message: docs ? "You may view the documents but not change them." : "You don't have permission to change project files.",
  };
}

/** The levels of a FILE as the browser needs them for its badges. */
function levelInfo(a: Access, path: string) {
  const lv = resolveFileLevels(path, a.rules);
  return { readLevel: lv.read, writeLevel: lv.write, canChange: canChangeFile(a, path) };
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
    role: c.get("adminRole") ?? null,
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
  const a = await accessFor(c);
  if (!canListFolder(a, dir)) throw forbidden("You don't have access to that folder.");
  const view = await viewConfig(cfg); // the review branch, or the default branch until it exists
  const entries = await listDir(view.cfg, dir);
  return c.json({
    path: dir,
    branch: cfg.branch,
    branchExists: view.branchExists,
    viewing: view.cfg.branch,
    // Only what this person may open. A folder is shown when it (or something in it) is theirs; a file when they may
    // open it. The root hides the Documents folder from those without documents.read, and the project files from
    // those without files.read.
    entries: entries
      .filter((e) => (e.type === "dir" ? canListFolder(a, e.path) : canOpenFile(a, e.path)))
      .map((e) => (e.type === "file" ? { ...e, ...levelInfo(a, e.path) } : e)),
  });
});

/* --------------------------------- read --------------------------------- */
app.get("/read", async (c) => {
  const cfg = configOr503(c.env);
  readBudget(c);
  const path = vetPath(c.req.query("path"), false);
  const a = await accessFor(c);
  // Refused before GitHub is asked anything, so a forbidden path can't even be probed for existence.
  if (!canOpenFile(a, path)) {
    await audit(c, {
      action: "files.read_denied",
      targetType: "file",
      targetId: path,
      meta: { reason: holds(c, permFor(path, "read")) ? "file_level" : "no_permission", need: resolveFileLevels(path, a.rules).read },
    });
    throw forbidden("You don't have access to that file.");
  }
  const view = await viewConfig(cfg);
  const file = await readFile(view.cfg, path);
  const name = path.split("/").pop() ?? path;
  const info = levelInfo(a, path);
  return c.json({
    path,
    name,
    kind: file.kind,
    sha: file.sha,
    size: file.size,
    content: file.kind === "text" ? file.content : null,
    image: file.kind === "binary" ? (file.image ?? null) : null,
    readLevel: info.readLevel,
    writeLevel: info.writeLevel,
    canEdit: file.kind === "text" && info.canChange,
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
  const a = await accessFor(c);
  // Changing needs opening too: a path you can't see can't be changed, whatever the write level says.
  if (!canOpenFile(a, path) || !canChangeFile(a, path)) {
    const why = whyNotChange(a, path);
    await audit(c, { action: "files.write_denied", targetType: "file", targetId: path, meta: { reason: why.reason, need: why.need } });
    throw forbidden(why.message);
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
  const a = await accessFor(c);
  // The new file gets the level of the folder it lands in (a developer may add letters, not contracts).
  if (!canChangeFile(a, path)) {
    const why = whyNotChange(a, path);
    await audit(c, { action: "files.write_denied", targetType: "file", targetId: path, meta: { reason: why.reason, need: why.need, op: "create" } });
    throw forbidden(why.reason === "file_level" ? "You may not add documents to that folder." : "You don't have permission to add documents.");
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

/* ------------------------------ file access ------------------------------ */
/**
 * WHO may open and change WHICH file: the overview and the owner's own adjustments. Owner only — the permission gate
 * already says so for `/files/access*` (lib/admin-rbac.ts), and each handler checks again, because a rule that fences
 * in everybody else must never depend on a single check.
 */
function requireOwner(c: Who) {
  if (!isOwner(c)) throw forbidden("Only the owner can change who may access which files.");
}

const accessView = (custom: CustomRule[]) => ({
  levels: FILE_LEVELS,
  rules: describeRules(custom),
  custom,
  maxCustomRules: MAX_CUSTOM_RULES,
});

app.get("/access", async (c) => {
  requireOwner(c);
  return c.json(accessView(await loadRules(c.env)));
});

app.put("/access", async (c) => {
  requireOwner(c);
  const adminId = c.get("adminUserId")!;
  const body = await parseBody(
    c,
    z.object({
      rules: z
        .array(z.object({ pattern: z.string().max(300), read: z.number(), write: z.number() }))
        .max(MAX_CUSTOM_RULES, `Maximaal ${MAX_CUSTOM_RULES} eigen regels.`),
    }),
  );
  await rateLimit(c.env, "files-access", adminId, 30, 10 * 60);
  const checked = validateCustomRules(body.rules);
  if (!checked.ok) throw badRequest(checked.error);
  const before = await loadRules(c.env);
  await setSetting(c.env, SETTINGS.fileAccessRules, serializeRules(checked.rules), adminId);
  // Say in the audit log exactly what changed, not just that something did.
  const key = (r: CustomRule) => `${r.pattern} ${r.read}/${r.write}`;
  const was = new Set(before.map(key));
  const now = new Set(checked.rules.map(key));
  await audit(c, {
    action: "files.access_changed",
    targetType: "setting",
    targetId: SETTINGS.fileAccessRules,
    meta: {
      before: before.length,
      after: checked.rules.length,
      added: checked.rules.map(key).filter((k) => !was.has(k)).slice(0, 30),
      removed: before.map(key).filter((k) => !now.has(k)).slice(0, 30),
    },
  });
  return c.json({ ok: true, ...accessView(checked.rules) });
});

/** "What may each role do with this path?" — for the test box on the File access page. */
app.post("/access/check", async (c) => {
  requireOwner(c);
  const body = await parseBody(c, z.object({ path: z.string().max(300) }));
  const raw = body.path.trim();
  const clean = normalizeRepoPath(raw);
  if (clean === null || clean === "") throw badRequest("Dat is geen geldig pad (zo: map/bestand.txt).");
  if (isSensitivePath(clean)) {
    return c.json({ path: clean, secret: true, message: "Dit is een geheim bestand (wachtwoorden, sleutels): het blijft voor iedereen verborgen, ook voor jou." });
  }
  return c.json(explainPath(clean, await loadRules(c.env)));
});

export default app;
