/**
 * /terug#<code> — the personal link of a guest. The code is after "#", so it never reaches a server log; it is sent once,
 * in the body of the sign-in request, and removed from the address bar.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, LoadingScreen } from "../components/ui";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { GuestShell } from "./GuestJoin";

export function GuestResume() {
  const { t } = useLang();
  const nav = useNavigate();
  const { loading, refresh } = useAuth();
  const [failed, setFailed] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const started = useRef(false);
  const token = useRef("");

  const resume = (replace: boolean) =>
    api<{ groupId: string | null }>("/public/guest/resume", { method: "POST", body: { token: token.current, replace } })
      .then(async ({ groupId }) => {
        // only now is the code taken out of the address bar: a reload halfway must still have it
        window.history.replaceState(null, "", window.location.pathname);
        await refresh();
        nav(groupId ? `/groups/${groupId}` : "/app", { replace: true });
      })
      .catch((e) => {
        if (e instanceof ApiRequestError && e.code === "other_guest") return setOther(true);
        setFailed(e instanceof ApiRequestError && e.status !== 400 ? e.message : t("guest.badLinkTitle"));
      });

  useEffect(() => {
    if (loading || started.current) return;
    started.current = true;
    token.current = window.location.hash.slice(1);
    void resume(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the session is known
  }, [loading]);

  if (other && !failed) {
    return (
      <GuestShell>
        <h1 className="text-2xl font-extrabold">{t("guest.otherTitle")}</h1>
        <p className="text-sm text-navy-500">{t("guest.otherBody")}</p>
        <Button className="w-full" onClick={() => { setOther(false); void resume(true); }}>{t("guest.otherSwitch")}</Button>
        <Link to="/app" className="btn-outline">{t("guest.otherStay")}</Link>
      </GuestShell>
    );
  }

  if (!failed) return <LoadingScreen label={t("guest.opening")} />;
  return (
    <GuestShell>
      <h1 className="text-3xl font-extrabold">{t("guest.badLinkTitle")}</h1>
      <p className="text-sm text-navy-500">{failed}</p>
      <Link to="/" className="btn-outline">{t("guest.backToStart")}</Link>
    </GuestShell>
  );
}
