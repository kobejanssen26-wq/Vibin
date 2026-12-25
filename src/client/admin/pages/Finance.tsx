import { Link } from "react-router-dom";
import { cc } from "../api";
import { day, eur } from "../partners/types";
import { useResource } from "../lib";
import { Badge, ErrorNote, Loading, PageTitle, Panel, Table, Td, Th, Tr } from "../ui";

interface Overview {
  asOf: string;
  totals: { invoicedCents: number; paidCents: number; openCents: number; overdueCents: number; invoiceCount: number };
  companies: { companyId: string; companyName: string; invoicedCents: number; openCents: number; overdueCents: number }[];
  overdue: { id: string; companyId: string; companyName: string; reference: string | null; amountCents: number; openCents: number | null; dueDate: string | null }[];
}

/** Financiën: what is open and what is overdue across all companies. Administration only — nothing is paid, sent or collected from here. */
export function Finance() {
  const d = useResource<Overview>(() => cc<Overview>("/finance/overview"), "finance-overview");
  if (d.loading && !d.data) return <Loading label="Financiën laden…" />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? "Niet te laden."} onRetry={d.reload} />;
  const o = d.data;
  const tile = (label: string, v: number, tone = "") => (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold tabular-nums ${tone || "text-slate-900"}`}>{eur(v)}</p>
    </div>
  );
  return (
    <div>
      <PageTitle title="Financiën" />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">Overzicht van facturen en betalingen van alle bedrijven, per {day(o.asOf)}. Dit is een administratie: er wordt hier niets betaald, verstuurd of geïnd. Boeken doe je op de pagina van het bedrijf, tabblad Financiën.</p>
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Totalen">
        {tile("Gefactureerd", o.totals.invoicedCents)}
        {tile("Betaald", o.totals.paidCents)}
        {tile("Openstaand", o.totals.openCents, o.totals.openCents > 0 ? "text-amber-700" : "")}
        {tile("Achterstallig", o.totals.overdueCents, o.totals.overdueCents > 0 ? "text-rose-700" : "")}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Achterstallige facturen" bodyClassName="p-0">
          {o.overdue.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Er zijn geen achterstallige facturen.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Bedrijf</Th>
                  <Th>Factuur</Th>
                  <Th>Vervallen</Th>
                  <Th className="text-right">Nog open</Th>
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
        <Panel title="Openstaand per bedrijf" bodyClassName="p-0">
          {o.companies.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Er staat niets open.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Bedrijf</Th>
                  <Th className="text-right">Open</Th>
                  <Th className="text-right">Waarvan achterstallig</Th>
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
      <Panel title="Later koppelen aan boekhouding" className="mt-3">
        <p className="text-[13px] leading-relaxed text-slate-700">
          Onderzocht, niet gebouwd. Facturen worden hier alleen bijgehouden, niet gemaakt of verstuurd. Een koppeling met een boekhoudpakket (bijvoorbeeld Yuki, Exact Online, Billit of Odoo, eventueel met Peppol-facturen) is later mogelijk via hun API, maar vraagt een eigen account bij dat pakket, een API-sleutel of OAuth-toestemming van jou en een keuze welk systeem de “bron van waarheid” wordt. Tot dan: voer facturen hier in of laat ze in je boekhouding staan en gebruik dit alleen voor de partners.
        </p>
      </Panel>
    </div>
  );
}
