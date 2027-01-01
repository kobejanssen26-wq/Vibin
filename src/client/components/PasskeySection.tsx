/** Profile → log in with Face ID or a fingerprint (a passkey) from now on. */
import { FormEvent, useEffect, useState } from "react";
import { browserSupportsWebAuthn, startRegistration, type PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { inApp } from "../lib/native";
import { ConfirmField, confirmation } from "./ConfirmField";
import { Button, SectionHead } from "./ui";

interface Passkey {
  id: string;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export function PasskeySection({ hasPassword }: { hasPassword: boolean }) {
  // the phone app shows this website in a window where passkeys don't work
  if (inApp() || !browserSupportsWebAuthn()) return null;
  return <Keys hasPassword={hasPassword} />;
}

function Keys({ hasPassword }: { hasPassword: boolean }) {
  const { t, lang } = useLang();
  const [keys, setKeys] = useState<Passkey[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<{ passkeys: Passkey[] }>("/me/passkeys")
      .then((r) => setKeys(r.passkeys))
      .catch(() => setKeys([]));
  }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const { options, ticket } = await api<{ options: PublicKeyCredentialCreationOptionsJSON; ticket: string }>("/me/passkeys/options", { method: "POST", body: confirmation(hasPassword, secret) });
      const response = await startRegistration({ optionsJSON: options });
      const r = await api<{ passkeys: Passkey[] }>("/me/passkeys", { method: "POST", body: { ticket, response } });
      setKeys(r.passkeys);
      setAdding(false);
      setSecret("");
      setDone(true);
    } catch (e) {
      // closing the phone's own window is not an error; "already registered" means this device is on
      if (e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError")) return;
      if (e instanceof Error && e.name === "InvalidStateError") setErr(t("passkeys.already"));
      else setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      const r = await api<{ passkeys: Passkey[] }>(`/me/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
      setKeys(r.passkeys);
      setDone(false);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    }
  };

  const date = (s: number) => new Date(s * 1000).toLocaleDateString(lang === "nl" ? "nl-BE" : "en-GB", { day: "numeric", month: "short", year: "numeric" });

  return (
    <section>
      <SectionHead label={t("passkeys.title")} />
      <div className="card divide-y divide-paper-line">
        <div className="px-4 py-3.5">
          <p className="text-sm text-navy-500">{t("passkeys.body")}</p>
          {done && <p className="mt-2 text-sm font-medium text-lime-700" role="status">{t("passkeys.added")}</p>}
          {!adding && (
            <Button variant="outline" className="mt-3 w-full" onClick={() => { setAdding(true); setDone(false); setErr(null); }}>
              {t("passkeys.add")}
            </Button>
          )}
          {adding && (
            <form onSubmit={add} className="mt-3 space-y-3">
              <ConfirmField hasPassword={hasPassword} label={t("profile.currentPassword")} value={secret} onChange={setSecret} />
              <Button type="submit" loading={busy} className="w-full">{t("passkeys.add")}</Button>
            </form>
          )}
          {err && <p className="mt-2 text-sm font-medium text-danger-600" role="alert">{err}</p>}
        </div>
        {keys?.map((k) => (
          <div key={k.id} className="flex items-center justify-between px-4 py-3">
            <div>
              <p className="text-sm font-semibold">{k.label}</p>
              <p className="text-xs text-navy-400">{t("passkeys.since", { date: date(k.createdAt) })}</p>
            </div>
            <button type="button" className="text-xs font-semibold text-danger-600" onClick={() => void remove(k.id)}>
              {t("passkeys.remove")}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
