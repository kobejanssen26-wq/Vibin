import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { cc } from "../api";
import { useDebounced, useResource } from "../lib";
import {
  Badge,
  ErrorNote,
  Input,
  Loading,
  Pager,
  Panel,
  PageTitle,
  Select,
  Table,
  Td,
  Th,
  Tr,
  fmtDay,
  fmtNum,
} from "../ui";

import { t, word } from "../i18n";
interface Row {
  id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  aiResolved: number | null;
  createdAt: number;
  updatedAt: number;
  userId: string;
  userEmail: string;
  messageCount: number;
}
interface Resp {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const STATUS_TONE: Record<string, string> = {
  open: "amber",
  pending: "blue",
  resolved: "green",
  closed: "slate",
};
const PRIORITY_TONE: Record<string, string> = {
  high: "red",
  normal: "slate",
  low: "slate",
};

export function Support() {
  const [sp, setSp] = useSearchParams();
  const [qInput, setQInput] = useState(sp.get("q") ?? "");
  const q = useDebounced(qInput, 350);
  const status = sp.get("status") ?? "";
  const category = sp.get("category") ?? "";
  const priority = sp.get("priority") ?? "";
  const page = Number(sp.get("page")) || 1;

  const setParam = (k: string, v: string) =>
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        v ? n.set(k, v) : n.delete(k);
        if (k !== "page") n.delete("page");
        return n;
      },
      { replace: true },
    );

  const query = `q=${encodeURIComponent(q)}&status=${status}&category=${category}&priority=${priority}&page=${page}&pageSize=25`;
  const { data, loading, error, reload } = useResource<Resp>(
    () => cc<Resp>(`/support/tickets?${query}`),
    query,
  );

  return (
    <>
      <PageTitle title={t("Support")} />
      <Panel
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder={t("subject, email, id…")}
              value={qInput}
              onChange={(e) => {
                setQInput(e.target.value);
                setParam("q", e.target.value);
              }}
              className="w-56"
            />
            <Select value={status} onChange={(e) => setParam("status", e.target.value)}>
              <option value="">{t("All statuses")}</option>
              <option value="open">{t("Open")}</option>
              <option value="pending">{t("We replied")}</option>
              <option value="resolved">{t("Resolved")}</option>
              <option value="closed">{t("Closed")}</option>
            </Select>
            <Select value={category} onChange={(e) => setParam("category", e.target.value)}>
              <option value="">{t("All categories")}</option>
              <option value="account">{t("Account")}</option>
              <option value="groups">{t("Groups")}</option>
              <option value="swiping">{t("Swiping")}</option>
              <option value="activities">{t("Activities")}</option>
              <option value="bug">{t("Bug")}</option>
              <option value="other">{t("Other")}</option>
            </Select>
            <Select value={priority} onChange={(e) => setParam("priority", e.target.value)}>
              <option value="">{t("All priorities")}</option>
              <option value="high">{t("High")}</option>
              <option value="normal">{t("Normal")}</option>
              <option value="low">{t("Low")}</option>
            </Select>
          </div>
        }
        bodyClassName=""
      >
        {error && <ErrorNote message={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t("Subject")}</Th>
                  <Th>{t("Status")}</Th>
                  <Th>{t("Priority")}</Th>
                  <Th>{t("Category")}</Th>
                  <Th>{t("User")}</Th>
                  <Th>{t("Messages")}</Th>
                  <Th>{t("Updated")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <Td className="py-6 text-center text-slate-400">{t("No tickets match.")}</Td>
                  </tr>
                )}
                {data.rows.map((tk) => (
                  <Tr key={tk.id}>
                    <Td>
                      <Link to={`/admin/support/${tk.id}`} className="font-medium text-brand-600 hover:underline">
                        {tk.subject}
                      </Link>
                      {tk.aiResolved === 1 && (
                        <span className="ml-1.5 text-[11px] text-emerald-600">{t("✓ AI answered")}</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={(STATUS_TONE[tk.status] ?? "slate") as never}>{word(tk.status)}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={(PRIORITY_TONE[tk.priority] ?? "slate") as never}>{word(tk.priority)}</Badge>
                    </Td>
                    <Td className="text-xs text-slate-600">{word(tk.category)}</Td>
                    <Td className="text-xs text-slate-600">{tk.userEmail}</Td>
                    <Td>{fmtNum(tk.messageCount)}</Td>
                    <Td className="text-xs text-slate-500">{fmtDay(tk.updatedAt)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pager
              page={data.page}
              pageCount={data.pageCount}
              total={data.total}
              onPage={(p) => setParam("page", String(p))}
            />
          </>
        )}
      </Panel>
    </>
  );
}
