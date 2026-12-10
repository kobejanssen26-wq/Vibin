/**
 * Who may open and who may change which file — the access LEVELS of the File Manager.
 *
 * Every path has a level for OPENING (read) and one for CHANGING (write): the least-privileged role that may do it
 * (1 = only the owner, 2 = owner + beheerder, 3 = owner + beheerder + developer; see FILE_LEVELS in shared/constants).
 * A person may use a path when their rank (owner 1, admin 2, developer 3) is <= its level. Nobody can change what they
 * cannot open, and anything the rules don't mention is owner-only (default-deny, like the admin API).
 *
 * Three layers, all enforced on the server (routes/admin-files.ts):
 *   1. DEFAULT_FILE_RULES below — the baseline, written for this project (the "allerbelangrijkste" files are level 1).
 *   2. LOCKED rules (the keys to the kingdom: login, rights, secrets handling, database, deployment, the admin panel):
 *      nothing can lower them, not a custom rule and not a hand-edited setting. This keeps the owner on top.
 *   3. The owner's own adjustments (CustomRule, stored as JSON in system_settings, edited on the "File access" page).
 *
 * Files that hold secrets (.env, keys, …) are hidden from everybody, owner included, by isSensitivePath() — that is
 * a separate, stricter rule and not part of this table.
 */
import { fileRank, type FileLevel } from "@shared/constants";
import { isSensitivePath, normalizeRepoPath } from "./repo-files";

export interface FileRule {
  /** `folder/` (that folder and everything in it), `exact/file.ext`, or — defaults only, root files — `*.config.*`. */
  pattern: string;
  read: FileLevel;
  write: FileLevel;
  /** Locked rules can never be made less strict, by anyone. */
  locked?: boolean;
  group: string;
  title: string;
  note?: string;
}

/** What the owner can store: just the pattern and the two levels. */
export interface CustomRule {
  pattern: string;
  read: FileLevel;
  write: FileLevel;
}

/** What anything no rule mentions gets: only the owner (default-deny). */
export const FALLBACK_LEVELS: { read: FileLevel; write: FileLevel } = { read: 1, write: 1 };
export const MAX_CUSTOM_RULES = 200;

const L = (read: FileLevel, write: FileLevel = read) => ({ read, write });

/* ----------------------------------------------------------------------------------------------------------------
 * The baseline. Level 1 = only the owner. Level 2 = + beheerders. Level 3 = + developers.
 * -------------------------------------------------------------------------------------------------------------- */
