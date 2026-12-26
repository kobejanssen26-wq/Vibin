import { useState } from "react";
import { cc } from "../api";
import { useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Loading, Panel } from "../ui";
import { ChangeLines } from "./ChangeLines";
import { STATUS_LABEL, when, type ColMeta, type SetDetail, type SetInfo, type TableDetail } from "./types";

/** Every change made from Databasebeheer (single edits and Excel imports), newest first — with undo. */
export function History({ onChanged, version }: { onChanged: () => void; version: number }) {
  const list = useResource<{ sets: SetInfo[] }>(() => cc<{ sets: SetInfo[] }>("/database/changes"), `history:${version}`);
  const [open, setOpen] = useState<SetInfo | null>(null);
  const [undo, setUndo] = useState<SetInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <Panel title="Geschiedenis van wijzigingen" subtitle="Elke aanpassing en elke Excel-import. Een toegepaste wijziging kun je ongedaan maken zolang die gegevens niet opnieuw zijn aangepast." bodyClassName="p-0">
      {notice && (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[13px] text-emerald-800">
          {notice}
        </p>
      )}
      {list.loading && !list.data ? (
        <div className="p-6">
          <Loading label="Laden…" />
        </div>
      ) : list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} onRetry={list.reload} />
        </div>
      ) : list.data && list.data.sets.length === 0 ? (
        <p className="p-10 text-center text-sm text-slate-500">Er is nog niets gewijzigd via Databasebeheer.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.data?.sets.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-[13px] font-semibold text-slate-900">
                  {s.kind === "import" ? "Excel-import" : "Aanpassing"} · {s.tableLabel}
                  {s.kind === "import" && s.fileName ? <span className="font-normal text-slate-500"> · {s.fileName}</span> : null}
                </p>
                <p className="text-xs text-slate-500">
                  {s.by ?? "onbekend"} · {when(s.appliedAt ?? s.createdAt)} · {s.rows} rij{s.rows === 1 ? "" : "en"}
                  {s.kind === "edit" && s.columns ? ` · ${s.columns.join(", ")}` : ""}
                  {s.undoneAt ? ` · ongedaan gemaakt ${when(s.undoneAt)}` : ""}
                </p>
                {s.error && <p className="text-xs text-rose-700">{s.error}</p>}
              </div>
              <Badge tone={STATUS_LABEL[s.status].tone}>{STATUS_LABEL[s.status].text}</Badge>
              <div className="flex shrink-0 gap-2">
                <Btn onClick={() => setOpen(s)}>Bekijken</Btn>
                {s.status === "applied" && (
                  <Btn variant="danger" onClick={() => setUndo(s)}>
                    Ongedaan maken
                  </Btn>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && <SetDialog set={open} onClose={() => setOpen(null)} />}
      {undo && (
        <ConfirmDialog
          title={undo.kind === "import" ? "Hele import ongedaan maken?" : "Aanpassing ongedaan maken?"}
          confirmLabel="Ja, zet het terug"
          danger
          onClose={() => setUndo(null)}
          onConfirm={async () => {
            try {
              const r = await cc<{ restored: number }>(`/database/changes/${undo.id}/undo`, { method: "POST" });
              setNotice(`Teruggezet: ${r.restored} rij${r.restored === 1 ? "" : "en"} hebben hun oude waarden weer.`);
              setUndo(null);
              list.reload();
              onChanged();
            } catch (e) {
              throw new Error(errText(e));
            }
          }}
        >
          <p>
            {undo.rows} rij{undo.rows === 1 ? "" : "en"} in <strong>{undo.tableLabel}</strong> krijgen hun oude waarden terug. Als iemand die gegevens sindsdien opnieuw heeft aangepast, gebeurt er <strong>niets</strong> en krijg je een melding.
          </p>
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function SetDialog({ set, onClose }: { set: SetInfo; onClose: () => void }) {
  const detail = useResource<SetDetail>(() => cc<SetDetail>(`/database/changes/${set.id}`), `set:${set.id}`);
  const table = useResource<TableDetail>(() => cc<TableDetail>(`/database/tables/${encodeURIComponent(set.table)}`), `settable:${set.table}`);
  const columns: ColMeta[] = table.data?.columns ?? [];
  const d = detail.data;
  return (
    <Dialog title={`${set.kind === "import" ? "Excel-import" : "Aanpassing"} · ${set.tableLabel}`} onClose={onClose} wide footer={<Btn onClick={onClose}>Sluiten</Btn>}>
      {detail.loading && !d ? (
        <Loading label="Laden…" />
      ) : detail.error ? (
        <ErrorNote message={detail.error} />
      ) : d ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            <Badge tone={STATUS_LABEL[d.status].tone}>{STATUS_LABEL[d.status].text}</Badge> · gemaakt {when(d.createdAt)}
            {d.appliedAt ? ` · toegepast ${when(d.appliedAt)}` : ""}
            {d.undoneAt ? ` · ongedaan gemaakt ${when(d.undoneAt)}` : ""}
          </p>
          {d.summary.counts && (
            <p className="text-[13px] text-slate-700">
              {d.summary.counts.updates} aangepast · {d.summary.counts.unchanged} ongewijzigd · {d.summary.counts.conflicts} conflict · {d.summary.counts.errors} niet gebruikt
            </p>
          )}
          {d.summary.warnings?.map((w) => (
            <p key={w} className="text-xs text-amber-800">
              ⚠ {w}
            </p>
          ))}
          <ChangeLines lines={d.changes} columns={columns} />
          {d.total > d.changes.length && <p className="text-xs text-slate-500">Eerste {d.changes.length} van {d.total} rijen.</p>}
        </div>
      ) : null}
    </Dialog>
  );
}
