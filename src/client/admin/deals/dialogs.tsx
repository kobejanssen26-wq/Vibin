/** The forms of the Deals & punten screens: a deal, a reward, the secret link of a company and confirming a code by hand. */
import { useState, type FormEvent } from "react";
import type { AdminDeal, AdminRedemption, AdminReward } from "@shared/rewards";
import { cc } from "../api";
import { useDebounced, useResource } from "../lib";
import { Dialog, errText } from "../storage/dialogs";
import { Btn, ErrorNote, Field, Input, Select } from "../ui";
import { fromLocalInput, parseEuro, toLocalInput } from "./format";

import { t } from "../i18n";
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

const Footer = ({ busy, onClose, onSave, label = t("Save it") }: { busy: boolean; onClose: () => void; onSave: () => void; label?: string }) => (
  <>
    <Btn type="button" onClick={onClose}>
      {t("Cancel")}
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
    if (Number.isNaN(feeCents)) throw new Error(t("Enter the amount as a number, for example 1,50."));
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
    if (!companyId) return setError(t("Choose a company."));
    if (!activity) return setError(t("Choose the place the deal applies to."));
    if (title.trim().length < 3) return setError(t("Write what the group gets."));
    void save();
  };

  return (
    <Dialog title={deal ? t("Change deal") : t("New deal")} onClose={onClose} wide footer={<Footer busy={busy} onClose={onClose} onSave={submit} />}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label={t("Company")} hint={t("Not in the list? Add it first under Companies & Partners.")}>
          <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-full">
            <option value="">{t("Choose a company…")}</option>
            {pickers.data?.companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>

        <div>
          <span className="mb-1 block text-xs font-semibold text-slate-700">{t("Place (activity)")}</span>
          {activity ? (
            <p className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[13px]">
              <span className="min-w-0 truncate">{activity.title}</span>
              <button type="button" className="shrink-0 text-xs font-semibold text-brand-700" onClick={() => setActivity(null)}>{t("Choose another")}</button>
            </p>
          ) : (
            <>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search by name or municipality…")} aria-label={t("Search for an activity")} className="w-full" />
              <ul className="mt-1 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
                {pickers.data?.activities.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="w-full px-2.5 py-1.5 text-left text-[13px] hover:bg-slate-50" onClick={() => setActivity({ id: a.id, title: a.title })}>
                      {a.title}
                      {a.city && <span className="text-slate-500"> · {a.city}</span>}
                    </button>
                  </li>
                ))}
                {pickers.data && pickers.data.activities.length === 0 && <li className="px-2.5 py-1.5 text-xs text-slate-500">{t("Nothing found.")}</li>}
              </ul>
            </>
          )}
        </div>

        <Field label={t("What does the group get?")} hint={t("As the company says it. For example what is free or how much discount. No alcohol, tobacco or gambling: members can be 13.")}>
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </Field>
        <Field label={t("Conditions (may be empty)")}>
          <textarea value={conditions} maxLength={800} rows={2} onChange={(e) => setConditions(e.target.value)} className={TEXTAREA} />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("From how many people")}>
            <Input type="number" min={1} max={20} value={minPeople} onChange={(e) => setMinPeople(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("How many times in total (empty = no limit)")}>
            <Input type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("Starts (empty = immediately)")}>
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("Stops (empty = until you switch it off)")}>
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("What does the company pay VIBIN? (euro)")} hint={t("Only for your own invoicing. Empty = nothing.")}>
            <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={t("e.g. 1,00")} className="w-full" />
          </Field>
          <Field label={t("That amount applies per")}>
            <Select value={feeBasis} onChange={(e) => setFeeBasis(e.target.value as "group" | "person")} className="w-full">
              <option value="group">{t("confirmed group")}</option>
              <option value="person">{t("person who comes")}</option>
            </Select>
          </Field>
        </div>

        <Check label={t("Paid place ('Sponsored deal' is shown with it)")} checked={sponsored} onChange={setSponsored} />
        <Check label={t("Deal is on")} hint={t("Off = nobody sees it. Switch it on when everything is right.")} checked={active} onChange={setActive} />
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
    if (title.trim().length < 3) return setError(t("Write what somebody gets."));
    if (!(Number(cost) >= 1)) return setError(t("Fill in how many points it costs."));
    void save();
  };

  return (
    <Dialog title={reward ? t("Change reward") : t("New reward")} onClose={onClose} wide footer={<Footer busy={busy} onClose={onClose} onSave={submit} />}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label={t("Who gives it?")}>
          <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-full">
            <option value="">{t("VIBIN itself")}</option>
            {pickers.data?.companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>
        <Field label={t("What does somebody get?")} hint={t("No alcohol, tobacco or gambling: members can be 13.")}>
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className="w-full" />
        </Field>
        <Field label={t("Explanation (may be empty)")}>
          <textarea value={description} maxLength={800} rows={2} onChange={(e) => setDescription(e.target.value)} className={TEXTAREA} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("Costs in points")}>
            <Input type="number" min={1} value={cost} onChange={(e) => setCost(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("Stock (empty = unlimited)")}>
            <Input type="number" min={1} value={stock} onChange={(e) => setStock(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("At most per person")}>
            <Input type="number" min={1} max={100} value={perUser} onChange={(e) => setPerUser(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("Starts (empty = immediately)")}>
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full" />
          </Field>
          <Field label={t("Stops (empty = no end)")}>
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full" />
          </Field>
        </div>
        <Check label={t("Reward is on")} hint={t("Off = nobody sees it.")} checked={active} onChange={setActive} />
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
    <Dialog title={t("Link for {company}", { company })} onClose={onClose} wide footer={<Btn onClick={onClose}>{t("Close")}</Btn>}>
      <div className="space-y-3 text-[13px] text-slate-700">
        <p>{t("Send this link to the business. They open it on their device and can check codes there.")}</p>
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={t("Secret link")} className="w-full font-mono !text-xs" />
        <Btn variant="primary" onClick={copy}>{copied ? t("Copied") : t("Copy the link")}</Btn>
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
          {t("You see this link only once. Lost it? Make a new one: the old one stops working from that moment.")}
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
    <Dialog title={t("Confirm a code by hand")} onClose={onClose} footer={<Footer busy={busy} onClose={onClose} onSave={() => void save()} label={t("Confirm")} />}>
      <form className="space-y-3 text-[13px] text-slate-700" onSubmit={save}>
        <p>
          <span className="font-semibold">{row.title}</span> · <span className="font-mono">{row.code}</span>
        </p>
        <p>{t("Only do this if the business could not do it itself, and they have confirmed to you that it was given.")}</p>
        {row.kind === "deal" && (
          <Field label={t("With how many people were they?")}>
            <Input type="number" min={1} max={500} value={people} onChange={(e) => setPeople(e.target.value)} className="w-28" />
          </Field>
        )}
        {error && <ErrorNote message={error} />}
      </form>
    </Dialog>
  );
}
