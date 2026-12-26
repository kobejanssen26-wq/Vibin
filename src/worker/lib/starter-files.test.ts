import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { MAX_FILE_BYTES, STANDARD_TREE, classify, cleanName, contentMatches, nameKey } from "./doc-store";
import { STARTER_FILES, starterAssetPath, svgActiveContentOf } from "./starter-files-check";

describe("starter files (the files VIBIN already has, offered in Bestanden)", () => {
  it("every listed file exists in the repository and is not empty", () => {
    for (const f of STARTER_FILES) {
      expect(fs.existsSync(f.from), f.from).toBe(true);
      expect(fs.statSync(f.from).size, f.from).toBeGreaterThan(0);
    }
  });
  it("every file lands in a folder that exists in the standard tree", () => {
    const keys = new Set(STANDARD_TREE.map((n) => n.key));
    for (const f of STARTER_FILES) expect(keys.has(f.folder), `${f.name} -> ${f.folder}`).toBe(true);
  });
  it("names are clean (the store would keep them exactly), unique per folder, and of an allowed type", () => {
    const seen = new Set<string>();
    for (const f of STARTER_FILES) {
      expect(cleanName(f.name, { keepExtension: true }), f.name).toBe(f.name);
      const key = `${f.folder}|${nameKey(f.name)}`;
      expect(seen.has(key), `double: ${key}`).toBe(false);
      seen.add(key);
      expect(classify(f.name).ok, f.name).toBe(true);
    }
  });
  it("the content matches the type, no file is too big, and the whole set is small", () => {
    let total = 0;
    for (const f of STARTER_FILES) {
      const bytes = new Uint8Array(fs.readFileSync(f.from));
      total += bytes.length;
      expect(bytes.length, f.from).toBeLessThanOrEqual(MAX_FILE_BYTES);
      const verdict = classify(f.name);
      if (verdict.ok) expect(contentMatches(verdict.kind.sniff, bytes), `${f.name} looks like a .${verdict.ext}`).toBe(true);
    }
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });
  it("the SVG logos carry no script or outside reference (the upload check would refuse them)", () => {
    for (const f of STARTER_FILES.filter((x) => x.from.endsWith(".svg"))) expect(svgActiveContentOf(fs.readFileSync(f.from)), f.from).toBeNull();
  });
  it("nothing secret or personal is on the list", () => {
    for (const f of STARTER_FILES) {
      expect(f.from, f.from).not.toMatch(/\.env|dev\.vars|settings\.local|secret|credential|password|\.pem|\.key$/i);
      expect(f.from.startsWith("/") || f.from.includes(".."), f.from).toBe(false);
    }
  });
  it("the folder the build copies them to is the one the Worker reads from", () => {
    expect(starterAssetPath("brand/x.svg")).toBe("/starter-files/brand/x.svg");
  });
});
