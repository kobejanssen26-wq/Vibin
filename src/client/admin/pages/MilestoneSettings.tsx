import { useEffect, useState } from "react";
import { cc } from "../api";
import { t } from "../i18n";
import { metricLabel } from "../milestones";
import { useResource } from "../lib";
import { Btn, ErrorNote, Input, Panel, fmtNum } from "../ui";

interface Metric {
  key: string;
  value: number | null;
  thresholds: number[];
  defaults: number[];
  next: number | null;
}

/**
 * "10, 100 1000" → [10, 100, 1000]. Numbers are separated by spaces or semicolons, and a comma may follow a number ("10, 100"). Anything else comes back as
 * null: 1,000 (a thousands separator would be read as two numbers, 1 and 000), 1.5, 007, abc.
 */
export function parseThresholds(text: string): number[] | null {
  const out: number[] = [];
  for (const raw of text.split(/[\s;]+/)) {
    const p = raw.replace(/,$/, "");
    if (!p) continue;
    if (!/^[1-9]\d{0,9}$/.test(p)) return null;
    out.push(Number(p));
  }
  return out;
}

const show = (list: number[]) => list.join(", ");

/**
 * Settings → Milestones (owner only). Per number the site counts: the value right now, the next milestone, and the list of milestones the team gets a
 * party for. Changing a list never throws a party for what was already reached: that becomes history.
 */
export function MilestoneSettings() {
  const { data, loading, error, reload } = useResource<{ metrics: Metric[] }>(() => cc<{ metrics: Metric[] }>("/milestone-rules"), "milestone-rules");
  const [text, setText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  useEffect(() => {
    if (data) setText(Object.fromEntries(data.metrics.map((m) => [m.key, show(m.thresholds)])));
  }, [data]);

  const changed = (data?.metrics ?? []).filter((m) => (text[m.key] ?? "") !== show(m.thresholds));

  const save = async () => {
    const rules: Record<string, number[]> = {};
    for (const m of changed) {
      const list = parseThresholds(text[m.key] ?? "");
      if (!list) {
        setNote({ tone: "bad", text: t("{metric}: write whole numbers separated by commas, without thousands separators (1000, not 1,000).", { metric: metricLabel(m.key) }) });
        return;
      }
      rules[m.key] = list;
    }
    setBusy(true);
    setNote(null);
    try {
      await cc("/milestone-rules", { method: "PUT", body: { rules } });
      setNote({ tone: "ok", text: t("Saved. What was already reached stays quiet; the party is for what comes next.") });
      reload();
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : t("That did not work.") });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!window.confirm(t("Put every list back to the standard milestones?"))) return;
    setBusy(true);
    setNote(null);
    try {
      await cc("/milestone-rules", { method: "PUT", body: { reset: true } });
      setNote({ tone: "ok", text: t("Back to the standard milestones.") });
      reload();
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : t("That did not work.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={t("Milestones")} subtitle={t("Everyone in the admin (owner, administrators, developers) gets a little party when one of these numbers reaches a milestone. Change the milestones as you like.")}>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <p className="text-[13px] text-slate-500">{t("Loading…")}</p>}
      {note && (
        <p role="status" className={`mb-3 rounded-md border px-3 py-2 text-[13px] ${note.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {note.text}
        </p>
      )}
      {data && (
        <div className="space-y-3" data-milestone-settings>
          {data.metrics.map((m) => (
            <div key={m.key} className="grid gap-1 sm:grid-cols-[14rem_1fr] sm:items-center sm:gap-3" data-metric={m.key}>
              <div>
                <p className="text-[13px] font-semibold text-slate-800">{metricLabel(m.key)}</p>
                <p className="text-xs text-slate-500">
                  {t("now {n}", { n: m.value == null ? "—" : fmtNum(m.value) })}
                  {m.next != null && ` · ${t("next {n}", { n: fmtNum(m.next) })}`}
                </p>
              </div>
              <Input
                value={text[m.key] ?? ""}
                onChange={(e) => setText((s) => ({ ...s, [m.key]: e.target.value }))}
                aria-label={t("Milestones for {metric}", { metric: metricLabel(m.key) })}
                placeholder="10, 100, 1000"
                inputMode="numeric"
                className="w-full"
              />
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Btn loading={busy} disabled={changed.length === 0} onClick={save}>
              {t("Save milestones")}
            </Btn>
            <Btn variant="neutral" disabled={busy} onClick={reset}>
              {t("Standard milestones")}
            </Btn>
            <span className="text-xs text-slate-500">{t("Separate the numbers with commas. A list can be empty to switch that milestone off.")}</span>
          </div>
        </div>
      )}
    </Panel>
  );
}
