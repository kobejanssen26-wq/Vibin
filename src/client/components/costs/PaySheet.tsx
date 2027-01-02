/**
 * One payment that settles things: a SEPA QR with the name, IBAN, amount and message filled in (scan it with a banking app),
 * the same details to copy, and "paid" to note it afterwards. VIBIN moves no money.
 */
import { useState } from "react";
import { CostSheet } from "./CostSheet";
import { QrCode } from "./QrCode";
import { Button } from "../ui";
import { formatMoney } from "../../lib/format";
import { useLang } from "../../lib/i18n";
import { epcPayload, formatIban } from "@shared/money";
import type { PayoutDTO } from "@shared/types";

export function PaySheet({
  mode,
  otherName,
  amountCents,
  account,
  message,
  busy,
  error,
  onClose,
  onPaid,
  onAddAccount,
}: {
  /** "pay": you owe them. "receive": they owe you, and they scan this from your screen. */
  mode: "pay" | "receive";
  otherName: string;
  amountCents: number;
  /** the receiver's account; null when they didn't fill one in */
  account: PayoutDTO | null;
  message: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPaid: () => void;
  onAddAccount: () => void;
}) {
  const { t } = useLang();
  const [copied, setCopied] = useState<string | null>(null);
  const amount = formatMoney(amountCents);

  const copy = async (what: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  };

  const Line = ({ id, label, value, copyValue }: { id: string; label: string; value: string; copyValue: string }) => (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-paper-soft px-3 py-2">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">{label}</p>
        <p className="break-all text-sm font-semibold text-navy">{value}</p>
      </div>
      <button type="button" className="shrink-0 text-sm font-semibold text-brand-600" onClick={() => void copy(id, copyValue)}>
        {copied === id ? t("costs.copied") : t("costs.copy")}
      </button>
    </div>
  );

  return (
    <CostSheet title={mode === "pay" ? t("costs.payTitle", { name: otherName, amount }) : t("costs.receiveTitle", { name: otherName, amount })} onClose={onClose}>
      {account ? (
        <>
          <p className="text-sm text-navy-400">{mode === "pay" ? t("costs.payHow") : t("costs.receiveHow", { name: otherName })}</p>
          <div className="mx-auto w-56 rounded-2xl bg-white p-2 shadow-sm" data-pay-qr>
            <QrCode text={epcPayload({ name: account.holderName, iban: account.iban, amountCents, text: message })} label={t("costs.qrLabel")} className="h-full w-full" />
          </div>
          {mode === "pay" && (
            <div className="space-y-2">
              <Line id="name" label={t("costs.holder")} value={account.holderName} copyValue={account.holderName} />
              <Line id="iban" label="IBAN" value={formatIban(account.iban)} copyValue={account.iban} />
              <Line id="amount" label={t("costs.amount")} value={amount} copyValue={(amountCents / 100).toFixed(2).replace(".", ",")} />
              <Line id="message" label={t("costs.message")} value={message} copyValue={message} />
            </div>
          )}
        </>
      ) : mode === "pay" ? (
        <p className="text-sm text-navy-500">{t("costs.noAccountThem", { name: otherName })}</p>
      ) : (
        <>
          <p className="text-sm text-navy-500">{t("costs.noAccountYou")}</p>
          <Button className="w-full" variant="outline" onClick={onAddAccount}>
            {t("costs.accountAdd")}
          </Button>
        </>
      )}
      {error && <p className="text-sm font-medium text-danger-600">{error}</p>}
      <Button className="w-full" loading={busy} disabled={busy} onClick={onPaid}>
        {mode === "pay" ? t("costs.iPaid") : t("costs.iGotIt")}
      </Button>
      <p className="text-center text-xs text-navy-400">{t("costs.noMoney")}</p>
    </CostSheet>
  );
}
