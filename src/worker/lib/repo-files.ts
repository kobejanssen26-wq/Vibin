/**
 * File Manager backend helpers.
 *
 * Cloudflare Workers have no filesystem, so the "project directory" the admin edits is the GitHub
 * repository (Contents API). This file holds (1) the pure path/safety rules that every request goes
 * through, and (2) a tiny GitHub client. The token is read from the Worker secret GITHUB_TOKEN and
 * is never returned to the browser or written to logs.
 *
 * Edits NEVER go to the live branch. They are committed to a separate review branch (default
 * `admin-edits`, created from the repository's default branch on the first save) and only reach the
 * live site after the owner merges that branch on GitHub and deploys. The File Manager refuses to run
 * against `main`/`master`/the default branch, because on this project a push to `main` is deployed.
 */
import type { Env } from "../env";
import { AppError } from "./errors";

/* ------------------------------ path rules ------------------------------ */

const MAX_PATH_LENGTH = 300;
const MAX_SEGMENTS = 25;

/**
 * Normalise a repository-relative path coming from the browser. Returns "" for the repository root
 * and null for anything that is not a plain, clean relative path: no `..`/`.` segments, no absolute
 * paths (a leading `/` is refused), no backslashes, percent-encoding tricks, control characters or shell/URL metacharacters.
 */
export function normalizeRepoPath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  if (input.length > MAX_PATH_LENGTH) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\%?#:*"<>|]/.test(input)) return null;
  if (/^\/*$/.test(input)) return ""; // "" and "/" are the repository root
  if (input.startsWith("/")) return null; // absolute paths are never valid, even though they would stay in the repo
  const trimmed = input.replace(/\/+$/, "");
  const segments = trimmed.split("/");
  if (segments.length > MAX_SEGMENTS) return null;
  for (const seg of segments) {
    if (seg === "" || /^\.+$/.test(seg)) return null; // empty, ".", "..", "..."
    if (seg !== seg.trim()) return null; // leading/trailing whitespace
  }
  return segments.join("/");
}

/** Per path segment (lower-cased). Anything matching is invisible and untouchable in the File Manager. */
const SENSITIVE_SEGMENT: readonly RegExp[] = [
  /^\.git$/,
  /^node_modules$/,
  /^\.wrangler$/,
  /^\.claude$/,
  /^\.env/, // .env, .env.local, .envrc, .env_local, .env.production …
  /\.env$/,
  /^\.dev\.vars/,
  /^\.(npmrc|yarnrc|netrc|pypirc|htpasswd|pgpass|git-credentials)/,
  /^\.(aws|ssh|gnupg|azure|kube|docker)$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/, // also id_rsa.bak, id_ed25519.old …
  /\.(pem|key|p8|p12|pfx|ppk|asc|gpg|jks|keystore|kdbx|tfstate|tfvars|sqlite3?|db)$/,
  /^(terraform\.tfvars|.*\.auto\.tfvars)/,
  /^secrets?(\..*)?$/,
  /^credentials?(\..*)?$/,
  /^(service-account|client_secret|serviceaccount|firebase-adminsdk).*\.json$/,
];

/** True when a file or folder with this path must never be listed, read or written. */
export function isSensitivePath(path: string): boolean {
  return path
    .toLowerCase()
    .split("/")
    .some((seg) => SENSITIVE_SEGMENT.some((re) => re.test(seg)));
}

/* ------------------------------ documents folder ------------------------------ */

/**
 * The folder with letters, contracts and policy texts. It is governed by its OWN permissions (documents.read /
 * documents.write), separate from the project files: someone may be given the documents without any access to the
 * source code, and a developer with file access does not automatically see the contracts.
 */
export const DOCUMENTS_ROOT = "documents";

/** True for the Documents folder itself and everything under it (matched case-insensitively). */
export function isDocumentPath(path: string): boolean {
  const p = path.toLowerCase();
  return p === DOCUMENTS_ROOT || p.startsWith(`${DOCUMENTS_ROOT}/`);
}

const NEW_DOC_SEGMENT = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const NEW_DOC_EXTENSION = /\.(md|txt|html?)$/i;

/**
 * A path a NEW document may be created at: exactly `documents/…` (lower-case folder name), at most three
 * levels deep, tidy segment names, and a text extension. Returns the clean path, or null.
 */
export function newDocumentPath(input: unknown): string | null {
  const p = normalizeRepoPath(input);
  if (p === null) return null;
  const segments = p.split("/");
  if (segments[0] !== DOCUMENTS_ROOT || segments.length < 2 || segments.length > 4) return null;
  if (!segments.every((s) => NEW_DOC_SEGMENT.test(s))) return null;
  if (!NEW_DOC_EXTENSION.test(segments[segments.length - 1]!)) return null;
  return isSensitivePath(p) ? null : p;
}

/** Extensions that are never shown as text (no download from GitHub either). */
const BINARY_EXT =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|woff2?|ttf|otf|eot|zip|gz|tgz|bz2|7z|rar|pdf|mp[34]|mov|webm|ogg|wav|wasm|bin|exe|dll|so|dylib|psd|ai|sketch)$/i;

