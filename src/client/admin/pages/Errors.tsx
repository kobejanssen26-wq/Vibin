import { cc } from "../api";
import { RangePicker, useRange, useResource } from "../lib";
import {
  Badge,
  ErrorNote,
  Loading,
  Panel,
  PageTitle,
  Table,
  Td,
  Th,
  Tr,
  fmtDate,
  fmtNum,
} from "../ui";

import { t } from "../i18n";
interface Group {
  source: string;
  route: string;
  message: string;
  env: string;
  count: number;
  lastSeenAt: number;
  statuses: number[];
}
interface Resp {
  range: { label: string };
  total: number;
  groups: Group[];
}

export function Errors() {
  const { query } = useRange();
  const { data, loading, error, reload } = useResource<Resp>(
    () => cc<Resp>(`/errors?${query}`),
    query,
  );

  return (
    <>
      <PageTitle title={t("Errors")} right={<RangePicker />} />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <Panel
          subtitle={data.total === 1 ? t("1 error event in range · {groups} distinct", { groups: data.groups.length }) : t("{total} error events in range · {groups} distinct", { total: fmtNum(data.total), groups: data.groups.length })}
          bodyClassName=""
        >
          {data.groups.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {t("No frontend or backend errors recorded in this range.")}
            </div>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Source")}</Th>
                  <Th>{t("Route")}</Th>
                  <Th>{t("Message")}</Th>
                  <Th>{t("Status")}</Th>
                  <Th>{t("Env")}</Th>
                  <Th>{t("Count")}</Th>
                  <Th>{t("Last seen")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.groups.map((g, i) => (
                  <Tr key={i}>
                    <Td>
                      <Badge
                        tone={(g.source === "backend" ? "red" : "amber") as never}
                      >
                        {g.source}
                      </Badge>
                    </Td>
                    <Td mono>{g.route}</Td>
                    <Td className="max-w-md break-words text-xs">{g.message}</Td>
                    <Td className="text-xs">
                      {g.statuses.length ? g.statuses.join(", ") : "—"}
                    </Td>
                    <Td className="text-xs">{g.env}</Td>
                    <Td>{fmtNum(g.count)}</Td>
                    <Td className="text-xs text-slate-500">
                      {fmtDate(g.lastSeenAt)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      )}
    </>
  );
}
