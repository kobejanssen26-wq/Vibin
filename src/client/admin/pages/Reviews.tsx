/** "How was it?": every answer, whether plans really happen, and hiding an unfit sentence. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { cc } from "../api";
import { t, tr } from "../i18n";
import { useResource } from "../lib";
import { Btn, ErrorNote, Loading, Panel, PageTitle, StatTile, Table, Td, Th, Tr, fmtDay, fmtNum } from "../ui";

interface Resp {
  plans: { past: number; happened: number; cancelled: number; moved: number; unanswered: number };
  rows: { id: string; createdAt: number; groupId: string; groupName: string; title: string; name: string | null; outcome: string; thumb: string | null; labels: string[]; comment: string | null; hidden: boolean }[];
}

export function Reviews() {
  const { data, loading, error, reload } = useResource<Resp>(() => cc<Resp>("/reviews"), "reviews");
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const hide = async (id: string, hidden: boolean) => {
    setBusy(id);
    setFailed(null);
    try {
      await cc(`/reviews/${id}/hidden`, { method: "POST", body: { hidden } });
      reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : t("Failed."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageTitle title={t("How was it")} />
      {(error || failed) && <ErrorNote message={error ?? failed!} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-4">
          <Panel title={t("Do plans happen?")}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <StatTile label={t("Past plans")} value={fmtNum(data.plans.past)} />
              <StatTile label={t("Went ahead")} value={fmtNum(data.plans.happened)} />
              <StatTile label={t("Did not happen")} value={fmtNum(data.plans.cancelled)} />
              <StatTile label={t("Moved")} value={fmtNum(data.plans.moved)} />
              <StatTile label={t("No answer yet")} value={fmtNum(data.plans.unanswered)} />
            </div>
          </Panel>
          <Btn onClick={() => (window.location.href = "/api/admin/cc/reviews/export")}>{t("Download (CSV)")}</Btn>
          <Panel title={`${t("Answers")} · ${data.rows.length}`} bodyClassName="">
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    {[t("When"), t("Group"), t("Activity"), t("Who"), t("Went"), t("Thumb"), t("Labels and sentence"), ""].map((h, i) => (
                      <Th key={i}>{h && t(h)}</Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr>
                      <Td className="py-4 text-center text-slate-400">{t("No answers yet.")}</Td>
                    </tr>
                  )}
                  {data.rows.map((r) => (
                    <Tr key={r.id}>
                      <Td className="text-xs text-slate-500">{fmtDay(r.createdAt)}</Td>
                      <Td>
                        <Link to={`/admin/groups/${r.groupId}`} className="text-brand-600 hover:underline">{r.groupName}</Link>
                      </Td>
                      <Td>{r.title}</Td>
                      <Td>{r.name ?? "—"}</Td>
                      <Td>{tr(r.outcome)}</Td>
                      <Td>{r.thumb === "up" ? "👍" : r.thumb === "down" ? "👎" : "—"}</Td>
                      <Td className="text-xs">
                        {r.labels.join(", ")}
                        {r.comment && (
                          <div className={r.hidden ? "text-slate-400 line-through" : "text-slate-800"}>{r.comment}</div>
                        )}
                        {r.hidden && <span className="text-rose-600">{t("hidden")}</span>}
                      </Td>
                      <Td>
                        {r.comment && (
                          <Btn variant="ghost" className="!py-1 !text-xs" loading={busy === r.id} onClick={() => hide(r.id, !r.hidden)}>
                            {r.hidden ? t("Show again") : t("Hide sentence")}
                          </Btn>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