export function looksBinaryByName(path: string): boolean {
  return BINARY_EXT.test(path);
}

/** Editing cap. Bigger files can be viewed on GitHub, not in the admin editor. */
export const MAX_EDIT_BYTES = 400_000;

/* --------------------------- base64 / utf-8 ------------------------------ */

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Strict UTF-8 decode; null when the bytes are not valid text (binary file). */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/* ------------------------------ GitHub client ---------------------------- */

export interface RepoConfig {
  token: string;
  repo: string; // "owner/name"
  branch: string; // the REVIEW branch edits are committed to — never the live branch
  base: string; // API origin
}

/** The branch edits go to unless GITHUB_BRANCH says otherwise. */
export const DEFAULT_EDIT_BRANCH = "admin-edits";

/** null = the File Manager is not configured yet (no token / repo). */
export function repoConfig(env: Env): RepoConfig | null {
  const token = env.GITHUB_TOKEN?.trim();
  const repo = env.GITHUB_REPO?.trim();
  if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;
  const branch = (env.GITHUB_BRANCH?.trim() || DEFAULT_EDIT_BRANCH).slice(0, 100);
  if (!/^[\w./-]+$/.test(branch) || branch.includes("..")) return null;
  const base = (env.GITHUB_API_BASE?.trim() || "https://api.github.com").replace(/\/+$/, "");
  return { token, repo, branch, base };
}

/**
 * Branch names that are (or look like) the ones this project deploys from. A commit there goes live on
 * the next deploy, so the File Manager refuses to run against them. (`ensureEditBranch` additionally
 * refuses the repository's real default branch, whatever it is called.)
 */
const LIVE_BRANCH = /^(main|master|trunk|production|prod|release|live|stable|deploy|v\d+(\.\d+)*|(release|hotfix)\/.*)$/i;

/** A human-readable reason the configured branch can't be used, or null when it is fine. */
export function branchProblem(cfg: Pick<RepoConfig, "branch">): string | null {
  if (LIVE_BRANCH.test(cfg.branch)) {
    return `The File Manager is set to write to "${cfg.branch}", which is the live branch: whatever lands there is deployed. Set GITHUB_BRANCH to a separate review branch such as "${DEFAULT_EDIT_BRANCH}" (it is created automatically on the first save).`;
  }
  return null;
}

const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

async function gh(cfg: RepoConfig, path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${cfg.base}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${cfg.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "vibin-admin-file-manager",
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
    });
  } catch {
    throw new AppError(502, "github_unreachable", "Could not reach GitHub. Try again in a moment.");
  }
  return res;
}

/** Translate a failed GitHub response into a safe, token-free error for the browser. */
async function failure(res: Response, what: string): Promise<AppError> {
  if (res.status === 404) return new AppError(404, "not_found", `${what} was not found in the repository.`);
  if (res.status === 409 || res.status === 422) {
    return new AppError(409, "conflict", `${what} changed on GitHub since you opened it. Reload it and re-apply your edit.`);
  }
  if (res.status === 401) {
    return new AppError(502, "github_auth", "GitHub rejected the access token (GITHUB_TOKEN). Check that it is valid.");
  }
  if (res.status === 403 || res.status === 429) {
    const limited = res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429;
    return limited
      ? new AppError(429, "github_rate_limited", "GitHub rate limit reached. Try again in a few minutes.")
      : new AppError(502, "github_forbidden", "GitHub refused the request. The token needs 'Contents: read and write' on this repository.");
  }
  return new AppError(502, "github_error", `GitHub returned an error (${res.status}).`);
}

