/** The forms of the Deals & punten screens: a deal, a reward, the secret link of a company and confirming a code by hand. */
import { useState, type FormEvent } from "react";
import type { AdminDeal, AdminRedemption, AdminReward } from "@shared/rewards";
import { cc } from "../api";
import { useDebounced, useResource } from "../lib";
import { Dialog, errText } from "../storage/dialogs";
import { Btn, ErrorNote, Field, Input, Select } from "../ui";
import { fromLocalInput, parseEuro, toLocalInput } from "./format";

interface Pickers {
  activities: { id: string; title: string; city: string | null }[];
  companies: { id: string; name: string; status: string }[];
}
const usePickers = (q: string) => useResource<Pickers>(() => cc<Pickers>(`/deals/pickers?q=${encodeURIComponent(q)}`), `pickers:${q}`);

const TEXTAREA = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20";
const Check = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-start gap-2 text-[13px] text-slate-800">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
    <span>
      <span className="font-semibold">{label}</span>
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </span>
  </label>
);

/** "Save", with the server's own message when something is wrong. */
function useSave(run: () => Promise<unknown>, done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await run();
      done();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };
  return { busy, error, save, setError };
}

const Footer = ({ busy, onClose, onSave, label = "Bewaren" }: { busy: boolean; onClose: () => void; onSave: () => void; label?: string }) => (
  <>
    <Btn type="button" onClick={onClose}>
      Annuleren
    </Btn>
    <Btn type="button" variant="primary" loading={busy} onClick={onSave}>
      {label}
    </Btn>
  </>
);

/* --------------------------------- deal ---------------------------------- */

