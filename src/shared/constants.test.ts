import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_CATEGORIES, RETIRED_CATEGORY_IDS, SUBCATEGORIES, SUBCATEGORY_ICON, YOUNGEST_AGE_OPTIONS , nearThreshold } from "./constants";

/** The catalogue taxonomy lives in scripts/catalogue/taxonomy.py (the clean-up reads it); the app has its own copy. They must say the same. */
function taxonomy(): Record<string, { category: string; icon: string }> {
  const src = fs.readFileSync(path.resolve(process.cwd(), "scripts/catalogue/taxonomy.py"), "utf8");
  const block = /^SUBS = \{([\s\S]*?)^\}/m.exec(src)![1]!;
  const out: Record<string, { category: string; icon: string }> = {};
  for (const m of block.matchAll(/^\s*"([^"]+)":\s*\("([a-z_]+)",\s*"([^"]+)"\)/gm)) out[m[1]!] = { category: m[2]!, icon: m[3]! };
  return out;
}

describe("the clean catalogue taxonomy", () => {
  const tax = taxonomy();

  it("is read from the python file (guards the regex above)", () => {
    expect(Object.keys(tax).length).toBeGreaterThan(40);
  });

  it("is the same list in the app as in scripts/catalogue/taxonomy.py", () => {
    const app: Record<string, string> = {};
    for (const [cat, subs] of Object.entries(SUBCATEGORIES)) for (const s of subs) app[s] = cat;
    expect(app).toEqual(Object.fromEntries(Object.entries(tax).map(([k, v]) => [k, v.category])));
  });

  it("has an icon in the app for every subcategory, the same as in the python file", () => {
    for (const [name, v] of Object.entries(tax)) expect(SUBCATEGORY_ICON[name], name).toBe(v.icon);
  });

  it("only uses categories that are offered (never a retired one)", () => {
    const offered = ACTIVITY_CATEGORIES.map((c) => c.id).filter((id) => !RETIRED_CATEGORY_IDS.includes(id));
    for (const cat of Object.keys(SUBCATEGORIES)) expect(offered, cat).toContain(cat);
    for (const cat of offered) expect(SUBCATEGORIES[cat]?.length ?? 0, cat).toBeGreaterThan(0);
  });

  it("keeps the retired categories valid (old votes and saved filters still use them)", () => {
    for (const id of RETIRED_CATEGORY_IDS) expect(ACTIVITY_CATEGORIES.some((c) => c.id === id), id).toBe(true);
  });

  it("has no duplicate subcategory names", () => {
    const all = Object.values(SUBCATEGORIES).flat();
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("who's coming", () => {
  it("offers ascending ages, and every age a place can ask for fits one of them", () => {
    expect([...YOUNGEST_AGE_OPTIONS]).toEqual([...YOUNGEST_AGE_OPTIONS].sort((a, b) => a - b));
    expect(YOUNGEST_AGE_OPTIONS.at(-1)).toBe(18);
  });
});

describe("almost a match", () => {
  it("needs ceil(0.6 × members), never for two", () => {
    expect([2, 3, 4, 5, 6, 8, 10].map(nearThreshold)).toEqual([null, 2, 3, 3, 4, 5, 6]);
  });
});
