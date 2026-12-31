import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NL } from "../i18n-nl";

/**
 * The admin is written in English and shows Dutch through dictionaries (i18n-nl.ts and one file per page in this folder). These checks keep that honest:
 * no English text may mean two different Dutch texts, every {placeholder} must survive the translation, and every text that is wrapped in t()
 * must have a Dutch line (otherwise a Dutch reader suddenly sees English).
 */
const root = path.resolve(process.cwd(), "src/client/admin");
const dir = path.join(root, "i18n-nl");

function files(d: string, out: string[] = []): string[] {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) out.push(p);
  }
  return out;
}

const modules = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && f !== "index.ts" && !f.endsWith(".test.ts"))
  .map((f) => ({ name: f, nl: parseModule(readFileSync(path.join(dir, f), "utf8")) }));

function parseModule(src: string): Record<string, string> {
  const m = src.match(/export const nl[^=]*=\s*(\{[\s\S]*\});/);
  return m ? JSON.parse(m[1]!.replace(/,\s*\}$/, "}")) : {};
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("the Dutch dictionaries of the admin", () => {
  it("never give one English text two different Dutch texts", () => {
    const seen = new Map<string, { nl: string; from: string }>();
    for (const [k, v] of Object.entries(NL)) seen.set(k, { nl: v, from: "i18n-nl.ts" });
    const clashes: string[] = [];
    for (const m of modules) {
      for (const [k, v] of Object.entries(m.nl)) {
        const was = seen.get(k);
        if (was && was.nl !== v) clashes.push(`"${k}": "${was.nl}" (${was.from}) vs "${v}" (${m.name})`);
        else seen.set(k, { nl: v, from: m.name });
      }
    }
    expect(clashes).toEqual([]);
  });

  it("keep every {placeholder} of the English in the Dutch", () => {
    const bad: string[] = [];
    const all = [["i18n-nl.ts", NL] as const, ...modules.map((m) => [m.name, m.nl] as const)];
    for (const [name, dict] of all) for (const [k, v] of Object.entries(dict)) if (placeholders(k) !== placeholders(v)) bad.push(`${name}: "${k}" -> "${v}"`);
    expect(bad).toEqual([]);
  });

  it("have a Dutch line for every text that the screens wrap in t()", () => {
    const merged: Record<string, string> = { ...NL };
    for (const m of modules) Object.assign(merged, m.nl);
    const missing: string[] = [];
    for (const f of files(root)) {
      if (f.startsWith(dir) || f.endsWith("i18n.tsx")) continue;
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(?<![\w.$])t\(\s*"((?:[^"\\\n]|\\.)*)"/g)) {
        const key = JSON.parse(`"${m[1]}"`) as string;
        if (merged[key] === undefined) missing.push(`${path.relative(root, f)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
