import { PERMISSION_AREAS } from "@shared/constants";
import { tr } from "../i18n";

export interface Perm {
  key: string;
  label: string;
  description: string;
}

/**
 * Checkbox grid for the admin permission keys. Every `<area>.write` implies `<area>.read`. UI only: the
 * server re-validates every permission list it receives.
 */
export function PermPicker({
  catalogue,
  assignable,
  value,
  onChange,
  disabled,
}: {
  catalogue: readonly Perm[];
  assignable: readonly string[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const toggle = (key: string) => {
    const on = value.includes(key);
    let next = on ? value.filter((k) => k !== key) : [...value, key];
    // "edit" needs "view": ticking edit ticks view; unticking view unticks edit (files and documents alike)
    for (const area of PERMISSION_AREAS) {
      if (!on && key === `${area}.write` && !next.includes(`${area}.read`)) next = [...next, `${area}.read`];
      if (on && key === `${area}.read`) next = next.filter((k) => k !== `${area}.write`);
    }
    onChange(next);
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {catalogue.map((p) => {
        const allowed = assignable.includes(p.key);
        return (
          <label
            key={p.key}
            className={`flex items-start gap-2 rounded-md border px-3 py-2 text-[13px] ${
              allowed && !disabled ? "cursor-pointer border-slate-200 hover:bg-slate-50" : "cursor-not-allowed border-slate-100 bg-slate-50 opacity-60"
            }`}
          >
            <input
              type="checkbox"
              className="mt-0.5"
              checked={value.includes(p.key)}
              disabled={!allowed || disabled}
              onChange={() => toggle(p.key)}
            />
            <span>
              <span className="font-medium text-slate-800">{tr(p.label)}</span>
              <span className="block text-xs text-slate-500">{tr(p.description)}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
