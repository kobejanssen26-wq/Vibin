/** Sign in, or sign up, without a password: e-mail → 6-digit code (→ first name, if the account is new). */
import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { LIMITS } from "@shared/constants";
import type { Me } from "@shared/types";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { useCaptcha } from "../lib/sign-in";
import { Button, Field } from "./ui";

/** `onSecondStep`: the account has two-step verification on, so the code from their app is still needed. */
export function EmailCodeForm({ initialEmail = "", initialName = "", onSignedIn, onSecondStep }: { initialEmail?: string; initialName?: string; onSignedIn: () => void; onSecondStep: (ticket: string) => void }) {
  const { t } = useLang();
  const { setUser } = useAuth();
  const captcha = useCaptcha("code");
  const [step, setStep] = useState<"email" | "code" | "name">("email");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [name, setName] = useState(initialName);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      try {
        await api("/auth/code/request", { method: "POST", body: { email }, headers: await captcha.headers() });
      } finally {
        captcha.reset();
      }
      setCode("");
      setStep("code");
    });

  const verify = (value: string) =>
    run(async () => {
      const r = await api<{ user?: Me; needsName?: boolean; twoStep?: boolean; ticket?: string }>("/auth/code/verify", { method: "POST", body: { email, code: value } });
      if (r.twoStep) {
        onSecondStep(r.ticket ?? "");
        return;
      }
      if (r.needsName) {
        setTicket(r.ticket ?? "");
        setStep("name");
        return;
      }
      setUser(r.user!);
      onSignedIn();
    });

  const complete = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ user?: Me; twoStep?: boolean; ticket?: string }>("/auth/code/complete", { method: "POST", body: { ticket, displayName: name, acceptedTerms: agreed } });
      // the address got an account (with two-step verification) in the meantime
      if (r.twoStep) {
        onSecondStep(r.ticket ?? "");
        return;
      }
      setUser(r.user!);
      onSignedIn();
    });
  };

  const error = err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>;

  if (step === "email") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Field label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        {captcha.box}
        {error}
        <Button type="submit" loading={busy} className="w-full">{t("auth.code.send")}</Button>
      </form>
    );
  }

  if (step === "code") {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void verify(code);
        }}
      >
        <p className="text-sm text-navy-500" role="status">{t("auth.code.sent", { email })}</p>
        <Field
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
        {captcha.box}
        {error}
        <Button type="submit" loading={busy} disabled={code.length !== 6} className="w-full">{t("auth.login.submit")}</Button>
        <div className="flex justify-between text-sm">
          <button type="button" className="py-2 font-semibold text-brand-600" onClick={() => void send()} disabled={busy}>{t("auth.code.again")}</button>
          <button type="button" className="py-2 text-navy-400" onClick={() => { setStep("email"); setErr(null); }}>{t("auth.code.otherEmail")}</button>
        </div>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={complete}>
      <p className="text-sm text-navy-500">{t("auth.code.almost")}</p>
      <Field label={t("auth.signup.yourName")} autoComplete="given-name" required autoFocus minLength={LIMITS.displayName.min} maxLength={LIMITS.displayName.max} value={name} onChange={(e) => setName(e.target.value)} />
      <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-navy-500">
        <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-500" />
        <span>
          {t("auth.signup.terms")}{" "}
          <Link to="/terms" className="font-semibold underline">{t("auth.signup.termsLink")}</Link>. {t("auth.signup.readPrivacy")}{" "}
          <Link to="/privacy" className="font-semibold underline">{t("auth.signup.privacyLink")}</Link>.
        </span>
      </label>
      {error}
      <Button type="submit" loading={busy} className="w-full">{t("auth.signup.submit")}</Button>
    </form>
  );
}
