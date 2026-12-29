import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The catalogue clean-up SQL is applied to production by hand, so it is held to a short list of what it may do (nothing is ever deleted: rows are hidden,
 * changed in a few columns, or added) and to the limits of D1. See docs/catalogue.md.
 */
const dir = path.resolve(process.cwd(), "data/catalogue/2026-12/sql");
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort() : [];
const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
/** Statements end with ";" at the end of a line (text inside a statement is on one line, so this never cuts a string). */
const statements = (f: string) =>
  read(f)
    .split(/;\s*\n/)
    .map((s) => s.replace(/^(--[^\n]*\n)+/g, "").trim())
    .filter(Boolean);

describe("catalogue clean-up SQL (2026-12)", () => {
  it("is there, in order", () => {
    expect(files).toEqual(["01_backup.sql", "02_hide.sql", "03_update.sql", "04_additions.sql", "05_categories.sql"]);
  });

  it("never deletes, drops or alters anything", () => {
    for (const f of files) {
      for (const s of statements(f)) expect(s, `${f}: ${s.slice(0, 60)}`).not.toMatch(/^\s*(DELETE|DROP|ALTER|TRUNCATE|ATTACH|PRAGMA|CREATE|REPLACE\s+INTO)\b/i);
    }
  });

  it("only does what each file is for", () => {
    const allowed: Record<string, RegExp[]> = {
      "01_backup.sql": [/^INSERT OR IGNORE INTO catalogue_cleanup_backup \(activity_id, batch, before_json, audit_json\)\s+SELECT /],
      "02_hide.sql": [/^UPDATE activities SET active = 0, updated_at = unixepoch\(\) WHERE id IN \(/, /^INSERT OR REPLACE INTO activity_audits \(/],
      "03_update.sql": [
        /^UPDATE activities SET category_id = '[a-z_]+', subcategory = '[^']+', updated_at = unixepoch\(\) WHERE id IN \(/,
        /^UPDATE activities SET min_age = \d+, updated_at = unixepoch\(\) WHERE id IN \(/,
        /^UPDATE activities SET website_url = /,
        /^UPDATE activities SET image_url = /,
        /^UPDATE activities SET short_description = /,
      ],
      "04_additions.sql": [/^INSERT OR IGNORE INTO activities \(/],
      "05_categories.sql": [/^UPDATE activity_categories SET active = 0 WHERE id IN \('nightlife', 'learning', 'other'\)/, /^UPDATE activity_categories SET label = 'Food & drink experiences' WHERE id = 'food_drinks'/],
    };
    for (const f of files) {
      for (const s of statements(f)) expect(allowed[f]!.some((re) => re.test(s)), `${f}: ${s.slice(0, 90)}`).toBe(true);
    }
  });

  it("stays inside what D1 accepts (a statement under 100 KB, a file under 400 KB)", () => {
    for (const f of files) {
      expect(read(f).length, f).toBeLessThan(400_000);
      for (const s of statements(f)) expect(s.length, `${f}: ${s.slice(0, 50)}`).toBeLessThan(100_000);
    }
  });

  it("never hides what is already hidden, nor shows what is hidden", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/SET\s+active\s*=\s*1\b/i);
  });

  it("gives every new activity a photo of its own, a website and a real description", () => {
    const rows = statements("04_additions.sql");
    expect(rows.length).toBeGreaterThan(100);
    const ids = new Set<string>();
    for (const s of rows) {
      const id = /VALUES \('(act_bd-[^']+)'/.exec(s)?.[1];
      expect(id, s.slice(0, 120)).toBeTruthy();
      expect(ids.has(id!), `${id} twice`).toBe(false);
      ids.add(id!);
      expect(s).toMatch(/'https:\/\/[^']+'/); // website and photo
      expect(s).toMatch(/, 0, '\[/); // image_is_generic = 0, then the tags
      expect(s).not.toMatch(/not yet verified/i);
    }
  });

  it("only hides with a reason", () => {
    const audits = statements("02_hide.sql").filter((s) => s.startsWith("INSERT OR REPLACE INTO activity_audits"));
    expect(audits.length).toBeGreaterThan(100);
    for (const s of audits) {
      expect(s).toMatch(/'exclude', 'catalogue_cleanup_2026_12', '(?:[^']|''){12,}', 'high'/);
      expect(s).toMatch(/, 1, [01], '[a-z_]+', 'rules', NULL, unixepoch\(\)\)$/);
    }
  });
});
