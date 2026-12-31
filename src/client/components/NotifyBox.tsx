/** Messages outside the app: notifications in this browser and e-mail, with a switch per kind. */
import { useEffect, useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang, type Key } from "../lib/i18n";
import { inApp } from "../lib/native";
import { disablePush, enablePush, pushState, type PushState } from "../lib/push";

const KINDS = ["match", "near", "deadline", "plan", "after"] as const;

export function NotifyBox() {
  const { t } = useLang();
  const { user } = useAuth();
  const [state, setState] = useState<PushState | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // in the phone app the same sentences talk about the phone, not the browser
  const app = inApp() ? "App" : "";

  useEffect(() => {
    void pushState().then(setState);
    api<{ prefs: Record<string, boolean> }>("/me/notification-prefs").then((r) => setPrefs(r.prefs)).catch(() => {});
  }, []);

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
  const save = (change: Record<string, boolean>) =>
    run(async () => {
      setPrefs((p) => ({ ...p, ...change }));
      const r = await api<{ prefs: Record<string, boolean> }>("/me/notification-prefs", { method: "PUT", body: change });
      setPrefs(r.prefs);
    });
  const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
    <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm">
      {label}
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand-500" checked={checked} disabled={busy} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );

  return (
    <div className="card divide-y divide-paper-line text-left">
      <div className="px-4 py-3">
        {state === "ios-install" ? (
          <p className="text-xs text-navy-500">{t("notify.iosInstall")}</p>
        ) : state === "unsupported" ? (
          <p className="text-xs text-navy-500">{t(`notify.unsupported${app}` as Key)}</p>
        ) : state === "blocked" ? (
          <p className="text-xs text-navy-500">{t(`notify.blocked${app}` as Key)}</p>
        ) : state === "on" ? (
          <button type="button" disabled={busy} className="btn-outline w-full text-sm" onClick={() => run(async () => setState(await disablePush()))}>{t(`notify.pushOff${app}` as Key)}</button>
        ) : state === "off" ? (
          <button type="button" disabled={busy} className="btn-primary w-full text-sm" onClick={() => run(async () => setState(await enablePush()))}>{t(`notify.pushOn${app}` as Key)}</button>
        ) : null}
      </div>
      <Toggle label={t("notify.mail")} checked={prefs.mail_all !== false} onChange={(v) => save({ mail_all: v })} />
      {user && !user.isGuest && !user.emailVerified && (
        <div className="px-4 py-2.5 text-xs text-navy-500">
          {t("notify.confirmFirst")}{" "}
          <button
            type="button"
            disabled={busy || sent}
            className="font-bold text-brand-600"
            onClick={() => run(async () => { await api("/me/verify-email", { method: "POST", body: {} }); setSent(true); })}
          >
            {sent ? t("notify.confirmSent") : t("notify.confirmSend")}
          </button>
        </div>
      )}
      {KINDS.map((k) => (
        <Toggle key={k} label={t(`notify.kind.${k}` as Key)} checked={prefs[`n_${k}`] !== false} onChange={(v) => save({ [`n_${k}`]: v })} />
      ))}
      <p className="px-4 py-2.5 text-xs text-navy-400">{t("notify.rules")}</p>
      {err && <p className="px-4 py-2 text-xs font-medium text-danger-600">{err}</p>}
    </div>
  );
}
