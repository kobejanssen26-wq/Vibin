import { describe, expect, it } from "vitest";
import { TABLES, TABLE_NAMES, exportCell, parseValue, planImport, rowRev, sameValue, searchVariants, toShown, type Col, type Resolved } from "./db-admin";

const col = (key: string, o: Partial<Col> = {}): Col => ({ key, label: key, type: "text", editable: false, nullable: false, multiline: false, filter: false, list: false, pk: false, ...o });
const cols: Col[] = [
  col("id", { pk: true }),
  col("title", { editable: true, min: 2, max: 20 }),
  col("note", { editable: true, nullable: true, max: 30 }),
  col("price", { type: "int", editable: true, nullable: true, min: 0, max: 1000 }),
  col("lat", { type: "real", editable: true, nullable: true, min: -90, max: 90, scale: 1e6 }),
  col("band", { type: "enum", editable: true, values: ["free", "0_10", "10_25"] }),
  col("active", { type: "bool", editable: true }),
  col("website", { type: "url", editable: true, nullable: true, max: 80 }),
  col("min_p", { type: "int", editable: true, nullable: true }),
  col("max_p", { type: "int", editable: true, nullable: true }),
  col("created_at", { type: "time" }),
  col("source"), // read-only
];
const tbl = {
  name: "things",
  rule: { label: "Dingen", description: "", list: [], search: [], sort: "id", check: (x: Record<string, unknown>) => (x.min_p != null && x.max_p != null && (x.min_p as number) > (x.max_p as number) ? "min groter dan max" : null) },
  pk: "id",
  cols,
  byKey: new Map(cols.map((c) => [c.key, c])),
  exportCols: [],
  searchCols: [],
  sortCol: "id",
  hasUpdatedAt: false,
} as unknown as Resolved;
const c = (k: string) => tbl.byKey.get(k)!;

describe("parseValue", () => {
  it("text: trims, enforces length, refuses empty when required, empty = NULL when allowed", () => {
    expect(parseValue(c("title"), "  Karting  ")).toEqual({ ok: true, value: "Karting" });
    expect(parseValue(c("title"), "x")).toMatchObject({ ok: false });
    expect(parseValue(c("title"), "x".repeat(21))).toMatchObject({ ok: false });
    expect(parseValue(c("title"), "")).toMatchObject({ ok: false });
    expect(parseValue(c("title"), null)).toMatchObject({ ok: false });
    expect(parseValue(c("note"), "")).toEqual({ ok: true, value: null });
    expect(parseValue(c("note"), "   ")).toEqual({ ok: true, value: null });
  });
  it("text: counts characters, not bytes; removes control characters and line breaks", () => {
    expect(parseValue(c("title"), "🎳".repeat(20))).toMatchObject({ ok: true });
    expect(parseValue(c("title"), "a\u0000b\u0007c")).toEqual({ ok: true, value: "abc" });
    expect(parseValue(c("title"), "one\ntwo")).toEqual({ ok: true, value: "one two" });
  });
  it("numbers: whole numbers only for int, ranges, decimal comma, text that is not a number", () => {
    expect(parseValue(c("price"), "12")).toEqual({ ok: true, value: 12 });
    expect(parseValue(c("price"), 12)).toEqual({ ok: true, value: 12 });
    expect(parseValue(c("price"), "12.0")).toEqual({ ok: true, value: 12 });
    expect(parseValue(c("price"), "12.5")).toMatchObject({ ok: false });
    expect(parseValue(c("price"), "-1")).toMatchObject({ ok: false });
    expect(parseValue(c("price"), "1001")).toMatchObject({ ok: false });
    expect(parseValue(c("price"), "twaalf")).toMatchObject({ ok: false });
    expect(parseValue(c("price"), "1e3")).toMatchObject({ ok: false }); // no exponent notation
    expect(parseValue(c("price"), "")).toEqual({ ok: true, value: null });
    expect(parseValue(c("lat"), "51,2211")).toEqual({ ok: true, value: 51221100 }); // stored in millionths of a degree
    expect(parseValue(c("lat"), 91)).toMatchObject({ ok: false });
  });
  it("enum: exact value or the same word in another case; nothing else", () => {
    expect(parseValue(c("band"), "free")).toEqual({ ok: true, value: "free" });
    expect(parseValue(c("band"), " FREE ")).toEqual({ ok: true, value: "free" });
    expect(parseValue(c("band"), "gratis")).toMatchObject({ ok: false });
    expect(parseValue(c("band"), "'; DROP TABLE users; --")).toMatchObject({ ok: false });
  });
  it("yes/no: ja, nee, 1, 0, true, false, waar, onwaar", () => {
    for (const yes of ["ja", "JA", "1", "true", "Waar", "yes", true, 1]) expect(parseValue(c("active"), yes), String(yes)).toEqual({ ok: true, value: 1 });
    for (const no of ["nee", "0", "false", "onwaar", "no", false, 0]) expect(parseValue(c("active"), no), String(no)).toEqual({ ok: true, value: 0 });
    expect(parseValue(c("active"), "misschien")).toMatchObject({ ok: false });
    expect(parseValue(c("active"), 2)).toMatchObject({ ok: false });
    expect(parseValue(c("active"), "")).toMatchObject({ ok: false });
  });
  it("web address: only http(s) with a real host; never javascript: or data:", () => {
    expect(parseValue(c("website"), "https://example.be/a?b=1")).toMatchObject({ ok: true });
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "ftp://x.be/a", "//x.be", "example.be", "https://localhost", "not a url"]) expect(parseValue(c("website"), bad), bad).toMatchObject({ ok: false });
    expect(parseValue(c("website"), "https://x.be/" + "a".repeat(100))).toMatchObject({ ok: false });
    expect(parseValue(c("website"), "")).toEqual({ ok: true, value: null });
  });
  it("time columns are read-only", () => {
    expect(parseValue(c("created_at"), "2026-01-01")).toMatchObject({ ok: false });
  });
});

