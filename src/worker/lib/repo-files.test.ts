import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  branchProblem,
  bytesToBase64,
  decodeText,
  DEFAULT_EDIT_BRANCH,
  DOCUMENTS_ROOT,
  isDocumentPath,
  isOwnerOnlyWrite,
  isSensitivePath,
  looksBinaryByName,
  newDocumentPath,
  normalizeRepoPath,
  repoConfig,
} from "./repo-files";
import type { Env } from "../env";

describe("normalizeRepoPath", () => {
  it("accepts clean relative paths and the root", () => {
    expect(normalizeRepoPath("")).toBe("");
    expect(normalizeRepoPath("/")).toBe("");
    expect(normalizeRepoPath("src/worker/index.ts")).toBe("src/worker/index.ts");
    expect(normalizeRepoPath("src/client/")).toBe("src/client");
    expect(normalizeRepoPath("docs/Mijn bestand (1).md")).toBe("docs/Mijn bestand (1).md");
  });

  it("rejects directory traversal in every spelling", () => {
    for (const p of [
      "..",
      "../etc/passwd",
      "src/../../etc/passwd",
      "src/./index.ts",
      "src//index.ts",
      "/../x",
      "/etc/passwd",
      "/src/worker/index.ts",
      "....//....//x",
      "src/...",
      "..\\..\\windows",
      "src\\worker",
      "%2e%2e/secret",
      "src/%2e%2e/x",
      "C:/Windows/win.ini",
      "src/file.ts?x=1",
      "src/file.ts#frag",
      "src/\u0000x",
      "src/\nx",
      " src/x",
      "src /x",
    ]) {
      expect(normalizeRepoPath(p), JSON.stringify(p)).toBeNull();
    }
  });

  it("rejects non-strings and absurd lengths", () => {
    expect(normalizeRepoPath(undefined)).toBeNull();
    expect(normalizeRepoPath(42)).toBeNull();
    expect(normalizeRepoPath("a/".repeat(26))).toBeNull();
    expect(normalizeRepoPath("x".repeat(301))).toBeNull();
  });
});

describe("isSensitivePath", () => {
  it("hides env files, secrets, keys, git internals and local state", () => {
    for (const p of [
      ".env",
      ".env.local",
      ".env.production",
      "apps/web/.env",
      "config/prod.env",
      ".dev.vars",
      ".dev.vars.staging",
      ".git/config",
      "node_modules/x/index.js",
      ".wrangler/state/v3/d1/db.sqlite",
      ".claude/settings.local.json",
      "certs/server.pem",
      "deploy/private.key",
      "id_rsa",
      "keys/id_ed25519.pub",
      ".npmrc",
      "secrets/api.txt",
      "credentials.json",
      "service-account-prod.json",
      "client_secret_123.json",
      "data/local.sqlite",
      "backup.db",
    ]) {
      expect(isSensitivePath(p), p).toBe(true);
    }
  });

  it("is case-insensitive and does not hide normal code", () => {
    expect(isSensitivePath(".ENV")).toBe(true);
    expect(isSensitivePath(".Git/HEAD")).toBe(true);
    for (const p of [
      "src/worker/index.ts",
      "src/client/admin/pages/Settings.tsx",
      "wrangler.jsonc",
      "README.md",
      ".gitignore",
      ".github/workflows/ci.yml",
      "docs/environment-setup.md",
      "src/worker/lib/crypto-box.ts",
      ".dev.vars.example".replace(".dev.vars.example", "dev-vars-example.md"),
    ]) {
      expect(isSensitivePath(p), p).toBe(false);
    }
  });
});

