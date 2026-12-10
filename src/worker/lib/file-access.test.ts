import { describe, expect, it } from "vitest";
import { fileRank } from "@shared/constants";
import {
  canChange,
  canOpen,
  canSeeFolder,
  DEFAULT_FILE_RULES,
  describeRules,
  explainPath,
  MAX_CUSTOM_RULES,
  parseStoredRules,
  resolveFileLevels,
  serializeRules,
  validateCustomRules,
  type CustomRule,
} from "./file-access";

const levels = (p: string, custom: CustomRule[] = []) => {
  const r = resolveFileLevels(p, custom);
  return [r.read, r.write];
};

describe("fileRank", () => {
  it("ranks the staff roles and gives everybody else nothing", () => {
    expect(fileRank("owner")).toBe(1);
    expect(fileRank("admin")).toBe(2);
    expect(fileRank("developer")).toBe(3);
    for (const r of ["user", "", undefined, null, "OWNER", 1]) expect(fileRank(r), String(r)).toBe(4);
  });
});

describe("default levels", () => {
  it("keeps the keys to the kingdom with the owner alone (login, rights, database, deployment, admin panel)", () => {
    for (const p of [
      "src/worker/index.ts",
      "src/worker/middleware/admin.ts",
      "src/worker/lib/admin-rbac.ts",
      "src/worker/lib/file-access.ts",
      "src/worker/routes/admin-auth.ts",
      "src/worker/routes/admin-files.ts",
      "src/worker/db/schema.ts",
      "src/shared/constants.ts",
      "src/client/admin/AdminApp.tsx",
      "src/client/admin/pages/Team.tsx",
      "migrations/0017_developer_access.sql",
      "seed/build-seed.ts",
      "scripts/smoke.ps1",
      "scripts/audit/run.sh",
      ".github/workflows/ci.yml",
      ".github/dependabot.yml",
      "deploy.bat",
      "wrangler.jsonc",
      "package.json",
      "package-lock.json",
      "index.html",
      "vite.config.ts",
      "vitest.config.ts",
      "postcss.config.js",
      "tailwind.config.ts",
      "eslint.config.js",
      "drizzle.config.ts",
      "tsconfig.json",
      "tsconfig.worker.json",
      ".gitignore",
      ".gitattributes",
      "CLAUDE.md",
      "SECURITY.md",
      "public/_headers",
      "public/_redirects",
      "public/sw.js",
      "public/.well-known/security.txt",
      "brand/build-brand.mjs",
    ]) {
      expect(levels(p), p).toEqual([1, 1]);
      expect(resolveFileLevels(p).locked, p).toBe(true);
    }
  });

  it("matches the paths in any letter case, so a differently-cased path can't slip past", () => {
    for (const p of ["SRC/worker/index.ts", "Src/Worker/Lib/Admin-Rbac.ts", "Deploy.BAT", "CLAUDE.MD", ".GitHub/workflows/ci.yml", "Wrangler.jsonc"]) {
      expect(levels(p), p).toEqual([1, 1]);
    }
  });

  it("puts the app's own plumbing and the contracts at level 1, but those are the owner's to adjust", () => {
    for (const p of ["src/client/lib/api.ts", "src/client/lib/auth.tsx", "src/client/main.tsx", "src/client/App.tsx", "documents/contracts/partner.md"]) {
      expect(levels(p), p).toEqual([1, 1]);
      expect(resolveFileLevels(p).locked, p).toBe(false);
    }
  });

  it("lets beheerders (level 2) read the security docs but only the owner changes them", () => {
    expect(levels("docs/security-hardening.md")).toEqual([2, 1]);
    expect(levels("docs/developer-access.md")).toEqual([2, 1]);
    expect(levels("docs/outreach.md")).toEqual([2, 2]);
  });

  it("puts texts, public files, docs and the login screens at level 2", () => {
    for (const p of [
      "src/client/lib/i18n.tsx",
      "src/client/pages/Legal.tsx",
      "src/client/pages/Login.tsx",
      "src/client/pages/Signup.tsx",
      "src/client/pages/ForgotPassword.tsx",
      "src/client/pages/ResetPassword.tsx",
      "src/client/pages/VerifyEmail.tsx",
      "src/client/pages/authLayout.tsx",
      "src/client/pages/Profile.tsx",
      "public/robots.txt",
      "public/manifest.webmanifest",
      "public/icons/icon-192.png",
      "brand/vibin-mark.svg",
      "docs/audit-pipeline.md",
      "README.md",
      "CONTRIBUTING.md",
      "documents/README.md",
      "documents/company-details.md",
      "documents/policies/privacy-policy.md",
    ]) {
      expect(levels(p), p).toEqual([2, 2]);
    }
  });

  it("puts the ordinary pages, components, styling, tests and letters at level 3", () => {
    for (const p of [
      "src/client/pages/Landing.tsx",
      "src/client/pages/Swipe.tsx",
      "src/client/components/SwipeCard.tsx",
      "src/client/index.css",
      "tests/integration.mjs",
      "tests/helpers/mock-github.mjs",
      "documents/letters/outreach-first-contact.md",
    ]) {
      expect(levels(p), p).toEqual([3, 3]);
    }
  });

  it("gives the owner-only fallback to anything no rule mentions (default-deny)", () => {
    for (const p of ["LICENSE", "unknown/thing.txt", "src/new-top-level/x.ts", "src/client/vite-env.d.ts", ".prettierrc"]) {
      const r = resolveFileLevels(p);
      expect([r.read, r.write], p).toEqual([1, 1]);
      expect(r.source, p).toBe("fallback");
      expect(r.pattern, p).toBeNull();
    }
  });

  it("lets a more specific rule beat a general one, and a file beat a folder", () => {
    expect(levels("public/robots.txt")).toEqual([2, 2]); // public/ = 2
    expect(levels("public/_headers")).toEqual([1, 1]); // file rule inside public/
    expect(levels("src/client/pages/Login.tsx")).toEqual([2, 2]); // file rule inside the level-3 pages/
    expect(levels("src/client/pages/Landing.tsx")).toEqual([3, 3]);
    expect(levels("documents/letters/x.md")).toEqual([3, 3]); // deeper folder inside documents/ (2)
    expect(levels("documents/contracts/x.md")).toEqual([1, 1]);
    expect(levels("documents/x.md")).toEqual([2, 2]);
  });

  it("never lets the write level be looser than the read level", () => {
    for (const rule of DEFAULT_FILE_RULES) expect(rule.write, rule.pattern).toBeLessThanOrEqual(rule.read);
  });

  it("only ships valid, distinct, tidy default patterns", () => {
    const seen = new Set<string>();
    for (const rule of DEFAULT_FILE_RULES) {
      expect(seen.has(rule.pattern.toLowerCase()), `duplicate ${rule.pattern}`).toBe(false);
      seen.add(rule.pattern.toLowerCase());
      expect([1, 2, 3]).toContain(rule.read);
      expect([1, 2, 3]).toContain(rule.write);
      expect(rule.title.length).toBeGreaterThan(2);
      expect(rule.group.length).toBeGreaterThan(2);
      expect(rule.pattern.startsWith("/")).toBe(false);
    }
    // every locked rule is level 1/1: that is what "locked" means
    for (const rule of DEFAULT_FILE_RULES.filter((r) => r.locked)) expect([rule.read, rule.write], rule.pattern).toEqual([1, 1]);
  });
});