describe("values", () => {
  it("shows scaled columns in degrees and leaves the rest alone", () => {
    expect(toShown(c("lat"), 51221100)).toBe(51.2211);
    expect(toShown(c("title"), "x")).toBe("x");
    expect(toShown(c("price"), null)).toBeNull();
  });
  it("compares stored values sensibly", () => {
    expect(sameValue(1, 1.0)).toBe(true);
    expect(sameValue("1", 1)).toBe(true);
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue(null, "")).toBe(false);
    expect(sameValue("a", "A")).toBe(false);
  });
  it("fingerprints only the columns that may change, and changes when they do", async () => {
    const a = await rowRev(cols, { id: "1", title: "x", source: "osm" });
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(await rowRev(cols, { id: "1", title: "x", source: "other source" })).toBe(a); // a read-only column does not matter
    expect(await rowRev(cols, { id: "1", title: "y", source: "osm" })).not.toBe(a);
  });
  it("search words cover the way people type names", () => {
    expect(searchVariants("école")).toEqual(["école", "École"]);
    expect(searchVariants("GENT")).toEqual(["GENT", "gent", "Gent"]);
    expect(searchVariants("x".repeat(100))[0]!.length).toBe(60);
  });
});

describe("the table list itself", () => {
  it("only offers known tables, none of the secret ones", () => {
    for (const secret of ["admin_sessions", "admin_totp", "admin_recovery_codes", "credentials", "credential_access_log", "email_tokens", "push_tokens", "developer_invites", "doc_file_chunks", "messages", "d1_migrations", "db_changes", "db_change_sets"]) {
      expect(TABLE_NAMES, secret).not.toContain(secret);
    }
    expect(TABLE_NAMES).toContain("activities");
  });
  it("hides passwords and raw config, and never lets an id or a timestamp be edited", () => {
    expect(TABLES.users!.hidden).toContain("password_hash");
    expect(TABLES.providers!.hidden).toContain("config");
    for (const [name, rule] of Object.entries(TABLES)) {
      for (const [key, o] of Object.entries(rule.columns ?? {})) {
        if (o.editable) {
          expect(key, `${name}.${key}`).not.toBe("id");
          expect(key, `${name}.${key}`).not.toMatch(/_at$/);
          expect(o.type === "time", `${name}.${key}`).toBe(false);
          if (o.type === "enum") expect(o.values?.length, `${name}.${key}`).toBeGreaterThan(0);
          if (o.type === "text" || o.type === undefined || o.type === "url") expect(o.max, `${name}.${key} needs a length limit`).toBeDefined();
        }
      }
    }
  });
  it("tables with personal data cannot be exported; no table that holds people's data can be edited", () => {
    for (const name of ["users", "profiles", "groups", "matches", "plans", "support_tickets", "reports", "audit_log", "system_settings"]) {
      expect(TABLES[name]!.exportable, name).not.toBe(true);
      expect(Object.values(TABLES[name]!.columns ?? {}).some((o) => o.editable), `${name} must be read-only`).toBe(false);
    }
  });
  it("the sensitive owner-only revenue columns of activities are shown but not editable", () => {
    for (const k of ["monetization_type", "commission_type", "commission_rate", "commission_status", "provider_id", "source"]) expect(TABLES.activities!.columns![k]!.editable, k).toBeFalsy();
  });
});