describe("isOwnerOnlyWrite", () => {
  it("protects the access-control and deployment machinery from developer edits", () => {
    for (const p of [
      "src/worker/index.ts",
      "src/worker/middleware/admin.ts",
      "src/worker/lib/admin-rbac.ts",
      "src/worker/lib/developer-access.ts",
      "src/worker/lib/repo-files.ts",
      "src/worker/lib/password.ts",
      "src/worker/routes/admin-auth.ts",
      "src/worker/routes/admin-team.ts",
      "src/worker/routes/admin-files.ts",
      "src/worker/db/schema.ts",
      "src/shared/constants.ts",
      "migrations/0017_developer_access.sql",
      ".github/workflows/deploy.yml",
      "wrangler.jsonc",
      "package.json",
      "CLAUDE.md",
    ]) {
      expect(isOwnerOnlyWrite(p), p).toBe(true);
    }
    for (const p of ["src/client/pages/Home.tsx", "src/client/components/Button.tsx", "README.md", "docs/audit-pipeline.md", "tests/helpers/x.mjs", "public/robots.txt"]) {
      expect(isOwnerOnlyWrite(p), p).toBe(false);
    }
  });

  it("keeps ALL server code, shared constants and the build / deploy toolchain with the owner", () => {
    for (const p of [
      "src/worker/routes/me.ts", // account endpoints
      "src/worker/routes/admin-cc.ts", // role endpoint, user delete, settings
      "src/worker/routes/admin-outreach-mail.ts", // mass mail
      "src/worker/lib/id.ts", // token generation
      "src/worker/lib/ratelimit.ts",
      "src/worker/lib/email.ts", // reset / verification links
      "src/worker/lib/validate.ts",
      "src/worker/routes/activities.ts",
      "deploy.bat", // runs on the owner's computer
      "vite.config.ts",
      "vitest.config.ts",
      "postcss.config.js",
      "tailwind.config.ts",
      "eslint.config.js",
      "drizzle.config.ts",
      "tsconfig.json",
      "tsconfig.worker.json",
      "scripts/smoke.ps1",
      "scripts/audit/run.sh",
      "seed/build-seed.ts",
      ".gitignore", // could un-ignore .dev.vars
      ".gitattributes",
      "public/_headers",
    ]) {
      expect(isOwnerOnlyWrite(p), p).toBe(true);
    }
  });

  it("doesn't let letter case slip a protected path past the check", () => {
    for (const p of ["SRC/worker/index.ts", "Src/Worker/Lib/Admin-Rbac.ts", "Deploy.BAT", "CLAUDE.MD", ".GitHub/workflows/ci.yml", "Wrangler.jsonc"]) {
      expect(isOwnerOnlyWrite(p), p).toBe(true);
    }
  });
});

describe("isSensitivePath (extra spellings)", () => {
  it("hides key files and env look-alikes in every common spelling", () => {
    for (const p of [
      ".envrc",
      ".env_local",
      ".env.production.local",
      "config/id_rsa.bak",
      "config/id_ed25519.old",
      "keys/AuthKey_ABC123.p8",
      "keys/deploy.ppk",
      "keys/public.asc",
      "keys/secret.gpg",
      "infra/terraform.tfvars",
      "infra/prod.auto.tfvars",
      "firebase-adminsdk-x1y2z.json",
      "config/service-account-prod.json",
      ".dev.vars.production",
      ".NPMRC",
    ]) {
      expect(isSensitivePath(p), p).toBe(true);
    }
  });
});

describe("branchProblem (edits must never go to the live branch)", () => {
  it("refuses branches that this project deploys from", () => {
    for (const branch of ["main", "master", "Main", "trunk", "production", "prod", "release", "live", "stable", "deploy", "v1.2", "v2", "release/2026-12", "hotfix/x"]) {
      expect(branchProblem({ branch }), branch).toMatch(/live branch/);
    }
  });
  it("accepts a separate review branch", () => {
    for (const branch of [DEFAULT_EDIT_BRANCH, "admin-edits", "staging-edits", "feature/new-footer", "dev"]) {
      expect(branchProblem({ branch }), branch).toBeNull();
    }
  });
});