/* ---- branches: edits live on a review branch, never on the live one ---- */

async function defaultBranchOf(cfg: RepoConfig): Promise<string> {
  const res = await gh(cfg, `/repos/${cfg.repo}`);
  if (!res.ok) throw await failure(res, "The repository");
  const j = (await res.json()) as { default_branch?: unknown };
  const name = typeof j.default_branch === "string" ? j.default_branch : "";
  if (!name) throw new AppError(502, "github_error", "GitHub did not say which branch is the default.");
  return name;
}

/** The commit sha a branch points at, or null when the branch does not exist. */
async function refSha(cfg: RepoConfig, branch: string): Promise<string | null> {
  const res = await gh(cfg, `/repos/${cfg.repo}/git/ref/heads/${encodePath(branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw await failure(res, "That branch");
  const j = (await res.json()) as { object?: { sha?: unknown } };
  return typeof j.object?.sha === "string" ? j.object.sha : null;
}

/**
 * Which branch to READ from: the review branch when it exists, else the repository's default branch
 * (a read-only view of what the review branch will be created from on the first save).
 */
export async function viewConfig(cfg: RepoConfig): Promise<{ cfg: RepoConfig; branchExists: boolean }> {
  if (await refSha(cfg, cfg.branch)) return { cfg, branchExists: true };
  return { cfg: { ...cfg, branch: await defaultBranchOf(cfg) }, branchExists: false };
}

/**
 * Make sure the review branch exists before a save, creating it from the default branch's head the
 * first time. Refuses to continue when the configured branch IS the repository's default branch.
 */
export async function ensureEditBranch(cfg: RepoConfig): Promise<{ created: boolean }> {
  const problem = branchProblem(cfg);
  if (problem) throw new AppError(409, "live_branch", problem);
  const def = await defaultBranchOf(cfg);
  if (def.toLowerCase() === cfg.branch.toLowerCase()) {
    throw new AppError(
      409,
      "live_branch",
      `"${cfg.branch}" is this repository's default (live) branch. Set GITHUB_BRANCH to a separate review branch such as "${DEFAULT_EDIT_BRANCH}".`,
    );
  }
  if (await refSha(cfg, cfg.branch)) return { created: false };
  const baseSha = await refSha(cfg, def);
  if (!baseSha) throw new AppError(502, "github_error", "Could not find the repository's default branch.");
  const res = await gh(cfg, `/repos/${cfg.repo}/git/refs`, {
    method: "POST",
    body: JSON.stringify({ ref: `refs/heads/${cfg.branch}`, sha: baseSha }),
  });
  // 422 = it already exists (someone else saved at the same moment): exactly what we wanted.
  if (!res.ok && res.status !== 422) throw await failure(res, "The review branch");
  return { created: res.ok };
}

/** Link where the owner reviews and merges the review branch (github.com only). */
export function reviewUrl(cfg: RepoConfig, defaultBranch: string): string | null {
  if (cfg.base !== "https://api.github.com") return null;
  return `https://github.com/${cfg.repo}/compare/${encodePath(defaultBranch)}...${encodePath(cfg.branch)}?expand=1`;
}

export interface RepoEntry {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
}

/** Every file of one branch in a single call (the Git Trees API), without the sensitive ones. */
export async function listTree(cfg: RepoConfig): Promise<{ files: { path: string; size: number }[]; truncated: boolean }> {
  const res = await gh(cfg, `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`);
  if (!res.ok) throw await failure(res, "The list of files");
  const j = (await res.json()) as { tree?: Array<Record<string, unknown>>; truncated?: boolean };
  const files: { path: string; size: number }[] = [];
  for (const raw of j.tree ?? []) {
    const path = typeof raw.path === "string" ? raw.path : "";
    if (raw.type !== "blob" || !path || isSensitivePath(path)) continue;
    files.push({ path, size: Number(raw.size ?? 0) });
  }
  return { files, truncated: j.truncated === true };
}