export const DEFAULT_FILE_RULES: readonly FileRule[] = [
  // ---- level 1, LOCKED: the keys to the kingdom
  { pattern: "src/worker/", ...L(1), locked: true, group: "Server en beveiliging", title: "De server", note: "Inloggen, rechten, database-logica, e-mail: alles wat achter de schermen draait." },
  { pattern: "src/shared/", ...L(1), locked: true, group: "Server en beveiliging", title: "Rollen en rechten", note: "Hier staat vastgelegd wie wat mag." },
  { pattern: "src/client/admin/", ...L(1), locked: true, group: "Het beheerpaneel", title: "De schermen van het beheerpaneel" },
  { pattern: "migrations/", ...L(1), locked: true, group: "Database en scripts", title: "Databasestructuur" },
  { pattern: "seed/", ...L(1), locked: true, group: "Database en scripts", title: "Startgegevens van de database" },
  { pattern: "scripts/", ...L(1), locked: true, group: "Database en scripts", title: "Hulpscripts", note: "Draaien op jouw computer: daarom alleen voor jou." },
  { pattern: "brand/build-brand.mjs", ...L(1), locked: true, group: "Database en scripts", title: "Script dat de logo's maakt" },
  { pattern: ".github/", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Automatische controle en uitrol" },
  { pattern: "deploy.bat", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Live zetten" },
  { pattern: "wrangler.jsonc", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Instellingen van Cloudflare" },
  { pattern: "package.json", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Gebruikte bibliotheken" },
  { pattern: "package-lock.json", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Exacte versies van de bibliotheken" },
  { pattern: "index.html", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Startpagina van de app (welke scripts laden)" },
  { pattern: "*.config.*", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Bouw- en controle-instellingen (vite, eslint, …)" },
  { pattern: "tsconfig*.json", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Instellingen van de programmeertaal" },
  { pattern: ".gitignore", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Wat niet in de repository hoort" },
  { pattern: ".gitattributes", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Regeleinden en bestandsinstellingen" },
  { pattern: "CLAUDE.md", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Werkafspraken" },
  { pattern: "SECURITY.md", ...L(1), locked: true, group: "Uitrol en instellingen", title: "Beveiligingsbeleid" },
  { pattern: "public/_headers", ...L(1), locked: true, group: "Server en beveiliging", title: "Beveiligingskoppen van de pagina's" },
  { pattern: "public/_redirects", ...L(1), locked: true, group: "Server en beveiliging", title: "Doorverwijzingen" },
  { pattern: "public/sw.js", ...L(1), locked: true, group: "Server en beveiliging", title: "Service worker (draait in elke browser)" },
  { pattern: "public/.well-known/", ...L(1), locked: true, group: "Server en beveiliging", title: "Beveiligingscontact en app-koppelingen" },

  // ---- level 1, adjustable
  { pattern: "src/client/lib/", ...L(1), group: "De app: onderdelen", title: "Hoe de app met de server praat", note: "Inloggen, aanvragen, bijhouden van gebruik." },
  { pattern: "src/client/main.tsx", ...L(1), group: "De app: onderdelen", title: "Opstarten van de app" },
  { pattern: "src/client/App.tsx", ...L(1), group: "De app: onderdelen", title: "Welke pagina waar staat" },
  { pattern: "docs/security-hardening.md", ...L(2, 1), group: "Documentatie", title: "Hoe de site beveiligd is", note: "Beheerders mogen het lezen, alleen jij past het aan." },
  { pattern: "docs/developer-access.md", ...L(2, 1), group: "Documentatie", title: "Hoe rollen en bestandsrechten werken", note: "Beheerders mogen het lezen, alleen jij past het aan." },
  { pattern: "documents/contracts/", ...L(1), group: "Documenten", title: "Contracten", note: "Overeenkomsten met commerciële afspraken." },

  // ---- level 2: owner + beheerders
  { pattern: "src/client/lib/i18n.tsx", ...L(2), group: "Teksten en publieke bestanden", title: "Alle teksten en vertalingen in de app" },
  { pattern: "src/client/pages/Legal.tsx", ...L(2), group: "Teksten en publieke bestanden", title: "Privacy- en voorwaardentekst in de app" },
  // The screens where people type a password: a slip here could leak logins, so they sit one step above the other pages.
  { pattern: "src/client/pages/Login.tsx", ...L(2), group: "Inloggen en account", title: "Inlogscherm", note: "Hier typen mensen hun wachtwoord." },
  { pattern: "src/client/pages/Signup.tsx", ...L(2), group: "Inloggen en account", title: "Account maken" },
  { pattern: "src/client/pages/ForgotPassword.tsx", ...L(2), group: "Inloggen en account", title: "Wachtwoord vergeten" },
  { pattern: "src/client/pages/ResetPassword.tsx", ...L(2), group: "Inloggen en account", title: "Nieuw wachtwoord instellen" },
  { pattern: "src/client/pages/VerifyEmail.tsx", ...L(2), group: "Inloggen en account", title: "E-mailadres bevestigen" },
  { pattern: "src/client/pages/authLayout.tsx", ...L(2), group: "Inloggen en account", title: "Opmaak van de inlogschermen" },
  { pattern: "src/client/pages/Profile.tsx", ...L(2), group: "Inloggen en account", title: "Profiel (wachtwoord wijzigen, account verwijderen)" },
  { pattern: "public/", ...L(2), group: "Teksten en publieke bestanden", title: "Logo's, iconen, robots.txt, sitemap" },
  { pattern: "brand/", ...L(2), group: "Teksten en publieke bestanden", title: "Merkbestanden (logo's, kleuren)" },
  { pattern: "docs/", ...L(2), group: "Documentatie", title: "Documentatie" },
  { pattern: "README.md", ...L(2), group: "Documentatie", title: "Uitleg van het project" },
  { pattern: "CONTRIBUTING.md", ...L(2), group: "Documentatie", title: "Hoe je meewerkt" },
  { pattern: "documents/", ...L(2), group: "Documenten", title: "Documenten (beleid, bedrijfsgegevens)" },

  // ---- level 3: owner + beheerders + developers
  { pattern: "src/client/pages/", ...L(3), group: "De app: onderdelen", title: "De pagina's van de app" },
  { pattern: "src/client/components/", ...L(3), group: "De app: onderdelen", title: "Bouwstenen van de pagina's" },
  { pattern: "src/client/index.css", ...L(3), group: "De app: onderdelen", title: "Opmaak" },
  { pattern: "tests/", ...L(3), group: "Tests", title: "Automatische tests" },
  { pattern: "documents/letters/", ...L(3), group: "Documenten", title: "Brieven en e-mails (sjablonen)" },
];

/* ---------------------------------------------------------------------------------------------------------------- *
 * pattern matching
 * -------------------------------------------------------------------------------------------------------------- */

type Kind = "folder" | "exact" | "glob";

function kindOf(pattern: string): Kind {
  if (pattern.endsWith("/")) return "folder";
  return pattern.includes("*") ? "glob" : "exact";
}

const globRe = new Map<string, RegExp>();
function globToRe(pattern: string): RegExp {
  let re = globRe.get(pattern);
  if (!re) {
    re = new RegExp(`^${pattern.toLowerCase().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`);
    globRe.set(pattern, re);
  }
  return re;
}

function matches(pattern: string, lowerPath: string): boolean {
  switch (kindOf(pattern)) {
    case "folder": {
      const dir = pattern.slice(0, -1).toLowerCase();
      return lowerPath === dir || lowerPath.startsWith(`${dir}/`);
    }
    case "exact":
      return lowerPath === pattern.toLowerCase();
    case "glob":
      // `*` stands for any run of characters inside ONE path segment, so `*.config.*` only ever means root files.
      return globToRe(pattern).test(lowerPath);
  }
}

/** Higher = more specific. A file rule beats a folder rule; a longer folder beats a shorter one. */
function specificity(pattern: string): number {
  const k = kindOf(pattern);
  return (k === "exact" ? 3000 : k === "glob" ? 2000 : 1000) + pattern.replace(/\*/g, "").length;
}

const lockedRules = DEFAULT_FILE_RULES.filter((r) => r.locked);

export interface ResolvedLevels {
  read: FileLevel;
  write: FileLevel;
  /** the rule that decided (null = nothing matched: the default-deny fallback) */
  pattern: string | null;
  source: "custom" | "default" | "fallback";
  /** true when a locked rule covers this path (it can never be made less strict) */
  locked: boolean;
}

interface Candidate {
  pattern: string;
  read: FileLevel;
  write: FileLevel;
  source: "custom" | "default";
  score: number;
}

/** The levels that apply to `path` (a clean repository-relative path, see normalizeRepoPath). */
export function resolveFileLevels(path: string, custom: readonly CustomRule[] = []): ResolvedLevels {
  const p = path.toLowerCase();
  let best: Candidate | undefined;
  // The owner's own rules are looked at first and only a STRICTLY more specific rule replaces the pick, so on a
  // tie (same pattern) the owner's adjustment wins over the shipped default.
  const pool: Candidate[] = [
    ...custom.map((c): Candidate => ({ pattern: c.pattern, read: c.read, write: c.write, source: "custom", score: 0 })),
    ...DEFAULT_FILE_RULES.map((d): Candidate => ({ pattern: d.pattern, read: d.read, write: d.write, source: "default", score: 0 })),
  ];
  for (const cand of pool) {
    if (!matches(cand.pattern, p)) continue;
    const score = specificity(cand.pattern);
    if (!best || score > best.score) best = { ...cand, score };
  }

  let read: FileLevel = best ? best.read : FALLBACK_LEVELS.read;
  let write: FileLevel = best ? best.write : FALLBACK_LEVELS.write;
  // The floor: whatever the best match says, a covering locked rule can only make it stricter.
  let locked = false;
  for (const l of lockedRules) {
    if (matches(l.pattern, p)) {
      locked = true;
      read = Math.min(read, l.read) as FileLevel;
      write = Math.min(write, l.write) as FileLevel;
    }
  }
  write = Math.min(write, read) as FileLevel; // you can't change what you can't open
  return { read, write, pattern: best ? best.pattern : null, source: best ? best.source : "fallback", locked };
}

/* ---------------------------------------------------------------------------------------------------------------- *
 * decisions for one person
 * -------------------------------------------------------------------------------------------------------------- */

/** May a person with this role open `path`? (Secret files are hidden for everybody — checked elsewhere.) */
export function canOpen(role: unknown, path: string, custom: readonly CustomRule[] = []): boolean {
  return fileRank(role) <= resolveFileLevels(path, custom).read;
}

export function canChange(role: unknown, path: string, custom: readonly CustomRule[] = []): boolean {
  return fileRank(role) <= resolveFileLevels(path, custom).write;
}

/**
 * Is this folder worth showing to that role? Yes when the folder itself is open to them, or when there is
 * something inside they may open (so a developer sees `src` → `client` → `pages` but never `src/worker`).
 */
export function canSeeFolder(role: unknown, dir: string, custom: readonly CustomRule[] = []): boolean {
  const rank = fileRank(role);
  if (rank === 1 || dir === "") return rank <= 3;
  if (rank > 3) return false;
  if (canOpen(role, dir, custom)) return true;
  const d = dir.toLowerCase();
  for (const pattern of [...custom.map((c) => c.pattern), ...DEFAULT_FILE_RULES.map((r) => r.pattern)]) {
    if (kindOf(pattern) === "glob") continue;
    const target = pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
    if (target.toLowerCase().startsWith(`${d}/`) && canOpen(role, target, custom)) return true;
  }
  return false;
}

/* ---------------------------------------------------------------------------------------------------------------- *
 * the owner's adjustments: validation, storage, overview
 * -------------------------------------------------------------------------------------------------------------- */

const isLevel = (v: unknown): v is FileLevel => v === 1 || v === 2 || v === 3;

export type RulesCheck = { ok: true; rules: CustomRule[] } | { ok: false; error: string };

/** Validate what the owner submits. Returns clean rules (patterns tidied, write clamped to read, sorted). */
export function validateCustomRules(input: unknown): RulesCheck {
  if (!Array.isArray(input)) return { ok: false, error: "Een lijst met regels was verwacht." };
  if (input.length > MAX_CUSTOM_RULES) return { ok: false, error: `Maximaal ${MAX_CUSTOM_RULES} eigen regels.` };
  const seen = new Set<string>();
  const out: CustomRule[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "Elke regel moet een pad en twee niveaus hebben." };
    const { pattern, read, write } = raw as Record<string, unknown>;
    if (typeof pattern !== "string") return { ok: false, error: "Elke regel heeft een pad nodig." };
    if (!isLevel(read) || !isLevel(write)) return { ok: false, error: `Ongeldig niveau bij "${pattern}" (1, 2 of 3).` };
    const folder = pattern.trim().endsWith("/");
    const clean = normalizeRepoPath(pattern.trim());
    if (clean === null || clean === "") return { ok: false, error: `"${pattern}" is geen geldig pad (zo: map/ of map/bestand.txt).` };
    if (isSensitivePath(clean)) return { ok: false, error: `"${pattern}" is een geheim bestand en blijft voor iedereen verborgen.` };
    const norm = folder ? `${clean}/` : clean;
    const key = norm.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `"${norm}" staat er twee keer in.` };
    seen.add(key);
    // Nothing inside a locked area may be loosened: the owner stays on top.
    const lockedCover = lockedRules.find((l) => matches(l.pattern, clean.toLowerCase()));
    if (lockedCover) {
      return { ok: false, error: `"${norm}" valt onder "${lockedCover.pattern}", dat is vergrendeld: alleen jij mag daar komen en dat kan niet worden aangepast.` };
    }
    out.push({ pattern: norm, read, write: Math.min(write, read) as FileLevel });
  }
  out.sort((a, b) => a.pattern.localeCompare(b.pattern));
  return { ok: true, rules: out };
}

/** The stored setting -> rules. Anything unreadable falls back to NO custom rules (= the strict defaults). */
export function parseStoredRules(raw: string | null | undefined): CustomRule[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { rules?: unknown };
    const checked = validateCustomRules(parsed.rules);
    return checked.ok ? checked.rules : [];
  } catch {
    return [];
  }
}

export function serializeRules(rules: readonly CustomRule[]): string {
  return JSON.stringify({ v: 1, rules });
}

export interface RuleRow {
  pattern: string;
  group: string;
  title: string;
  note: string | null;
  read: FileLevel;
  write: FileLevel;
  locked: boolean;
  /** "default" = as shipped, "adjusted" = a default the owner changed, "custom" = a rule the owner added */
  source: "default" | "adjusted" | "custom";
  defaultRead: FileLevel | null;
  defaultWrite: FileLevel | null;
}

/** Everything the "File access" page lists: the defaults (with the owner's changes applied) and the owner's own rules. */
export function describeRules(custom: readonly CustomRule[]): RuleRow[] {
  const byPattern = new Map(custom.map((c) => [c.pattern.toLowerCase(), c]));
  const used = new Set<string>();
  const rows: RuleRow[] = DEFAULT_FILE_RULES.map((d) => {
    const c = d.locked ? undefined : byPattern.get(d.pattern.toLowerCase());
    if (c) used.add(c.pattern.toLowerCase());
    return {
      pattern: d.pattern,
      group: d.group,
      title: d.title,
      note: d.note ?? null,
      read: c?.read ?? d.read,
      write: c?.write ?? d.write,
      locked: !!d.locked,
      source: c ? "adjusted" : "default",
      defaultRead: d.read,
      defaultWrite: d.write,
    };
  });
  for (const c of custom) {
    if (used.has(c.pattern.toLowerCase())) continue;
    rows.push({
      pattern: c.pattern,
      group: "Eigen regels",
      title: kindOf(c.pattern) === "folder" ? "Eigen map" : "Eigen bestand",
      note: null,
      read: c.read,
      write: c.write,
      locked: false,
      source: "custom",
      defaultRead: null,
      defaultWrite: null,
    });
  }
  return rows;
}

/** For the "test a path" box: what each role may do with one path. */
export function explainPath(path: string, custom: readonly CustomRule[]) {
  const lv = resolveFileLevels(path, custom);
  const roles = ["owner", "admin", "developer"] as const;
  return {
    path,
    read: lv.read,
    write: lv.write,
    decidedBy: lv.pattern,
    source: lv.source,
    locked: lv.locked,
    roles: Object.fromEntries(roles.map((r) => [r, { open: fileRank(r) <= lv.read, change: fileRank(r) <= lv.write }])) as Record<
      (typeof roles)[number],
      { open: boolean; change: boolean }
    >,
  };
}
