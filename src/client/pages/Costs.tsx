/**
 * Splitting costs in a group: where you stand, who pays whom (with a payment QR), what was paid, and your bank account.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Button, ErrorState, LoadingScreen, SectionHead } from "../components/ui";
import { PageHeader } from "../components/PageHeader";
import { useConfirm } from "../components/Confirm";
import { AddCostSheet } from "../components/costs/AddCostSheet";
import { PayoutSheet } from "../components/costs/PayoutSheet";
import { PaySheet } from "../components/costs/PaySheet";
import { IconClose } from "../components/icons";
import { api, ApiRequestError } from "../lib/api";
import { formatDay, formatMoney } from "../lib/format";
import { useLang } from "../lib/i18n";
import { formatIban } from "@shared/money";
import type { CostsDTO } from "@shared/types";

type Open = { kind: "add"; preset?: { title: string; cents: number } } | { kind: "account" } | { kind: "pay"; from: string; to: string; amountCents: number } | null;

export function Costs() {
  const { t } = useLang();
  const confirm = useConfirm();
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const [costs, setCosts] = useState<CostsDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Open>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<{ costs: CostsDTO }>(`/groups/${id}/expenses`);
      setCosts(res.costs);
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t() only words the error
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // from a plan: "add what this cost" with the name and the price filled in (once)
  const preset = useRef(false);
  useEffect(() => {
    if (!costs || preset.current || !params.get("add")) return;
    preset.current = true;
    const cents = Number(params.get("cents"));
    setOpen({ kind: "add", preset: { title: params.get("title") ?? "", cents: Number.isInteger(cents) && cents > 0 ? cents : 0 } });
    setParams({}, { replace: true });
  }, [costs, params, setParams]);

  if (err && !costs) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!costs) return <LoadingScreen />;

  const me = costs.people.find((p) => p.isYou);
  const myId = me?.id ?? "";
  const person = (who: string) => costs.people.find((p) => p.id === who);
  const name = (who: string) => (who === myId ? t("costs.you") : (person(who)?.name ?? t("costs.gone")));
  const net = me?.netCents ?? 0;
  const myAccount = costs.payees[myId] ?? null;

  const call = async (path: string, method: "POST" | "DELETE", body?: unknown) => {
    setBusy(true);
    setActionErr(null);
    try {
      const res = await api<{ costs: CostsDTO }>(path, { method, body });
      setCosts(res.costs);
      return true;
    } catch (e) {
      setActionErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const markPaid = async (from: string, to: string, amountCents: number) => {
    if (await call(`/groups/${id}/payments`, "POST", { from, to, amountCents })) setOpen(null);
  };

  const remove = async (what: "expenses" | "payments", entry: string, label: string) => {
    if (!(await confirm({ title: t("costs.removeTitle"), message: t("costs.removeBody", { title: label }), confirmLabel: t("costs.remove"), tone: "danger" }))) return;
    await call(`/groups/${id}/${what}/${entry}`, "DELETE");
  };

  const pay = open?.kind === "pay" ? open : null;
  const payOther = pay ? (pay.from === myId ? pay.to : pay.from) : "";

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      <PageHeader back={{ to: `/groups/${id}`, label: costs.groupName }} title={t("costs.title")} subtitle={costs.totalCents ? t("costs.total", { amount: formatMoney(costs.totalCents) }) : undefined} />

      <div className="rounded-3xl bg-navy p-5 text-white" data-cost-balance>
        <p className="text-sm font-bold text-lime-400">{t("costs.yourBalance")}</p>
        <p className="mt-1 text-2xl font-extrabold">
          {net > 0 ? t("costs.youGet", { amount: formatMoney(net) }) : net < 0 ? t("costs.youOwe", { amount: formatMoney(-net) }) : costs.expenses.length ? t("costs.even") : t("costs.nothingYet")}
        </p>
        <button type="button" className="btn-lime mt-4 w-full" onClick={() => setOpen({ kind: "add" })}>
          {t("costs.add")}
        </button>
      </div>

      {actionErr && <p className="rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700">{actionErr}</p>}

      {costs.transfers.length > 0 && (
        <section>
          <SectionHead label={t("costs.whoPays")} />
          <div className="hairline">
            {costs.transfers.map((tr) => (
              <div key={`${tr.from}-${tr.to}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3.5" data-transfer>
                <div className="min-w-[10rem] flex-1">
                  <p className="text-sm font-semibold">
                    {name(tr.from)} → {name(tr.to)}
                  </p>
                  <p className="text-xs text-navy-400">{formatMoney(tr.amountCents)}</p>
                </div>
                {tr.from === myId ? (
                  <Button className="ml-auto !px-4 !py-2 text-sm" onClick={() => setOpen({ kind: "pay", ...tr })}>
                    {t("costs.pay")}
                  </Button>
                ) : tr.to === myId ? (
                  <Button className="ml-auto !px-4 !py-2 text-sm" variant="outline" onClick={() => setOpen({ kind: "pay", ...tr })}>
                    {t("costs.showQr")}
                  </Button>
                ) : costs.isCreator ? (
                  <button type="button" className="ml-auto text-sm font-semibold text-brand-600" disabled={busy} onClick={() => void markPaid(tr.from, tr.to, tr.amountCents)}>
                    {t("costs.markPaid")}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      )}

      {costs.expenses.length > 0 && (
        <section>
          <SectionHead label={t("costs.list")} count={`${costs.expenses.length}`} />
          <div className="hairline">
            {costs.expenses.map((e) => (
              <div key={e.id} className="flex items-center gap-3 p-3.5" data-expense>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{e.title}</p>
                  <p className="text-xs text-navy-400">
                    {t("costs.paidByFor", { name: name(e.paidBy), n: e.sharedWith.length })} · {formatDay(e.createdAt)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{formatMoney(e.amountCents)}</p>
                  {e.yourShareCents > 0 && <p className="text-xs text-navy-400">{t("costs.yourShare", { amount: formatMoney(e.yourShareCents) })}</p>}
                </div>
                {e.canDelete && (
                  <button type="button" aria-label={t("costs.removeThis", { title: e.title })} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-navy-400 hover:bg-navy/5" onClick={() => void remove("expenses", e.id, e.title)}>
                    <IconClose size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {costs.payments.length > 0 && (
        <section>
          <SectionHead label={t("costs.paidList")} />
          <div className="hairline">
            {costs.payments.map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-3.5" data-payment>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{t("costs.paidLine", { from: name(p.from), to: name(p.to), amount: formatMoney(p.amountCents) })}</p>
                  <p className="text-xs text-navy-400">{formatDay(p.createdAt)}</p>
                </div>
                {p.canDelete && (
                  <button
                    type="button"
                    aria-label={t("costs.removeThis", { title: formatMoney(p.amountCents) })}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-navy-400 hover:bg-navy/5"
                    onClick={() => void remove("payments", p.id, formatMoney(p.amountCents))}
                  >
                    <IconClose size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card p-4" data-my-account>
        <p className="text-sm font-bold">{t("costs.accountTitle")}</p>
        {myAccount ? (
          <p className="mt-1 break-all text-sm text-navy-500">
            {myAccount.holderName} · {formatIban(myAccount.iban)}
          </p>
        ) : (
          <p className="mt-1 text-sm text-navy-400">{t("costs.accountWhy")}</p>
        )}
        <button type="button" className="mt-2 text-sm font-semibold text-brand-600" onClick={() => setOpen({ kind: "account" })}>
          {myAccount ? t("costs.accountChange") : t("costs.accountAdd")}
        </button>
      </section>

      {open?.kind === "add" && (
        <AddCostSheet
          groupId={id}
          costs={costs}
          preset={open.preset}
          onClose={() => setOpen(null)}
          onSaved={(next) => {
            setCosts(next);
            setOpen(null);
          }}
        />
      )}
      {open?.kind === "account" && (
        <PayoutSheet
          current={myAccount}
          defaultName={me?.name ?? ""}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
      {pay && (
        <PaySheet
          mode={pay.from === myId ? "pay" : "receive"}
          otherName={name(payOther)}
          amountCents={pay.amountCents}
          account={costs.payees[pay.to] ?? null}
          message={`Vibin ${costs.groupName}`}
          busy={busy}
          error={actionErr}
          onClose={() => {
            setOpen(null);
            setActionErr(null);
          }}
          onPaid={() => void markPaid(pay.from, pay.to, pay.amountCents)}
          onAddAccount={() => setOpen({ kind: "account" })}
        />
      )}
    </div>
  );
}
