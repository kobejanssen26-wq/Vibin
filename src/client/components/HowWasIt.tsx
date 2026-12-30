/** "Did you go?" the morning after a plan: two taps, a few labels, maybe one sentence. Plus what the group thought before. */
import { useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang, type Key } from "../lib/i18n";
import { usePoll } from "../lib/usePoll";
import { Button, SectionHead } from "./ui";
import { ReportButton } from "./ReportButton";
import { REVIEW_LABELS } from "@shared/constants";
import type { GroupReviewsDTO } from "@shared/types";

export function HowWasIt({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const { data, refetch } = usePoll<GroupReviewsDTO>(`/groups/${groupId}/reviews`, 60000);
  if (!data || (!data.ask.length && !data.past.length)) return null;
  return (
    <>
      {data.ask.map((p) => (
        <Ask key={p.planId} planId={p.planId} title={p.title} onDone={refetch} />
      ))}
      {data.past.length > 0 && (
        <section>
          <SectionHead label={t("review.past")} />
          <ul className="hairline">
            {data.past.map((p) => (
              <li key={p.planId} className="p-3.5">
                <p className="text-sm font-semibold">{p.title}</p>
                <p className="text-xs text-navy-400">{t("review.thumbs", { up: p.up, down: p.down })}</p>
                {p.comments.map((c) => (
                  <div key={c.id} className="mt-1 flex items-center justify-between gap-2">
                    <p className="min-w-0 break-words text-xs text-navy-500">
                      <span className="font-semibold">{c.name}:</span> {c.text}
                    </p>
                    {!c.mine && <ReportButton targetType="review" targetId={c.id} label={t("review.report")} modalTitle={t("review.reportTitle")} />}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Ask({ planId, title, onDone }: { planId: string; title: string; onDone: () => Promise<void> }) {
  const { t } = useLang();
  const [went, setWent] = useState(false);
  const [thumb, setThumb] = useState<"up" | "down" | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [thanks, setThanks] = useState<number | null>(null); // the points just earned, once answered
  const guest = !!useAuth().user?.isGuest;

  const send = async (body: object) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ earned: number }>(`/plans/${planId}/review`, { method: "POST", body });
      setThanks(r.earned);
      setTimeout(() => void onDone(), r.earned > 0 ? 5000 : 2500);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  if (thanks != null)
    return (
      <p className="card p-4 text-sm font-semibold" role="status">
        {thanks > 0 ? t("review.earned", { n: thanks }) : t("review.thanks")}
        {thanks > 0 && guest && <span className="mt-1 block text-xs font-normal text-navy-400">{t("review.guestPoints")}</span>}
      </p>
    );
  return (
    <div className="card space-y-3 p-4">
      <div>
        <p className="text-base font-extrabold">{t("review.title")}</p>
        <p className="text-sm text-navy-500">{title}</p>
      </div>
      {!went ? (
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={() => setWent(true)}>{t("review.yes")}</Button>
          <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => send({ outcome: "no" })}>{t("review.no")}</button>
          <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => send({ outcome: "moved" })}>{t("review.moved")}</button>
        </div>
      ) : (
        <>
          <div className="flex gap-2" role="group" aria-label={t("review.title")}>
            {(["up", "down"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={thumb === v} className={`flex-1 ${thumb === v ? "btn-primary" : "btn-outline"}`} onClick={() => setThumb(v)}>
                {t(`review.${v}` as Key)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {REVIEW_LABELS.map((l) => (
              <button key={l} type="button" aria-pressed={labels.includes(l)} className={labels.includes(l) ? "chip-on" : "chip"} onClick={() => setLabels((c) => (c.includes(l) ? c.filter((x) => x !== l) : [...c, l]))}>
                {t(`review.label.${l}` as Key)}
              </button>
            ))}
          </div>
          <input className="field w-full" maxLength={140} aria-label={t("review.sentence")} placeholder={t("review.sentence")} value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button className="w-full" loading={busy} disabled={!thumb} onClick={() => send({ outcome: "yes", thumb, labels, comment: comment.trim() || null })}>
            {t("review.send")}
          </Button>
        </>
      )}
      {err && <p className="text-xs font-medium text-danger-600">{err}</p>}
    </div>
  );
}