describe("who may open / change (by role)", () => {
  it("lets the owner do everything", () => {
    for (const p of ["src/worker/index.ts", "documents/contracts/x.md", "src/client/pages/Landing.tsx", "totally/unknown.txt"]) {
      expect(canOpen("owner", p), p).toBe(true);
      expect(canChange("owner", p), p).toBe(true);
    }
  });

  it("lets a beheerder into levels 2 and 3, never into level 1", () => {
    expect(canOpen("admin", "docs/outreach.md")).toBe(true);
    expect(canChange("admin", "docs/outreach.md")).toBe(true);
    expect(canOpen("admin", "src/client/pages/Landing.tsx")).toBe(true);
    expect(canOpen("admin", "docs/security-hardening.md")).toBe(true);
    expect(canChange("admin", "docs/security-hardening.md")).toBe(false); // read 2, write 1
    for (const p of ["src/worker/index.ts", "wrangler.jsonc", "documents/contracts/x.md", "src/client/lib/api.ts", "unknown.txt"]) {
      expect(canOpen("admin", p), p).toBe(false);
      expect(canChange("admin", p), p).toBe(false);
    }
  });

  it("lets a developer into level 3 only", () => {
    for (const p of ["src/client/pages/Landing.tsx", "src/client/components/SwipeCard.tsx", "tests/integration.mjs", "documents/letters/a.md"]) {
      expect(canOpen("developer", p), p).toBe(true);
      expect(canChange("developer", p), p).toBe(true);
    }
    for (const p of ["README.md", "docs/outreach.md", "public/robots.txt", "src/client/pages/Login.tsx", "src/client/lib/i18n.tsx", "documents/policies/x.md", "src/worker/index.ts", "unknown.txt"]) {
      expect(canOpen("developer", p), p).toBe(false);
      expect(canChange("developer", p), p).toBe(false);
    }
  });

  it("gives nothing to anyone who is not staff", () => {
    for (const role of ["user", undefined, null, ""]) {
      expect(canOpen(role, "src/client/pages/Landing.tsx"), String(role)).toBe(false);
      expect(canChange(role, "src/client/pages/Landing.tsx"), String(role)).toBe(false);
    }
  });
});

