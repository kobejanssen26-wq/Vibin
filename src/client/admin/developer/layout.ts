/**
 * Where the boxes of the database diagram go: a table sits to the right of the tables it points to, so the arrows mostly run one way.
 * Plain geometry, no drawing (layout.test.ts checks it).
 */
import type { DevTable } from "./types";

export const BOX_WIDTH = 210;
export const HEADER_HEIGHT = 30;
export const ROW_HEIGHT = 17;
const GAP_X = 90;
const GAP_Y = 18;
/** A column of boxes taller than this continues in the next column. */
const MAX_COLUMN_HEIGHT = 1300;

export interface BoxColumn {
  name: string;
  type: string;
  pk: boolean;
  fk: boolean;
}
export interface Box {
  name: string;
  rows: number;
  x: number;
  y: number;
  width: number;
  height: number;
  columns: BoxColumn[];
  /** Columns left out ("+3 more"). */
  more: number;
  /** Only shown because something points to it: drawn faded, without columns. */
  outside: boolean;
}
export interface Edge {
  from: string;
  column: string;
  to: string;
  path: string;
}
export interface Diagram {
  boxes: Box[];
  edges: Edge[];
  width: number;
  height: number;
}

export interface DiagramOptions {
  /** Every column, or only the keys. */
  allColumns: boolean;
  /** Leave out the arrows to "users" (almost everything points there, which turns the picture into a knot). */
  hideUserLinks: boolean;
}

export function layoutDiagram(selected: DevTable[], all: Map<string, DevTable>, opts: DiagramOptions): Diagram {
  const inside = new Map(selected.map((t) => [t.name, t]));
  const links = selected.flatMap((t) =>
    t.foreignKeys
      .filter((f) => f.refTable !== t.name && all.has(f.refTable) && !(opts.hideUserLinks && f.refTable === "users" && !(selected.length === 1)))
      .map((f) => ({ from: t.name, column: f.column, to: f.refTable })),
  );
  const names = new Set<string>([...inside.keys(), ...links.map((l) => l.to)]);
  const parents = new Map<string, string[]>([...names].map((n) => [n, []]));
  for (const l of links) parents.get(l.from)!.push(l.to);

  // depth = longest chain of parents; a loop in the relations is cut where it is first seen
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (n: string): number => {
    const known = depth.get(n);
    if (known !== undefined) return known;
    if (visiting.has(n)) return 0;
    visiting.add(n);
    const d = (parents.get(n) ?? []).reduce((max, p) => Math.max(max, depthOf(p) + 1), 0);
    visiting.delete(n);
    depth.set(n, d);
    return d;
  };
  [...names].sort().forEach(depthOf);

  const boxOf = (name: string): Box => {
    const t = all.get(name)!;
    const outside = !inside.has(name);
    const fks = new Set(t.foreignKeys.map((f) => f.column));
    const keep = outside ? [] : t.columns.filter((c) => opts.allColumns || c.pk > 0 || fks.has(c.name));
    const columns = keep.map((c) => ({ name: c.name, type: c.type, pk: c.pk > 0, fk: fks.has(c.name) }));
    const more = outside ? 0 : t.columns.length - columns.length;
    return { name, rows: t.rows, x: 0, y: 0, width: BOX_WIDTH, height: HEADER_HEIGHT + columns.length * ROW_HEIGHT + (more ? ROW_HEIGHT : 0) + (columns.length || more ? 6 : 0), columns, more, outside };
  };

  const boxes = new Map([...names].map((n) => [n, boxOf(n)]));
  const levels: string[][] = [];
  for (const n of names) (levels[depth.get(n)!] ??= []).push(n);

  const order = new Map<string, number>(); // vertical place of a box, used to put children near their parents
  let x = 0;
  let height = 0;
  for (const level of levels.filter(Boolean)) {
    const score = (n: string) => {
      const ps = (parents.get(n) ?? []).filter((p) => order.has(p));
      return ps.length ? ps.reduce((s, p) => s + order.get(p)!, 0) / ps.length : Number.MAX_SAFE_INTEGER;
    };
    level.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
    let y = 0;
    for (const n of level) {
      const b = boxes.get(n)!;
      if (y > 0 && y + b.height > MAX_COLUMN_HEIGHT) {
        x += BOX_WIDTH + GAP_X / 2;
        y = 0;
      }
      b.x = x;
      b.y = y;
      order.set(n, y + b.height / 2);
      y += b.height + GAP_Y;
      height = Math.max(height, y - GAP_Y);
    }
    x += BOX_WIDTH + GAP_X;
  }

  const edges: Edge[] = links.map((l) => {
    const child = boxes.get(l.from)!;
    const parent = boxes.get(l.to)!;
    const i = child.columns.findIndex((c) => c.name === l.column);
    const y1 = child.y + (i < 0 ? HEADER_HEIGHT / 2 : HEADER_HEIGHT + 3 + i * ROW_HEIGHT + ROW_HEIGHT / 2);
    const y2 = parent.y + HEADER_HEIGHT / 2;
    // usually the parent is on the left; when it is not (a loop, or the same column) the arrow goes round on the right
    const leftwards = parent.x + parent.width <= child.x;
    const x1 = leftwards ? child.x : child.x + child.width;
    const x2 = parent.x + parent.width;
    const bend = leftwards ? Math.max(30, (x1 - x2) / 2) : 50;
    const path = leftwards ? `M ${x1} ${y1} C ${x1 - bend} ${y1}, ${x2 + bend} ${y2}, ${x2} ${y2}` : `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 + bend} ${y2}, ${x2} ${y2}`;
    return { ...l, path };
  });

  const width = Math.max(0, ...[...boxes.values()].map((b) => b.x + b.width)) + 60;
  return { boxes: [...boxes.values()], edges, width, height };
}
