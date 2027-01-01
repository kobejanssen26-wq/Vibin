/**
 * "I paid something": what, how much, who paid and for whom. Split equally among the ones ticked.
 */
import { useState } from "react";
import { CostSheet } from "./CostSheet";
import { Button, Field } from "../ui";
import { api, ApiRequestError } from "../../lib/api";
import { formatMoney } from "../../lib/format";
import { useLang } from "../../lib/i18n";
import { parseAmount, splitEqually } from "@shared/money";
import type { CostsDTO } from "@shared/types";

export function AddCostSheet({
  groupId,
  costs,
  preset,
  onClose,
  onSaved,
}: {
  groupId: string;
  costs: CostsDTO;
  preset?: { title: string; cents: number };
  onClose: () => void;
  onSaved: (next: CostsDTO) => void;
}) {
  const { t } = useLang();
  const members = costs.people.filter((p) => p.current);
  const me = members.find((p) => p.isYou);
  const [title, setTitle] = useState(preset?.title.slice(0, 80) ?? "");
  const [amount, setAmount] = useState(preset?.cents ? (preset.cents / 100).toFixed(2).replace(".", ",") : "");
  const [paidBy, setPaidBy] = useState(me?.id ?? members[0]?.id ?? "");
  const [shared, setShared] = useState<string[]>(members.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const cents = parseAmount(amount);
  const each = cents && shared.length ? splitEqually(cents, shared) : null;
  const label = (p: CostsDTO["people"][number]) => (p.isYou ? t("costs.you") : (p.name ?? t("costs.gone")));

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await api<{ costs: CostsDTO }>(`/groups/${groupId}/expenses`, { method: "POST", body: { title: title.trim(), amountCents: cents, paidBy, sharedWith: shared } });
      onSaved(res.costs);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
      setBusy(false);
    }
  };

  const chip = (on: boolean) => (on ? "chip-on" : "chip");

  return (
    <CostSheet title={t("costs.addTitle")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && cents && shared.length) void save();
        }}
      >
        <Field label={t("costs.what")} placeholder={t("costs.whatExample")} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        <div>
          <Field label={t("costs.amount")} inputMode="decimal" placeholder="24,50" value={amount} maxLength={12} onChange={(e) => setAmount(e.target.value)} />
          {amount.trim() && !cents && <p className="mt-1 text-xs font-medium text-danger-600">{t("costs.amountWrong")}</p>}
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-navy-700">{t("costs.paidBy")}</legend>
          <div className="flex flex-wrap gap-2">
            {members.map((p) => (
              <button key={p.id} type="button" aria-pressed={paidBy === p.id} className={chip(paidBy === p.id)} onClick={() => setPaidBy(p.id)}>
                {label(p)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-navy-700">{t("costs.forWhom")}</legend>
          <div className="flex flex-wrap gap-2">
            {members.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={shared.includes(p.id)}
                className={chip(shared.includes(p.id))}
                onClick={() => setShared((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))}
              >
                {label(p)}
              </button>
            ))}
          </div>
          {each && each.length > 0 && <p className="mt-2 text-sm text-navy-400">{t("costs.each", { amount: formatMoney(each[0]!.shareCents) })}</p>}
        </fieldset>

        {err && <p className="text-sm font-medium text-danger-600">{err}</p>}
        <Button type="submit" className="w-full" loading={busy} disabled={busy || !title.trim() || !cents || shared.length === 0}>
          {t("costs.save")}
        </Button>
      </form>
    </CostSheet>
  );
}