describe("folders", () => {
  it("shows a folder to a developer only when something inside is theirs, and never the owner-only ones", () => {
    expect(canSeeFolder("developer", "")).toBe(true);
    expect(canSeeFolder("developer", "src")).toBe(true);
    expect(canSeeFolder("developer", "src/client")).toBe(true);
    expect(canSeeFolder("developer", "src/client/pages")).toBe(true);
    expect(canSeeFolder("developer", "src/client/components")).toBe(true);
    expect(canSeeFolder("developer", "tests")).toBe(true);
    expect(canSeeFolder("developer", "documents")).toBe(true); // only letters/ inside is theirs
    expect(canSeeFolder("developer", "documents/letters")).toBe(true);
    for (const d of ["src/worker", "src/worker/lib", "src/shared", "src/client/admin", "src/client/admin/pages", "src/client/lib", "migrations", "scripts", "seed", ".github", "public", "docs", "brand", "documents/policies", "documents/contracts", "nonexistent"]) {
      expect(canSeeFolder("developer", d), d).toBe(false);
    }
  });

  it("shows a beheerder level 2 and 3 folders and the level-1 folders that contain something of theirs", () => {
    for (const d of ["", "src", "src/client", "src/client/lib", "src/client/pages", "public", "docs", "brand", "documents", "documents/policies", "documents/letters", "tests"]) {
      expect(canSeeFolder("admin", d), d).toBe(true);
    }
    for (const d of ["src/worker", "src/worker/routes", "src/shared", "src/client/admin", "migrations", "scripts", "seed", ".github", ".github/workflows", "documents/contracts"]) {
      expect(canSeeFolder("admin", d), d).toBe(false);
    }
  });

  it("shows the owner everything and others nothing", () => {
    expect(canSeeFolder("owner", "src/worker")).toBe(true);
    expect(canSeeFolder("owner", "anything/at/all")).toBe(true);
    expect(canSeeFolder("user", "")).toBe(false);
    expect(canSeeFolder(undefined, "src")).toBe(false);
  });

  it("follows the owner's own rules when deciding what a folder holds", () => {
    const custom: CustomRule[] = [{ pattern: "src/client/lib/api.ts", read: 3, write: 3 }];
    expect(canSeeFolder("developer", "src/client/lib")).toBe(false); // not before the rule
    expect(canSeeFolder("developer", "src/client/lib", custom)).toBe(true);
    expect(canOpen("developer", "src/client/lib/api.ts", custom)).toBe(true);
    expect(canOpen("developer", "src/client/lib/auth.tsx", custom)).toBe(false); // the rest of the folder stays closed
  });
});

