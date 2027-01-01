import { useId, useMemo, useRef, useState } from "react";
import { adminLocale, t } from "../i18n";
import { HEADER_HEIGHT, ROW_HEIGHT, layoutDiagram } from "./layout";
import type { DevTable } from "./types";

const MIN_SCALE = 0.35;
const MAX_SCALE = 1.25;
const tool = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50";

/**
 * The relations drawn: one box per table with its keys (or all columns), a line from each foreign key to the table it points to.
 * Point at a box to follow its lines; click it to open the table.
 */
export function Diagram({ tables, all, onPick, allColumns, hideUserLinks, height = "70vh" }: { tables: DevTable[]; all: Map<string, DevTable>; onPick: (name: string) => void; allColumns: boolean; hideUserLinks: boolean; height?: string }) {
  const d = useMemo(() => layoutDiagram(tables, all, { allColumns, hideUserLinks }), [tables, all, allColumns, hideUserLinks]);
  const [hover, setHover] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const frame = useRef<HTMLDivElement>(null);
  const arrow = useId().replace(/[^a-z0-9]/gi, "");
  const near = useMemo(() => {
    const s = new Set<string>();
    if (hover) {
      s.add(hover);
      for (const e of d.edges) {
        if (e.from === hover) s.add(e.to);
        if (e.to === hover) s.add(e.from);
      }
    }
    return s;
  }, [d, hover]);
  const fit = () => setScale(Math.max(MIN_SCALE, Math.min(1, ((frame.current?.clientWidth ?? d.width) - 32) / d.width)));
  const zoom = (by: number) => setScale((s) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round((s + by) * 100) / 100)));

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <button type="button" className={tool} onClick={() => zoom(-0.15)} aria-label={t("Smaller")}>
          −
        </button>
        <span className="w-11 text-center text-xs tabular-nums text-slate-500">{Math.round(scale * 100)}%</span>
        <button type="button" className={tool} onClick={() => zoom(0.15)} aria-label={t("Bigger")}>
          +
        </button>
        <button type="button" className={tool} onClick={fit}>
          {t("Fit width")}
        </button>
        <span className="ml-auto text-xs text-slate-500">{t("{n} tables, {r} relations", { n: d.boxes.filter((b) => !b.outside).length, r: d.edges.length })}</span>
      </div>
      <div ref={frame} className="overflow-auto rounded-md border border-slate-200 bg-slate-50" style={{ maxHeight: height }}>
        <div className="relative m-4" style={{ width: d.width * scale, height: d.height * scale }}>
          <div className="absolute left-0 top-0" style={{ width: d.width, height: d.height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
            <svg width={d.width} height={d.height} className="pointer-events-none absolute left-0 top-0 overflow-visible" aria-hidden="true">
              <defs>
                <marker id={`a${arrow}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0L8 4L0 8z" fill="#94a3b8" />
                </marker>
                <marker id={`b${arrow}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0L8 4L0 8z" fill="#3155ff" />
                </marker>
              </defs>
              {d.edges.map((e) => {
                const on = hover !== null && (e.from === hover || e.to === hover);
                return <path key={`${e.from}.${e.column}.${e.to}`} d={e.path} fill="none" stroke={on ? "#3155ff" : "#cbd5e1"} strokeWidth={on ? 2 : 1.25} opacity={hover && !on ? 0.25 : 1} markerEnd={`url(#${on ? "b" : "a"}${arrow})`} />;
              })}
            </svg>
            {d.boxes.map((b) => (
              <button
                key={b.name}
                type="button"
                onClick={() => onPick(b.name)}
                onMouseEnter={() => setHover(b.name)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(b.name)}
                onBlur={() => setHover(null)}
                className={`absolute flex flex-col overflow-hidden rounded-md border bg-white text-left shadow-sm transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${b.outside ? "border-dashed border-slate-300 bg-slate-100" : "border-slate-300 hover:border-brand-500"} ${hover && !near.has(b.name) ? "opacity-40" : ""}`}
                style={{ left: b.x, top: b.y, width: b.width, height: b.height }}
              >
                <span className={`flex shrink-0 items-center justify-between gap-2 px-2 ${b.outside ? "" : "border-b border-slate-200 bg-slate-100"}`} style={{ height: HEADER_HEIGHT }}>
                  <span className="truncate font-mono text-xs font-semibold text-slate-900">{b.name}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-slate-500">{b.rows.toLocaleString(adminLocale())}</span>
                </span>
                {b.columns.map((c, i) => (
                  <span key={c.name} className="flex shrink-0 items-center justify-between gap-2 px-2 font-mono text-[10.5px]" style={{ height: ROW_HEIGHT, marginTop: i === 0 ? 3 : 0 }}>
                    <span className={`truncate ${c.pk ? "font-semibold text-slate-900" : c.fk ? "text-brand-700" : "text-slate-600"}`}>
                      {c.name}
                      {c.pk && <span className="ml-1 text-[9px] font-bold text-amber-600">PK</span>}
                      {c.fk && <span className="ml-1 text-[9px] font-bold text-brand-500">FK</span>}
                    </span>
                    <span className="shrink-0 text-[9.5px] text-slate-400">{c.type}</span>
                  </span>
                ))}
                {b.more > 0 && (
                  <span className="shrink-0 px-2 text-[10px] text-slate-400" style={{ height: ROW_HEIGHT, marginTop: b.columns.length ? 0 : 3 }}>
                    {t("+{n} more columns", { n: b.more })}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
