/**
 * Block / unblock a person in a group, and the list of people you blocked (Profile & settings). Blocking is private: you stop seeing what they write and
 * stop hearing about what they do. They are not told, they stay in the group and still count for matches.
 */
import { useEffect, useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { Avatar } from "./ui";
import { useConfirm } from "./Confirm";

const LINK = "inline-flex min-h-[44px] items-center justify-center px-3 text-center text-xs font-medium text-navy-400 underline underline-offset-2 transition-colors hover:text-navy disabled:opacity-50";

export function BlockButton({ userId, name, blocked, onDone }: { userId: string; name: string; blocked?: boolean; onDone: () => void }) {
  const { t } = useLang();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async () => {
    if (!blocked) {
      const yes = await confirm({
        title: t("block.confirmTitle", { name }),
        message: t("block.confirmBody", { name }),
        confirmLabel: t("block.confirmAction"),
        tone: "danger",
      });
      if (!yes) return;
    }
    setBusy(true);
    setErr(null);
    try {
      if (blocked) await api(`/me/blocks/${encodeURIComponent(userId)}`, { method: "DELETE" });
      else await api("/me/blocks", { method: "POST", body: { userId } });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t(blocked ? "block.unblockError" : "block.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={LINK} disabled={busy} onClick={run} aria-label={t(blocked ? "block.unblockAria" : "block.actionAria", { name })}>
        {blocked ? t("block.unblock") : t("block.action")}
      </button>
      {err && (
        <span role="alert" className="text-xs font-medium text-danger-600">
          {err}
        </span>
      )}
    </>
  );
}

interface Blocked {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
}

/** "Blocked people" in Profile & settings: who, with a way back. */
export function BlockedPeople() {
  const { t } = useLang();
  const [list, setList] = useState<Blocked[] | null>(null);
  const [err, setErr] = useState(false);
  const load = () =>
    api<{ blocks: Blocked[] }>("/me/blocks")
      .then((d) => {
        setList(d.blocks);
        setErr(false);
      })
      .catch(() => setErr(true));
  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="card p-4">
      <p className="text-xs text-navy-400">{t("block.settingsHint")}</p>
      {err ? (
        <p className="mt-3 text-sm font-medium text-danger-600">{t("block.loadError")}</p>
      ) : list === null ? null : list.length === 0 ? (
        <p className="mt-3 text-sm text-navy-500">{t("block.none")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-paper-line">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <Avatar name={p.displayName} url={p.avatarUrl} size={32} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.displayName}</span>
              <BlockButton userId={p.id} name={p.displayName} blocked onDone={() => void load()} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