export async function listDir(cfg: RepoConfig, dir: string): Promise<RepoEntry[]> {
  const url = `/repos/${cfg.repo}/contents${dir ? `/${encodePath(dir)}` : ""}?ref=${encodeURIComponent(cfg.branch)}`;
  const res = await gh(cfg, url);
  if (!res.ok) throw await failure(res, "That folder");
  const json = (await res.json()) as unknown;
  if (!Array.isArray(json)) throw new AppError(400, "not_a_folder", "That path is not a folder.");
  const out: RepoEntry[] = [];
  for (const raw of json as Array<Record<string, unknown>>) {
    const type = raw.type === "dir" ? "dir" : raw.type === "file" ? "file" : null;
    const path = typeof raw.path === "string" ? raw.path : "";
    if (!type || !path || isSensitivePath(path)) continue; // symlinks / submodules / sensitive: not shown
    out.push({ name: String(raw.name ?? ""), path, type, size: Number(raw.size ?? 0) });
  }
  out.sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name, "en", { sensitivity: "base" }) : a.type === "dir" ? -1 : 1,
  );
  return out;
}

/* ------------------------------ history and roll-outs ------------------------------ */

export interface RepoCommit {
  sha: string;
  /** The first line of the message. */
  title: string;
  at: number;
}
interface RawCommit {
  sha?: unknown;
  commit?: { message?: unknown; committer?: { date?: unknown } | null };
}
const toCommit = (raw: RawCommit): RepoCommit[] => {
  if (typeof raw.sha !== "string") return [];
  const at = Date.parse(String(raw.commit?.committer?.date ?? ""));
  return [{ sha: raw.sha, title: String(raw.commit?.message ?? "").split("\n")[0]!.slice(0, 200), at: Number.isFinite(at) ? Math.floor(at / 1000) : 0 }];
};

/** The newest changes of a branch, newest first. */
export async function listCommits(cfg: RepoConfig, branch: string, count: number): Promise<RepoCommit[]> {
  const res = await gh(cfg, `/repos/${cfg.repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${count}`);
  if (!res.ok) throw await failure(res, "The list of changes");
  return ((await res.json()) as RawCommit[]).flatMap(toCommit);
}

/** The changes on `branch` that are not in the commit `base`, newest first. null when GitHub does not know that commit. */
export async function compareSince(cfg: RepoConfig, base: string, branch: string): Promise<RepoCommit[] | null> {
  if (!/^[0-9a-f]{7,40}$/i.test(base)) return null;
  const res = await gh(cfg, `/repos/${cfg.repo}/compare/${base}...${encodeURIComponent(branch)}`);
  if (!res.ok) return null;
  const j = (await res.json()) as { commits?: RawCommit[] };
  return (j.commits ?? []).flatMap(toCommit).reverse();
}

export interface RepoRun {
  sha: string;
  title: string;
  /** queued / in_progress / completed … */
  status: string;
  /** success / failure / cancelled …, only when completed. */
  conclusion: string | null;
  at: number | null;
  url: string | null;
}

/** The latest runs of the roll-out workflow on a branch. null when the key may not see them (the screen then just links to GitHub). */
export async function listRuns(cfg: RepoConfig, branch: string, count: number, workflow = "ci.yml"): Promise<RepoRun[] | null> {
  const res = await gh(cfg, `/repos/${cfg.repo}/actions/workflows/${workflow}/runs?branch=${encodeURIComponent(branch)}&event=push&per_page=${count}`);
  if (!res.ok) return null;
  const j = (await res.json()) as { workflow_runs?: Array<Record<string, unknown>> };
  return (j.workflow_runs ?? []).flatMap((r) => {
    if (typeof r.head_sha !== "string") return [];
    const at = Date.parse(String(r.run_started_at ?? r.created_at ?? ""));
    return [
      {
        sha: r.head_sha,
        title: String(r.display_title ?? "").slice(0, 200),
        status: String(r.status ?? ""),
        conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
        at: Number.isFinite(at) ? Math.floor(at / 1000) : null,
        url: typeof r.html_url === "string" && r.html_url.startsWith("https://github.com/") ? r.html_url : null,
      },
    ];
  });
}