describe("the owner's own rules", () => {
  it("override an unlocked default (tighter or looser) and win a tie with the shipped rule", () => {
    expect(levels("src/client/pages/Landing.tsx", [{ pattern: "src/client/pages/", read: 2, write: 2 }])).toEqual([2, 2]);
    expect(levels("src/client/lib/api.ts", [{ pattern: "src/client/lib/", read: 3, write: 3 }])).toEqual([3, 3]);
    expect(levels("documents/contracts/x.md", [{ pattern: "documents/contracts/", read: 2, write: 1 }])).toEqual([2, 1]);
    // the more specific shipped rule still beats a more general custom one
    expect(levels("src/client/pages/Login.tsx", [{ pattern: "src/client/pages/", read: 3, write: 3 }])).toEqual([2, 2]);
  });

  it("can open up a folder the defaults don't mention", () => {
    expect(levels("assets/logo.svg")).toEqual([1, 1]);
    expect(levels("assets/logo.svg", [{ pattern: "assets/", read: 3, write: 2 }])).toEqual([3, 2]);
    expect(levels("assets/x/y/z.svg", [{ pattern: "assets/", read: 3, write: 2 }])).toEqual([3, 2]);
  });

  it("can never lower anything inside a locked area, even if a stored rule slipped through", () => {
    const sneaky: CustomRule[] = [
      { pattern: "src/worker/", read: 3, write: 3 },
      { pattern: "src/worker/lib/admin-rbac.ts", read: 3, write: 3 },
      { pattern: "src/", read: 3, write: 3 },
      { pattern: "wrangler.jsonc", read: 3, write: 3 },
      { pattern: "public/_headers", read: 3, write: 3 },
      { pattern: "public/", read: 3, write: 3 },
      { pattern: "SRC/WORKER/", read: 3, write: 3 },
    ];
    for (const p of ["src/worker/index.ts", "src/worker/lib/admin-rbac.ts", "src/shared/constants.ts", "wrangler.jsonc", "public/_headers", "public/sw.js", "SRC/Worker/x.ts"]) {
      expect(levels(p, sneaky), p).toEqual([1, 1]);
      expect(canOpen("developer", p, sneaky), p).toBe(false);
      expect(canOpen("admin", p, sneaky), p).toBe(false);
    }
    // ... while the open parts of those same folders do follow the owner's rule
    expect(levels("public/robots.txt", sneaky)).toEqual([3, 3]);
    expect(levels("src/client/vite-env.d.ts", sneaky)).toEqual([3, 3]);
  });

  it("clamps a stored write level to the read level", () => {
    expect(levels("assets/a.txt", [{ pattern: "assets/", read: 2, write: 3 }])).toEqual([2, 2]);
  });
});

describe("validateCustomRules", () => {
  const ok = (v: unknown) => {
    const r = validateCustomRules(v);
    if (!r.ok) throw new Error(r.error);
    return r.rules;
  };
  const bad = (v: unknown) => {
    const r = validateCustomRules(v);
    if (r.ok) throw new Error(`expected a refusal, got ${JSON.stringify(r.rules)}`);
    return r.error;
  };

  it("accepts tidy folder and file rules and sorts them", () => {
    expect(
      ok([
        { pattern: "assets/", read: 3, write: 2 },
        { pattern: "docs/outreach.md", read: 2, write: 1 },
        { pattern: "  src/client/pages/  ", read: 2, write: 2 },
      ]),
    ).toEqual([
      { pattern: "assets/", read: 3, write: 2 },
      { pattern: "docs/outreach.md", read: 2, write: 1 },
      { pattern: "src/client/pages/", read: 2, write: 2 },
    ]);
    expect(ok([])).toEqual([]);
  });

  it("clamps write to read", () => {
    expect(ok([{ pattern: "assets/", read: 1, write: 3 }])).toEqual([{ pattern: "assets/", read: 1, write: 1 }]);
  });

  it("refuses rules inside a locked area, whatever the spelling", () => {
    for (const pattern of ["src/worker/", "src/worker/lib/", "src/worker/lib/admin-rbac.ts", "SRC/WORKER/x.ts", "src/shared/", "src/client/admin/pages/", "migrations/", ".github/workflows/ci.yml", "wrangler.jsonc", "package.json", "deploy.bat", "public/_headers", "public/.well-known/security.txt", "CLAUDE.md", "tsconfig.json", "vite.config.ts", "brand/build-brand.mjs"]) {
      expect(bad([{ pattern, read: 3, write: 3 }]), pattern).toMatch(/vergrendeld/);
    }
  });

  it("refuses secret files, bad paths and glob characters", () => {
    expect(bad([{ pattern: ".env", read: 3, write: 3 }])).toMatch(/geheim/);
    expect(bad([{ pattern: "keys/server.pem", read: 3, write: 3 }])).toMatch(/geheim/);
    expect(bad([{ pattern: "config/.dev.vars/", read: 3, write: 3 }])).toMatch(/geheim/);
    for (const pattern of ["", "/", "/etc/", "../x/", "a/../b/", "a//b/", "src/*", "*.md", "a\\b/", "a%2fb/", "a?b/", "x:y/", "   "]) {
      expect(bad([{ pattern, read: 3, write: 3 }]), JSON.stringify(pattern)).toMatch(/geen geldig pad/);
    }
  });

  it("refuses wrong shapes, bad levels and duplicates", () => {
    expect(bad("nope")).toMatch(/lijst/);
    expect(bad({})).toMatch(/lijst/);
    expect(bad([null])).toMatch(/niveaus/);
    expect(bad([{ pattern: 5, read: 3, write: 3 }])).toMatch(/pad/);
    for (const level of [0, 4, "3", 1.5, null, undefined]) {
      expect(bad([{ pattern: "assets/", read: level, write: 1 }]), String(level)).toMatch(/niveau/);
      expect(bad([{ pattern: "assets/", read: 1, write: level }]), String(level)).toMatch(/niveau/);
    }
    expect(bad([{ pattern: "assets/", read: 3, write: 3 }, { pattern: "ASSETS/", read: 2, write: 2 }])).toMatch(/twee keer/);
    // a folder and a file of the same name are different rules, not duplicates
    expect(ok([{ pattern: "assets/", read: 3, write: 3 }, { pattern: "assets", read: 2, write: 2 }])).toHaveLength(2);
  });

  it("caps the number of rules", () => {
    const many = Array.from({ length: MAX_CUSTOM_RULES + 1 }, (_, i) => ({ pattern: `assets/f${i}/`, read: 3, write: 3 }));
    expect(bad(many)).toMatch(/Maximaal/);
    expect(ok(many.slice(0, MAX_CUSTOM_RULES))).toHaveLength(MAX_CUSTOM_RULES);
  });
});

