/** The second step of signing in, for who turned it on: the code from the authenticator app, or a reserve code. */
import { FormEvent, useState } from "react";
import type { Me } from "@shared/types";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { Button, Field } from "./ui";

/** `ticket` comes with the first step; after Google it is in a cookie instead. */
export function TwoStepForm({ ticket, onSignedIn, onStartOver }: { ticket?: string; onSignedIn: (from?: string) => void; onStartOver: () => void }) {
  const { t } = useLang();
  const { setUser } = useAuth();
  const [code, setCode] = useState("");
  const [reserve, setReserve] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const verify = async (value: string) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ user: Me; from?: string }>("/auth/two-step", { method: "POST", body: { ticket, code: value } });
      setUser(r.user);
      onSignedIn(r.from);
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === "two_step_expired") setOver(true);
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void verify(code);
  };

  if (over) {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>
        <Button type="button" className="w-full" onClick={onStartOver}>{t("twoStep.startOver")}</Button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm text-navy-500">{t(reserve ? "twoStep.enterReserve" : "twoStep.enterApp")}</p>
      {reserve ? (
        <Field key="reserve" label={t("twoStep.reserveLabel")} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
      ) : (
        <Field
          key="app"
          label={t("auth.code.label")}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          autoFocus
          value={code}
          onChange={(e) => {
            const value = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCode(value);
            // six digits is the whole code: no need to press anything
            if (value.length === 6 && value !== code && !busy) void verify(value);
          }}
        />
      )}
      {err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>}
      <Button type="submit" loading={busy} disabled={reserve ? code.trim().length < 12 : code.length !== 6} className="w-full">
        {t("auth.login.submit")}
      </Button>
      <div className="flex justify-between gap-3 text-sm">
        <button type="button" className="py-2 text-left font-semibold text-brand-600" onClick={() => { setReserve(!reserve); setCode(""); setErr(null); }}>
          {t(reserve ? "twoStep.useApp" : "twoStep.useReserve")}
        </button>
        <button type="button" className="py-2 text-navy-400" onClick={onStartOver}>{t("twoStep.back")}</button>
      </div>
    </form>
  );
}
