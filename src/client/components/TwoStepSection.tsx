/**
 * Profile → two-step verification, for who wants it. Switching on: confirm it's you, scan the QR code with an authenticator
 * app, type its first code, keep the reserve codes. Switching off and new reserve codes ask for a code from the app.
 */
import { FormEvent, useEffect, useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { inApp, saveFileInApp } from "../lib/native";
import { ConfirmField, confirmation } from "./ConfirmField";
import { QrCode } from "./costs/QrCode";
import { Button, Field, SectionHead } from "./ui";

interface Status {
  on: boolean;
  since: number | null;
  codesLeft: number;
  emailConfirmed?: boolean;
}

type Step = "idle" | "confirm" | "scan" | "codes" | "off" | "newCodes";

export function TwoStepSection() {
  const { user } = useAuth();
  const { t, lang } = useLang();
  const hasPassword = user?.hasPassword !== false;
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [secret, setSecret] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState<"key" | "codes" | null>(null);

  useEffect(() => {
    api<Status>("/me/two-step")
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  if (!status) return null;

  const go = (next: Step) => {
    setStep(next);
    setSecret("");
    setCode("");
    setErr(null);
    setNote(null);
    setCopied(null);
  };

  const run = async (e: FormEvent | null, fn: () => Promise<void>) => {
    e?.preventDefault();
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

  const start = (e: FormEvent) =>
    run(e, async () => {
      const r = await api<{ secret: string; uri: string }>("/me/two-step/setup", { method: "POST", body: confirmation(hasPassword, secret) });
      go("scan");
      setSetup(r);
    });

  const showCodes = (r: Status & { codes: string[] }) => {
    setStatus((s) => ({ ...s, on: r.on, since: r.since, codesLeft: r.codesLeft }));
    go("codes");
    setCodes(r.codes);
    setSetup(null);
  };

  const enable = (e: FormEvent) => run(e, async () => showCodes(await api<Status & { codes: string[] }>("/me/two-step/enable", { method: "POST", body: { code } })));
  const renew = (e: FormEvent) => run(e, async () => showCodes(await api<Status & { codes: string[] }>("/me/two-step/codes", { method: "POST", body: { code } })));

  const disable = (e: FormEvent) =>
    run(e, async () => {
      const r = await api<Status>("/me/two-step/disable", { method: "POST", body: { code } });
      setStatus((s) => ({ ...s, ...r }));
      go("idle");
    });

  const resend = () =>
    run(null, async () => {
      await api("/me/verify-email", { method: "POST", body: {} });
      setNote(t("twoStep.resent"));
    });

  const copy = async (what: "key" | "codes", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
    } catch {
      /* clipboard blocked: the value is on the screen to copy by hand */
    }
  };

  const download = () => {
    const text = `VIBIN ${t("twoStep.title")}\r\n${user?.email ?? ""}\r\n\r\n${codes.join("\r\n")}\r\n`;
    if (inApp()) return saveFileInApp("vibin-reserve-codes.txt", "text/plain", text);
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "vibin-reserve-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const date = (s: number) => new Date(s * 1000).toLocaleDateString(lang === "nl" ? "nl-BE" : lang === "fr" ? "fr-BE" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const onPhone = !inApp() && typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  const error = err && <p className="text-sm font-medium text-danger-600" role="alert">{err}</p>;
  const cancel = (
    <button type="button" className="block w-full py-2 text-center text-sm text-navy-400" onClick={() => go("idle")}>
      {t("confirm.cancel")}
    </button>
  );

  return (
    <section>
      <SectionHead label={t("twoStep.title")} />
      <div className="card space-y-3 px-4 py-3.5">
        {step === "idle" && !status.on && (
          <>
            <p className="text-sm text-navy-500">{t("twoStep.body")}</p>
            {status.emailConfirmed === false ? (
              <>
                <p className="text-sm font-medium text-navy-700">{t("twoStep.confirmEmail")}</p>
                <Button variant="outline" className="w-full" loading={busy} onClick={() => void resend()}>{t("twoStep.resend")}</Button>
              </>
            ) : (
              <Button variant="outline" className="w-full" onClick={() => go("confirm")}>{t("twoStep.turnOn")}</Button>
            )}
            {note && <p className="text-sm font-medium text-lime-700" role="status">{note}</p>}
            {error}
          </>
        )}

        {step === "confirm" && (
          <form onSubmit={start} className="space-y-3">
            <ConfirmField hasPassword={hasPassword} label={t("profile.currentPassword")} value={secret} onChange={setSecret} />
            {error}
            <Button type="submit" loading={busy} className="w-full">{t("twoStep.continue")}</Button>
            {cancel}
          </form>
        )}

        {step === "scan" && setup && (
          <form onSubmit={enable} className="space-y-3">
            <p className="text-sm text-navy-700">{t("twoStep.getApp")}</p>
            <p className="text-sm text-navy-700">{t("twoStep.scan")}</p>
            <QrCode text={setup.uri} label={t("twoStep.qrLabel")} className="mx-auto h-48 w-48 rounded-lg" />
            {onPhone && (
              <a className="btn-outline w-full" href={setup.uri}>{t("twoStep.openApp")}</a>
            )}
            <div className="rounded-xl bg-paper-soft px-3 py-2.5">
              <p className="text-xs text-navy-500">{t("twoStep.typeKey")}</p>
              <p className="mt-1 break-all font-mono text-sm font-semibold text-navy">{setup.secret.match(/.{1,4}/g)?.join(" ")}</p>
              <button type="button" className="mt-1 py-1 text-xs font-semibold text-brand-600" onClick={() => void copy("key", setup.secret)}>
                {t(copied === "key" ? "twoStep.copied" : "twoStep.copy")}
              </button>
            </div>
            <p className="text-sm text-navy-700">{t("twoStep.typeCode")}</p>
            <Field label={t("auth.code.label")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            {error}
            <Button type="submit" loading={busy} disabled={code.length !== 6} className="w-full">{t("twoStep.finish")}</Button>
            {cancel}
          </form>
        )}

        {step === "codes" && (
          <>
            <p className="text-sm font-medium text-navy-700" role="status">{t("twoStep.saveCodes")}</p>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-paper-soft px-3 py-3 font-mono text-sm font-semibold text-navy">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => void copy("codes", codes.join("\n"))}>{t(copied === "codes" ? "twoStep.copied" : "twoStep.copy")}</Button>
              <Button variant="outline" onClick={download}>{t("twoStep.download")}</Button>
            </div>
            <Button className="w-full" onClick={() => { setCodes([]); go("idle"); }}>{t("twoStep.done")}</Button>
          </>
        )}

        {step === "idle" && status.on && (
          <>
            <p className="text-sm font-semibold text-lime-700">{status.since ? t("twoStep.onSince", { date: date(status.since) }) : ""}</p>
            <p className="text-sm text-navy-500">{t("twoStep.codesLeft", { n: status.codesLeft })}</p>
            {!inApp() && <p className="text-xs text-navy-400">{t("twoStep.faceNote")}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => go("newCodes")}>{t("twoStep.newCodes")}</Button>
              <Button variant="outline" onClick={() => go("off")}>{t("twoStep.turnOff")}</Button>
            </div>
          </>
        )}

        {(step === "off" || step === "newCodes") && (
          <form onSubmit={step === "off" ? disable : renew} className="space-y-3">
            <p className="text-sm text-navy-500">{t("twoStep.needCode")}</p>
            <Field label={t("twoStep.codeField")} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={20} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
            {error}
            <Button type="submit" loading={busy} disabled={code.trim().length < 6} className="w-full">
              {t(step === "off" ? "twoStep.turnOff" : "twoStep.newCodes")}
            </Button>
            {cancel}
          </form>
        )}
      </div>
    </section>
  );
}