/** Pictures up to this size are handed to the browser as a preview. */
export const MAX_PREVIEW_BYTES = 800_000;
const PICTURES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon" };

export type RepoFile =
  | { kind: "text"; sha: string; size: number; content: string }
  | { kind: "binary"; sha: string; size: number; image?: { mime: string; data: string } }
  | { kind: "too_large"; sha: string; size: number };

export async function readFile(cfg: RepoConfig, path: string): Promise<RepoFile> {
  const res = await gh(cfg, `/repos/${cfg.repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(cfg.branch)}`);
  if (!res.ok) throw await failure(res, "That file");
  const j = (await res.json()) as Record<string, unknown>;
  if (Array.isArray(j) || j.type !== "file") throw new AppError(400, "not_a_file", "That path is not a file.");
  const sha = String(j.sha ?? "");
  const size = Number(j.size ?? 0);
  if (looksBinaryByName(path)) {
    const mime = PICTURES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
    if (mime && size <= MAX_PREVIEW_BYTES && typeof j.content === "string" && j.content) return { kind: "binary", sha, size, image: { mime, data: j.content.replace(/\s+/g, "") } };
    return { kind: "binary", sha, size };
  }
  if (size > MAX_EDIT_BYTES || typeof j.content !== "string" || (j.content === "" && size > 0)) {
    return { kind: "too_large", sha, size };
  }
  const text = decodeText(base64ToBytes(j.content));
  return text === null ? { kind: "binary", sha, size } : { kind: "text", sha, size, content: text };
}

/** Commits are authored by this identity, not by the person who owns the access token. */
const COMMIT_IDENTITY = { name: "VIBIN File Manager", email: "noreply@vibin.be" };

export async function writeFile(
  cfg: RepoConfig,
  path: string,
  content: string,
  sha: string,
  message: string,
): Promise<{ sha: string; commitSha: string; commitUrl: string | null }> {
  const res = await gh(cfg, `/repos/${cfg.repo}/contents/${encodePath(path)}`, {
    method: "PUT",
    body: JSON.stringify({
      message,
      content: bytesToBase64(new TextEncoder().encode(content)),
      sha,
      branch: cfg.branch,
      committer: COMMIT_IDENTITY,
      author: COMMIT_IDENTITY,
    }),
  });
  if (!res.ok) throw await failure(res, "That file");
  const j = (await res.json()) as { content?: { sha?: string }; commit?: { sha?: string; html_url?: string } };
  return {
    sha: String(j.content?.sha ?? ""),
    commitSha: String(j.commit?.sha ?? ""),
    commitUrl: j.commit?.html_url ?? null,
  };
}

/**
 * Add a NEW file (a document) on the review branch. GitHub refuses a create for a path that already exists
 * (422 without a `sha`), which is turned into a clear "already exists" so nothing is ever overwritten.
 */
export async function createFile(
  cfg: RepoConfig,
  path: string,
  content: string,
  message: string,
): Promise<{ sha: string; commitSha: string; commitUrl: string | null }> {
  const res = await gh(cfg, `/repos/${cfg.repo}/contents/${encodePath(path)}`, {
    method: "PUT",
    body: JSON.stringify({
      message,
      content: bytesToBase64(new TextEncoder().encode(content)),
      branch: cfg.branch,
      committer: COMMIT_IDENTITY,
      author: COMMIT_IDENTITY,
    }),
  });
  if (res.status === 422 || res.status === 409) {
    throw new AppError(409, "exists", "A document with that name already exists. Choose another name.");
  }
  if (!res.ok) throw await failure(res, "That file");
  const j = (await res.json()) as { content?: { sha?: string }; commit?: { sha?: string; html_url?: string } };
  return {
    sha: String(j.content?.sha ?? ""),
    commitSha: String(j.commit?.sha ?? ""),
    commitUrl: j.commit?.html_url ?? null,
  };
}

/** Default branch name, for the "review changes" link. */
export { defaultBranchOf };
