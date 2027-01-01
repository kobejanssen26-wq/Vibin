/**
 * A tiny in-memory stand-in for the parts of the GitHub API the admin File Manager uses:
 * repository info (default branch), branch refs (read + create), and the Contents API
 * (list directory / read file / update file) — all per branch, like the real thing.
 * Token: "Bearer test-token", repository: acme/vibin.
 *
 *   branches   Map<branchName, Map<path, {content, sha}>>   ("main" is seeded; others are created via the API)
 *   repo       the "main" file map (kept as the familiar name — tests assert it never changes)
 *   commits    every file update, with the branch it landed on and who it was authored by
 *   calls      "METHOD /path" of every request, to prove forbidden paths were never asked for
 *   setDefaultBranch(name)  pretend the repository's default branch is something else
 */
import { createHash } from "node:crypto";
import http from "node:http";

export const sha1 = (b) => createHash("sha1").update(b).digest("hex");

export function createMockGitHub() {
  const branches = new Map();
  const heads = new Map(); // branch -> head commit sha
  const repo = new Map();
  branches.set("main", repo);
  heads.set("main", sha1("main-head"));
  let defaultBranch = "main";

  const calls = [];
  const commits = [];
  const refCreations = [];
  // what the "What is live" page reads: changes (newest first) and roll-out runs, set by the test
  const history = [];
  const runs = [];
  const asApi = (c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.date } } });

  const fileOf = (content) => {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
    return { content: buf, sha: sha1(buf) };
  };
  const setFile = (p, content, branch = "main") => branches.get(branch).set(p, fileOf(content));
  setFile("README.md", "# VIBIN\nhello\n");
  setFile("docs/guide.md", "# Guide\n");
  setFile("src/client/pages/Home.tsx", "export const Home = () => null;\n");
  setFile("src/worker/index.ts", "// worker entry\n");
  setFile("src/worker/lib/admin-rbac.ts", "// rbac\n");
  setFile("src/worker/lib/other.ts", "// other\n");
  setFile("src/shared/constants.ts", "// constants\n");
  setFile("deploy.bat", "@echo off\n");
  setFile("vite.config.ts", "export default {};\n");
  setFile(".gitignore", "node_modules\n");
  setFile(".env", "SECRET=top");
  setFile(".envrc", "export SECRET=top");
  setFile(".dev.vars", "ENCRYPTION_KEY=abc");
  setFile("config/server.pem", "-----BEGIN-----");
  setFile("config/key.p8", "-----BEGIN-----");
  setFile("public/logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  setFile("big/huge.txt", "x".repeat(500_000));
  // files for the three access levels (lib/file-access.ts)
  setFile("src/client/components/Button.tsx", "export const Button = () => null;\n"); // level 3
  setFile("src/client/components/logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])); // level 3, binary
  setFile("src/client/components/huge.txt", "x".repeat(500_000)); // level 3, too large for the editor
  setFile("src/client/index.css", "body { margin: 0; }\n"); // level 3
  setFile("src/client/pages/Login.tsx", "export const Login = () => null;\n"); // level 2 (password screens)
  setFile("src/client/lib/i18n.tsx", "export const t = (k) => k;\n"); // level 2 (the texts)
  setFile("src/client/lib/api.ts", "export const api = () => null;\n"); // level 1, adjustable
  setFile("src/client/main.tsx", "// entry\n"); // level 1, adjustable
  setFile("src/client/admin/AdminApp.tsx", "// admin panel\n"); // level 1, LOCKED
  setFile("package.json", "{}\n"); // level 1, LOCKED
  setFile("public/robots.txt", "User-agent: *\n"); // level 2
  setFile("public/_headers", "/*\n  X-Frame-Options: DENY\n"); // level 1, LOCKED
  setFile("docs/security-hardening.md", "# Security hardening\n"); // read 2, write 1
  setFile("tests/helpers/x.mjs", "export {};\n"); // level 3
  setFile("assets/logo.svg", "<svg/>\n"); // no rule: owner only until the owner says otherwise
  setFile("documents/README.md", "# Documents\n");
  setFile("documents/company-details.md", "# Company details\n"); // level 2
  setFile("documents/policies/privacy.md", "# Privacy policy\n");
  setFile("documents/contracts/partner.md", "# Partner agreement\n");
  setFile("documents/letters/outreach.md", "# Outreach letter\n");

  const mock = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const p = decodeURIComponent(u.pathname);
    calls.push(`${req.method} ${p}${u.search}`);
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== "Bearer test-token") return send(401, { message: "Bad credentials" });

    // ---- repository info
    if (req.method === "GET" && p === "/repos/acme/vibin") {
      return send(200, { full_name: "acme/vibin", default_branch: defaultBranch });
    }

    // ---- the whole tree of a branch (Git Trees API, recursive)
    const t = p.match(/^\/repos\/acme\/vibin\/git\/trees\/(.+)$/);
    if (t && req.method === "GET") {
      const files = branches.get(t[1]);
      if (!files) return send(404, { message: "Not Found" });
      return send(200, { sha: heads.get(t[1]), truncated: false, tree: [...files].map(([path, f]) => ({ path, type: "blob", size: f.content.length, sha: f.sha })) });
    }

    // ---- history, comparisons and roll-out runs
    if (req.method === "GET" && p === "/repos/acme/vibin/commits") {
      return send(200, history.slice(0, Number(u.searchParams.get("per_page") ?? 30)).map(asApi));
    }
    const cmp = p.match(/^\/repos\/acme\/vibin\/compare\/([0-9a-f]+)\.\.\.(.+)$/);
    if (cmp && req.method === "GET") {
      const i = history.findIndex((c) => c.sha === cmp[1]);
      return i < 0 ? send(404, { message: "Not Found" }) : send(200, { ahead_by: i, commits: history.slice(0, i).reverse().map(asApi) });
    }
    if (req.method === "GET" && p === "/repos/acme/vibin/actions/workflows/ci.yml/runs") return send(200, { total_count: runs.length, workflow_runs: runs });

    // ---- refs: read a branch head
    let m = p.match(/^\/repos\/acme\/vibin\/git\/ref\/heads\/(.+)$/);
    if (m && req.method === "GET") {
      const name = m[1];
      if (!branches.has(name)) return send(404, { message: "Not Found" });
      return send(200, { ref: `refs/heads/${name}`, object: { sha: heads.get(name), type: "commit" } });
    }

    // ---- refs: create a branch
    if (req.method === "POST" && p === "/repos/acme/vibin/git/refs") {
      let raw = "";
      req.on("data", (d) => (raw += d));
      req.on("end", () => {
        const body = JSON.parse(raw);
        const name = String(body.ref ?? "").replace(/^refs\/heads\//, "");
        if (!String(body.ref ?? "").startsWith("refs/heads/") || !name) return send(422, { message: "Reference name is invalid" });
        if (branches.has(name)) return send(422, { message: "Reference already exists" });
        const source = [...heads].find(([, h]) => h === body.sha)?.[0];
        if (!source) return send(422, { message: "Object does not exist" });
        branches.set(name, new Map(branches.get(source)));
        heads.set(name, body.sha);
        refCreations.push({ name, from: source });
        return send(201, { ref: body.ref, object: { sha: body.sha } });
      });
      return;
    }

    // ---- contents
    m = p.match(/^\/repos\/acme\/vibin\/contents\/?(.*)$/);
    if (!m) return send(404, { message: "Not Found" });
    const target = m[1].replace(/\/$/, "");

    if (req.method === "GET") {
      const ref = u.searchParams.get("ref") ?? defaultBranch;
      const files = branches.get(ref);
      if (!files) return send(404, { message: `No commit found for the ref ${ref}` });
      if (files.has(target)) {
        const f = files.get(target);
        return send(200, {
          type: "file",
          name: target.split("/").pop(),
          path: target,
          size: f.content.length,
          sha: f.sha,
          content: f.content.length > 400_000 ? "" : f.content.toString("base64").replace(/(.{60})/g, "$1\n"),
          encoding: "base64",
        });
      }
      const prefix = target ? `${target}/` : "";
      const kids = new Map();
      for (const [k, f] of files) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        const name = rest.split("/")[0];
        const isDir = rest.includes("/");
        if (!kids.has(name)) kids.set(name, { name, path: prefix + name, type: isDir ? "dir" : "file", size: isDir ? 0 : f.content.length, sha: f.sha });
      }
      if (!kids.size && target) return send(404, { message: "Not Found" });
      return send(200, [...kids.values()]);
    }

    if (req.method === "PUT") {
      let raw = "";
      req.on("data", (d) => (raw += d));
      req.on("end", () => {
        const body = JSON.parse(raw);
        const files = branches.get(body.branch ?? defaultBranch);
        if (!files) return send(404, { message: "Branch not found" });
        const f = files.get(target);
        if (body.sha === undefined) {
          // create a NEW file (no sha supplied): GitHub refuses when the path already exists
          if (f) return send(422, { message: 'Invalid request. "sha" wasn\'t supplied.' });
        } else {
          if (!f) return send(404, { message: "Not Found" });
          if (body.sha !== f.sha) return send(409, { message: "does not match" });
        }
        const content = Buffer.from(body.content, "base64");
        files.set(target, fileOf(content));
        const commit = {
          path: target,
          message: body.message,
          branch: body.branch,
          author: body.author,
          committer: body.committer,
          created: body.sha === undefined,
          sha: sha1(`${Date.now()}${target}${commits.length}`),
        };
        commits.push(commit);
        heads.set(body.branch, commit.sha);
        return send(200, { content: { sha: files.get(target).sha }, commit: { sha: commit.sha, html_url: `https://example.test/commit/${commit.sha}` } });
      });
      return;
    }
    return send(405, {});
  });

  return {
    mock,
    repo,
    branches,
    calls,
    commits,
    history,
    runs,
    refCreations,
    setFile,
    setDefaultBranch: (name) => {
      defaultBranch = name;
    },
  };
}
