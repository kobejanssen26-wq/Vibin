import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { cc } from "../api";
import { t, word } from "../i18n";
import { useResource } from "../lib";
import {
  Badge,
  Btn,
  ErrorNote,
  Loading,
  Panel,
  PageTitle,
  StatTile,
  Table,
  Td,
  Th,
  Tr,
  fmtDate,
  fmtDay,
  fmtNum,
} from "../ui";

type Channel = "guest" | "web" | "app" | "unknown";
const CHANNEL_LABEL: Record<Channel, string> = { guest: "Guest link", web: "Website", app: "App", unknown: "unknown" };
const CHANNEL_LIST = Object.keys(CHANNEL_LABEL) as Channel[];

interface MemberStats {
  joinedVia: Channel;
  lastVia: Channel;
  firstSwipeAt: number | null;
  lastActiveAt: number | null;
  counts: boolean;
  doneAt: number | null;
  swipes: Record<Channel, number>;
  dateVotes: number;
  convertedAt: number | null;
  convertedVia: string | null;
  notifications: number;
  reminders: number;
  messagesSent: number;
}

const perChannel = (r: Record<Channel, number>) =>
  CHANNEL_LIST.filter((c) => r[c] > 0)
    .map((c) => `${t(CHANNEL_LABEL[c])} ${r[c]}`)
    .join(" · ") || "—";

interface Detail {
  group: {
    id: string;
    name: string;
    status: string;
    creatorId: string;
    createdAt: number;
  };
  settings: Record<string, unknown> | null;
  members: {
    userId: string;
    role: string;
    status: string;
    joinedAt: number;
    email: string;
    displayName: string | null;
    stats: MemberStats | null;
  }[];
  channels: Record<"joined" | "current" | "swipes", Record<Channel, number>>;
  votes: { likes: number; passes: number; superlikes: number };
  matches: {
    id: string;
    status: string;
    startsAt: number | null;
    matchedAt: number;
    completedAt: number | null;
    title: string;
    category: string;
  }[];
  plans: {
    id: string;
    startsAt: number | null;
    locationLabel: string;
    createdAt: number;
    title: string;
  }[];
  messageCount: number;
  deckSize: number;
}

