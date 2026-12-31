import { useState } from "react";
import { AdminApiError, cc } from "../api";
import { Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote } from "../ui";
import { AreaRow, SelectRow, TextRow, fieldErrors } from "./form";
import type { Company } from "./types";

import { t } from "../i18n";
const STATUSES = [
  { value: "prospect", label: t("Prospect (no conversation yet)") },
  { value: "in_talks", label: t("In conversation") },
  { value: "active", label: t("Active partnership") },
  { value: "paused", label: t("Paused") },
  { value: "ended", label: t("Ended") },
];

const blank = { name: "", legalName: "", enterpriseNumber: "", vatNumber: "", street: "", postalCode: "", city: "", country: "BE", website: "", email: "", phone: "", locationCount: "", status: "prospect", notes: "" };
type Form = typeof blank;
const fromCompany = (c: Company): Form => ({
  name: c.name,
  legalName: c.legalName ?? "",
  enterpriseNumber: c.enterpriseNumber ?? "",
  vatNumber: c.vatNumber ?? "",
  street: c.street ?? "",
  postalCode: c.postalCode ?? "",
  city: c.city ?? "",
  country: c.country,
  website: c.website ?? "",
  email: c.email ?? "",
  phone: c.phone ?? "",
  locationCount: c.locationCount === null ? "" : String(c.locationCount),
  status: c.status,
  notes: c.notes,
});

/** Add a company, or change one. Only what changed is sent when editing; the server checks everything again. */
export function CompanyDialog({ company, onClose, onSaved }: { company?: Company; onClose: () => void; onSaved: (c: Company) => void }) {
  const initial = company ? fromCompany(company) : blank;
  const [f, setF] = useState<Form>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [dup, setDup] = useState<{ id: string; name: string; canForce: boolean } | null>(null);
  const set = <K extends keyof Form>(k: K) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (force = false) => {
    setBusy(true);
    setError(null);
    setErrs({});
    setDup(null);
    try {
      const toBody = (k: keyof Form) => (k === "locationCount" ? (f.locationCount.trim() === "" ? null : Number(f.locationCount)) : f[k]);
      const keys = (Object.keys(f) as (keyof Form)[]).filter((k) => !company || f[k] !== initial[k]);
      if (company && keys.length === 0) {
        setError(t("Nothing has changed."));
        setBusy(false);
        return;
      }
      const body = Object.fromEntries(keys.map((k) => [k, toBody(k)]));
      const r = company
        ? await cc<{ company: Company }>(`/partners/companies/${company.id}`, { method: "PATCH", body: { ...body, ...(force ? { force: true } : {}) } })
        : await cc<{ company: Company }>("/partners/companies", { method: "POST", body: { ...body, ...(force ? { force: true } : {}) } });
      onSaved(r.company);
    } catch (e) {
      if (e instanceof AdminApiError) {
        const d = e.details as { duplicateOf?: { id: string; name: string }; canForce?: boolean; field?: string } | undefined;
        if (d?.duplicateOf) setDup({ ...d.duplicateOf, canForce: !!d.canForce });
        if (d?.field) setErrs({ [d.field]: e.message });
        else setErrs(fieldErrors(e.details));
      }
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={company ? `${company.name} aanpassen` : t("New company")}
      onClose={onClose}
      wide
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Btn>
          <Btn variant="primary" loading={busy} onClick={() => void submit()} disabled={f.name.trim().length < 2}>
            {company ? t("Save") : t("Add company")}
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div role="alert" className="space-y-2">
            <ErrorNote message={error} />
            {dup && (
              <p className="text-xs text-slate-600">
                {t("Existing company:")} <strong>{dup.name}</strong> {dup.canForce && <Btn variant="ghost" onClick={() => void submit(true)}>{t("Save anyway")}</Btn>}
              </p>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextRow id="c-name" label={t("Name (as you use it)")} value={f.name} onChange={set("name")} required error={errs.name} maxLength={160} />
          <TextRow id="c-legal" label={t("Official name")} value={f.legalName} onChange={set("legalName")} error={errs.legalName} hint={t("As on the contract, e.g. 'Karting Gent NV'.")} maxLength={200} />
          <TextRow id="c-ent" label={t("Company number")} value={f.enterpriseNumber} onChange={set("enterpriseNumber")} error={errs.enterpriseNumber} hint={t("10 digits, e.g. 0403.170.701. Is checked.")} placeholder="0123.456.789" />
          <TextRow id="c-vat" label="Btw-nummer" value={f.vatNumber} onChange={set("vatNumber")} error={errs.vatNumber} placeholder="BE0123.456.789" />
          <TextRow id="c-street" label={t("Street and number")} value={f.street} onChange={set("street")} error={errs.street} maxLength={160} />
          <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
            <TextRow id="c-zip" label="Postcode" value={f.postalCode} onChange={set("postalCode")} error={errs.postalCode} maxLength={12} />
            <TextRow id="c-city" label={t("Municipality")} value={f.city} onChange={set("city")} error={errs.city} maxLength={80} />
          </div>
          <TextRow id="c-country" label={t("Country (2 letters)")} value={f.country} onChange={set("country")} error={errs.country} maxLength={2} hint={t("BE for Belgium. Only Belgian numbers are strictly checked.")} />
          <TextRow id="c-web" label="Website" value={f.website} onChange={set("website")} error={errs.website} placeholder="https://" inputMode="url" />
          <TextRow id="c-mail" label={t("E-mail (general)")} value={f.email} onChange={set("email")} error={errs.email} type="email" inputMode="email" />
          <TextRow id="c-phone" label={t("Phone")} value={f.phone} onChange={set("phone")} error={errs.phone} type="tel" inputMode="tel" />
          <TextRow id="c-loc" label={t("Number of locations")} value={f.locationCount} onChange={set("locationCount")} error={errs.locationCount} inputMode="numeric" />
          <SelectRow id="c-status" label={t("Status of the partnership")} value={f.status} onChange={set("status")} options={STATUSES} error={errs.status} />
        </div>
        <AreaRow id="c-notes" label={t("Internal notes")} value={f.notes} onChange={set("notes")} rows={4} maxLength={4000} hint={t("For internal use only; never goes into a contract.")} error={errs.notes} />
        {company?.outreachOrgId && (
          <p className="text-xs text-slate-500">
            <Badge tone="slate">{t("taken over from outreach")}</Badge> {t("This company was taken over from the data VIBIN found when approaching providers.")}
          </p>
        )}
      </div>
    </Dialog>
  );
}
