import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AuthLayout } from "./authLayout";
import { Button, Field } from "../components/ui";
import { EmailCodeForm } from "../components/EmailCodeForm";
import { SignInChoices } from "../components/SignInChoices";
import { TwoStepForm } from "../components/TwoStepForm";
import { useAuth } from "../lib/auth";
import { ApiRequestError } from "../lib/api";
import { useLang, type Key } from "../lib/i18n";
import { useAuthOptions, useCaptcha } from "../lib/sign-in";

/** What /api/auth/google/callback can say when it sends someone back here. */
const GOOGLE_PROBLEMS = ["cancelled", "expired", "failed", "unverified", "blocked", "other"];

export function Login() {
  const { t } = useLang();
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string; ticket?: string } };
  const [search, setSearch] = useSearchParams();
  const options = useAuthOptions();
  const captcha = useCaptcha("login");
  const [mode, setMode] = useState<"password" | "code">("password");
  const [form, setForm] = useState({ email: "", password: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = loc.state?.from ?? "/app";
  const google = search.get("google");
  const googleProblem = google && GOOGLE_PROBLEMS.includes(google) ? t(`auth.google.${google}` as Key) : null;
  const signedIn = () => nav(from, { replace: true });
  // the second step: after the password or mail code (here or on the sign-up page), or after Google (which comes back with ?step=2 and the ticket in a cookie)
  const [ticket, setTicket] = useState<string | undefined>(loc.state?.ticket);
  const secondStep = ticket !== undefined || search.get("step") === "2";
  const startOver = () => {
    setTicket(undefined);
    setSearch({}, { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const second = await login(form, await captcha.headers());
      if (second) setTicket(second.ticket);
      else signedIn();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("auth.login.error"));
    } finally {
      captcha.reset();
      setBusy(false);
    }
  };

  const switchLink = "block w-full py-3 text-center text-sm font-semibold text-brand-600";

  return (
    <AuthLayout
      title={t(secondStep ? "twoStep.title" : "auth.login.title")}
      subtitle={t(secondStep ? "twoStep.subtitle" : "auth.login.subtitle")}
      footer={
        <>
          {t("auth.login.newHere")}{" "}
          <Link
            to="/signup"
            state={loc.state}
            className="font-semibold text-brand-600"
          >
            {t("auth.login.createAccount")}
          </Link>
        </>
      }
    >
      {secondStep ? (
        <TwoStepForm ticket={ticket} onSignedIn={(to) => nav(to ?? from, { replace: true })} onStartOver={startOver} />
      ) : (
        <>
      {googleProblem && <p role="alert" className="mb-4 text-sm font-medium text-danger-600">{googleProblem}</p>}
      <SignInChoices from={from} passkey onSignedIn={signedIn} />
      {mode === "code" ? (
        <>
          <EmailCodeForm initialEmail={form.email} onSignedIn={signedIn} onSecondStep={setTicket} />
          <button type="button" className={switchLink} onClick={() => setMode("password")}>{t("auth.usePassword")}</button>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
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
            autoComplete="current-password"
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          {captcha.box}
          {err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>}
          <Button type="submit" loading={busy} className="w-full">
            {t("auth.login.submit")}
          </Button>
          {options?.emailCode && (
            <Button type="button" variant="outline" className="w-full" onClick={() => { setErr(null); setMode("code"); }}>
              {t("auth.useCode")}
            </Button>
          )}
          <Link
            to="/forgot-password"
            className="block py-3 text-center text-sm text-navy-400"
          >
            {t("auth.login.forgot")}
          </Link>
        </form>
      )}
        </>
      )}
    </AuthLayout>
  );
}
