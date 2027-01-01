import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { AuthLayout } from "./authLayout";
import { Button, Field } from "../components/ui";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { useCaptcha } from "../lib/sign-in";

export function ForgotPassword() {
  const { t } = useLang();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const captcha = useCaptcha("reset");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/request-reset", { method: "POST", body: { email }, headers: await captcha.headers() });
      setSent(true);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      captcha.reset();
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={t("auth.forgot.title")}
      subtitle={t("auth.forgot.subtitle")}
      footer={
        <Link to="/login" className="font-semibold text-brand-600">
          {t("auth.forgot.backToLogin")}
        </Link>
      }
    >
      {sent ? (
        <p className="text-sm text-navy-400">{t("auth.forgot.sent", { email })}</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field
            label={t("auth.email")}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {captcha.box}
          {err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>}
          <Button type="submit" loading={busy} className="w-full">
            {t("auth.forgot.submit")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
