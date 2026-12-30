/** Your points: balance and level, what you can get with them, the codes you took and where the points came from. */
import { useEffect, useState } from "react";
import { api, ApiRequestError } from "../lib/api";
import { useLang, type Key } from "../lib/i18n";
import { formatDay } from "../lib/format";
import { PageHeader } from "../components/PageHeader";
import { Button, ErrorState, LoadingScreen, SectionHead } from "../components/ui";
import { EARNABLE_KINDS, formatCode, LEVELS, type CodeDTO, type PointsDTO } from "@shared/rewards";

export function Points() {
  const { t } = useLang();
  const [data, setData] = useState<PointsDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PointsDTO>("/points")
      .then(setData)
      .catch((e) => setErr(e instanceof ApiRequestError ? e.message : t("extras.error")));
  }, []);

  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingScreen />;

  const act = async (run: () => Promise<{ points: PointsDTO }>) => {
    setBusy(true);
    setActionErr(null);
    try {
      setData((await run()).points);
    } catch (e) {
      setActionErr(e instanceof ApiRequestError ? e.message : t("extras.error"));
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };
  const redeem = (id: string) => act(() => api(`/points/rewards/${id}/redeem`, { method: "POST" }));
  const cancel = (id: string) => act(() => api(`/points/codes/${id}/cancel`, { method: "POST" }));

  const floor = LEVELS.find((l) => l.id === data.level)!.min;
  const done = data.next ? Math.min(1, (data.earned - floor) / (data.next.min - floor)) : 1;
  const ledgerLabel = (kind: string) => t(`points.kind.${kind}` as Key);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-7">
      <PageHeader back={{ to: "/app", label: t("profile.back") }} title={t("points.title")} />

      <div className="card p-4">
        <p className="text-4xl font-extrabold leading-none">{data.balance}</p>
        <p className="mt-1 text-sm text-navy-400">{t("points.available")}</p>
        <div className="mt-4 flex items-baseline justify-between gap-3 text-sm">
          <span className="font-bold">{t(`points.level.${data.level}` as Key)}</span>
          {data.next && <span className="text-xs text-navy-400">{t("points.toNext", { n: data.next.min - data.earned, level: t(`points.level.${data.next.id}` as Key) })}</span>}
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper-soft">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round(done * 100)}%` }} />
        </div>
      </div>

      {actionErr && <p role="alert" className="text-sm text-danger-600">{actionErr}</p>}

      {data.codes.length > 0 && (
        <section>
          <SectionHead label={t("points.yourCodes")} />
          <ul className="space-y-2">
            {data.codes.map((c) => (
              <CodeCard key={c.id} code={c} busy={busy} onCancel={() => cancel(c.id)} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionHead label={t("points.rewards")} />
        {data.rewards.length === 0 ? (
          <p className="card p-4 text-sm text-navy-400">{t("points.noRewards")}</p>
        ) : (
          <ul className="space-y-2">
            {data.rewards.map((r) => (
              <li key={r.id} className="card p-4">
                <p className="font-bold">{r.title}</p>
                {r.companyName && <p className="text-xs text-navy-400">{r.companyName}</p>}
                {r.description && <p className="mt-1 text-sm text-navy-500">{r.description}</p>}
                {/* said before the points are spent: from then on the company learns who you are (by first name) */}
                {asking === r.id && r.companyName && <p className="mt-1 text-xs text-navy-400">{t("points.nameShared", { name: r.companyName })}</p>}
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-bold">{t("points.cost", { n: r.cost })}</span>
                  {r.soldOut ? (
                    <span className="text-sm text-navy-400">{t("points.soldOut")}</span>
                  ) : r.taken ? (
                    <span className="text-sm text-navy-400">{t("points.taken")}</span>
                  ) : data.balance < r.cost ? (
                    <span className="text-sm text-navy-400">{t("points.short", { n: r.cost - data.balance })}</span>
                  ) : asking === r.id ? (
                    <span className="flex gap-2">
                      <Button variant="ghost" onClick={() => setAsking(null)}>{t("points.no")}</Button>
                      <Button onClick={() => redeem(r.id)} loading={busy}>{t("points.confirmSpend", { n: r.cost })}</Button>
                    </span>
                  ) : (
                    <Button variant="outline" onClick={() => setAsking(r.id)}>{t("points.redeem")}</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionHead label={t("points.howTitle")} />
        <ul className="card divide-y divide-paper-line">
          {EARNABLE_KINDS.map((k) => (
            <li key={k} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{t(`points.how.${k}` as Key)}</span>
              <span className="shrink-0 font-bold">+{data.rules[k]}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-navy-400">{t("points.howNote")}</p>
      </section>

      {data.history.length > 0 && (
        <section>
          <SectionHead label={t("points.history")} />
          <ul className="card divide-y divide-paper-line">
            {data.history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{h.title ?? ledgerLabel(h.kind)}</span>
                  <span className="block text-xs text-navy-400">
                    {h.title ? `${ledgerLabel(h.kind)} · ` : ""}
                    {formatDay(h.createdAt)}
                  </span>
                </span>
                <span className="shrink-0 font-bold">{h.points > 0 ? `+${h.points}` : h.points}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CodeCard({ code, busy, onCancel }: { code: CodeDTO; busy: boolean; onCancel: () => void }) {
  const { t } = useLang();
  const open = code.status === "open";
  return (
    <li className="card p-4">
      <p className="font-bold">{code.title}</p>
      <p className="text-xs text-navy-400">{code.companyName ?? "VIBIN"}</p>
      {open ? (
        <>
          <p className="mt-2 text-center font-mono text-3xl font-extrabold tracking-[0.2em]">{formatCode(code.code)}</p>
          <p className="mt-1 text-center text-xs text-navy-400">
            {code.companyName ? t("points.showAt", { name: code.companyName }) : t("points.vibinHandles")} {t("points.validUntil", { date: formatDay(code.expiresAt) })}
          </p>
          <div className="mt-2 text-center">
            <button type="button" onClick={onCancel} disabled={busy} className="text-xs font-bold text-navy-400 hover:text-danger-600">
              {t("points.cancel")}
            </button>
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-navy-500">
          {code.status === "confirmed" && code.confirmedAt ? t("points.usedOn", { date: formatDay(code.confirmedAt) }) : t("points.expired")}
        </p>
      )}
    </li>
  );
}
