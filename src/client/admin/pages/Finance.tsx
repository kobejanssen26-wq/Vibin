import { Link } from "react-router-dom";
import { cc } from "../api";
import { day, eur } from "../partners/types";
import { useResource } from "../lib";
import { Badge, ErrorNote, Loading, PageTitle, Panel, Table, Td, Th, Tr } from "../ui";

import { t } from "../i18n";
interface Overview {
  asOf: string;
  totals: { invoicedCents: number; paidCents: number; openCents: number; overdueCents: number; invoiceCount: number };
  companies: { companyId: string; companyName: string; invoicedCents: number; openCents: number; overdueCents: number }[];
  overdue: { id: string; companyId: string; companyName: string; reference: string | null; amountCents: number; openCents: number | null; dueDate: string | null }[];
}

/** Financiën: what is open and what is overdue across all companies. Administration only — nothing is paid, sent or collected from here. */
export function Finance() {
  const d = useResource<Overview>(() => cc<Overview>("/finance/overview"), "finance-overview");
  if (d.loading && !d.data) return <Loading label={t("Loading finances…")} />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? t("Could not be loaded.")} onRetry={d.reload} />;
  const o = d.data;
  const tile = (label: string, v: number, tone = "") => (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold tabular-nums ${tone || "text-slate-900"}`}>{eur(v)}</p>
    </div>
  );
  return (
    <div>
      <PageTitle title={t("Finance")} />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">{t("Overview of invoices and payments of all companies, per")} {day(o.asOf)}{t(". This is only bookkeeping: nothing is paid, sent or collected here. You book on the company's page, Finance tab.")}</p>
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={t("Totals")}>
        {tile(t("Invoiced"), o.totals.invoicedCents)}
        {tile(t("Paid"), o.totals.paidCents)}
        {tile(t("Outstanding"), o.totals.openCents, o.totals.openCents > 0 ? "text-amber-700" : "")}
        {tile(t("Overdue"), o.totals.overdueCents, o.totals.overdueCents > 0 ? "text-rose-700" : "")}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title={t("Overdue invoices")} bodyClassName="p-0">
          {o.overdue.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">{t("There are no overdue invoices.")}</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Company")}</Th>
                  <Th>{t("Invoice")}</Th>
                  <Th>{t("Due")}</Th>
                  <Th className="text-right">{t("Still open")}</Th>
                </tr>
              </thead>
              <tbody>
                {o.overdue.map((e) => (
                  <Tr key={e.id}>
                    <Td className="font-medium">
                      <Link to={`/admin/partners/${e.companyId}#financien`} className="text-brand-700 hover:underline">
                        {e.companyName}
                      </Link>
                    </Td>
                    <Td>{e.reference}</Td>
                    <Td>
                      <Badge tone="red">{day(e.dueDate)}</Badge>
                    </Td>
                    <Td className="text-right tabular-nums">{eur(e.openCents)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        <Panel title={t("Outstanding per company")} bodyClassName="p-0">
          {o.companies.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">{t("Nothing is open.")}</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Company")}</Th>
                  <Th className="text-right">Open</Th>
                  <Th className="text-right">{t("Of which overdue")}</Th>
                </tr>
              </thead>
              <tbody>
                {o.companies.map((c) => (
                  <Tr key={c.companyId}>
                    <Td className="font-medium">
                      <Link to={`/admin/partners/${c.companyId}#financien`} className="text-brand-700 hover:underline">
                        {c.companyName}
                      </Link>
                    </Td>
                    <Td className="text-right tabular-nums">{eur(c.openCents)}</Td>
                    <Td className={`text-right tabular-nums ${c.overdueCents > 0 ? "font-semibold text-rose-700" : "text-slate-400"}`}>{eur(c.overdueCents)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      </div>
      <Panel title={t("Link to bookkeeping later")} className="mt-3">
        <p className="text-[13px] leading-relaxed text-slate-700">
          {t("Researched, not built. Invoices are only kept here, not made or sent. A link with an accounting package (for example Yuki, Exact Online, Billit or Odoo, possibly with Peppol invoices) is possible later through their API, but needs your own account with that package, an API key or OAuth permission from you, and a choice of which system becomes the “source of truth”. Until then: enter invoices here or leave them in your bookkeeping and use this only for the partners.")}
        </p>
      </Panel>
    </div>
  );
}