export function GroupDetail() {
  const { id = "" } = useParams();
  const { data, loading, error, reload } = useResource<Detail>(
    () => cc<Detail>(`/groups/${id}`),
    id,
  );

  return (
    <>
      <PageTitle
        title={data?.group.name || "Group"}
        crumbs={
          <Link to="/admin/groups" className="hover:underline">
            {t("← Groups")}
          </Link>
        }
      />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-4">
          <Panel title={t("Overview")}>
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
              <Row k={t("Group ID")}>
                <code className="font-mono text-xs">{data.group.id}</code>
              </Row>
              <Row k={t("Status")}>
                <Badge tone="blue">{data.group.status}</Badge>
              </Row>
              <Row k={t("Creator")}>
                <Link
                  to={`/admin/users/${data.group.creatorId}`}
                  className="text-brand-600 hover:underline"
                >
                  {data.members.find((m) => m.userId === data.group.creatorId)
                    ?.displayName || data.group.creatorId}
                </Link>
              </Row>
              <Row k={t("Created")}>{fmtDate(data.group.createdAt)}</Row>
              <Row k={t("Deck size")}>{fmtNum(data.deckSize)}</Row>
              <Row k={t("Messages")}>{fmtNum(data.messageCount)}</Row>
            </dl>
          </Panel>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatTile label={t("Members")} value={fmtNum(data.members.length)} />
            <StatTile
              label={t("Likes")}
              value={fmtNum(data.votes.likes + data.votes.superlikes)}
            />
            <StatTile label={t("Passes")} value={fmtNum(data.votes.passes)} />
            <StatTile label={t("Matches")} value={fmtNum(data.matches.length)} />
          </div>

          <Panel title={t("Where they come from")}>
            <dl className="grid gap-y-2 text-[13px]">
              <Row k={t("Came in through")}>{perChannel(data.channels.joined)}</Row>
              <Row k={t("Uses now")}>{perChannel(data.channels.current)}</Row>
              <Row k={t("Swipes")}>{perChannel(data.channels.swipes)}</Row>
            </dl>
          </Panel>

          <Panel title={`${t("Members")} · ${data.members.length}`} bodyClassName="">
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    {["Member", "Status", "Came in / uses now", "Progress", "Joined", "First swipe", "Last active", "Swipes per channel", "Account made", "Messages sent"].map((h) => (
                      <Th key={h}>{t(h)}</Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.members.map((m) => {
                    const s = m.stats;
                    return (
                      <Tr key={m.userId}>
                        <Td>
                          <Link to={`/admin/users/${m.userId}`} className="text-brand-600 hover:underline">
                            {m.displayName || "—"}
                          </Link>
                          <div className="text-xs text-slate-500">{m.email || t("guest")} · {m.role}</div>
                        </Td>
                        <Td>
                          <Badge tone={(m.status === "active" ? "green" : "slate") as never}>{word(m.status)}</Badge>
                        </Td>
                        <Td className="text-xs">{s ? `${t(CHANNEL_LABEL[s.joinedVia])} / ${t(CHANNEL_LABEL[s.lastVia])}` : "—"}</Td>
                        <Td className="text-xs">
                          {s ? `${CHANNEL_LIST.reduce((n, c) => n + s.swipes[c], 0)} ${t("swipes")} · ${s.dateVotes} ${t("date votes")}${s.doneAt ? ` · ${t("round done")}` : ""} · ${s.counts ? t("counts") : t("does not count")}` : "—"}
                        </Td>
                        <Td className="text-xs text-slate-500">{fmtDate(m.joinedAt)}</Td>
                        <Td className="text-xs text-slate-500">{s?.firstSwipeAt ? fmtDate(s.firstSwipeAt) : "—"}</Td>
                        <Td className="text-xs text-slate-500">{s?.lastActiveAt ? fmtDate(s.lastActiveAt) : "—"}</Td>
                        <Td className="text-xs">{s ? perChannel(s.swipes) : "—"}</Td>
                        <Td className="text-xs text-slate-500">{s?.convertedAt ? `${fmtDate(s.convertedAt)} (${s.convertedVia})` : "—"}</Td>
                        <Td className="text-xs">
                          {s ? `${s.notifications} ${t("in app")} · ${s.messagesSent} ${t("mail/push")} · ${s.reminders} ${t("reminders")}` : "—"}
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={t("Matches · {matches}", { matches: data.matches.length })} bodyClassName="">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Activity")}</Th>
                    <Th>{t("Status")}</Th>
                    <Th>{t("Starts")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.matches.length === 0 && (
                    <tr>
                      <Td className="py-4 text-center text-slate-400">
                        {t("No matches.")}
                      </Td>
                    </tr>
                  )}
                  {data.matches.map((m) => (
                    <Tr key={m.id}>
                      <Td>{m.title}</Td>
                      <Td>
                        <Badge
                          tone={
                            (m.status === "complete" ? "green" : "blue") as never
                          }
                        >
                          {word(m.status)}
                        </Badge>
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {m.startsAt ? fmtDate(m.startsAt) : "—"}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>

            <Panel title={t("Plans · {plans}", { plans: data.plans.length })} bodyClassName="">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Activity")}</Th>
                    <Th>{t("When")}</Th>
                    <Th>{t("Where")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.plans.length === 0 && (
                    <tr>
                      <Td className="py-4 text-center text-slate-400">
                        {t("No plans.")}
                      </Td>
                    </tr>
                  )}
                  {data.plans.map((p) => (
                    <Tr key={p.id}>
                      <Td>{p.title}</Td>
                      <Td className="text-xs text-slate-500">
                        {p.startsAt ? fmtDate(p.startsAt) : t("activity only")}
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {p.locationLabel}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          </div>

          <RecommendationPanel groupId={id} />

          {data.settings && (
            <Panel title={t("Settings (raw)")}>
              <pre className="overflow-x-auto rounded bg-slate-50 p-3 text-[11px] text-slate-600">
                {JSON.stringify(data.settings, null, 2)}
              </pre>
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

/* --------- recommendation debug: why this order, for this group? --------- */
interface RankRow {
  id: string;
  title: string;
  category: string;
  subcategory: string | null;
  city: string | null;
  source: string;
  score: number;
  breakdown: Record<string, number>;
}
interface RankResp {
  groupSize: number;
  personalSignalWeight: number;
  groupSignalWeight: number;
  candidatesScored: number;
  weights: Record<string, number>;
  ranked: RankRow[];
}

function RecommendationPanel({ groupId }: { groupId: string }) {
  const [data, setData] = useState<RankResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setErr(null);
    try {
      setData(await cc<RankResp>(`/rank-explain?groupId=${groupId}&limit=40`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed.");
    } finally {
      setLoading(false);
    }
  };

  const keys = data ? Object.keys(data.ranked[0]?.breakdown ?? {}) : [];

  return (
    <Panel
      title={t("Recommendation debug")}
      right={
        <Btn variant="ghost" className="!py-1 !text-xs" loading={loading} onClick={run}>
          {data ? "Re-run" : t("Explain ranking")}
        </Btn>
      }
    >
      {err && <ErrorNote message={err} onRetry={run} />}
      {!data && !err && (
        <p className="text-xs text-slate-500">
          {t("Scores the real eligible candidate set for this group's current filters with the live ranker (hard filters → then this breakdown decides order). Read-only.")}
        </p>
      )}
      {data && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">
            {t("group size")} {data.groupSize} {t("· personal signal")}{" "}
            {data.personalSignalWeight} {t("· group signal")} {data.groupSignalWeight} ·{" "}
            {data.candidatesScored} {t("candidates scored")}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-2">#</th>
                  <th className="py-1 pr-2">{t("Activity")}</th>
                  <th className="py-1 pr-2">{t("Score")}</th>
                  {keys.map((k) => (
                    <th key={k} className="py-1 pr-2" title={`weight ${data.weights[k] ?? "—"}`}>
                      {k.replace(/([A-Z])/g, " $1")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.ranked.map((r, i) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="py-1 pr-2 text-slate-400">{i + 1}</td>
                    <td className="py-1 pr-2">
                      <span className="font-medium">{r.title}</span>
                      <span className="block text-slate-400">
                        {r.subcategory} · {r.city} · {r.source}
                      </span>
                    </td>
                    <td className="py-1 pr-2 font-semibold">{r.score}</td>
                    {keys.map((k) => (
                      <td
                        key={k}
                        className={`py-1 pr-2 tabular-nums ${
                          r.breakdown[k]! < 0 ? "text-rose-600" : "text-slate-600"
                        }`}
                      >
                        {r.breakdown[k]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-32 shrink-0 text-slate-500">{k}</dt>
      <dd className="text-slate-800">{children}</dd>
    </div>
  );
}
