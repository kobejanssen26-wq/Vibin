/** The six views of Deals & punten. Each shows its figures and lets the person change what they are allowed to change. */
import { useState, type ReactNode } from "react";
import { POINT_KINDS, LEVELS, type AdminDeal, type AdminDealsOverview, type AdminDealsStats, type AdminRedemption, type AdminReward, type AdminVenue, type PointKind, type PointRules } from "@shared/rewards";
import { cc } from "../api";
import { useResource } from "../lib";
import { ConfirmDialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Pager, Panel, Select, StatTile, Table, Td, Th, Tr, fmtDate, fmtDay } from "../ui";
import { CODE_STATE, KIND_LABEL, dealState, euro, rewardState } from "./format";
import { ConfirmCodeDialog, DealDialog, LinkDialog, RewardDialog } from "./dialogs";

interface TabProps {
  data: AdminDealsOverview;
  reload: () => void;
}

const Figure = ({ label, value }: { label: string; value: ReactNode }) => (
  <div>
    <p className="text-[11px] font-medium text-slate-500">{label}</p>
    <p className="text-sm font-bold tabular-nums text-slate-900">{value}</p>
  </div>
);
const Empty = ({ children }: { children: ReactNode }) => <p className="p-10 text-center text-sm text-slate-500">{children}</p>;

/* --------------------------------- deals --------------------------------- */

