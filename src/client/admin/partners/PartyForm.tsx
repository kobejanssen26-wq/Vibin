import { useState } from "react";
import { cc } from "../api";
import { useResource } from "../lib";
import { errText } from "../storage/dialogs";
import { Btn, ErrorNote, Loading } from "../ui";
import { TextRow, fieldErrors } from "./form";

export interface Party {
  legalName: string;
  tradeName: string;
  address: string;
  enterpriseNumber: string;
  representative: string;
  representativeRole?: string;
  place: string;
  court: string;
}

/** VIBIN's own company data, printed on every contract. Typed in once by the owner — never guessed or filled in by the program. */
export function PartyForm({ canEdit, onSaved }: { canEdit: boolean; onSaved?: () => void }) {
  const data = useResource<{ party: Party | null }>(() => cc<{ party: Party | null }>("/contracts/party"), "party");
  const [f, setF] = useState<Party | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  if (data.loading && !data.data) return <Loading label="Laden…" />;
  if (data.error) return <ErrorNote message={data.error} onRetry={data.reload} />;
  const form: Party = f ?? data.data?.party ?? { legalName: "", tradeName: "VIBIN", address: "", enterpriseNumber: "", representative: "", representativeRole: "", place: "", court: "" };
  const set = (k: keyof Party) => (v: string) => {
    setSaved(false);
    setF({ ...form, [k]: v });
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    setErrs({});
    try {
      await cc("/contracts/party", { method: "PUT", body: form });
      setSaved(true);
      setF(null);
      data.reload();
      onSaved?.();
    } catch (e) {
      setErrs(fieldErrors((e as { details?: unknown }).details));
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const ro = !canEdit;
  return (
    <div className="space-y-3">
      {!canEdit && !data.data?.party && <p className="text-[13px] text-amber-800">Deze gegevens zijn nog niet ingevuld. Vraag de eigenaar om ze eenmalig in te vullen.</p>}
      {error && (
        <div role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      <fieldset disabled={ro || busy} className="grid gap-3 sm:grid-cols-2">
        <TextRow id="p-legal" label="Juridische naam van het bedrijf achter VIBIN" value={form.legalName} onChange={set("legalName")} error={errs.legalName} maxLength={160} required />
        <TextRow id="p-trade" label="Handelsnaam" value={form.tradeName} onChange={set("tradeName")} error={errs.tradeName} maxLength={80} />
        <TextRow id="p-addr" label="Adres van de zetel" value={form.address} onChange={set("address")} error={errs.address} maxLength={240} required />
        <TextRow id="p-num" label="Ondernemingsnummer" value={form.enterpriseNumber} onChange={set("enterpriseNumber")} error={errs.enterpriseNumber} maxLength={30} required />
        <TextRow id="p-rep" label="Wie ondertekent voor VIBIN (naam)" value={form.representative} onChange={set("representative")} error={errs.representative} maxLength={120} required />
        <TextRow id="p-role" label="Functie" value={form.representativeRole ?? ""} onChange={set("representativeRole")} error={errs.representativeRole} maxLength={120} placeholder="bv. zaakvoerder" />
        <TextRow id="p-place" label="Plaats waar contracten opgemaakt worden" value={form.place} onChange={set("place")} error={errs.place} maxLength={80} required />
        <TextRow id="p-court" label="Bevoegde rechtbank" value={form.court} onChange={set("court")} error={errs.court} maxLength={200} required hint="Laat dit nakijken door een jurist." />
      </fieldset>
      {canEdit && (
        <div className="flex items-center gap-3">
          <Btn variant="primary" loading={busy} onClick={() => void save()}>
            Opslaan
          </Btn>
          {saved && (
            <span role="status" className="text-xs font-medium text-emerald-700">
              Opgeslagen.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
