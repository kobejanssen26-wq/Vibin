import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { cc } from "../api";
import { useAdminAuth } from "../auth";
import { useResource } from "../lib";
import {
  ActivityForm,
  activityFormToBody,
  dbRowToFormValues,
  type ActivityFormValues,
} from "../components/ActivityForm";
import {
  Badge,
  Btn,
  ErrorNote,
  Field,
  Input,
  Loading,
  Panel,
  PageTitle,
  Select,
  StatTile,
  fmtDate,
  fmtNum,
  fmtPct,
} from "../ui";

import { t, word } from "../i18n";
const STATUS_TONE: Record<string, string> = {
  verified: "green",
  needs_review: "amber",
  outdated: "red",
  inactive: "slate",
};
const statusTone = (s: string | undefined) => STATUS_TONE[s ?? ""] ?? "slate";

interface Detail {
  activity: Record<string, unknown>;
  metrics: {
    swipes: number;
    likes: number;
    passes: number;
    superlikes: number;
    views: number;
    matches: number;
    plans: number;
    bookingClicks: number;
    websiteClicks: number;
    outboundClicks: number;
    expanded: number;
    shares: number;
    calendarAdds: number;
    pooled: number;
    likeRate: number | null;
    matchRate: number | null;
    planConversion: number | null;
    viewToClickRate: number | null;
    likeToClickRate: number | null;
    matchToClickRate: number | null;
  };
  provider: Record<string, unknown> | null;
  matchedGroups: { id: string; name: string; status: string }[];
  quality: { score: number; checks: { k: string; ok: boolean }[] };
  qualityBreakdown: {
    description: number;
    image: number;
    price: number;
    openingHours: number;
    website: number;
    location: number;
    needsReview: string[];
  };
}

const MONETIZATION_LABEL: Record<string, string> = {
  none: t("None"),
  outbound_tracking: t("Outbound tracking only (no deal)"),
  affiliate: t("Affiliate"),
  direct_partner: t("Direct partner"),
  booking_partner: t("Booking partner"),
};
const MONETIZATION_TONE: Record<string, string> = {
  none: "slate",
  outbound_tracking: "blue",
  affiliate: "green",
  direct_partner: "green",
  booking_partner: "green",
};

