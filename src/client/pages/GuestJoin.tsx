/**
 * The invite link without an account: "Sam invites you to …", a first name, a short explanation, swiping.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Wordmark } from "../components/Logo";
import { IconCheck, IconHeart, IconStar } from "../components/icons";
import { Button, LoadingScreen } from "../components/ui";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { LANGUAGES, useLang } from "../lib/i18n";
import { useCaptcha } from "../lib/sign-in";
import { GUEST_MIN_SWIPES, LIMITS } from "@shared/constants";

interface Invite {
  groupId: string;
  groupName: string;
  inviterName: string;
  memberCount: number;
  alreadyMember: boolean;
  removed: boolean;
  openChoices?: boolean;
}

export function GuestShell({ children }: { children: React.ReactNode }) {
  const { lang, setLang } = useLang();
  return (
    <div className="safe-t safe-b mx-auto flex min-h-full w-full max-w-md flex-col px-5 py-6">
      <header className="flex items-center justify-between">
        <Wordmark />
        <div className="flex gap-1">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              aria-pressed={lang === l.code}
              aria-label={`${l.code.toUpperCase()} ${l.label}`}
              onClick={() => setLang(l.code)}
              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold uppercase ${lang === l.code ? "bg-navy text-white" : "text-navy-400"}`}
            >
              {l.code}
            </button>
          ))}
        </div>
      </header>
      <main className="flex flex-1 flex-col justify-center gap-4 py-8">{children}</main>
    </div>
  );
}

export function GuestJoin() {
  const { t } = useLang();
  const { code = "" } = useParams();
  const nav = useNavigate();
  const { user, refresh } = useAuth();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<{ groupId: string; name: string } | null>(null);
  const captcha = useCaptcha("guest-join");

  useEffect(() => {
    api<{ invite: Invite }>(`/public/invites/${code}`)
      .then(({ invite }) => {
        setInvite(invite);
        const key = `vibin_opened_${code}`;
        // counted once per tab, only for people who are not in the group yet
        if (!invite.alreadyMember && !sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          void api(`/public/invites/${code}/open`, { method: "POST", body: {} }).catch(() => {});
        }
      })
      .catch((e) => setFailed(e instanceof ApiRequestError ? e.message : t("joinGroup.invalid")));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per code
  }, [code]);

  const join = async () => {
    const first = name.trim();
    if (!user && first.length < LIMITS.displayName.min) {
      setErr(t("guest.nameShort"));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const { groupId } = await api<{ groupId: string }>(`/public/invites/${code}/join`, {
        method: "POST",
        body: user ? {} : { name: first, acceptedTerms: true },
        // only a new guest needs the robot check
        headers: user ? undefined : await captcha.headers(),
      });
      await refresh();
      setJoined({ groupId, name: user?.displayName ?? first });
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("joinGroup.couldNotJoin"));
    } finally {
      captcha.reset();
      setBusy(false);
    }
  };

  const open = (groupId: string) => nav(`/groups/${groupId}`, { replace: true });

  if (failed) {
    return (
      <GuestShell>
        <h1 className="text-3xl font-extrabold">{t("guest.badLinkTitle")}</h1>
        <p className="text-sm text-navy-500">{failed}</p>
        <Link to="/" className="btn-outline">{t("guest.backToStart")}</Link>
      </GuestShell>
    );
  }
  if (!invite) return <LoadingScreen label={t("joinGroup.checking")} />;

  if (joined) {
    return (
      <GuestShell>
        <h1 className="text-3xl font-extrabold">{t("guest.hi", { name: joined.name })}</h1>
        <ul className="space-y-2.5">
          {[t("guest.how1"), t("guest.how2"), t("guest.how3", { n: GUEST_MIN_SWIPES })].map((line, i) => (
            <li key={i} className="card flex items-center gap-3 p-3.5 text-sm">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-paper-soft font-extrabold" aria-hidden="true">{[<IconHeart size={18} />, <IconStar size={18} />, <IconCheck size={18} />][i]}</span>
              {line}
            </li>
          ))}
        </ul>
        <p className="text-xs text-navy-400">{t("near.body")}</p>
        <Button className="w-full" onClick={() => open(joined.groupId)}>{t("guest.begin")}</Button>
      </GuestShell>
    );
  }

  if (invite.removed) {
    return (
      <GuestShell>
        <h1 className="text-3xl font-extrabold">{t("guest.removedTitle")}</h1>
        <p className="text-sm text-navy-500">{t("guest.removedBody")}</p>
      </GuestShell>
    );
  }

  return (
    <GuestShell>
      <div>
        <p className="text-sm text-navy-500">{t("guest.invitesYou", { name: invite.inviterName })}</p>
        <h1 className="break-words text-3xl font-extrabold">{invite.groupName}</h1>
        <p className="mt-1 text-sm text-navy-400">{invite.memberCount === 1 ? t("guest.alreadyInOne") : t("guest.alreadyIn", { n: invite.memberCount })}</p>
      </div>
      {invite.alreadyMember ? (
        <Button className="w-full" onClick={() => open(invite.groupId)}>{t("joinGroup.openGroup")}</Button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          {!user && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-navy-700">{t("guest.firstName")}</span>
              <input className="field w-full" autoComplete="given-name" maxLength={LIMITS.displayName.max} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          {!user && captcha.box}
          {err && <p className="text-sm font-medium text-danger-600" role="alert">{err}</p>}
          {invite.openChoices && <p className="text-center text-xs text-navy-500" data-open-choices>{t("choices.joinNote")}</p>}
          <Button type="submit" className="w-full" loading={busy}>{t("guest.start")}</Button>
          <p className="text-center text-xs text-navy-400">
            {t("guest.noAccountNeeded")}{" "}
            <Link to="/terms" className="underline">{t("auth.signup.termsLink")}</Link>. {t("guest.privacyNote")}{" "}
            <Link to="/privacy" className="underline">{t("auth.signup.privacyLink")}</Link>.
          </p>
        </form>
      )}
      <Link to="/login" state={{ from: `/join/${code}` }} className="text-center text-sm font-semibold text-brand-600">
        {t("guest.haveAccount")}
      </Link>
    </GuestShell>
  );
}
