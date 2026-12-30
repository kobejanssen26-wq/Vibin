/**
 * Cards close to a match ("4 of 5 want this"): the final after a deadline, and "Almost!". Who said yes is only shown once
 * you have voted on that card yourself.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import { usePoll } from "../lib/usePoll";
import { SectionHead } from "./ui";

interface Near {
  finale: boolean;
  cards: { activityId: string; title: string; yes: number; total: number; names: string[] | null; myVote: "like" | "nope" | "superlike" | null }[];
}

export function NearBlock({ groupId, onChange }: { groupId: string; onChange: () => void }) {
  const { t } = useLang();
  const { data, refetch } = usePoll<Near>(`/groups/${groupId}/near`, 10000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data?.cards.length) return null;

  const yes = async (activityId: string) => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/groups/${groupId}/swipe`, { method: "POST", body: { activityId, value: "like" } });
      await refetch();
      onChange();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("swipe.voteError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionHead label={data.finale ? t("near.finale") : t("near.title")} />
      <p className="mb-2 px-1 text-xs text-navy-400">{data.finale ? t("near.finaleBody") : t("near.body")}</p>
      <ul className="hairline">
        {data.cards.map((c) => (
          <li key={c.activityId} className="flex items-center gap-3 p-3.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{c.title}</p>
              <p className="text-xs text-navy-400">
                {t("near.count", { yes: c.yes, total: c.total })}
                {c.names && `: ${c.names.join(", ")}`}
              </p>
            </div>
            {c.myVote === "nope" ? (
              <button type="button" disabled={busy} className="btn-outline shrink-0 px-3 py-1.5 text-xs" onClick={() => yes(c.activityId)}>
                {t("near.okAfterAll")}
              </button>
            ) : c.myVote == null ? (
              <Link to={`/groups/${groupId}/swipe?first=${encodeURIComponent(c.activityId)}`} className="btn-primary shrink-0 px-3 py-1.5 text-xs">
                {t("near.vote")}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {err && <p className="mt-1 text-xs font-medium text-danger-600">{err}</p>}
    </section>
  );
}