export function ActivityDetail() {
  const { id = "" } = useParams();
  const { user } = useAdminAuth();
  const { data, loading, error, reload } = useResource<Detail>(
    () => cc<Detail>(`/activities/${id}`),
    id,
  );

  const a = data?.activity as Record<string, unknown> | undefined;
  const status = a?.status as string | undefined;

  const [busy, setBusy] = useState<string | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setActErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActErr(e instanceof Error ? e.message : t("Action failed"));
    } finally {
      setBusy(null);
    }
  };
  const setStatus = (s: string) =>
    act(s, () => cc(`/activities/${id}`, { method: "PUT", body: { status: s } }));

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<ActivityFormValues | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const startEdit = () => {
    if (a) setEditForm(dbRowToFormValues(a));
    setSaveErr(null);
    setEditing(true);
  };
  const saveEdit = async () => {
    if (!editForm) return;
    setBusy("save");
    setSaveErr(null);
    try {
      await cc(`/activities/${id}`, { method: "PUT", body: activityFormToBody(editForm) });
      setEditing(false);
      reload();
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : t("Could not save."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageTitle
        title={(a?.title as string) || t("Activity")}
        crumbs={
          <Link to="/admin/activities" className="hover:underline">
            {t("← Activities")}
          </Link>
        }
      />
      {error && <ErrorNote message={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && a && (
        <div className="space-y-4">
          <Panel
            title={t("Review")}
            subtitle={t("Confirm this against the operator before it counts as verified")}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-slate-500">{t("Current:")}</span>
              <Badge tone={(statusTone(status) ?? "slate") as never}>
                {status}
              </Badge>
              <span className="mx-1 h-4 w-px bg-slate-200" />
              <Btn
                variant="primary"
                loading={busy === "verify"}
                disabled={status === "verified"}
                onClick={() =>
                  act("verify", () =>
                    cc(`/activities/${id}/verify`, { method: "POST" }),
                  )
                }
              >
                {t("Mark verified")}
              </Btn>
              <Btn
                variant="neutral"
                loading={busy === "needs_review"}
                disabled={status === "needs_review"}
                onClick={() => setStatus("needs_review")}
              >
                {t("Needs review")}
              </Btn>
              <Btn
                variant="neutral"
                loading={busy === "outdated"}
                disabled={status === "outdated"}
                onClick={() => setStatus("outdated")}
              >
                {t("Mark outdated")}
              </Btn>
              <Btn
                variant="danger"
                loading={busy === "archive"}
                onClick={() =>
                  act("archive", () =>
                    cc(`/activities/${id}`, { method: "DELETE" }),
                  )
                }
              >
                {t("Archive")}
              </Btn>
            </div>
            {actErr && (
              <p className="mt-2 text-xs text-rose-600">{actErr}</p>
            )}
            <p className="mt-2 text-xs text-slate-500">
              {t("“Mark verified” also stamps the verification date. Archived activities leave the swipe deck immediately.")}
            </p>
          </Panel>

          <Panel
            title={t("Data quality")}
            subtitle={t("Per-aspect completeness (§39) — fix the weakest aspect first, not the whole record")}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <QualityBar label={t("Description")} value={data.qualityBreakdown.description} />
              <QualityBar label={t("Image")} value={data.qualityBreakdown.image} />
              <QualityBar label={t("Price")} value={data.qualityBreakdown.price} />
              <QualityBar label={t("Opening hours")} value={data.qualityBreakdown.openingHours} />
              <QualityBar label={t("Website")} value={data.qualityBreakdown.website} />
              <QualityBar label={t("Location")} value={data.qualityBreakdown.location} />
            </div>
            {data.qualityBreakdown.needsReview.length > 0 ? (
              <p className="mt-3 text-xs text-amber-700">
                {t("Needs review:")}{" "}
                <span className="font-medium">
                  {data.qualityBreakdown.needsReview.join(", ")}
                </span>
              </p>
            ) : (
              <p className="mt-3 text-xs text-emerald-700">
                {t("No weak aspects flagged.")}
              </p>
            )}
          </Panel>

          {editing && editForm ? (
            <ActivityForm
              value={editForm}
              onChange={setEditForm}
              onSubmit={saveEdit}
              onCancel={() => setEditing(false)}
              submitLabel={t("Save changes")}
              busy={busy === "save"}
              error={saveErr}
            />
          ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={t("Details")} right={<Btn variant="ghost" className="!py-1 !text-xs" onClick={startEdit}>{t("Edit")}</Btn>}>
              <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
                <Row k="ID">
                  <code className="font-mono text-xs">{a.id as string}</code>
                </Row>
                <Row k={t("Status")}>
                  <Badge tone={statusTone(a.status as string) as never}>
                    {a.status as string}
                  </Badge>
                </Row>
                <Row k={t("Category")}>{a.category_id as string}</Row>
                <Row k={t("Subcategory")}>{(a.subcategory as string) || "—"}</Row>
                <Row k={t("Provider")}>
                  {data.provider ? (
                    <Link
                      to={`/admin/providers/${data.provider.id as string}`}
                      className="text-brand-600 hover:underline"
                    >
                      {(a.provider as string) || (data.provider.name as string)}
                    </Link>
                  ) : (
                    (a.provider as string) || "—"
                  )}
                </Row>
                <Row k={t("City")}>{(a.city as string) || "—"}</Row>
                <Row k={t("Address")}>{(a.address as string) || "—"}</Row>
                <Row k={t("Coordinates")}>
                  {a.lat != null && a.lng != null
                    ? `${((a.lat as number) / 1e6).toFixed(4)}, ${((a.lng as number) / 1e6).toFixed(4)}`
                    : "—"}
                </Row>
                <Row k={t("Price")}>
                  {a.price_type === "free"
                    ? "free"
                    : a.price_cents != null
                      ? `€${((a.price_cents as number) / 100).toFixed(2)} · ${a.price_type}`
                      : `— · ${a.price_type}`}
                </Row>
                <Row k={t("Duration")}>
                  {a.duration_min ? `${a.duration_min} min` : "—"}
                </Row>
                <Row k={t("Website")}>
                  <Ext href={a.website_url as string} />
                </Row>
                <Row k={t("Booking")}>
                  <Ext href={(a.booking_url || a.ticket_url) as string} />
                </Row>
                <Row k={t("Image")}>
                  <Ext href={a.image_url as string} />
                  {a.image_source ? ` (${a.image_source as string})` : ""}
                </Row>
                <Row k={t("Source")}>
                  <Ext href={a.source_url as string} />{" "}
                  {(a.source as string) || ""}
                </Row>
                <Row k={t("Last verified")}>
                  {a.last_verified_at ? fmtDate(a.last_verified_at as number) : "never"}
                </Row>
                <Row k={t("Created")}>{fmtDate(a.created_at as number)}</Row>
              </dl>
              <p className="mt-3 border-t border-slate-100 pt-3 text-[13px] text-slate-600">
                {(a.description as string) || "—"}
              </p>
            </Panel>

            <Panel title={t("Quality score")} subtitle={t("Internal completeness — not shown to users")}>
              <div className="mb-3 text-3xl font-bold text-slate-900">
                {data.quality.score}
                <span className="text-base font-normal text-slate-400">/100</span>
              </div>
              <ul className="space-y-1 text-[13px]">
                {data.quality.checks.map((ch) => (
                  <li key={ch.k} className="flex items-center gap-2">
                    <span className={ch.ok ? "text-emerald-600" : "text-slate-300"}>
                      {ch.ok ? "✓" : "○"}
                    </span>
                    <span className={ch.ok ? "text-slate-700" : "text-slate-400"}>
                      {ch.k}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          )}

          <Panel title={t("User interest (all time)")}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <StatTile label={t("Impressions (pooled)")} value={fmtNum(data.metrics.pooled)} />
              <StatTile label={t("Views")} value={fmtNum(data.metrics.views)} />
              <StatTile label={t("Likes")} value={fmtNum(data.metrics.likes + data.metrics.superlikes)} />
              <StatTile label={t("Passes")} value={fmtNum(data.metrics.passes)} />
              <StatTile label={t("Like rate")} value={fmtPct(data.metrics.likeRate)} />
              <StatTile label={t("Matches")} value={fmtNum(data.metrics.matches)} />
              <StatTile label={t("Match rate")} value={fmtPct(data.metrics.matchRate)} hint={t("of groups that saw it")} />
              <StatTile label={t("Plans")} value={fmtNum(data.metrics.plans)} />
              <StatTile label={t("Plan conversion")} value={fmtPct(data.metrics.planConversion)} hint={t("plans ÷ matches")} />
              <StatTile label={t("Expanded")} value={fmtNum(data.metrics.expanded)} hint={t("tapped for more info")} />
              <StatTile label={t("Shares")} value={fmtNum(data.metrics.shares)} />
              <StatTile label={t("Calendar adds")} value={fmtNum(data.metrics.calendarAdds)} />
            </div>
          </Panel>

          <Panel
            title={t("Outbound clicks")}
            subtitle={t("A click means VIBIN sent someone to the destination — never proof of a booking or sale (§15/§44)")}
          >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <StatTile label={t("Website clicks")} value={fmtNum(data.metrics.websiteClicks)} />
              <StatTile label={t("Booking/ticket clicks")} value={fmtNum(data.metrics.bookingClicks)} />
              <StatTile label={t("Total outbound clicks")} value={fmtNum(data.metrics.outboundClicks)} />
              <StatTile label={t("View → click")} value={fmtPct(data.metrics.viewToClickRate)} />
              <StatTile label={t("Like → click")} value={fmtPct(data.metrics.likeToClickRate)} />
              <StatTile label={t("Match → click")} value={fmtPct(data.metrics.matchToClickRate)} />
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              {t("Confirmed bookings, revenue and commission are only shown once a real affiliate/partner integration reports them back — VIBIN never estimates them from clicks alone.")}
            </p>
          </Panel>

          {user?.role === "owner" && <MonetizationPanel id={id} activity={a} onSaved={reload} />}

          {data.matchedGroups.length > 0 && (
            <Panel title={t("Recently matched by")}>
              <div className="flex flex-wrap gap-2">
                {data.matchedGroups.map((g) => (
                  <Link
                    key={g.id}
                    to={`/admin/groups/${g.id}`}
                    className="rounded border border-slate-200 px-2 py-1 text-[13px] text-brand-600 hover:bg-slate-50"
                  >
                    {g.name} · {word(g.status)}
                  </Link>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Monetization (§4/§17/§46) — what VIBIN can honestly say about this outbound
 * link, edited only when a real, contractually-agreed deal exists. Nothing
 * here is ever set automatically from a guess; every field defaults to
 * "none" and stays that way until an owner enters an actual agreement.
 */
function MonetizationPanel({
  id,
  activity: a,
  onSaved,
}: {
  id: string;
  activity: Record<string, unknown>;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState(() => ({
    monetizationType: (a.monetization_type as string) || "none",
    affiliateUrl: (a.affiliate_url as string) || "",
    affiliateNetwork: (a.affiliate_network as string) || "",
    affiliatePartnerId: (a.affiliate_partner_id as string) || "",
    commissionType: (a.commission_type as string) || "none",
    commissionRate: a.commission_rate != null ? String(a.commission_rate) : "",
    commissionCurrency: (a.commission_currency as string) || "",
    commissionStatus: (a.commission_status as string) || "none",
  }));
  const set = (k: keyof typeof form, v: string) =>
    setForm((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      await cc(`/activities/${id}`, {
        method: "PUT",
        body: {
          monetizationType: form.monetizationType,
          affiliateUrl: form.affiliateUrl.trim() || null,
          affiliateNetwork: form.affiliateNetwork.trim() || null,
          affiliatePartnerId: form.affiliatePartnerId.trim() || null,
          commissionType: form.commissionType,
          commissionRate: form.commissionRate.trim() ? Number(form.commissionRate) : null,
          commissionCurrency: form.commissionCurrency.trim() || null,
          commissionStatus: form.commissionStatus,
        },
      });
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Could not save."));
    } finally {
      setSaving(false);
    }
  };

  const type = (a.monetization_type as string) || "none";

  return (
    <Panel
      title={t("Monetization")}
      right={
        <Btn variant="ghost" className="!py-1 !text-xs" onClick={() => setEditing((v) => !v)}>
          {editing ? t("Cancel") : t("Edit")}
        </Btn>
      }
    >
      {!editing ? (
        <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
          <Row k={t("Type")}>
            <Badge tone={(MONETIZATION_TONE[type] ?? "slate") as never}>
              {MONETIZATION_LABEL[type] ?? type}
            </Badge>
          </Row>
          <Row k={t("Commission")}>
            {(a.commission_type as string) === "none" || !a.commission_type
              ? t("None")
              : `${a.commission_rate ?? "—"}${a.commission_type === "percentage" ? "%" : ` ${a.commission_currency ?? ""}`} (${a.commission_status})`}
          </Row>
          <Row k={t("Affiliate URL")}>
            <Ext href={a.affiliate_url as string} />
          </Row>
          <Row k={t("Affiliate network")}>{(a.affiliate_network as string) || "—"}</Row>
        </dl>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Monetization type")}>
            <Select
              value={form.monetizationType}
              onChange={(e) => set("monetizationType", e.target.value)}
            >
              {Object.entries(MONETIZATION_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("Commission type")}>
            <Select
              value={form.commissionType}
              onChange={(e) => set("commissionType", e.target.value)}
            >
              <option value="none">{t("None")}</option>
              <option value="percentage">{t("Percentage")}</option>
              <option value="fixed">{t("Fixed amount")}</option>
            </Select>
          </Field>
          <Field
            label={t("Commission rate")}
            hint={form.commissionType === "percentage" ? t("e.g. 8 for 8%") : t("amount per booking")}
          >
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.commissionRate}
              onChange={(e) => set("commissionRate", e.target.value)}
              disabled={form.commissionType === "none"}
            />
          </Field>
          <Field label={t("Commission currency")}>
            <Input
              maxLength={3}
              placeholder="EUR"
              value={form.commissionCurrency}
              onChange={(e) => set("commissionCurrency", e.target.value.toUpperCase())}
              disabled={form.commissionType !== "fixed"}
            />
          </Field>
          <Field label={t("Commission status")}>
            <Select
              value={form.commissionStatus}
              onChange={(e) => set("commissionStatus", e.target.value)}
            >
              <option value="none">{t("None")}</option>
              <option value="pending">{t("Pending")}</option>
              <option value="active">{t("Active")}</option>
              <option value="paused">{t("Paused")}</option>
              <option value="ended">{t("Ended")}</option>
            </Select>
          </Field>
          <Field label={t("Affiliate network")}>
            <Input
              value={form.affiliateNetwork}
              onChange={(e) => set("affiliateNetwork", e.target.value)}
            />
          </Field>
          <Field label={t("Affiliate partner ID")}>
            <Input
              value={form.affiliatePartnerId}
              onChange={(e) => set("affiliatePartnerId", e.target.value)}
            />
          </Field>
          <Field label={t("Affiliate URL")} hint={t("the partner's actual tracking link")}>
            <Input
              value={form.affiliateUrl}
              onChange={(e) => set("affiliateUrl", e.target.value)}
            />
          </Field>
          <div className="col-span-2 flex items-center gap-3">
            <Btn loading={saving} onClick={save}>
              {t("Save")}
            </Btn>
            {err && <span className="text-xs text-rose-600">{err}</span>}
          </div>
        </div>
      )}
    </Panel>
  );
}

function QualityBar({ label, value }: { label: string; value: number }) {
  const tone =
    value >= 4 ? "bg-emerald-500" : value >= 3 ? "bg-amber-400" : "bg-rose-500";
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="tabular-nums text-slate-500">{value}/5</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${tone}`}
          style={{ width: `${(value / 5) * 100}%` }}
        />
      </div>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-28 shrink-0 text-slate-500">{k}</dt>
      <dd className="min-w-0 break-words text-slate-800">{children}</dd>
    </div>
  );
}
function Ext({ href }: { href?: string }) {
  if (!href) return <span className="text-slate-400">—</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="break-all text-brand-600 hover:underline"
    >
      {href.replace(/^https?:\/\//, "").slice(0, 40)}
    </a>
  );
}
