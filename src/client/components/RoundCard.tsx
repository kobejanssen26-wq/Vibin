/**
 * The round and its deadline: the organiser chooses; everyone sees until when. Also the WhatsApp reminder and, after the
 * deadline, the organiser's "don't count" for who never voted.
 */
import { useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { activeLocale, useLang } from "../lib/i18n";
import { track } from "../lib/track";
import { Button } from "./ui";
import type { GroupDTO } from "@shared/types";

export const formatDeadline = (s: number) =>
  new Intl.DateTimeFormat(activeLocale(), { timeZone: "Europe/Brussels", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(s * 1000));

const SIZES = [20, 30, 40];

export function RoundCard({ group, onDone }: { group: GroupDTO; onDone: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [picking, setPicking] = useState(false);
  const editable = group.isCreator && (group.status === "configuring" || group.status === "swiping");
  const deadline = group.deadlineAt ?? null;
  const passed = deadline != null && deadline * 1000 <= Date.now();
  const silent = passed && group.status === "swiping" ? group.members.filter((m) => m.status === "active" && !m.isYou && !m.swiped) : [];

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setPicking(false);
      onDone();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };
  const put = (body: object) => run(() => api(`/groups/${group.id}/round`, { method: "PUT", body }));

  if (!editable && deadline == null) return null;

  const whatsapp = group.inviteUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        deadline && !passed ? t("round.whatsappDeadline", { name: group.name, when: formatDeadline(deadline), url: group.inviteUrl }) : t("round.whatsapp", { name: group.name, url: group.inviteUrl }),
      )}`
    : null;

  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-bold">{t("round.title")}</p>
        <p className="text-right text-xs text-navy-400">{deadline == null ? t("round.noDeadline") : passed ? t("round.passed") : t("round.until", { when: formatDeadline(deadline) })}</p>
      </div>

      {editable && (
        <>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-navy-500">{t("round.cards")}</p>
            <div className="flex gap-2" role="group" aria-label={t("round.cards")}>
              {SIZES.map((n) => (
                <button key={n} type="button" disabled={busy} aria-pressed={group.roundStep === n} className={group.roundStep === n ? "chip-on" : "chip"} onClick={() => put({ roundSize: n })}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-navy-500">{t("round.deadline")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className="chip" onClick={() => put({ deadline: { choice: "tonight" } })}>{t("round.tonight")}</button>
              <button type="button" disabled={busy} className="chip" onClick={() => put({ deadline: { choice: "friday" } })}>{t("round.friday")}</button>
              <button type="button" disabled={busy} className={picking ? "chip-on" : "chip"} aria-expanded={picking} onClick={() => setPicking(!picking)}>{t("round.custom")}</button>
              {deadline != null && <button type="button" disabled={busy} className="chip" onClick={() => put({ deadline: { choice: "none" } })}>{t("round.none")}</button>}
            </div>
            {picking && (
              <div className="mt-2 flex gap-2">
                <input type="datetime-local" aria-label={t("round.custom")} className="field min-w-0 flex-1" value={custom} onChange={(e) => setCustom(e.target.value)} />
                <Button loading={busy} disabled={!custom} onClick={() => put({ deadline: { choice: "custom", at: custom } })}>{t("round.set")}</Button>
              </div>
            )}
          </div>
          {deadline != null && (
            <label className="flex items-start gap-2 text-xs text-navy-500">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={!!group.majorityWins} disabled={busy} onChange={(e) => put({ majorityWins: e.target.checked })} />
              {t("round.majority")}
            </label>
          )}
        </>
      )}

      {silent.length > 0 && group.isCreator && (
        <div className="rounded-2xl bg-paper-soft p-3">
          <p className="text-xs font-semibold text-navy-500">{t("round.silent")}</p>
          {silent.map((m) => (
            <div key={m.id} className="mt-1.5 flex items-center justify-between gap-2 text-sm">
              <span className="truncate">{m.displayName}</span>
              <button type="button" disabled={busy} className="btn-outline shrink-0 px-3 py-1.5 text-xs" onClick={() => run(() => api(`/groups/${group.id}/members/${m.id}`, { method: "PATCH", body: { status: "inactive" } }))}>
                {t("round.dontCount")}
              </button>
            </div>
          ))}
        </div>
      )}

      {group.isCreator && group.status === "swiping" && group.roundSize != null && group.members.some((m) => m.done) && (
        <button type="button" disabled={busy} className="btn-outline w-full text-sm" onClick={() => run(() => api(`/groups/${group.id}/round/more`, { method: "POST", body: {} }))}>
          {t("round.more", { n: group.roundStep ?? 30 })}
        </button>
      )}

      {whatsapp && group.status === "swiping" && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-outline w-full text-sm" onClick={() => track({ name: "reminder_whatsapp", groupId: group.id })}>
          {t("round.remind")}
        </a>
      )}
      {err && <p className="text-xs font-medium text-danger-600">{err}</p>}
    </div>
  );
}
