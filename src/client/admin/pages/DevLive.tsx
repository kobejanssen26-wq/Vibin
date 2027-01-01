import { cc } from "../api";
import { useResource } from "../lib";
import { adminLocale, t, tr } from "../i18n";
import type { DevLive as Resp, DevRun } from "../developer/types";
import { Badge, Btn, ErrorNote, Loading, PageTitle, Panel } from "../ui";

const when = (at: number | null) => (at ? new Date(at * 1000).toLocaleString(adminLocale(), { dateStyle: "medium", timeStyle: "short" }) : "—");
const short = (sha: string) => sha.slice(0, 7);

const STATE: Record<Resp["state"], { tone: string; mark: string; title: () => string; text: () => string }> = {
  current: { tone: "border-emerald-300 bg-emerald-50 text-emerald-900", mark: "✓", title: () => t("The newest version is live"), text: () => t("Nothing is waiting.") },
  rolling_out: { tone: "border-amber-300 bg-amber-50 text-amber-900", mark: "⏳", title: () => t("A new version is on its way"), text: () => t("Testing and putting it live takes about 12 minutes.") },
  failed: { tone: "border-rose-300 bg-rose-50 text-rose-900", mark: "✗", title: () => t("The last roll-out did not succeed"), text: () => t("The previous version is still live, so the site keeps working. Open the roll-out to see what went wrong.") },
  behind: { tone: "border-amber-300 bg-amber-50 text-amber-900", mark: "!", title: () => t("The newest version is not live"), text: () => t("Changes are waiting and no roll-out is busy.") },
  unknown: { tone: "border-slate-300 bg-slate-50 text-slate-800", mark: "?", title: () => t("The live version can't be told yet"), text: () => t("It shows up after the next roll-out.") },
};

function RunMark({ run }: { run: DevRun }) {
  if (run.status !== "completed") return <Badge tone="amber">{t("busy")}</Badge>;
  if (run.conclusion === "success") return <Badge tone="green">{t("succeeded")}</Badge>;
  if (run.conclusion === "cancelled" || run.conclusion === "skipped") return <Badge tone="slate">{t("stopped")}</Badge>;
  return <Badge tone="red">{t("failed")}</Badge>;
}

const link = "font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800";

/** Which version of vibin.be is running, since when, and did the last roll-out succeed. Read only. */
export function DevLive() {
  const res = useResource<Resp>(() => cc<Resp>("/developer/live"), "developer-live");
  if (res.error) return <ErrorNote message={res.error} />;
  if (!res.data) return <Loading label={t("Looking up what is live…")} />;
  const d = res.data;
  const state = STATE[d.state];
  const actions = d.repoUrl ? `${d.repoUrl}/actions` : null;

  return (
    <div>
      <PageTitle title={t("What is live")} right={<Btn onClick={res.reload} loading={res.loading}>{t("Look again")}</Btn>} />
      {d.problem && (
        <div className="mb-3">
          <ErrorNote message={tr(d.problem)} />
        </div>
      )}
      <div className={`mb-4 rounded-lg border px-4 py-3 ${state.tone}`} role="status">
        <p className="flex items-center gap-2 text-base font-bold">
          <span aria-hidden="true">{state.mark}</span>
          {state.title()}
        </p>
        <p className="mt-0.5 text-[13px]">{state.text()}</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title={t("Live now")}>
          {d.current ? <p className="text-sm font-semibold text-slate-900">{d.current.title}</p> : null}
          <dl className="mt-1 space-y-1 text-xs text-slate-600">
            <div className="flex gap-2">
              <dt className="w-28 shrink-0 text-slate-500">{t("Live since")}</dt>
              <dd>{when(d.live.since)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-28 shrink-0 text-slate-500">{t("Version")}</dt>
              <dd className="font-mono">
                {d.live.sha ? (
                  d.repoUrl ? (
                    <a className={link} href={`${d.repoUrl}/commit/${d.live.sha}`} target="_blank" rel="noreferrer">
                      {short(d.live.sha)}
                    </a>
                  ) : (
                    short(d.live.sha)
                  )
                ) : (
                  t("not recorded")
                )}
              </dd>
            </div>
          </dl>
          {!d.configured && <p className="mt-3 text-xs text-slate-500">{t("To compare with GitHub, the key of the File Manager has to be set.")}</p>}
        </Panel>

        <Panel title={t("Waiting to go live")} subtitle={d.waiting?.length ? (d.waiting.length === 1 ? t("1 change") : t("{n} changes", { n: d.waiting.length })) : undefined}>
          {d.waiting === null ? (
            <p className="text-xs text-slate-500">{t("This can't be told without knowing the live version.")}</p>
          ) : d.waiting.length === 0 ? (
            <p className="text-xs text-slate-500">{t("Nothing. Everything is live.")}</p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto">
              {d.waiting.map((c) => (
                <li key={c.sha} className="text-xs text-slate-700">
                  {c.title} <span className="text-slate-400">· {when(c.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-3">
        <Panel title={t("Latest roll-outs")} right={actions ? <a className={`text-[13px] ${link}`} href={actions} target="_blank" rel="noreferrer">{t("Open on GitHub")}</a> : undefined}>
          {d.runs === null ? (
            <p className="text-xs text-slate-500">{t("The roll-outs can't be read here. They are listed on GitHub, under Actions.")}</p>
          ) : d.runs.length === 0 ? (
            <p className="text-xs text-slate-500">{t("No roll-outs yet.")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.runs.map((r, i) => (
                <li key={`${r.sha}-${i}`} className="flex flex-wrap items-center gap-2 py-1.5 text-xs">
                  <RunMark run={r} />
                  <span className="min-w-0 flex-1 truncate text-slate-800" title={r.title}>
                    {r.title}
                  </span>
                  {d.live.sha === r.sha && <Badge tone="blue">{t("live")}</Badge>}
                  <span className="text-slate-400">{when(r.at)}</span>
                  {r.url && (
                    <a className={link} href={r.url} target="_blank" rel="noreferrer">
                      {t("Details")}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
