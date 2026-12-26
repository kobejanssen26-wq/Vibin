import { useRef, useState } from "react";
import { AdminApiError, adminUpload, cc } from "../api";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Spinner } from "../ui";
import { ChangeLines } from "./ChangeLines";
import type { ColMeta, Preview } from "./types";

type Step = { kind: "choose" } | { kind: "reading"; name: string } | { kind: "preview"; preview: Preview } | { kind: "applying"; preview: Preview } | { kind: "done"; preview: Preview; applied: number; skipped: number };

/**
 * Importeren uit Excel, in drie stappen: (1) een bestand kiezen, (2) een controle zien van wat er zou veranderen — er is dan nog
 * NIETS gewijzigd — en bevestigen, (3) klaar, met de mogelijkheid om alles ongedaan te maken.
 */
export function ImportDialog({
  table,
  tableLabel,
  columns,
  onClose,
  onChanged,
}: {
  table: string;
  tableLabel: string;
  columns: ColMeta[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const read = async (file: File) => {
    setError(null);
    if (!/\.xlsx$/i.test(file.name)) {
      setError("Kies een Excel-bestand dat op .xlsx eindigt. Sla het in Excel op als 'Excel-werkmap (.xlsx)'.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Dit bestand is groter dan 5 MB. Splits het in kleinere bestanden.");
      return;
    }
    setStep({ kind: "reading", name: file.name });
    try {
      const preview = (await adminUpload(`/cc/database/import?table=${encodeURIComponent(table)}&name=${encodeURIComponent(file.name)}`, file)) as Preview;
      setStep({ kind: "preview", preview });
    } catch (e) {
      setError(errText(e));
      setStep({ kind: "choose" });
    }
  };

  const apply = async (preview: Preview) => {
    setError(null);
    setStep({ kind: "applying", preview });
    try {
      const r = await cc<{ applied: number; skipped: number }>(`/database/changes/${preview.id}/apply`, { method: "POST" });
      setStep({ kind: "done", preview, applied: r.applied, skipped: r.skipped });
      onChanged();
    } catch (e) {
      setError(errText(e));
      setStep({ kind: "preview", preview });
      if (e instanceof AdminApiError && (e.status === 409 || e.status === 410)) setStep({ kind: "choose" });
    }
  };

  const cancel = async () => {
    if (step.kind === "preview") await cc(`/database/changes/${step.preview.id}/discard`, { method: "POST" }).catch(() => undefined);
    onClose();
  };

  const title = `Importeren uit Excel — ${tableLabel}`;

  if (step.kind === "choose" || step.kind === "reading") {
    return (
      <Dialog title={title} onClose={onClose} wide footer={<Btn onClick={onClose}>Sluiten</Btn>}>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            Klik eerst op <strong>Exporteren naar Excel</strong> en pas het bestand aan (alleen de blauwe kolommen).
          </li>
          <li>
            Kies hieronder dat bestand. VIBIN controleert het en laat zien wat er <strong>zou</strong> veranderen. Er wordt dan nog niets gewijzigd.
          </li>
          <li>Pas daarna pas toe wat goed is. Je kunt het later in één keer ongedaan maken.</li>
        </ol>
        <p className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
          Alleen bestaande rijen worden bijgewerkt (gevonden via de kolom <code>id</code>). Nieuwe rijen toevoegen of rijen weghalen kan hier niet: dat doe je met de bestaande schermen (bijv. de CSV-import bij Activiteiten).
        </p>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-hidden="true" tabIndex={-1} onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
        <div className="mt-4">
          {step.kind === "reading" ? (
            <p className="flex items-center gap-2 text-[13px] text-slate-600">
              <Spinner /> “{step.name}” wordt gecontroleerd…
            </p>
          ) : (
            <Btn variant="primary" onClick={() => input.current?.click()}>
              Excel-bestand kiezen…
            </Btn>
          )}
        </div>
        {error && (
          <div className="mt-3" role="alert">
            <ErrorNote message={error} />
          </div>
        )}
      </Dialog>
    );
  }

  if (step.kind === "done") {
    const p = step.preview;
    return (
      <>
        <Dialog
          title={title}
          onClose={onClose}
          footer={
            <>
              <Btn onClick={() => setConfirmUndo(p.id)}>Alles ongedaan maken</Btn>
              <Btn variant="primary" onClick={onClose}>
                Klaar
              </Btn>
            </>
          }
        >
          <p className="text-[13px] text-slate-800" role="status">
            <strong>{step.applied} rij{step.applied === 1 ? "" : "en"}</strong> bijgewerkt uit “{p.fileName}”.
            {step.skipped > 0 && ` ${step.skipped} rij${step.skipped === 1 ? "" : "en"} met een conflict zijn overgeslagen.`}
          </p>
          <p className="mt-2 text-xs text-slate-500">De oude waarden zijn bewaard. Via Geschiedenis kun je deze import later nog ongedaan maken, zolang die gegevens niet opnieuw zijn aangepast.</p>
          {error && (
            <div className="mt-3">
              <ErrorNote message={error} />
            </div>
          )}
        </Dialog>
        {confirmUndo && (
          <ConfirmDialog
            title="Hele import ongedaan maken?"
            confirmLabel="Ja, zet alles terug"
            danger
            onClose={() => setConfirmUndo(null)}
            onConfirm={async () => {
              await cc(`/database/changes/${confirmUndo}/undo`, { method: "POST" });
              setConfirmUndo(null);
              onChanged();
              onClose();
            }}
          >
            <p>Alle {p.counts.updates} aangepaste rijen krijgen hun oude waarden terug. Dat lukt alleen als niemand die gegevens sindsdien opnieuw heeft aangepast; anders gebeurt er niets en krijg je een melding.</p>
          </ConfirmDialog>
        )}
      </>
    );
  }

  // preview / applying
  const p = step.preview;
  const busy = step.kind === "applying";
  const c = p.counts;
  const usable = c.updates;
  return (
    <Dialog
      title={title}
      onClose={() => void cancel()}
      wide
      footer={
        <>
          <Btn onClick={() => void cancel()} disabled={busy}>
            Annuleren
          </Btn>
          <Btn variant="primary" disabled={usable === 0} loading={busy} onClick={() => void apply(p)}>
            {usable === 0 ? "Niets om toe te passen" : `Wijzigingen toepassen (${usable} rij${usable === 1 ? "" : "en"})`}
          </Btn>
        </>
      }
    >
      <p className="text-xs text-slate-500">
        Controle van “{p.fileName}” — <strong>er is nog niets gewijzigd</strong>. Deze controle blijft {p.expiresInMinutes} minuten geldig.
      </p>
      <div className="mt-2 flex flex-wrap gap-2" aria-label="Samenvatting">
        <Badge tone="green">{c.updates} aan te passen</Badge>
        <Badge tone="slate">{c.unchanged} ongewijzigd</Badge>
        {c.conflicts > 0 && <Badge tone="amber">{c.conflicts} conflict</Badge>}
        {c.errors > 0 && <Badge tone="red">{c.errors} met een probleem</Badge>}
      </div>
      {p.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {p.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
      {error && (
        <div className="mt-3" role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      {p.problems.length > 0 && (
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-rose-700">Deze rijen worden niet gebruikt ({c.errors})</h3>
          <ul className="max-h-48 divide-y divide-rose-100 overflow-y-auto rounded-md border border-rose-200 bg-rose-50/50 text-xs">
            {p.problems.map((x, i) => (
              <li key={i} className="px-3 py-1.5 text-rose-900">
                <span className="font-semibold">Rij {x.row}</span>
                {x.id ? <span className="font-mono text-rose-600"> · {x.id}</span> : null}: {x.message}
              </li>
            ))}
          </ul>
          {c.errors > p.problems.length && <p className="mt-1 text-[11px] text-slate-500">…en nog {c.errors - p.problems.length} andere. Verbeter het bestand en probeer opnieuw.</p>}
        </section>
      )}
      {p.changes.length > 0 && (
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-slate-700">Zo verandert er iets ({c.updates + c.conflicts})</h3>
          <div className="max-h-[40dvh] overflow-y-auto">
            <ChangeLines lines={p.changes} columns={columns} />
          </div>
          {p.moreChanges > 0 && <p className="mt-1 text-[11px] text-slate-500">…en nog {p.moreChanges} andere rijen die hier niet getoond worden.</p>}
        </section>
      )}
    </Dialog>
  );
}
