/** "Continue with Google" and "Face ID or fingerprint", above the ordinary form. Neither exists inside the phone app. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { browserSupportsWebAuthn, startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import type { Me } from "@shared/types";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { inApp } from "../lib/native";
import { useAuthOptions } from "../lib/sign-in";
import { Button } from "./ui";

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

export function SignInChoices({ from, passkey = false, onSignedIn }: { from: string; passkey?: boolean; onSignedIn: () => void }) {
  const { t, lang } = useLang();
  const { setUser } = useAuth();
  const options = useAuthOptions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const app = inApp();
  const google = !app && !!options?.google;
  const face = !app && passkey && browserSupportsWebAuthn();
  if (!google && !face) return null;

  const withPasskey = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { options, ticket } = await api<{ options: PublicKeyCredentialRequestOptionsJSON; ticket: string }>("/auth/passkey/options", { method: "POST", body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      const { user } = await api<{ user: Me }>("/auth/passkey", { method: "POST", body: { ticket, response } });
      setUser(user);
      onSignedIn();
    } catch (e) {
      // closing the phone's own window is not an error
      if (e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError")) return;
      setErr(e instanceof ApiRequestError ? e.message : t("auth.passkey.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-5 space-y-2.5">
      {google && (
        <a className="btn-outline w-full" href={`/api/auth/google?from=${encodeURIComponent(from)}&lang=${lang}`}>
          <GoogleMark />
          {t("auth.google")}
        </a>
      )}
      {face && (
        <Button type="button" variant="outline" className="w-full" loading={busy} onClick={withPasskey}>
          {t("auth.passkey")}
        </Button>
      )}
      {err && <p role="alert" className="text-sm font-medium text-danger-600">{err}</p>}
      {google && (
        <p className="text-center text-xs text-navy-400">
          {t("auth.byContinuing")}{" "}
          <Link to="/terms" className="underline">{t("auth.signup.termsLink")}</Link>. {t("auth.signup.readPrivacy")}{" "}
          <Link to="/privacy" className="underline">{t("auth.signup.privacyLink")}</Link>.
        </p>
      )}
      <div className="flex items-center gap-3 pt-1 text-xs text-navy-400" aria-hidden="true">
        <span className="h-px flex-1 bg-paper-line" />
        {t("auth.or")}
        <span className="h-px flex-1 bg-paper-line" />
      </div>
    </div>
  );
}
