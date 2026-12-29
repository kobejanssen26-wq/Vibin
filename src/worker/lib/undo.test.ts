import { describe, expect, it } from "vitest";
import { diffSnapshots, parseDescriptor, previewUndo, UNDO_TABLES } from "./undo";

describe("diffSnapshots", () => {
  it("keeps only what changed, as before and after", () => {
    const d = diffSnapshots("activities", "a1", { title: "Old", city: "Gent", active: 1 }, { title: "New", city: "Gent", active: 0 });
    expect(d).toEqual({ kind: "fields", table: "activities", id: "a1", before: { title: "Old", active: 1 }, after: { title: "New", active: 0 } });
  });
  it("is null when nothing changed, or a row is missing", () => {
    expect(diffSnapshots("activities", "a1", { title: "Same" }, { title: "Same" })).toBeNull();
    expect(diffSnapshots("activities", "a1", null, { title: "x" })).toBeNull();
    expect(diffSnapshots("activities", "a1", { title: "x" }, null)).toBeNull();
  });
  it("does not keep a change too big to store", () => {
    expect(diffSnapshots("activities", "a1", { description: "x".repeat(40_000) }, { description: "y".repeat(40_000) })).toBeNull();
  });
  it("tells a value that became null from one that stayed", () => {
    const d = diffSnapshots("partner_companies", "c1", { archived_at: null }, { archived_at: 1700000000 });
    expect(d).toMatchObject({ before: { archived_at: null }, after: { archived_at: 1700000000 } });
  });
});

describe("parseDescriptor (a descriptor read back from the log is checked again, because it runs SQL)", () => {
  const good = { kind: "fields", table: "activities", id: "a1", before: { title: "Old" }, after: { title: "New" } };
  it("accepts a good one", () => {
    expect(parseDescriptor(good)).toEqual(good);
    expect(parseDescriptor({ kind: "storage.restore", type: "file", id: "f1" })).toEqual({ kind: "storage.restore", type: "file", id: "f1" });
    expect(parseDescriptor({ kind: "storage.rename", type: "folder", id: "f1", from: "A", to: "B" })).toMatchObject({ kind: "storage.rename" });
    expect(parseDescriptor({ kind: "storage.move", type: "file", id: "f1", fromId: "x", toId: "y" })).toMatchObject({ kind: "storage.move" });
  });
  it("refuses a table that is not on the list", () => {
    for (const table of ["users", "audit_log", "admin_sessions", "credentials", "sqlite_master", "activities; DROP TABLE users", "__proto__", "constructor"]) {
      expect(parseDescriptor({ ...good, table }), table).toBeNull();
    }
  });
  it("refuses a column that is not allowed or not a plain name", () => {
    for (const col of ["id", "created_at", "updated_at", "title; DROP TABLE x", "title = 1 --", "Title", "", "a".repeat(60)]) {
      expect(parseDescriptor({ ...good, before: { [col]: "x" }, after: { [col]: "y" } }), col).toBeNull();
    }
    // a table with an explicit column list refuses everything else
    expect(parseDescriptor({ kind: "fields", table: "signups", id: "s1", before: { email: "x" }, after: { email: "y" } })).toBeNull();
    expect(parseDescriptor({ kind: "fields", table: "developer_access", id: "u1", before: { invited_by: "x" }, after: { invited_by: "y" } })).toBeNull();
    expect(parseDescriptor({ kind: "fields", table: "signups", id: "s1", before: { status: "new" }, after: { status: "handled" } })).not.toBeNull();
  });
  it("refuses values that are not plain, mismatched columns and empty changes", () => {
    expect(parseDescriptor({ ...good, before: { title: { x: 1 } } })).toBeNull();
    expect(parseDescriptor({ ...good, after: { title: ["a"] } })).toBeNull();
    expect(parseDescriptor({ ...good, after: { city: "x" } })).toBeNull();
    expect(parseDescriptor({ ...good, before: {}, after: {} })).toBeNull();
    expect(parseDescriptor({ ...good, id: "" })).toBeNull();
    expect(parseDescriptor({ ...good, id: "x".repeat(200) })).toBeNull();
  });
  it("refuses everything that is not a descriptor", () => {
    for (const v of [null, undefined, 5, "x", [], {}, { kind: "sql", sql: "DROP TABLE users" }, { kind: "storage.restore", type: "bucket", id: "f" }, { kind: "storage.move", type: "file", id: "f", fromId: 1, toId: 2 }]) {
      expect(parseDescriptor(v), JSON.stringify(v)).toBeNull();
    }
  });
  it("only has tables with a key column and no secret-looking columns in a whitelist", () => {
    for (const [name, rule] of Object.entries(UNDO_TABLES)) {
      expect(typeof rule.key, name).toBe("string");
      for (const col of ("only" in rule ? rule.only : []) as readonly string[]) expect(col, name).not.toMatch(/pass|secret|token|hash|key/i);
    }
  });
});

describe("previewUndo", () => {
  it("shows what is there now and what it would become, cut short", () => {
    const p = previewUndo({ kind: "fields", table: "activities", id: "a", before: { title: "Old", description: "x".repeat(300) }, after: { title: "New", description: "" } });
    expect(p[0]).toEqual({ field: "title", from: "New", to: "Old" });
    expect(p[1]!.from).toBe("—");
    expect(p[1]!.to.length).toBeLessThanOrEqual(120);
  });
  it("describes a rename", () => {
    expect(previewUndo({ kind: "storage.rename", type: "file", id: "f", from: "a.pdf", to: "b.pdf" })).toEqual([{ field: "name", from: "b.pdf", to: "a.pdf" }]);
  });
});
