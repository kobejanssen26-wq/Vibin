/**
 * /zaak — for the business, no account. The secret link from VIBIN carries a token after "#" (which never reaches server logs);
 * opening it sets a cookie on this device. After that: type a guest's code, look, confirm.
 */
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { formatDay, formatTime } from "../lib/format";
import { Button, LoadingScreen, SectionHead } from "../components/ui";
import { IconCheck } from "../components/icons";
import { CODE_LENGTH, formatCode, normalizeCode, type VenueCodeDTO, type VenueHomeDTO } from "@shared/rewards";
import { companyLine } from "@shared/company";

export function Venue() {
  const { t, lang, setLang } = useLang();
  const [home, setHome] = useState<VenueHomeDTO | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "nolink">("loading");
  const [input, setInput] = useState("");
  const [found, setFound] = useState<VenueCodeDTO | null>(null);
  const [people, setPeople] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setHome(await api<VenueHomeDTO>("/zaak/me"));
      setState("ready");
    } catch {
      setState("nolink");
    }
  }, []);

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.appendChild(robots);
    void (async () => {
      const token = location.hash.slice(1);
      if (token) {
        // the link has done its work: keep it out of the address bar and the history
        history.replaceState(null, "", location.pathname);
        try {
          await api("/zaak/session", { method: "POST", body: { token } });
        } catch {
          setState("nolink");
          return;
        }
      }
      await load();
    })();
    return () => robots.remove();
  }, [load]);

  const check = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setFound(null);
    try {
      const { code } = await api<{ code: VenueCodeDTO }>("/zaak/check", { method: "POST", body: { code: input } });
      setFound(code);
      setPeople(code.kind === "deal" ? (code.groupSize ?? code.minPeople ?? 1) : 1);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("extras.error"));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!found) return;
    setBusy(true);
    setErr(null);
    try {
      const { code } = await api<{ code: VenueCodeDTO }>("/zaak/confirm", { method: "POST", body: { code: found.code, people } });
      setFound(code);
      setInput("");
      await load();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("extras.error"));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await api("/zaak/logout", { method: "POST", body: {} }).catch(() => {});
    setHome(null);
    setFound(null);
    setState("nolink");
  };

  const toggle = (
    <button type="button" className="text-xs font-bold text-navy-400" onClick={() => setLang(lang === "nl" ? "en" : "nl")}>
      {lang === "nl" ? "English" : "Nederlands"}
    </button>
  );

  // who runs this page and what happens with the data: reachable from here too (the company has no VIBIN account)
  const legal = (
    <p className="text-center text-xs text-navy-400">
      <Link className="underline" to={`/privacy?lang=${lang}`}>{t("footer.privacy")}</Link> ·{" "}
      <Link className="underline" to={`/terms?lang=${lang}`}>{t("footer.terms")}</Link>
      {companyLine() ? ` · ${companyLine()}` : ""}
    </p>
  );

  if (state === "loading") return <LoadingScreen />;
  if (state === "nolink" || !home)
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <p className="text-sm font-bold text-brand-600">VIBIN</p>
        <h1 className="mt-2 text-xl font-extrabold">{t("venue.noLinkTitle")}</h1>
        <p className="mt-2 text-sm text-navy-400">{t("venue.noLinkBody")}</p>
        <div className="mt-6">{toggle}</div>
        <div className="mt-6">{legal}</div>
      </main>
    );

  return (
    <main className="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-brand-600">VIBIN</p>
          <h1 className="truncate text-[22px] font-extrabold leading-tight">{home.companyName}</h1>
        </div>
        {toggle}
      </header>

      <form onSubmit={check} className="card space-y-3 p-4">
        <label className="block">
          <span className="text-sm font-bold">{t("venue.codeLabel")}</span>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            maxLength={24}
            placeholder="XXXX XXXX"
            className="field mt-1 text-center font-mono text-2xl font-extrabold tracking-[0.2em]"
          />
        </label>
        <Button type="submit" className="w-full" loading={busy} disabled={normalizeCode(input).length !== CODE_LENGTH}>
          {t("venue.check")}
        </Button>
        {err && <p role="alert" className="text-sm text-danger-600">{err}</p>}
      </form>

      {found && (
        <div className="card p-4" aria-live="polite">
          <p className="font-mono text-sm font-bold text-navy-400">{formatCode(found.code)}</p>
          <p className="mt-1 text-lg font-extrabold leading-snug">{found.title}</p>
          {found.conditions && <p className="mt-1 text-sm text-navy-500">{found.conditions}</p>}
          <p className="mt-2 text-sm">
            {found.kind === "deal"
              ? t("venue.group", { name: found.groupName ?? "VIBIN", n: found.groupSize ?? 0 })
              : t("venue.person", { name: found.personName ?? "" })}
          </p>
          {found.kind === "deal" && found.minPeople !== null && found.minPeople > 1 && <p className="text-xs text-navy-400">{t("venue.minPeople", { n: found.minPeople })}</p>}

          {found.status === "open" ? (
            <div className="mt-3 border-t border-paper-line pt-3">
              {found.kind === "deal" && (
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold">{t("venue.howMany")}</span>
                  <span className="flex items-center gap-3">
                    <button type="button" aria-label={t("venue.less")} className="btn-outline h-10 w-10 p-0" onClick={() => setPeople((p) => Math.max(1, p - 1))}>
                      −
                    </button>
                    <span className="w-8 text-center text-lg font-extrabold">{people}</span>
                    <button type="button" aria-label={t("venue.more")} className="btn-outline h-10 w-10 p-0" onClick={() => setPeople((p) => Math.min(500, p + 1))}>
                      +
                    </button>
                  </span>
                </div>
              )}
              <Button variant="dark" className="w-full" onClick={confirm} loading={busy}>
                {t("venue.confirm")}
              </Button>
              <p className="mt-2 text-center text-xs text-navy-400">{t("venue.validUntil", { day: formatDay(found.expiresAt), time: formatTime(found.expiresAt) })}</p>
            </div>
          ) : (
            <p className="mt-3 flex items-center gap-2 border-t border-paper-line pt-3 text-sm font-bold">
              {found.status === "confirmed" && <IconCheck size={18} />}
              {found.status === "confirmed" && found.confirmedAt
                ? t("venue.confirmedOn", { day: formatDay(found.confirmedAt), time: formatTime(found.confirmedAt) })
                : t("venue.notValid")}
            </p>
          )}
        </div>
      )}

      <section>
        <SectionHead label={t("venue.thisMonth")} />
        <div className="grid grid-cols-2 gap-2">
          <div className="card p-3 text-center">
            <p className="text-2xl font-extrabold">{home.monthGroups}</p>
            <p className="text-xs text-navy-400">{t("venue.groups")}</p>
          </div>
          <div className="card p-3 text-center">
            <p className="text-2xl font-extrabold">{home.monthPeople}</p>
            <p className="text-xs text-navy-400">{t("venue.people")}</p>
          </div>
        </div>
      </section>

      {home.recent.length > 0 && (
        <section>
          <SectionHead label={t("venue.recent")} />
          <ul className="card divide-y divide-paper-line">
            {home.recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{r.title}</span>
                  <span className="block truncate text-xs text-navy-400">
                    {[r.groupName, formatDay(r.confirmedAt)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {r.people ? <span className="shrink-0 font-bold">{t("venue.nPeople", { n: r.people })}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(home.deals.length > 0 || home.rewards.length > 0) && (
        <section>
          <SectionHead label={t("venue.running")} />
          <ul className="card divide-y divide-paper-line">
            {home.deals.map((d) => (
              <li key={d.id} className="px-4 py-3 text-sm">
                <span className="block">{d.title}</span>
                <span className="block text-xs text-navy-400">{t("venue.dealAt", { title: d.activityTitle, n: d.minPeople })}</span>
              </li>
            ))}
            {home.rewards.map((r) => (
              <li key={r.id} className="px-4 py-3 text-sm">
                <span className="block">{r.title}</span>
                <span className="block text-xs text-navy-400">{t("venue.rewardFor", { n: r.cost })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-center text-xs text-navy-400">{t("venue.privacy")}</p>
      <div className="text-center">
        <button type="button" onClick={logout} className="text-xs font-bold text-navy-400 hover:text-danger-600">
          {t("venue.logout")}
        </button>
      </div>
      {legal}
    </main>
  );
}