describe("misc helpers", () => {
  it("round-trips UTF-8 text through base64", () => {
    const text = "const café = 'één ✓';\n// 日本語 🚀\n";
    const b64 = bytesToBase64(new TextEncoder().encode(text));
    expect(decodeText(base64ToBytes(b64))).toBe(text);
    expect(decodeText(base64ToBytes(`${b64.slice(0, 8)}\n${b64.slice(8)}`))).toBe(text); // GitHub wraps lines
  });

  it("treats NUL bytes and invalid UTF-8 as binary", () => {
    expect(decodeText(new Uint8Array([104, 105, 0, 1]))).toBeNull();
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0xfd]))).toBeNull();
    expect(looksBinaryByName("public/logo.PNG")).toBe(true);
    expect(looksBinaryByName("src/a.ts")).toBe(false);
  });

  it("only configures the repository with a token and a valid owner/name", () => {
    const base = { GITHUB_TOKEN: "t", GITHUB_REPO: "acme/vibin" } as unknown as Env;
    expect(repoConfig({} as Env)).toBeNull();
    expect(repoConfig({ GITHUB_REPO: "acme/vibin" } as Env)).toBeNull();
    expect(repoConfig({ GITHUB_TOKEN: "t", GITHUB_REPO: "../../etc" } as Env)).toBeNull();
    expect(repoConfig({ ...base, GITHUB_BRANCH: "../x" } as Env)).toBeNull();
    // with no GITHUB_BRANCH the File Manager uses the review branch, never "main"
    expect(repoConfig(base)).toMatchObject({ repo: "acme/vibin", branch: "admin-edits", base: "https://api.github.com" });
    expect(repoConfig({ ...base, GITHUB_BRANCH: "my-edits" } as Env)).toMatchObject({ branch: "my-edits" });
  });
});

describe("documents folder", () => {
  it("knows which paths belong to it (case-insensitively, so a differently-cased checkout can't dodge the rule)", () => {
    expect(DOCUMENTS_ROOT).toBe("documents");
    for (const p of ["documents", "documents/README.md", "documents/contracts/partner.md", "Documents/x.md", "DOCUMENTS/Letters/a.md"]) {
      expect(isDocumentPath(p), p).toBe(true);
    }
    for (const p of ["", "docs/guide.md", "src/documents/x.ts", "documents-old/x.md", "mydocuments/x.md", "README.md"]) {
      expect(isDocumentPath(p), p).toBe(false);
    }
  });
  it("the documents are not 'owner-only to write': documents.write decides that, not the code rules", () => {
    expect(isOwnerOnlyWrite("documents/contracts/partner.md")).toBe(false);
    expect(isSensitivePath("documents/letters/outreach.md")).toBe(false);
  });
  it("accepts tidy new document paths", () => {
    for (const p of ["documents/note.md", "documents/letters/thanks.md", "documents/policies/cookie-policy.html", "documents/a/b/c.txt", "documents/Letters/Thanks_2026.v2.md"]) {
      expect(newDocumentPath(p), p).toBe(p);
    }
  });
  it("refuses everything that isn't a tidy new document", () => {
    for (const p of [
      "", "documents", "documents/", "README.md", "src/client/x.md", "docs/x.md", "Documents/x.md", // wrong/other folder
      "documents/a/b/c/d.md", // too deep
      "documents/x.ts", "documents/x.json", "documents/x.png", "documents/x", "documents/x.md.exe", // not a text document
      "documents/has space.md", "documents/ünï.md", "documents/.hidden.md", "documents/-lead.md", // untidy names
      "documents/../src/worker/index.ts", "documents/%2e%2e/x.md", "documents/x.md?y", "documents\\x.md", "/documents/x.md",
      "documents/.env.md", "documents/key.pem", "documents/secrets.md", // protected names
      "documents/" + "a".repeat(70) + ".md", // over-long segment
    ]) {
      expect(newDocumentPath(p), p).toBeNull();
    }
    expect(newDocumentPath(42)).toBeNull();
    expect(newDocumentPath(null)).toBeNull();
  });
});
