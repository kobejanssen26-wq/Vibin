/** The six views of Deals & punten. Each shows its figures and lets the person change what they are allowed to change. */
import { useState, type ReactNode } from "react";
import { POINT_KINDS, LEVELS, type AdminDeal, type AdminDealsOverview, type AdminDealsStats, type AdminRedemption, type AdminReward, type AdminVenue, type PointKind, type PointRules } from "@shared/rewards";
import { cc } from "../api";
import { useResource } from "../lib";
import { ConfirmDialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Pager, Panel, Select, StatTile, Table, Td, Th, Tr, fmtDate, fmtDay } from "../ui";
import { CODE_STATE, KIND_LABEL, dealState, euro, rewardState } from "./format";
import { ConfirmCodeDialog, DealDialog, LinkDialog, RewardDialog } from "./dialogs";

import { t, adminLocale } from "../i18n";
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
        <p className="max-w-2xl text-xs text-slate-500">{t("A deal belongs to one place. Only fill in what the company itself has agreed. Groups that go to that place see the deal on their plan.")}</p>
        {can && <Btn variant="primary" onClick={() => setEditing("new")}>{t("New deal")}</Btn>}
      </div>
      {data.deals.length === 0 ? (
        <Panel><Empty>{t("There are no deals yet. Add one as soon as a company agrees one.")}</Empty></Panel>
      ) : (
        data.deals.map((d) => {
          const state = dealState(d);
          return (
            <Panel key={d.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    {d.title} <Badge tone={state.tone}>{state.label}</Badge>
                    {d.sponsored && <Badge tone="violet">{t("Sponsored")}</Badge>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {d.companyName} · {d.activityTitle}
                    {d.activityCity ? `, ${d.activityCity}` : ""} {t("· from")} {d.minPeople} {t("people")}
                    {d.endsAt ? t("· until {endsAt}", { endsAt: fmtDay(d.endsAt) }) : ""}
                    {d.maxRedemptions ? t("· at most {maxRedemptions} times", { maxRedemptions: d.maxRedemptions }) : ""}
                    {d.feeCents ? ` · ${d.feeBasis === "person" ? t("{fee} per person", { fee: euro(d.feeCents) }) : t("{fee} per group", { fee: euro(d.feeCents) })}` : ""}
                  </p>
                  {d.conditions && <p className="mt-1 text-xs text-slate-600">{d.conditions}</p>}
                </div>
                {can && (
                  <div className="flex gap-1.5">
                    <Btn onClick={() => setEditing(d)}>{t("Change")}</Btn>
                    {d.codes === 0 && <Btn variant="ghost" onClick={() => setRemoving(d)}>{t("Delete")}</Btn>}
                  </div>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4 lg:grid-cols-7">
                <Figure label={t("Saw the deal")} value={d.seenByPeople} />
                <Figure label={t("Groups with a match")} value={d.matchedGroups} />
                <Figure label={t("Invitations")} value={d.invites} />
                <Figure label={t("Codes made")} value={d.codes} />
                <Figure label={t("Used")} value={d.maxRedemptions ? `${d.confirmed} van ${d.maxRedemptions}` : d.confirmed} />
                <Figure label={t("Persons")} value={d.people} />
                <Figure label={t("To invoice")} value={euro(d.billedCents)} />
              </div>
            </Panel>
          );
        })
      )}
      {editing && <DealDialog deal={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && (
        <ConfirmDialog title={t("Delete deal")} confirmLabel={t("Delete")} danger onClose={() => setRemoving(null)} onConfirm={async () => { await cc(`/deals/deals/${removing.id}`, { method: "DELETE" }); setRemoving(null); reload(); }}>
          <p>{t("The deal \"")}{removing.title}{t("\" disappears. No code has been made for it yet.")}</p>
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
        <p className="max-w-2xl text-xs text-slate-500">{t("This is what people can get with their points. Only fill in what a company has agreed (or what VIBIN gives itself).")}</p>
        {can && <Btn variant="primary" onClick={() => setEditing("new")}>{t("New reward")}</Btn>}
      </div>
      {data.rewards.length === 0 ? (
        <Panel><Empty>{t("There are no rewards yet. Users keep their points until there is something.")}</Empty></Panel>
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
                    {w.companyName ?? t("VIBIN itself")} · {w.cost} {t("points ·")} {w.stock ? `voorraad ${w.stock}` : "onbeperkt"} · {w.perUser} {t("per person")}
                    {w.endsAt ? t("· until {endsAt}", { endsAt: fmtDay(w.endsAt) }) : ""}
                  </p>
                  {w.description && <p className="mt-1 text-xs text-slate-600">{w.description}</p>}
                </div>
                {can && (
                  <div className="flex gap-1.5">
                    <Btn onClick={() => setEditing(w)}>{t("Change")}</Btn>
                    {w.taken === 0 && w.used === 0 && <Btn variant="ghost" onClick={() => setRemoving(w)}>{t("Delete")}</Btn>}
                  </div>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
                <Figure label={t("Chosen")} value={w.taken} />
                <Figure label={t("Already used")} value={w.used} />
                <Figure label={t("Still left")} value={w.stock ? Math.max(0, w.stock - w.taken) : "onbeperkt"} />
              </div>
            </Panel>
          );
        })
      )}
      {editing && <RewardDialog reward={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && (
        <ConfirmDialog title={t("Delete reward")} confirmLabel={t("Delete")} danger onClose={() => setRemoving(null)} onConfirm={async () => { await cc(`/deals/rewards/${removing.id}`, { method: "DELETE" }); setRemoving(null); reload(); }}>
          <p>{t("The reward \"")}{removing.title}{t("\" disappears. Nobody has chosen it yet.")}</p>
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
      title={t("All codes")}
      subtitle={t("Every code a group or person got, with what happened to it.")}
      right={<a href="/api/admin/cc/deals/redemptions.csv" className="text-[13px] font-semibold text-brand-700 hover:underline">{t("Download (CSV)")}</a>}
    >
      <div className="flex flex-wrap gap-2 border-b border-slate-200 px-3 py-2.5">
        <Select value={companyId} onChange={pick(setCompanyId)} aria-label={t("Filter by company")}>
          <option value="">{t("All companies")}</option>
          {data.venues.map((v) => (
            <option key={v.companyId} value={v.companyId}>{v.companyName}</option>
          ))}
        </Select>
        <Select value={kind} onChange={pick(setKind)} aria-label={t("Filter by type")}>
          <option value="">{t("Deals and rewards")}</option>
          <option value="deal">{t("Deals only")}</option>
          <option value="reward">{t("Rewards only")}</option>
        </Select>
        <Select value={status} onChange={pick(setStatus)} aria-label={t("Filter by status")}>
          <option value="">{t("Every status")}</option>
          {Object.entries(CODE_STATE).map(([id, s]) => (
            <option key={id} value={id}>{s.label}</option>
          ))}
        </Select>
      </div>
      {list.loading && !list.data ? (
        <div className="p-6"><Loading label={t("Loading codes…")} /></div>
      ) : list.error ? (
        <div className="p-4"><ErrorNote message={list.error} onRetry={list.reload} /></div>
      ) : rows.length === 0 ? (
        <Empty>{t("No codes with these filters.")}</Empty>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{t("Made")}</Th>
                <Th>{t("What")}</Th>
                <Th>Code</Th>
                <Th>{t("Who")}</Th>
                <Th>{t("Present")}</Th>
                <Th>Status</Th>
                <Th>{t("To invoice")}</Th>
                {data.can.write && <Th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap">
                    {fmtDate(r.createdAt)}
                    <span className="block text-xs text-slate-500">via {r.channel === "app" ? t("the app") : t("the website")}</span>
                  </Td>
                  <Td>
                    {r.title}
                    <span className="block text-xs text-slate-500">
                      {r.kind === "deal" ? "Deal" : t("Reward")} · {r.companyName ?? "VIBIN"}
                    </span>
                  </Td>
                  <Td mono>{r.code}</Td>
                  <Td>
                    {r.kind === "deal" ? (r.groupName ?? "—") : (r.personName ?? "—")}
                    {r.kind === "deal" && r.groupSize != null && <span className="block text-xs text-slate-500">{r.groupSize} {t("members")}</span>}
                  </Td>
                  <Td>{r.people ?? "—"}</Td>
                  <Td>
                    <Badge tone={CODE_STATE[r.status].tone}>{CODE_STATE[r.status].label}</Badge>
                    {r.confirmedAt && (
                      <span className="block whitespace-nowrap text-xs text-slate-500">
                        {fmtDate(r.confirmedAt)}
                        {r.confirmedVia === "admin" ? t("(by VIBIN)") : ""}
                      </span>
                    )}
                  </Td>
                  <Td>{r.billedCents ? euro(r.billedCents) : "—"}</Td>
                  {data.can.write && (
                    <Td>
                      {r.status === "open" && (
                        <div className="flex justify-end gap-1">
                          <Btn variant="ghost" onClick={() => setConfirming(r)}>{t("Confirm")}</Btn>
                          <Btn variant="ghost" onClick={() => setCancelling(r)}>{t("Cancel")}</Btn>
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
        <ConfirmDialog title={t("Cancel code")} confirmLabel={t("Cancel code")} danger onClose={() => setCancelling(null)} onConfirm={async () => { await cc(`/deals/redemptions/${cancelling.id}/cancel`, { method: "POST" }); setCancelling(null); list.reload(); }}>
          <p>{t("The code")} {cancelling.code} {t("will then stop working.")}{cancelling.kind === "reward" ? t("The person gets the points back.") : ""}</p>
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
      <p className="max-w-2xl text-xs text-slate-500">{t("Every company with a deal or reward gets its own secret link. With it they check and confirm customers' codes. They do not need an account.")}</p>
      {error && <ErrorNote message={error} />}
      <Panel bodyClassName="p-0">
        {data.venues.length === 0 ? (
          <Empty>{t("No companies with a deal or reward yet.")}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("Company")}</Th>
                <Th>Link</Th>
                <Th>{t("Last used")}</Th>
                {data.can.write && <Th />}
              </tr>
            </thead>
            <tbody>
              {data.venues.map((v) => (
                <Tr key={v.companyId}>
                  <Td className="font-semibold">{v.companyName}</Td>
                  <Td>{v.linkCreatedAt ? <Badge tone="green">{t("Active since")} {fmtDay(v.linkCreatedAt)}</Badge> : <Badge tone="amber">{t("No link yet")}</Badge>}</Td>
                  <Td>{v.linkLastUsedAt ? fmtDate(v.linkLastUsedAt) : "—"}</Td>
                  {data.can.write && (
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Btn onClick={() => (v.linkCreatedAt ? setAsking({ venue: v, action: "new" }) : void newLink(v))}>{v.linkCreatedAt ? t("New link") : t("Make link")}</Btn>
                        {v.linkCreatedAt && <Btn variant="ghost" onClick={() => setAsking({ venue: v, action: "revoke" })}>{t("Withdraw")}</Btn>}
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
          title={asking.action === "new" ? t("Make a new link") : t("Withdraw link")}
          confirmLabel={asking.action === "new" ? t("Make a new link") : t("Withdraw")}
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
          <p>{t("The current link of")} {asking.venue.companyName} {t("will stop working immediately.")}</p>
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
      setMessage({ ok: true, text: t("Saved. New points follow these amounts; what has already been earned stays.") });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title={t("Points per action")} subtitle={data.can.rules ? t("As the owner you can change this.") : t("Only the owner can change this.")}>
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
            <Btn variant="primary" loading={busy} onClick={() => void save()}>{t("Save it")}</Btn>
            {message && <span className={`text-xs ${message.ok ? "text-emerald-700" : "text-rose-700"}`}>{message.text}</span>}
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">{t("An outing, a deal and a review count at most once per day. 0 = that action gives no points.")}</p>
      </Panel>
      <Panel title={t("Levels")} subtitle={t("Based on everything somebody ever earned. Spending points does not lower the level.")}>
        <ul className="divide-y divide-slate-100 text-[13px]">
          {LEVELS.map((l) => (
            <li key={l.id} className="flex justify-between py-1.5">
              <span>{{ newcomer: t("Newcomer"), goer: t("Doer"), planner: "Planner", legend: t("Legend") }[l.id]}</span>
              <span className="tabular-nums text-slate-500">{t("from")} {l.min} {t("points")}</span>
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
  if (stats.loading && !stats.data) return <Loading label={t("Loading figures…")} />;
  if (stats.error || !stats.data) return <ErrorNote message={stats.error ?? t("No figures.")} onRetry={stats.reload} />;
  const s = stats.data;
  return (
    <div className="space-y-4">
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-slate-900">{t("Deals and rewards")}</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <StatTile label={t("Deals used")} value={s.dealsUsed} />
          <StatTile label={t("People through deals")} value={s.dealPeople} />
          <StatTile label={t("To invoice")} value={euro(s.billedCents)} />
          <StatTile label={t("Invitations through a deal")} value={s.invitesFromDeals} />
          <StatTile label={t("Rewards chosen")} value={s.rewardsTaken} />
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-slate-900">{t("Points, who does what, and weather")}</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          <StatTile label={t("Points earned")} value={s.points.earned} />
          <StatTile label={t("Points spent")} value={s.points.spent} />
          <StatTile label={t("Outings confirmed")} value={s.visits} />
          <StatTile label={t("Plans with a booker")} value={s.plansWithBooker} hint={`${s.plansBooked} geboekt`} />
          <StatTile label={t("Drivers")} value={s.drivers} />
          <StatTile label={t("Passengers")} value={s.riders} />
          <StatTile label={t("Plans moved indoors")} value={s.rainSwaps} />
        </div>
      </section>
      <Panel title={t("Where the points come from")} bodyClassName="p-0">
        {s.points.byKind.length === 0 ? (
          <Empty>{t("No points earned yet.")}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("Action")}</Th>
                <Th>{t("Times")}</Th>
                <Th>{t("Points")}</Th>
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
      <Panel title={t("To invoice per month")} subtitle={t("Confirmed deals per company (Belgian time).")} bodyClassName="p-0">
        {s.perMonth.length === 0 ? (
          <Empty>{t("No confirmed deals yet.")}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("Month")}</Th>
                <Th>{t("Company")}</Th>
                <Th>{t("Groups")}</Th>
                <Th>{t("Persons")}</Th>
                <Th>{t("Amount")}</Th>
              </tr>
            </thead>
            <tbody>
              {s.perMonth.map((m) => (
                <Tr key={`${m.month}:${m.companyId}`}>
                  <Td className="whitespace-nowrap">{new Date(`${m.month}-15`).toLocaleDateString(adminLocale(), { month: "long", year: "numeric" })}</Td>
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
