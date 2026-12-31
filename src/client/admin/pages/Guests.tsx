/** Guests and where people come from, over all groups. */
import { cc } from "../api";
import { t } from "../i18n";
import { useResource } from "../lib";
import { Btn, ErrorNote, Loading, Panel, PageTitle, StatTile, Table, Td, Th, Tr, fmtNum } from "../ui";

type Channel = "guest" | "web" | "app" | "unknown";
const LABEL: Record<Channel, string> = { guest: t("Guest link"), web: t("Website"), app: t("App"), unknown: "unknown" };
interface Sum {
  groups: number;
  withMatch: number;
  matches: number;
}
interface Resp {
  channels: Record<"joined" | "current" | "swipes", Record<Channel, number>>;
  funnel: { opened: number; joined: number; counted: number; finished: number; accounts: number };
  averageSwipes: { all: number; guest: number; web: number; app: number };
  withGuests: Sum;
  withoutGuests: Sum;
}

const share = (s: Sum) => (s.groups ? `${Math.round((100 * s.withMatch) / s.groups)}%` : "—");

export function Guests() {
  const { data, loading, error, reload } = useResource<Resp>(() => cc<Resp>("/guest-stats"), "guest-stats");
  const download = (set: string) => (window.location.href = `/api/admin/cc/guest-stats/export?set=${set}`);

  return (
    <>
      <PageTitle title={t("Guests & origin")} />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => download("summary")}>{t("Download numbers (CSV)")}</Btn>
            <Btn onClick={() => download("groups")}>{t("Download per group (CSV)")}</Btn>
            <Btn onClick={() => download("members")}>{t("Download per member (CSV)")}</Btn>
          </div>

          <Panel title={t("Where people drop off (guests)")}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <StatTile label={t("Link opened")} value={fmtNum(data.funnel.opened)} />
              <StatTile label={t("Gave a name")} value={fmtNum(data.funnel.joined)} />
              <StatTile label={t("5 swipes")} value={fmtNum(data.funnel.counted)} />
              <StatTile label={t("Round finished")} value={fmtNum(data.funnel.finished)} />
              <StatTile label={t("Account made")} value={fmtNum(data.funnel.accounts)} />
            </div>
          </Panel>

          <Panel title={t("Per channel")} bodyClassName="">
            <Table>
              <thead>
                <tr>
                  <Th>{t("Channel")}</Th>
                  <Th>{t("Came in through")}</Th>
                  <Th>{t("Uses now")}</Th>
                  <Th>{t("Swipes")}</Th>
                  <Th>{t("Average swipes")}</Th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(LABEL) as Channel[]).map((c) => (
                  <Tr key={c}>
                    <Td>{t(LABEL[c])}</Td>
                    <Td>{fmtNum(data.channels.joined[c])}</Td>
                    <Td>{fmtNum(data.channels.current[c])}</Td>
                    <Td>{fmtNum(data.channels.swipes[c])}</Td>
                    <Td>{c === "unknown" ? "—" : data.averageSwipes[c]}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Panel>

          <Panel title={t("Matches with and without guests")} bodyClassName="">
            <Table>
              <thead>
                <tr>
                  <Th>{t("Groups that swiped")}</Th>
                  <Th>{t("Groups")}</Th>
                  <Th>{t("With a match")}</Th>
                  <Th>{t("Matches")}</Th>
                </tr>
              </thead>
              <tbody>
                {([[t("With guests"), data.withGuests], [t("Without guests"), data.withoutGuests]] as const).map(([name, s]) => (
                  <Tr key={name}>
                    <Td>{t(name)}</Td>
                    <Td>{fmtNum(s.groups)}</Td>
                    <Td>{`${fmtNum(s.withMatch)} (${share(s)})`}</Td>
                    <Td>{fmtNum(s.matches)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          <p className="text-xs text-slate-500">{t("Numbers from before this was built show as unknown. Nothing about devices or IP addresses is kept.")}</p>
        </div>
      )}
    </>
  );
}
