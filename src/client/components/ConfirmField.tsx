/**
 * "Is it really you?" before something that matters: your password, or, for an account made with a mailed code or Google
 * (no password), a code we mail you.
 */
import { useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { Field } from "./ui";

export function ConfirmField({ hasPassword, label, value, onChange, error }: { hasPassword: boolean; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const { t } = useLang();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [sendErr, setSendErr] = useState<string | null>(null);

  if (hasPassword) {
    return <Field label={label} type="password" autoComplete="current-password" required value={value} onChange={(e) => onChange(e.target.value)} error={error} />;
  }

  const send = async () => {
    setState("busy");
    setSendErr(null);
    try {
      await api("/me/confirm-code", { method: "POST", body: {} });
      setState("sent");
    } catch (e) {
      setSendErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
      setState("idle");
    }
  };

  return (
    <div className="space-y-2">
      <Field label={t("confirm.code")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} error={error} />
      <button type="button" className="text-sm font-semibold text-brand-600" onClick={() => void send()} disabled={state === "busy"}>
        {state === "sent" ? t("auth.code.again") : t("auth.code.send")}
      </button>
      {state === "sent" && <p className="text-xs text-navy-500" role="status">{t("confirm.sent")}</p>}
      {sendErr && <p className="text-xs font-medium text-danger-600" role="alert">{sendErr}</p>}
    </div>
  );
}

/** The two shapes the server accepts. */
export const confirmation = (hasPassword: boolean, value: string, passwordKey: "password" | "currentPassword" = "password") =>
  hasPassword ? { [passwordKey]: value } : { code: value };