export function DealsTab({ data, reload }: TabProps) {
  const [editing, setEditing] = useState<AdminDeal | "new" | null>(null);
  const [removing, setRemoving] = useState<AdminDeal | null>(null);
  const can = data.can.write;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-xs text-slate-500">Een deal hoort bij één plek. Vul alleen in wat het bedrijf zelf heeft afgesproken. Groepen die naar die plek gaan, zien de deal op hun plan.</p>
        {can && <Btn variant="primary" onClick={() => setEditing("new")}>Nieuwe deal</Btn>}
      </div>
      {data.deals.length === 0 ? (
        <Panel><Empty>Er zijn nog geen deals. Voeg er een toe zodra een bedrijf er een afspreekt.</Empty></Panel>
      ) : (
        data.deals.map((d) => {
          const state = dealState(d);
          return (
            <Panel key={d.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    {d.title} <Badge tone={state.tone}>{state.label}</Badge>
                    {d.sponsored && <Badge tone="violet">Gesponsord</Badge>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {d.companyName} · {d.activityTitle}
                    {d.activityCity ? `, ${d.activityCity}` : ""} · vanaf {d.minPeople} personen
                    {d.endsAt ? ` · tot ${fmtDay(d.endsAt)}` : ""}
                    {d.maxRedemptions ? ` · hoogstens ${d.maxRedemptions} keer` : ""}
                    {d.feeCents ? ` · ${euro(d.feeCents)} per ${d.feeBasis === "person" ? "persoon" : "groep"}` : ""}
                  </p>
                  {d.conditions && <p className="mt-1 text-xs text-slate-600">{d.conditions}</p>}
                </div>
                {can && (
                  <div className="flex gap-1.5">
                    <Btn onClick={() => setEditing(d)}>Aanpassen</Btn>
                    {d.codes === 0 && <Btn variant="ghost" onClick={() => setRemoving(d)}>Verwijderen</Btn>}
                  </div>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4 lg:grid-cols-7">
                <Figure label="Zagen de deal" value={d.seenByPeople} />
                <Figure label="Groepen met match" value={d.matchedGroups} />
                <Figure label="Uitnodigingen" value={d.invites} />
                <Figure label="Codes gemaakt" value={d.codes} />
                <Figure label="Gebruikt" value={d.maxRedemptions ? `${d.confirmed} van ${d.maxRedemptions}` : d.confirmed} />
                <Figure label="Personen" value={d.people} />
                <Figure label="Te factureren" value={euro(d.billedCents)} />
              </div>
            </Panel>
          );
        })
      )}
      {editing && <DealDialog deal={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && (
        <ConfirmDialog title="Deal verwijderen" confirmLabel="Verwijderen" danger onClose={() => setRemoving(null)} onConfirm={async () => { await cc(`/deals/deals/${removing.id}`, { method: "DELETE" }); setRemoving(null); reload(); }}>
          <p>De deal "{removing.title}" verdwijnt. Er is nog geen code voor gemaakt.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/* -------------------------------- rewards -------------------------------- */

export function RewardsTab({ data, reload }: TabProps) {
  const [editing, setEditing] = useState<AdminReward | "new" | null>(null);
  const [removing, setRemoving] = useState<AdminReward | null>(null);
  const can = data.can.write;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-xs text-slate-500">Dit is wat mensen met hun punten kunnen halen. Vul alleen in wat een bedrijf heeft afgesproken (of wat VIBIN zelf geeft).</p>
        {can && <Btn variant="primary" onClick={() => setEditing("new")}>Nieuwe beloning</Btn>}
      </div>
      {data.rewards.length === 0 ? (
        <Panel><Empty>Er zijn nog geen beloningen. Gebruikers houden hun punten tot er iets is.</Empty></Panel>
      ) : (
        data.rewards.map((w) => {
          const state = rewardState(w);
          return (
            <Panel key={w.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    {w.title} <Badge tone={state.tone}>{state.label}</Badge>
                  </p>
                  <p className="text-xs text-slate-500">
                    {w.companyName ?? "VIBIN zelf"} · {w.cost} punten · {w.stock ? `voorraad ${w.stock}` : "onbeperkt"} · {w.perUser} per persoon
                    {w.endsAt ? ` · tot ${fmtDay(w.endsAt)}` : ""}
                  </p>
                  {w.description && <p className="mt-1 text-xs text-slate-600">{w.description}</p>}
                </div>
                {can && (
                  <div className="flex gap-1.5">
                    <Btn onClick={() => setEditing(w)}>Aanpassen</Btn>
                    {w.taken === 0 && w.used === 0 && <Btn variant="ghost" onClick={() => setRemoving(w)}>Verwijderen</Btn>}
                  </div>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
                <Figure label="Gekozen" value={w.taken} />
                <Figure label="Al gebruikt" value={w.used} />
                <Figure label="Nog over" value={w.stock ? Math.max(0, w.stock - w.taken) : "onbeperkt"} />
              </div>
            </Panel>
          );
        })
      )}
      {editing && <RewardDialog reward={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && (
        <ConfirmDialog title="Beloning verwijderen" confirmLabel="Verwijderen" danger onClose={() => setRemoving(null)} onConfirm={async () => { await cc(`/deals/rewards/${removing.id}`, { method: "DELETE" }); setRemoving(null); reload(); }}>
          <p>De beloning "{removing.title}" verdwijnt. Niemand heeft ze nog gekozen.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/* --------------------------------- codes --------------------------------- */

export function CodesTab({ data }: { data: AdminDealsOverview }) {
  const [companyId, setCompanyId] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState<AdminRedemption | null>(null);
  const [cancelling, setCancelling] = useState<AdminRedemption | null>(null);
  const query = new URLSearchParams(Object.entries({ companyId, kind, status, page: String(page) }).filter(([, v]) => v)).toString();
  const list = useResource<{ rows: AdminRedemption[]; total: number }>(() => cc(`/deals/redemptions?${query}`), `redemptions:${query}`);
  const rows = list.data?.rows ?? [];
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPage(1);
  };
  return (
    <Panel
      bodyClassName="p-0"
      title="Alle codes"
      subtitle="Elke code die een groep of persoon kreeg, met wat er mee gebeurde."
      right={<a href="/api/admin/cc/deals/redemptions.csv" className="text-[13px] font-semibold text-brand-700 hover:underline">Downloaden (CSV)</a>}
    >
      <div className="flex flex-wrap gap-2 border-b border-slate-200 px-3 py-2.5">
        <Select value={companyId} onChange={pick(setCompanyId)} aria-label="Filter op bedrijf">
          <option value="">Alle bedrijven</option>
          {data.venues.map((v) => (
            <option key={v.companyId} value={v.companyId}>{v.companyName}</option>
          ))}
        </Select>
        <Select value={kind} onChange={pick(setKind)} aria-label="Filter op soort">
          <option value="">Deals en beloningen</option>
          <option value="deal">Alleen deals</option>
          <option value="reward">Alleen beloningen</option>
        </Select>
        <Select value={status} onChange={pick(setStatus)} aria-label="Filter op status">
          <option value="">Elke status</option>
          {Object.entries(CODE_STATE).map(([id, s]) => (
            <option key={id} value={id}>{s.label}</option>
          ))}
        </Select>
      </div>
      {list.loading && !list.data ? (
        <div className="p-6"><Loading label="Codes laden…" /></div>
      ) : list.error ? (
        <div className="p-4"><ErrorNote message={list.error} onRetry={list.reload} /></div>
      ) : rows.length === 0 ? (
        <Empty>Geen codes met deze filters.</Empty>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Gemaakt</Th>
                <Th>Wat</Th>
                <Th>Code</Th>
                <Th>Wie</Th>
                <Th>Aanwezig</Th>
                <Th>Status</Th>
                <Th>Te factureren</Th>
                {data.can.write && <Th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap">
                    {fmtDate(r.createdAt)}
                    <span className="block text-xs text-slate-500">via {r.channel === "app" ? "de app" : "de website"}</span>
                  </Td>
                  <Td>
                    {r.title}
                    <span className="block text-xs text-slate-500">
                      {r.kind === "deal" ? "Deal" : "Beloning"} · {r.companyName ?? "VIBIN"}
                    </span>
                  </Td>
                  <Td mono>{r.code}</Td>
                  <Td>
                    {r.kind === "deal" ? (r.groupName ?? "—") : (r.personName ?? "—")}
                    {r.kind === "deal" && r.groupSize != null && <span className="block text-xs text-slate-500">{r.groupSize} leden</span>}
                  </Td>
                  <Td>{r.people ?? "—"}</Td>
                  <Td>
                    <Badge tone={CODE_STATE[r.status].tone}>{CODE_STATE[r.status].label}</Badge>
                    {r.confirmedAt && (
                      <span className="block whitespace-nowrap text-xs text-slate-500">
                        {fmtDate(r.confirmedAt)}
                        {r.confirmedVia === "admin" ? " (door VIBIN)" : ""}
                      </span>
                    )}
                  </Td>
                  <Td>{r.billedCents ? euro(r.billedCents) : "—"}</Td>
                  {data.can.write && (
                    <Td>
                      {r.status === "open" && (
                        <div className="flex justify-end gap-1">
                          <Btn variant="ghost" onClick={() => setConfirming(r)}>Bevestigen</Btn>
                          <Btn variant="ghost" onClick={() => setCancelling(r)}>Annuleren</Btn>
                        </div>
                      )}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pager page={page} pageCount={Math.ceil((list.data?.total ?? 0) / 25)} total={list.data?.total ?? 0} onPage={setPage} />
        </>
      )}
      {confirming && <ConfirmCodeDialog row={confirming} onClose={() => setConfirming(null)} onSaved={() => { setConfirming(null); list.reload(); }} />}
      {cancelling && (
        <ConfirmDialog title="Code annuleren" confirmLabel="Code annuleren" danger onClose={() => setCancelling(null)} onConfirm={async () => { await cc(`/deals/redemptions/${cancelling.id}/cancel`, { method: "POST" }); setCancelling(null); list.reload(); }}>
          <p>De code {cancelling.code} werkt dan niet meer.{cancelling.kind === "reward" ? " De persoon krijgt de punten terug." : ""}</p>
        </ConfirmDialog>
      )}
    </Panel>
  );
}

/* ------------------------------ company links ---------------------------- */

export function VenuesTab({ data, reload }: TabProps) {
  const [made, setMade] = useState<{ company: string; link: string } | null>(null);
  const [asking, setAsking] = useState<{ venue: AdminVenue; action: "new" | "revoke" } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const newLink = async (v: AdminVenue) => {
    setError(null);
    try {
      const { link } = await cc<{ link: string }>(`/deals/companies/${v.companyId}/link`, { method: "POST" });
      setMade({ company: v.companyName, link });
      reload();
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-xs text-slate-500">Elk bedrijf met een deal of beloning krijgt een eigen geheime link. Daarmee controleren en bevestigen ze de codes van klanten. Ze hebben geen account nodig.</p>
      {error && <ErrorNote message={error} />}
      <Panel bodyClassName="p-0">
        {data.venues.length === 0 ? (
          <Empty>Nog geen bedrijven met een deal of beloning.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Bedrijf</Th>
                <Th>Link</Th>
                <Th>Laatst gebruikt</Th>
                {data.can.write && <Th />}
              </tr>
            </thead>
            <tbody>
              {data.venues.map((v) => (
                <Tr key={v.companyId}>
                  <Td className="font-semibold">{v.companyName}</Td>
                  <Td>{v.linkCreatedAt ? <Badge tone="green">Actief sinds {fmtDay(v.linkCreatedAt)}</Badge> : <Badge tone="amber">Nog geen link</Badge>}</Td>
                  <Td>{v.linkLastUsedAt ? fmtDate(v.linkLastUsedAt) : "—"}</Td>
                  {data.can.write && (
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Btn onClick={() => (v.linkCreatedAt ? setAsking({ venue: v, action: "new" }) : void newLink(v))}>{v.linkCreatedAt ? "Nieuwe link" : "Maak link"}</Btn>
                        {v.linkCreatedAt && <Btn variant="ghost" onClick={() => setAsking({ venue: v, action: "revoke" })}>Intrekken</Btn>}
                      </div>
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      {made && <LinkDialog company={made.company} link={made.link} onClose={() => setMade(null)} />}
      {asking && (
        <ConfirmDialog
          title={asking.action === "new" ? "Nieuwe link maken" : "Link intrekken"}
          confirmLabel={asking.action === "new" ? "Nieuwe link maken" : "Intrekken"}
          danger
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            const { venue, action } = asking;
            if (action === "new") await newLink(venue);
            else {
              await cc(`/deals/companies/${venue.companyId}/link`, { method: "DELETE" });
              reload();
            }
            setAsking(null);
          }}
        >
          <p>De huidige link van {asking.venue.companyName} werkt dan meteen niet meer.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/* ------------------------------ point amounts ---------------------------- */

export function PointsTab({ data, reload }: TabProps) {
  const [rules, setRules] = useState<Record<PointKind, string>>(() => Object.fromEntries(POINT_KINDS.map((k) => [k, String(data.rules[k])])) as Record<PointKind, string>);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const body = Object.fromEntries(POINT_KINDS.map((k) => [k, Number(rules[k])])) as PointRules;
      await cc("/deals/points-rules", { method: "PUT", body });
      setMessage({ ok: true, text: "Bewaard. Nieuwe punten volgen deze bedragen; wat al verdiend is, blijft." });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Punten per actie" subtitle={data.can.rules ? "Jij als eigenaar kunt dit aanpassen." : "Alleen de eigenaar kan dit aanpassen."}>
        <div className="space-y-2">
          {POINT_KINDS.map((k) => (
            <label key={k} className="flex items-center justify-between gap-3 text-[13px] text-slate-800">
              <span>{KIND_LABEL[k]}</span>
              <Input type="number" min={0} max={1000} disabled={!data.can.rules} value={rules[k]} onChange={(e) => setRules({ ...rules, [k]: e.target.value })} className="w-24 text-right" />
            </label>
          ))}
        </div>
        {data.can.rules && (
          <div className="mt-3 flex items-center gap-3">
            <Btn variant="primary" loading={busy} onClick={() => void save()}>Bewaren</Btn>
            {message && <span className={`text-xs ${message.ok ? "text-emerald-700" : "text-rose-700"}`}>{message.text}</span>}
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">Een uitstap, een deal en een beoordeling tellen hoogstens één keer per dag. 0 = die actie geeft geen punten.</p>
      </Panel>
      <Panel title="Niveaus" subtitle="Op basis van alles wat iemand ooit verdiende. Punten uitgeven verlaagt het niveau niet.">
        <ul className="divide-y divide-slate-100 text-[13px]">
          {LEVELS.map((l) => (
            <li key={l.id} className="flex justify-between py-1.5">
              <span>{{ newcomer: "Nieuweling", goer: "Doener", planner: "Planner", legend: "Legende" }[l.id]}</span>
              <span className="tabular-nums text-slate-500">vanaf {l.min} punten</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/* --------------------------------- figures ------------------------------- */

export function StatsTab() {
  const stats = useResource<AdminDealsStats>(() => cc("/deals/stats"), "deals-stats");
  if (stats.loading && !stats.data) return <Loading label="Cijfers laden…" />;
  if (stats.error || !stats.data) return <ErrorNote message={stats.error ?? "Geen cijfers."} onRetry={stats.reload} />;
  const s = stats.data;
  return (
    <div className="space-y-4">
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-slate-900">Deals en beloningen</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <StatTile label="Deals gebruikt" value={s.dealsUsed} />
          <StatTile label="Personen via deals" value={s.dealPeople} />
          <StatTile label="Te factureren" value={euro(s.billedCents)} />
          <StatTile label="Uitnodigingen via een deal" value={s.invitesFromDeals} />
          <StatTile label="Beloningen gekozen" value={s.rewardsTaken} />
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-slate-900">Punten, wie doet wat en weer</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          <StatTile label="Punten verdiend" value={s.points.earned} />
          <StatTile label="Punten uitgegeven" value={s.points.spent} />
          <StatTile label="Uitstappen bevestigd" value={s.visits} />
          <StatTile label="Plannen met een boeker" value={s.plansWithBooker} hint={`${s.plansBooked} geboekt`} />
          <StatTile label="Chauffeurs" value={s.drivers} />
          <StatTile label="Meerijders" value={s.riders} />
          <StatTile label="Plannen naar binnen verplaatst" value={s.rainSwaps} />
        </div>
      </section>
      <Panel title="Waar de punten vandaan komen" bodyClassName="p-0">
        {s.points.byKind.length === 0 ? (
          <Empty>Nog geen punten verdiend.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Actie</Th>
                <Th>Keer</Th>
                <Th>Punten</Th>
              </tr>
            </thead>
            <tbody>
              {s.points.byKind.map((k) => (
                <Tr key={k.kind}>
                  <Td>{KIND_LABEL[k.kind] ?? k.kind}</Td>
                  <Td>{k.times}</Td>
                  <Td>{k.points}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      <Panel title="Te factureren per maand" subtitle="Bevestigde deals per bedrijf (Belgische tijd)." bodyClassName="p-0">
        {s.perMonth.length === 0 ? (
          <Empty>Nog geen bevestigde deals.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Maand</Th>
                <Th>Bedrijf</Th>
                <Th>Groepen</Th>
                <Th>Personen</Th>
                <Th>Bedrag</Th>
              </tr>
            </thead>
            <tbody>
              {s.perMonth.map((m) => (
                <Tr key={`${m.month}:${m.companyId}`}>
                  <Td className="whitespace-nowrap">{new Date(`${m.month}-15`).toLocaleDateString("nl-BE", { month: "long", year: "numeric" })}</Td>
                  <Td>{m.companyName ?? "—"}</Td>
                  <Td>{m.groups}</Td>
                  <Td>{m.people}</Td>
                  <Td className="font-semibold">{euro(m.billedCents)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
