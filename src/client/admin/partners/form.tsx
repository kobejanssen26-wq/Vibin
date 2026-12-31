import type { ReactNode } from "react";
import { tr } from "../i18n";
import { Input, Select } from "../ui";

/** One labelled form row with a hint and an error under it — the building block of every form of these screens. */
export function Row({ id, label, hint, error, children, required }: { id: string; label: string; hint?: string; error?: string; children: ReactNode; required?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-slate-700">
        {label}
        {required && <span className="text-rose-600"> *</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-xs font-medium text-rose-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextRow({ id, label, value, onChange, hint, error, required, type = "text", placeholder, maxLength, inputMode }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string; required?: boolean; type?: string; placeholder?: string; maxLength?: number; inputMode?: "text" | "decimal" | "numeric" | "email" | "tel" | "url" }) {
  return (
    <Row id={id} label={label} hint={hint} error={error} required={required}>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} className="w-full" placeholder={placeholder} maxLength={maxLength} inputMode={inputMode} autoComplete="off" aria-invalid={!!error} />
    </Row>
  );
}

export function SelectRow({ id, label, value, onChange, options, hint, error, required }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; hint?: string; error?: string; required?: boolean }) {
  return (
    <Row id={id} label={label} hint={hint} error={error} required={required}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full" aria-invalid={!!error}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Row>
  );
}

export function AreaRow({ id, label, value, onChange, rows = 3, hint, error, maxLength }: { id: string; label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string; error?: string; maxLength?: number }) {
  return (
    <Row id={id} label={label} hint={hint} error={error}>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} maxLength={maxLength} className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-[13px] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20" aria-invalid={!!error} />
    </Row>
  );
}

export function CheckRow({ id, label, checked, onChange, hint }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-2.5 py-1.5 text-[13px] text-slate-800">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300" />
        <span>
          {label}
          {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
        </span>
      </label>
    </div>
  );
}

/** Errors from the server come as `details.fieldErrors` (zod) or `details.field`; this picks them up per field. */
export function fieldErrors(details: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const d = details as { fieldErrors?: Record<string, string[]>; field?: string; problems?: { field: string; message: string }[] } | undefined;
  if (d?.fieldErrors) for (const [k, v] of Object.entries(d.fieldErrors)) if (v?.[0]) out[k] = tr(v[0]);
  if (d?.problems) for (const p of d.problems) if (p.field) out[p.field] = tr(p.message);
  return out;
}
