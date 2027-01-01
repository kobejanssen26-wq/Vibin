import { describe, expect, it } from "vitest";
import { layoutDiagram } from "./layout";
import type { DevTable } from "./types";

const table = (name: string, columns: string[], fks: Record<string, string> = {}): DevTable => ({
  name,
  group: "Other",
  columns: columns.map((c, i) => ({ name: c, type: "TEXT", notNull: false, defaultValue: null, pk: i === 0 ? 1 : 0, hidden: false })),
  foreignKeys: Object.entries(fks).map(([column, refTable]) => ({ column, refTable, refColumn: "id", onDelete: "CASCADE" })),
  indexes: [],
  sql: "",
  rows: 0,
  note: null,
});

const users = table("users", ["id", "email"]);
const groups = table("groups", ["id", "name", "creator_id"], { creator_id: "users" });
const members = table("group_members", ["id", "group_id", "user_id", "role"], { group_id: "groups", user_id: "users" });
const tree = table("folders", ["id", "parent_id"], { parent_id: "folders" });
const loopA = table("a", ["id", "b_id"], { b_id: "b" });
const loopB = table("b", ["id", "a_id"], { a_id: "a" });
const all = new Map([users, groups, members, tree, loopA, loopB].map((t) => [t.name, t]));
const opts = { allColumns: false, hideUserLinks: false };

const overlap = (boxes: { x: number; y: number; width: number; height: number; name: string }[]) =>
  boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b) => `${a.name}/${b.name}`));

describe("the database diagram", () => {
  it("draws every table once, without boxes on top of each other, and an arrow per relation", () => {
    const d = layoutDiagram([users, groups, members], all, opts);
    expect(d.boxes.map((b) => b.name).sort()).toEqual(["group_members", "groups", "users"]);
    expect(overlap(d.boxes)).toEqual([]);
    expect(d.edges.map((e) => `${e.from}.${e.column}>${e.to}`).sort()).toEqual(["group_members.group_id>groups", "group_members.user_id>users", "groups.creator_id>users"]);
    // a table sits to the right of what it points to
    const x = (n: string) => d.boxes.find((b) => b.name === n)!.x;
    expect(x("users")).toBeLessThan(x("groups"));
    expect(x("groups")).toBeLessThan(x("group_members"));
  });

  it("shows only the keys unless all columns are asked", () => {
    const keys = layoutDiagram([members], all, opts).boxes.find((b) => b.name === "group_members")!;
    expect(keys.columns.map((c) => c.name)).toEqual(["id", "group_id", "user_id"]);
    expect(keys.more).toBe(1);
    const every = layoutDiagram([members], all, { ...opts, allColumns: true }).boxes.find((b) => b.name === "group_members")!;
    expect(every.columns.map((c) => c.name)).toEqual(["id", "group_id", "user_id", "role"]);
    expect(every.more).toBe(0);
  });

  it("shows a table that only gets pointed at as a faded box", () => {
    const d = layoutDiagram([groups], all, opts);
    expect(d.boxes.find((b) => b.name === "users")).toMatchObject({ outside: true, columns: [] });
  });

  it("can leave out the arrows to users, but not when that table is looked at by itself", () => {
    const d = layoutDiagram([users, groups, members], all, { ...opts, hideUserLinks: true });
    expect(d.edges.map((e) => e.to)).toEqual(["groups"]);
    expect(layoutDiagram([members], all, { ...opts, hideUserLinks: true }).edges.map((e) => e.to).sort()).toEqual(["groups", "users"]);
  });

  it("copes with a table that points to itself and with tables that point to each other", () => {
    expect(layoutDiagram([tree], all, opts).boxes.map((b) => b.name)).toEqual(["folders"]);
    const d = layoutDiagram([loopA, loopB], all, opts);
    expect(d.boxes).toHaveLength(2);
    expect(d.edges).toHaveLength(2);
    expect(overlap(d.boxes)).toEqual([]);
  });
});