export function DealDialog({ deal, onClose, onSaved }: { deal: AdminDeal | null; onClose: () => void; onSaved: () => void }) {
  const [companyId, setCompanyId] = useState(deal?.companyId ?? "");
  const [activity, setActivity] = useState<{ id: string; title: string } | null>(deal ? { id: deal.activityId, title: deal.activityTitle } : null);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const pickers = usePickers(q);
  const [title, setTitle] = useState(deal?.title ?? "");
  const [conditions, setConditions] = useState(deal?.conditions ?? "");
  const [minPeople, setMinPeople] = useState(String(deal?.minPeople ?? 4));
  const [startsAt, setStartsAt] = useState(toLocalInput(deal?.startsAt ?? null));
  const [endsAt, setEndsAt] = useState(toLocalInput(deal?.endsAt ?? null));
  const [max, setMax] = useState(deal?.maxRedemptions ? String(deal.maxRedemptions) : "");
  const [fee, setFee] = useState(deal?.feeCents != null ? (deal.feeCents / 100).toFixed(2).replace(".", ",") : "");
  const [feeBasis, setFeeBasis] = useState<"group" | "person">(deal?.feeBasis ?? "group");
  const [sponsored, setSponsored] = useState(deal?.sponsored ?? false);
  const [active, setActive] = useState(deal?.active ?? false);

  const { busy, error, save, setError } = useSave(async () => {
    const feeCents = parseEuro(fee);
    if (Number.isNaN(feeCents)) throw new Error("Vul het bedrag in als een getal, bijvoorbeeld 1,50.");
    const body = {
      companyId,
      activityId: activity?.id ?? "",
      title,
      conditions,
      minPeople: Number(minPeople),
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      maxRedemptions: max ? Number(max) : null,
      feeCents,
      feeBasis,
      sponsored,
      active,
    };
    await cc(deal ? `/deals/deals/${deal.id}` : "/deals/deals", { method: deal ? "PUT" : "POST", body });
  }, onSaved);

  const submit = () => {
    if (!companyId) return setError("Kies een bedrijf.");
    if (!activity) return setError("Kies de plek waarvoor de deal geldt.");
    if (title.trim().length < 3) return setError("Schrijf wat de groep krijgt.");
    void save();
  };

  return (
    <Dialog title={deal ? "Deal aanpassen" : "Nieuwe deal"} onClose={onClose} wide footer={<Footer busy={busy} onClose={onClose} onSave={submit} />}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Bedrijf" hint="Niet in de lijst? Voeg het eerst toe bij Bedrijven & Partners.">
          <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-full">
            <option value="">Kies een bedrijf…</option>
            {pickers.data?.companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>

        <div>
          <span className="mb-1 block text-xs font-semibold text-slate-700">Plek (activiteit)</span>
          {activity ? (
            <p className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[13px]">
              <span className="min-w-0 truncate">{activity.title}</span>
              <button type="button" className="shrink-0 text-xs font-semibold text-brand-700" onClick={() => setActivity(null)}>Andere kiezen</button>
            </p>
          ) : (
            <>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Zoek op naam of gemeente…" aria-label="Zoek een activiteit" className="w-full" />
              <ul className="mt-1 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
                {pickers.data?.activities.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="w-full px-2.5 py-1.5 text-left text-[13px] hover:bg-slate-50" onClick={() => setActivity({ id: a.id, title: a.title })}>
                      {a.title}
                      {a.city && <span className="text-slate-500"> · {a.city}</span>}
                    </button>
                  </li>
                ))}
                {pickers.data && pickers.data.activities.length === 0 && <li className="px-2.5 py-1.5 text-xs text-slate-500">Niets gevonden.</li>}
              </ul>
            </>
          )}
        </div>

        <Field label="Wat krijgt de groep?" hint="Zoals het bedrijf het zegt. Bijvoorbeeld wat er gratis is of hoeveel korting. Geen alcohol, tabak of gokken: leden kunnen 13 zijn.">
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </Field>
        <Field label="Voorwaarden (mag leeg)">
          <textarea value={conditions} maxLength={800} rows={2} onChange={(e) => setConditions(e.target.value)} className={TEXTAREA} />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vanaf hoeveel personen">
            <Input type="number" min={1} max={20} value={minPeople} onChange={(e) => setMinPeople(e.target.value)} className="w-full" />
          </Field>
          <Field label="Hoe vaak in totaal (leeg = geen grens)">
            <Input type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} className="w-full" />
          </Field>
          <Field label="Begint (leeg = meteen)">
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label="Stopt (leeg = tot je hem uitzet)">
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label="Wat betaalt het bedrijf aan VIBIN? (euro)" hint="Enkel voor je eigen facturatie. Leeg = niets.">
            <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="bv. 1,00" className="w-full" />
          </Field>
          <Field label="Dat bedrag geldt per">
            <Select value={feeBasis} onChange={(e) => setFeeBasis(e.target.value as "group" | "person")} className="w-full">
              <option value="group">bevestigde groep</option>
              <option value="person">persoon die komt</option>
            </Select>
          </Field>
        </div>

        <Check label="Betaalde plaats (er staat 'Gesponsorde deal' bij)" checked={sponsored} onChange={setSponsored} />
        <Check label="Deal staat aan" hint="Uit = niemand ziet hem. Zet hem aan als alles klopt." checked={active} onChange={setActive} />
        {error && <ErrorNote message={error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* -------------------------------- reward --------------------------------- */

export function RewardDialog({ reward, onClose, onSaved }: { reward: AdminReward | null; onClose: () => void; onSaved: () => void }) {
  const pickers = usePickers("");
  const [companyId, setCompanyId] = useState(reward?.companyId ?? "");
  const [title, setTitle] = useState(reward?.title ?? "");
  const [description, setDescription] = useState(reward?.description ?? "");
  const [cost, setCost] = useState(reward ? String(reward.cost) : "");
  const [stock, setStock] = useState(reward?.stock ? String(reward.stock) : "");
  const [perUser, setPerUser] = useState(String(reward?.perUser ?? 1));
  const [startsAt, setStartsAt] = useState(toLocalInput(reward?.startsAt ?? null));
  const [endsAt, setEndsAt] = useState(toLocalInput(reward?.endsAt ?? null));
  const [active, setActive] = useState(reward?.active ?? false);

  const { busy, error, save, setError } = useSave(async () => {
    const body = {
      companyId: companyId || null,
      title,
      description,
      cost: Number(cost),
      stock: stock ? Number(stock) : null,
      perUser: Number(perUser),
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      active,
    };
    await cc(reward ? `/deals/rewards/${reward.id}` : "/deals/rewards", { method: reward ? "PUT" : "POST", body });
  }, onSaved);

  const submit = () => {
    if (title.trim().length < 3) return setError("Schrijf wat iemand krijgt.");
    if (!(Number(cost) >= 1)) return setError("Vul in hoeveel punten het kost.");
    void save();
  };

  return (
    <Dialog title={reward ? "Beloning aanpassen" : "Nieuwe beloning"} onClose={onClose} wide footer={<Footer busy={busy} onClose={onClose} onSave={submit} />}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Wie geeft het?">
          <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-full">
            <option value="">VIBIN zelf</option>
            {pickers.data?.companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Wat krijgt iemand?" hint="Geen alcohol, tabak of gokken: leden kunnen 13 zijn.">
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </Field>
        <Field label="Uitleg (mag leeg)">
          <textarea value={description} maxLength={800} rows={2} onChange={(e) => setDescription(e.target.value)} className={TEXTAREA} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Kost in punten">
            <Input type="number" min={1} value={cost} onChange={(e) => setCost(e.target.value)} className="w-full" />
          </Field>
          <Field label="Voorraad (leeg = onbeperkt)">
            <Input type="number" min={1} value={stock} onChange={(e) => setStock(e.target.value)} className="w-full" />
          </Field>
          <Field label="Per persoon hoogstens">
            <Input type="number" min={1} max={100} value={perUser} onChange={(e) => setPerUser(e.target.value)} className="w-full" />
          </Field>
          <Field label="Begint (leeg = meteen)">
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label="Stopt (leeg = geen einde)">
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full" />
          </Field>
        </div>
        <Check label="Beloning staat aan" hint="Uit = niemand ziet hem." checked={active} onChange={setActive} />
        {error && <ErrorNote message={error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ----------------------------- company link ------------------------------ */

/** The link is shown this one time only: the server keeps just a fingerprint of it. */
export function LinkDialog({ company, link, onClose }: { company: string; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      /* the text stays selectable */
    }
  };
  return (
    <Dialog title={`Link voor ${company}`} onClose={onClose} wide footer={<Btn onClick={onClose}>Sluiten</Btn>}>
      <div className="space-y-3 text-[13px] text-slate-700">
        <p>Stuur deze link naar de zaak. Ze openen hem op hun toestel en kunnen daar codes controleren.</p>
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Geheime link" className="w-full font-mono !text-xs" />
        <Btn variant="primary" onClick={copy}>{copied ? "Gekopieerd" : "Kopieer de link"}</Btn>
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
          Je ziet deze link maar één keer. Kwijt? Maak dan een nieuwe: de oude werkt vanaf dat moment niet meer.
        </p>
      </div>
    </Dialog>
  );
}

/* ----------------------------- confirm by hand --------------------------- */

export function ConfirmCodeDialog({ row, onClose, onSaved }: { row: AdminRedemption; onClose: () => void; onSaved: () => void }) {
  const [people, setPeople] = useState(String(row.groupSize ?? 1));
  const { busy, error, save } = useSave(() => cc(`/deals/redemptions/${row.id}/confirm`, { method: "POST", body: { people: Number(people) || 1 } }), onSaved);
  return (
    <Dialog title="Code met de hand bevestigen" onClose={onClose} footer={<Footer busy={busy} onClose={onClose} onSave={() => void save()} label="Bevestigen" />}>
      <form className="space-y-3 text-[13px] text-slate-700" onSubmit={save}>
        <p>
          <span className="font-semibold">{row.title}</span> · <span className="font-mono">{row.code}</span>
        </p>
        <p>Doe dit alleen als de zaak het zelf niet kon, en ze je bevestigd heeft dat het gegeven is.</p>
        {row.kind === "deal" && (
          <Field label="Met hoeveel personen waren ze?">
            <Input type="number" min={1} max={500} value={people} onChange={(e) => setPeople(e.target.value)} className="w-28" />
          </Field>
        )}
        {error && <ErrorNote message={error} />}
      </form>
    </Dialog>
  );
}