describe("storage", () => {
  it("round-trips the rules", () => {
    const rules: CustomRule[] = [{ pattern: "assets/", read: 3, write: 2 }];
    expect(parseStoredRules(serializeRules(rules))).toEqual(rules);
  });

  it("falls back to NO custom rules (= the strict defaults) for anything unreadable or unsafe", () => {
    for (const raw of [null, undefined, "", "not json", "[]", "{}", '{"rules":"x"}', '{"v":1,"rules":[{"pattern":"src/worker/","read":3,"write":3}]}', '{"v":1,"rules":[{"pattern":"a/","read":9,"write":1}]}']) {
      expect(parseStoredRules(raw as string | null | undefined), String(raw)).toEqual([]);
    }
  });
});

describe("the overview for the owner", () => {
  it("lists every shipped rule and marks which ones the owner changed or added", () => {
    const custom: CustomRule[] = [
      { pattern: "src/client/pages/", read: 2, write: 2 }, // adjusts a default
      { pattern: "assets/", read: 3, write: 3 }, // a new one
    ];
    const rows = describeRules(custom);
    expect(rows).toHaveLength(DEFAULT_FILE_RULES.length + 1);
    const pages = rows.find((r) => r.pattern === "src/client/pages/")!;
    expect(pages).toMatchObject({ read: 2, write: 2, source: "adjusted", defaultRead: 3, defaultWrite: 3, locked: false });
    const assets = rows.find((r) => r.pattern === "assets/")!;
    expect(assets).toMatchObject({ read: 3, write: 3, source: "custom", defaultRead: null, group: "Eigen regels" });
    const worker = rows.find((r) => r.pattern === "src/worker/")!;
    expect(worker).toMatchObject({ read: 1, write: 1, source: "default", locked: true });
    expect(rows.filter((r) => r.source === "default")).toHaveLength(DEFAULT_FILE_RULES.length - 1);
  });

  it("ignores a stored rule that targets a locked default (the engine floor wins anyway)", () => {
    const rows = describeRules([{ pattern: "src/worker/", read: 3, write: 3 }, { pattern: "assets/", read: 3, write: 3 }]);
    expect(rows.find((r) => r.pattern === "src/worker/")).toMatchObject({ read: 1, write: 1, source: "default", locked: true });
  });

  it("explains one path for all three roles", () => {
    const e = explainPath("src/client/pages/Login.tsx", []);
    expect(e).toMatchObject({ read: 2, write: 2, decidedBy: "src/client/pages/Login.tsx", source: "default", locked: false });
    expect(e.roles).toEqual({
      owner: { open: true, change: true },
      admin: { open: true, change: true },
      developer: { open: false, change: false },
    });
    const w = explainPath("src/worker/index.ts", []);
    expect(w.locked).toBe(true);
    expect(w.roles.admin).toEqual({ open: false, change: false });
    const d = explainPath("docs/security-hardening.md", []);
    expect(d.roles.admin).toEqual({ open: true, change: false });
    const none = explainPath("some/unknown.txt", []);
    expect(none).toMatchObject({ read: 1, write: 1, decidedBy: null, source: "fallback" });
  });
});
