/**
 * "Don't miss anything?": how a guest gets back later: a personal link, their e-mail address, an account, or not now.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { Overlay } from "./Overlay";
import { Button } from "./ui";
import { NotifyBox } from "./NotifyBox";

export function GuestSave({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang();
  const nav = useNavigate();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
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

  const copy = () =>
    run(async () => {
      const url = link ?? (await api<{ url: string }>("/guest/link", { method: "POST", body: {} })).url;
      setLink(url);
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      } catch {
        setCopied(false); // the link is shown below to copy by hand
      }
    });

  return (
    <Overlay onClose={onClose} labelledBy="guest-save-title">
      <div className="safe-b max-h-full w-full max-w-md overflow-y-auto rounded-t-3xl bg-paper p-5 sm:rounded-3xl">
        <h2 id="guest-save-title" className="text-xl font-extrabold">{t("guest.saveTitle")}</h2>
        <p className="mt-1 text-sm text-navy-500">{t("guest.saveBody")}</p>
        <Button className="mt-4 w-full" loading={busy} onClick={copy}>{t("guest.copyLink")}</Button>
        {link && (
          <div className="mt-2 text-xs text-navy-500" role="status">
            <p>{copied ? t("guest.linkCopied") : t("guest.linkHere")}</p>
            <input readOnly value={link} aria-label={t("guest.copyLink")} onFocus={(e) => e.currentTarget.select()} className="field mt-1 w-full text-xs" />
          </div>
        )}
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("/guest/email", { method: "POST", body: { email, lang } });
              setSent(true);
            });
          }}
        >
          <label className="block text-sm font-semibold text-navy-700" htmlFor="guest-email">{t("guest.emailLabel")}</label>
          <div className="mt-1.5 flex gap-2">
            <input id="guest-email" type="email" required autoComplete="email" className="field min-w-0 flex-1" value={email} onChange={(e) => { setEmail(e.target.value); setSent(false); }} />
            <button type="submit" className="btn-outline shrink-0 px-3 text-sm" disabled={busy}>{t("guest.emailSend")}</button>
          </div>
          <p className="mt-2 text-xs text-navy-400">{t("guest.emailNote")}</p>
          {sent && <p className="mt-2 text-xs text-navy-500" role="status">{t("guest.emailSent")}</p>}
        </form>
        {err && <p className="mt-2 text-sm font-medium text-danger-600">{err}</p>}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-navy-700">{t("notify.title")}</summary>
          <div className="mt-2"><NotifyBox /></div>
        </details>
        <Button variant="outline" className="mt-4 w-full" onClick={() => nav("/signup")}>{t("guest.makeAccount")}</Button>
        <button type="button" className="mt-2 w-full py-2 text-sm font-semibold text-brand-600" onClick={onClose}>
          {t("guest.notNow")}
        </button>
      </div>
    </Overlay>
  );
}
