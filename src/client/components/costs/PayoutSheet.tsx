/**
 * Where others pay you back: the name on your bank account and the IBAN. Kept encrypted, shown only to who owes you.
 */
import { useState } from "react";
import { CostSheet } from "./CostSheet";
import { Button, Field } from "../ui";
import { api, ApiRequestError } from "../../lib/api";
import { useLang } from "../../lib/i18n";
import { cleanIban, formatIban } from "@shared/money";
import type { PayoutDTO } from "@shared/types";

export function PayoutSheet({ current, defaultName, onClose, onSaved }: { current: PayoutDTO | null; defaultName: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useLang();
  const [holderName, setName] = useState(current?.holderName ?? defaultName);
  const [iban, setIban] = useState(current ? formatIban(current.iban) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const clean = cleanIban(iban);

  const send = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setErr(null);
    try {
      await api("/me/payout", { method, body: method === "PUT" ? { holderName: holderName.trim(), iban: clean } : undefined });
      onSaved();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
      setBusy(false);
    }
  };

  return (
    <CostSheet title={t("costs.accountTitle")} onClose={onClose}>
      <p className="text-sm text-navy-400">{t("costs.accountWhy")}</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (clean && holderName.trim().length >= 2) void send("PUT");
        }}
      >
        <Field label={t("costs.holder")} autoComplete="name" value={holderName} maxLength={70} onChange={(e) => setName(e.target.value)} />
        <div>
          <Field label="IBAN" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="BE68 5390 0754 7034" value={iban} maxLength={42} onChange={(e) => setIban(e.target.value)} />
          {iban.replace(/\s/g, "").length >= 16 && !clean && <p className="mt-1 text-xs font-medium text-danger-600">{t("costs.ibanWrong")}</p>}
        </div>
        {err && <p className="text-sm font-medium text-danger-600">{err}</p>}
        <Button type="submit" className="w-full" loading={busy} disabled={busy || !clean || holderName.trim().length < 2}>
          {t("costs.save")}
        </Button>
        {current && (
          <button type="button" className="w-full text-sm font-semibold text-danger-600" disabled={busy} onClick={() => void send("DELETE")}>
            {t("costs.accountRemove")}
          </button>
        )}
      </form>
    </CostSheet>
  );
}
