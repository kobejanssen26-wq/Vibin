import { useEffect, useMemo, useState } from "react";
import { cc } from "../api";
import { useResource } from "../lib";
import { Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Select } from "../ui";
import { fmtCell, type ColMeta, type RowResp, type Scalar } from "./types";

import { t, tr } from "../i18n";
const asDraft = (col: ColMeta, v: Scalar | undefined): string => (v === null || v === undefined ? "" : col.type === "bool" ? (v === 1 || v === "1" ? t("yes") : t("no")) : String(v));

/** One row: look at every column, and (where allowed) change the allowed ones. Only what you really changed is sent; the server checks it all again. */
export function RowDialog({
  table,
  tableLabel,
  id,
  columns,
  editable,
  onClose,
  onSaved,
}: {
  table: string;
  tableLabel: string;
  id: string;
  columns: ColMeta[];
  editable: boolean;
  onClose: () => void;
  onSaved: (changeSet: string) => void;
}) {
  const row = useResource<RowResp>(() => cc<RowResp>(`/database/tables/${encodeURIComponent(table)}/rows/${encodeURIComponent(id)}`), `row:${table}:${id}`);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initial = useMemo(() => Object.fromEntries(columns.map((c) => [c.key, asDraft(c, row.data?.values[c.key])])), [columns, row.data]);
  useEffect(() => {
    setDraft(initial);
  }, [initial]);

  const title = row.data?.values[columns.find((c) => ["title", "name", "label", "email"].includes(c.key))?.key ?? ""] ?? id;
  const editableCols = columns.filter((c) => c.editable);
  const changed = editableCols.filter((c) => draft[c.key] !== initial[c.key]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const changes = Object.fromEntries(changed.map((c) => [c.key, draft[c.key] ?? ""]));
      const r = await cc<{ changeSet: string }>(`/database/tables/${encodeURIComponent(table)}/rows/${encodeURIComponent(id)}`, { method: "PATCH", body: { changes, rev: row.data?.rev } });
      setEditing(false);
      onSaved(r.changeSet);
      onClose(); // back to the list, where "Opgeslagen — ongedaan maken" waits
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`${tableLabel}: ${String(title).slice(0, 60)}`}
      onClose={onClose}
      wide
      footer={
        editing ? (
          <>
            <Btn onClick={() => { setEditing(false); setDraft(initial); setError(null); }} disabled={busy}>
              {t("Cancel")}
            </Btn>
            <Btn variant="primary" loading={busy} disabled={changed.length === 0} onClick={() => void save()}>
              {changed.length === 0 ? t("Nothing changed yet") : (changed.length === 1 ? t("Save (1 field)") : t("Save ({n} fields)", { n: changed.length }))}
            </Btn>
          </>
        ) : (
          <>
            <Btn onClick={onClose}>{t("Close")}</Btn>
            {editable && editableCols.length > 0 && (
              <Btn variant="primary" disabled={!row.data} onClick={() => setEditing(true)}>
                {t("Change")}
              </Btn>
            )}
          </>
        )
      }
    >
      {row.loading && !row.data ? (
        <Loading label={t("Loading…")} />
      ) : row.error ? (
        <ErrorNote message={row.error} />
      ) : row.data ? (
        <div className="space-y-3">
          {error && (
            <div role="alert">
              <ErrorNote message={error} />
            </div>
          )}
          {editing && <p className="rounded-md bg-slate-50 p-2.5 text-xs text-slate-600">{t("Only the fields with an input box can be changed. Your change is kept with the old value, so you can undo it.")}</p>}
          <dl className="space-y-3">
            {columns.map((c) => {
              const v = row.data!.values[c.key];
              const canEdit = editing && c.editable;
              return (
                <div key={c.key} className="grid gap-1 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
                  <dt className="text-xs font-semibold text-slate-500">
                    <label htmlFor={`f-${c.key}`}>{c.label}</label>
                    {!c.editable && editing && <span className="ml-1 font-normal text-slate-400">{t("(read only)")}</span>}
                  </dt>
                  <dd className="min-w-0 text-[13px] text-slate-900">
                    {canEdit ? (
                      <Field col={c} value={draft[c.key] ?? ""} onChange={(x) => setDraft((d) => ({ ...d, [c.key]: x }))} />
                    ) : (
                      <span className={`break-words ${v === null || v === undefined || v === "" ? "text-slate-400" : ""}`} style={{ whiteSpace: c.multiline ? "pre-wrap" : undefined }}>
                        {fmtCell(c, v, 600)}
                        {c.editable && !editing && <Badge tone="blue">{t("changeable")}</Badge>}
                      </span>
                    )}
                    {c.note && <span className="mt-0.5 block text-xs text-slate-400">{tr(c.note)}</span>}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : null}
    </Dialog>
  );
}

function Field({ col, value, onChange }: { col: ColMeta; value: string; onChange: (v: string) => void }) {
  const id = `f-${col.key}`;
  const hint = (
    <span className="mt-0.5 block text-[11px] text-slate-400">
      {col.type === "text" || col.type === "url" ? t("Maximum {max} characters.", { max: col.max ?? 500 }) : ""}
      {(col.type === "int" || col.type === "real") && (col.min !== undefined || col.max !== undefined) ? t("Between {min} and {max}.", { min: col.min ?? "−∞", max: col.max ?? "∞" }) : ""}
      {col.nullable ? t("Leave empty = empty it.") : t("May not be empty.")}
    </span>
  );
  if (col.type === "enum")
    return (
      <>
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full max-w-sm">
          {col.nullable && <option value="">{t("(empty)")}</option>}
          {(col.values ?? []).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </Select>
        {hint}
      </>
    );
  if (col.type === "bool")
    return (
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full max-w-[8rem]">
        <option value="ja">{t("yes")}</option>
        <option value="nee">{t("no")}</option>
      </Select>
    );
  if (col.multiline)
    return (
      <>
        <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={4} maxLength={(col.max ?? 500) + 50} className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-[13px] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20" />
        {hint}
      </>
    );
  return (
    <>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode={col.type === "int" || col.type === "real" ? "decimal" : undefined} className="w-full" autoComplete="off" spellCheck={false} />
      {hint}
    </>
  );
}