describe("planImport (what would an Excel file change?)", () => {
  const cur = (rows: Record<string, unknown>[]) => new Map(rows.map((r) => [String(r.id), r]));
  const base = { id: "a1", title: "Karting", note: "oud", price: 1000, lat: 51221100, band: "free", active: 1, website: null, min_p: 2, max_p: 8, created_at: 1, source: "osm" };
  const base2 = { ...base, id: "a2", title: "Bowling", price: 500 };
  const current = cur([base, base2]);
  const revs = new Map([["a1", "rev-a1"], ["a2", "rev-a2"]]);
  const header = ["id", "title", "note", "price", "lat", "band", "active", "website", "min_p", "max_p", "created_at", "source", "_rev"];
  const rowOf = (r: Record<string, unknown>, rev: string) => [String(r.id), String(r.title), r.note as string, String(r.price), String(51.2211), String(r.band), "ja", null, "2", "8", "1970-01-01", String(r.source), rev];

  it("an untouched export changes nothing", () => {
    const p = planImport(tbl, [header, rowOf(base, "rev-a1"), rowOf(base2, "rev-a2")], current, revs);
    expect(p.fileProblem).toBeNull();
    expect(p.changes).toEqual([]);
    expect(p.counts).toMatchObject({ rows: 2, unchanged: 2, updates: 0, errors: 0, conflicts: 0 });
  });
  it("finds the changed cells, with old and new value", () => {
    const row = rowOf(base, "rev-a1");
    row[1] = "Karting Gent";
    row[3] = "950";
    const p = planImport(tbl, [header, row, rowOf(base2, "rev-a2")], current, revs);
    expect(p.counts).toMatchObject({ updates: 1, unchanged: 1 });
    expect(p.changes[0]).toEqual({ rowId: "a1", old: { title: "Karting", price: 1000 }, next: { title: "Karting Gent", price: 950 }, conflict: false });
  });
  it("clearing a cell sets NULL where that is allowed, and is an error where it is not", () => {
    const row = rowOf(base, "rev-a1");
    row[2] = null; // note: nullable
    expect(planImport(tbl, [header, row], current, revs).changes[0]!.next).toEqual({ note: null });
    const row2 = rowOf(base, "rev-a1");
    row2[1] = null; // title: required
    const p = planImport(tbl, [header, row2], current, revs);
    expect(p.counts.errors).toBe(1);
    expect(p.problems[0]!.message).toMatch(/mag niet leeg/);
    expect(p.changes).toEqual([]);
  });
  it("a row with ANY invalid value is refused as a whole (nothing of it is applied)", () => {
    const row = rowOf(base, "rev-a1");
    row[1] = "Nieuw";
    row[3] = "veel";
    const p = planImport(tbl, [header, row], current, revs);
    expect(p.changes).toEqual([]);
    expect(p.problems[0]).toMatchObject({ row: 2, id: "a1" });
    expect(p.problems[0]!.message).toMatch(/geen getal/);
  });
  it("catches missing ids, unknown ids and ids that occur twice", () => {
    const noId = rowOf(base, "rev-a1");
    noId[0] = "";
    const unknown = rowOf({ ...base, id: "zzz" }, "x");
    const dupA = rowOf(base2, "rev-a2");
    const dupB = rowOf(base2, "rev-a2");
    dupA[1] = "Een";
    dupB[1] = "Twee";
    const p = planImport(tbl, [header, noId, unknown, dupA, dupB], current, revs);
    expect(p.changes).toEqual([]);
    expect(p.counts).toMatchObject({ errors: 4, unknown: 1, duplicates: 2 });
    expect(p.problems.map((x) => x.message).join(" ")).toMatch(/geen id[\s\S]*bestaat niet[\s\S]*meerdere keren/);
  });
  it("a row changed in VIBIN since the export is a conflict: listed, never applied", () => {
    const row = rowOf(base, "rev-OLD");
    row[1] = "Karting Gent";
    const p = planImport(tbl, [header, row], current, revs);
    expect(p.counts).toMatchObject({ conflicts: 1, updates: 0 });
    expect(p.changes[0]!.conflict).toBe(true);
  });
  it("read-only columns are ignored (with a warning), unknown columns are ignored, a missing _rev column is warned about", () => {
    const row = rowOf(base, "rev-a1");
    row[11] = "something else"; // source is read-only
    const p = planImport(tbl, [[...header.slice(0, 12), "extra"], [...row.slice(0, 12), "x"]], current, revs);
    expect(p.counts.updates).toBe(0);
    expect(p.warnings.join(" ")).toMatch(/_rev[\s\S]*ontbreekt/);
    expect(p.warnings.join(" ")).toMatch(/alleen-lezen/);
    expect(p.ignoredColumns).toEqual(["extra"]);
  });
  it("an untouched export raises no read-only warning: dates, yes/no and degrees are compared the way they were written", () => {
    const cc2 = cols.concat(col("flag", { type: "bool" }));
    const t2 = { ...tbl, cols: cc2, byKey: new Map(cc2.map((c) => [c.key, c])) } as unknown as Resolved;
    const now = { ...base, flag: 1, created_at: 1766692200 };
    const cur2 = new Map([["a1", now]]);
    const values: Record<string, string | number | null> = { id: "a1", title: "Karting", note: "oud", price: "1000", lat: "51.2211", band: "free", active: "ja", website: null, min_p: "2", max_p: "8", created_at: exportCell(c("created_at"), 1766692200), source: "osm", _rev: "rev-a1", flag: "ja" };
    const rowA = [...header, "flag"].map((k) => (values[k] === undefined || values[k] === null ? null : String(values[k])));
    const p = planImport(t2, [[...header, "flag"], rowA], cur2, new Map([["a1", "rev-a1"]]));
    expect(exportCell(c("created_at"), 1766692200)).toBe("2025-12-25 19:50:00");
    expect(p.warnings.filter((w) => /alleen-lezen/.test(w))).toEqual([]);
    // …but a really edited read-only cell is noticed
    const edited = [...rowA];
    edited[header.indexOf("source")] = "something else";
    expect(planImport(t2, [[...header, "flag"], edited], cur2, new Map([["a1", "rev-a1"]])).warnings.join(" ")).toMatch(/alleen-lezen/);
  });
  it("applies cross-field rules to the row as it would be after the change", () => {
    const row = rowOf(base, "rev-a1");
    row[8] = "20"; // min_p 20 > max_p 8
    const p = planImport(tbl, [header, row], current, revs);
    expect(p.counts.errors).toBe(1);
    expect(p.problems[0]!.message).toMatch(/min groter dan max/);
  });
  it("warns when many values in one column are blanked", () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ ...base, id: `m${i}`, note: "x" }));
    const cc = cur(rows);
    const sheet = [header, ...rows.map((r) => { const x = rowOf(r, "r"); x[2] = null; return x; })];
    const rv = new Map(rows.map((r) => [r.id, "r"]));
    expect(planImport(tbl, sheet, cc, rv).warnings.join(" ")).toMatch(/6 waarden leeggemaakt/);
  });
  it("refuses a file without the id column, with no editable column, with a repeated column, or with no data", () => {
    expect(planImport(tbl, [["title"], ["x"]], current, revs).fileProblem).toMatch(/"id" ontbreekt/);
    expect(planImport(tbl, [["id", "source"], ["a1", "x"]], current, revs).fileProblem).toMatch(/geen enkele kolom/);
    expect(planImport(tbl, [["id", "title", "TITLE"], ["a1", "x", "y"]], current, revs).fileProblem).toMatch(/twee keer/);
    expect(planImport(tbl, [header], current, revs).fileProblem).toMatch(/geen gegevensrijen/);
    expect(planImport(tbl, [], current, revs).fileProblem).toMatch(/leeg/);
  });
  it("blank lines are skipped and header names are matched without regard to case or spaces", () => {
    const row = rowOf(base, "rev-a1");
    row[1] = "Nieuwe naam";
    const p = planImport(tbl, [header.map((h) => ` ${h.toUpperCase()} `), [], row.map(() => null), row, rowOf(base2, "rev-a2")], current, revs);
    expect(p.counts).toMatchObject({ rows: 2, updates: 1, unchanged: 1 });
  });
  it("text that looks like a formula or markup is just text", () => {
    const row = rowOf(base, "rev-a1");
    row[1] = "=HYPERLINK(\"x\")";
    row[2] = "<script>alert(1)</script>";
    const p = planImport(tbl, [header, row], current, revs);
    expect(p.changes[0]!.next).toEqual({ title: '=HYPERLINK("x")', note: "<script>alert(1)</script>" });
  });
});
