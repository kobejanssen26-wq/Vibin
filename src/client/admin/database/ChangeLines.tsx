import { Badge } from "../ui";
import { fmtCell, type ChangeLine, type ColMeta } from "./types";

import { t } from "../i18n";
/** What changes, row by row: the name of the row, then each column as "old → new". Used by the import preview and the history. */
export function ChangeLines({ lines, columns }: { lines: ChangeLine[]; columns: ColMeta[] }) {
  const by = new Map(columns.map((c) => [c.key, c]));
  return (
    <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
      {lines.map((l) => (
        <li key={l.rowId} className={`px-3 py-2 ${l.conflict ? "bg-amber-50" : ""}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="break-words text-[13px] font-semibold text-slate-900">{l.label}</span>
            <span className="font-mono text-[11px] text-slate-400">{l.rowId}</span>
            {l.conflict && <Badge tone="amber">{t("Conflict — not applied")}</Badge>}
          </div>
          <dl className="mt-1 space-y-0.5 text-xs">
            {Object.keys(l.next).map((k) => {
              const col = by.get(k);
              return (
                <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
                  <dt className="truncate text-slate-500" title={k}>
                    {col?.label ?? k}
                  </dt>
                  <dd className="min-w-0 break-words text-slate-800">
                    <span className="text-rose-700 line-through decoration-rose-300">{fmtCell(col, l.old[k], 120)}</span> <span className="text-slate-400">→</span>{" "}
                    <span className="font-medium text-emerald-700">{fmtCell(col, l.next[k], 120)}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </li>
      ))}
    </ul>
  );
}
