import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthLayout } from "./authLayout";
import { Button, Field } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ApiRequestError } from "../lib/api";
import { LIMITS } from "@shared/constants";
import { useLang } from "../lib/i18n";
import { EmailCodeForm } from "../components/EmailCodeForm";
import { SignInChoices } from "../components/SignInChoices";
import { useAuthOptions, useCaptcha } from "../lib/sign-in";

export function Signup() {
  const { t } = useLang();
  const { signup, user } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  // a guest keeps their name (and their groups and votes)
  const [form, setForm] = useState({ displayName: user?.isGuest ? user.displayName : "", email: "", password: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const options = useAuthOptions();
  const captcha = useCaptcha("signup");
  const [mode, setMode] = useState<"password" | "code">("password");
  const from = loc.state?.from ?? "/app";
  const signedIn = () => nav(from, { replace: true });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await signup({ ...form, acceptedTerms: agreed }, await captcha.headers());
      signedIn();
    } catch (e) {
      setErr(
        e instanceof ApiRequestError ? e.message : t("auth.signup.error"),
      );
    } finally {
      captcha.reset();
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={t("auth.signup.title")}
      subtitle={t("auth.signup.subtitle")}
      footer={
        <>
          {t("auth.signup.haveOne")}{" "}
          <Link to="/login" state={loc.state} className="font-semibold text-brand-600">
            {t("auth.login.submit")}
          </Link>
        </>
      }
    >
      <SignInChoices from={from} onSignedIn={signedIn} />
      {mode === "code" ? (
        <>
          <EmailCodeForm initialEmail={form.email} initialName={form.displayName} onSignedIn={signedIn} onSecondStep={(ticket) => nav("/login", { state: { from, ticket } })} />
          <button type="button" className="block w-full py-3 text-center text-sm font-semibold text-brand-600" onClick={() => setMode("password")}>{t("auth.usePassword")}</button>
        </>
      ) : (
      <form onSubmit={submit} className="space-y-4">
        <Field
          label={t("auth.signup.yourName")}
          autoComplete="name"
          required
          minLength={LIMITS.displayName.min}
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
        />
        <Field
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <Field
          label={t("auth.password")}
          type="password"
          autoComplete="new-password"
          required
          minLength={LIMITS.password.min}
          hint={t("auth.signup.passwordHint", { min: LIMITS.password.min })}
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-navy-500">
          <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-500" />
          <span>
            {t("auth.signup.terms")}{" "}
            <Link to="/terms" className="font-semibold underline">
              {t("auth.signup.termsLink")}
            </Link>
            . {t("auth.signup.readPrivacy")}{" "}
            <Link to="/privacy" className="font-semibold underline">
              {t("auth.signup.privacyLink")}
            </Link>
            .
          </span>
        </label>
        {captcha.box}
        {err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>}
        <Button type="submit" loading={busy} className="w-full">
          {t("auth.signup.submit")}
        </Button>
        {options?.emailCode && (
          <Button type="button" variant="outline" className="w-full" onClick={() => { setErr(null); setMode("code"); }}>
            {t("auth.useCode")}
          </Button>
        )}
      </form>
      )}
    </AuthLayout>
  );
}
