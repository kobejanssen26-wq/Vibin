import { useRef, useState } from "react";
import { AdminApiError, adminUpload, cc } from "../api";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Spinner } from "../ui";
import { ChangeLines } from "./ChangeLines";
import type { ColMeta, Preview } from "./types";

import { t, tr } from "../i18n";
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
      setError(t("Choose an Excel file that ends in .xlsx. Save it in Excel as 'Excel Workbook (.xlsx)'."));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(t("This file is larger than 5 MB. Split it into smaller files."));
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

  const title = t("Import from Excel — {tableLabel}", { tableLabel });

  if (step.kind === "choose" || step.kind === "reading") {
    return (
      <Dialog title={title} onClose={onClose} wide footer={<Btn onClick={onClose}>{t("Close")}</Btn>}>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            {t("First click")} <strong>{t("Export to Excel")}</strong> {t("and change the file (only the blue columns).")}
          </li>
          <li>
            {t("Choose that file below. VIBIN checks it and shows what")} <strong>{t("would")}</strong> {t("change. Nothing is changed yet.")}
          </li>
          <li>{t("Only after that do you apply what is right. You can undo it all at once later.")}</li>
        </ol>
        <p className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
          {t("Only existing rows are updated (found through the column")} <code>id</code>{t("). Adding new rows or removing rows is not possible here: you do that with the existing screens (e.g. the CSV import under Activities).")}
        </p>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-hidden="true" tabIndex={-1} onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
        <div className="mt-4">
          {step.kind === "reading" ? (
            <p className="flex items-center gap-2 text-[13px] text-slate-600">
              <Spinner /> “{step.name}{t("” is being checked…")}
            </p>
          ) : (
            <Btn variant="primary" onClick={() => input.current?.click()}>
              {t("Choose Excel file…")}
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
              <Btn onClick={() => setConfirmUndo(p.id)}>{t("Undo everything")}</Btn>
              <Btn variant="primary" onClick={onClose}>
                {t("Finished")}
              </Btn>
            </>
          }
        >
          <p className="text-[13px] text-slate-800" role="status">
            <strong>{step.applied} {step.applied === 1 ? t("row") : t("rows")}</strong> {t("updated from “")}{p.fileName}”.
            {step.skipped > 0 && ` ${step.skipped === 1 ? t("1 row with a conflict was skipped.") : t("{n} rows with a conflict were skipped.", { n: step.skipped })}`}
          </p>
          <p className="mt-2 text-xs text-slate-500">{t("The old values are kept. Through History you can still undo this import later, as long as that data has not been changed again.")}</p>
          {error && (
            <div className="mt-3">
              <ErrorNote message={error} />
            </div>
          )}
        </Dialog>
        {confirmUndo && (
          <ConfirmDialog
            title={t("Undo the whole import?")}
            confirmLabel={t("Yes, put everything back")}
            danger
            onClose={() => setConfirmUndo(null)}
            onConfirm={async () => {
              await cc(`/database/changes/${confirmUndo}/undo`, { method: "POST" });
              setConfirmUndo(null);
              onChanged();
              onClose();
            }}
          >
            <p>{t("All")} {p.counts.updates} {t("changed rows get their old values back. That only works if nobody has changed that data again since; otherwise nothing happens and you get a message.")}</p>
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
            {t("Cancel")}
          </Btn>
          <Btn variant="primary" disabled={usable === 0} loading={busy} onClick={() => void apply(p)}>
            {usable === 0 ? t("Nothing to apply") : (usable === 1 ? t("Apply changes (1 row)") : t("Apply changes ({n} rows)", { n: usable }))}
          </Btn>
        </>
      }
    >
      <p className="text-xs text-slate-500">
        {t("Check of “")}{p.fileName}” — <strong>{t("nothing has been changed yet")}</strong>{t(". This check stays valid for")} {p.expiresInMinutes} {t("minutes.")}
      </p>
      <div className="mt-2 flex flex-wrap gap-2" aria-label={t("Summary")}>
        <Badge tone="green">{c.updates} {t("to change")}</Badge>
        <Badge tone="slate">{c.unchanged} {t("unchanged")}</Badge>
        {c.conflicts > 0 && <Badge tone="amber">{c.conflicts} conflict</Badge>}
        {c.errors > 0 && <Badge tone="red">{c.errors} {t("with a problem")}</Badge>}
      </div>
      {p.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {p.warnings.map((w) => (
            <li key={w}>⚠ {tr(w)}</li>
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
          <h3 className="mb-1 text-xs font-semibold text-rose-700">{t("These rows are not used (")}{c.errors})</h3>
          <ul className="max-h-48 divide-y divide-rose-100 overflow-y-auto rounded-md border border-rose-200 bg-rose-50/50 text-xs">
            {p.problems.map((x, i) => (
              <li key={i} className="px-3 py-1.5 text-rose-900">
                <span className="font-semibold">{t("Row")} {x.row}</span>
                {x.id ? <span className="font-mono text-rose-600"> · {x.id}</span> : null}: {tr(x.message)}
              </li>
            ))}
          </ul>
          {c.errors > p.problems.length && <p className="mt-1 text-[11px] text-slate-500">{t("…and")} {c.errors - p.problems.length} {t("more. Improve the file and try again.")}</p>}
        </section>
      )}
      {p.changes.length > 0 && (
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-slate-700">{t("Here is what would change (")}{c.updates + c.conflicts})</h3>
          <div className="max-h-[40dvh] overflow-y-auto">
            <ChangeLines lines={p.changes} columns={columns} />
          </div>
          {p.moreChanges > 0 && <p className="mt-1 text-[11px] text-slate-500">{t("…and")} {p.moreChanges} {t("more rows that are not shown here.")}</p>}
        </section>
      )}
    </Dialog>
  );
}
