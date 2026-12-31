import { useState } from "react";
import { Btn, Field, Input, Panel, Select } from "../ui";
import { ACTIVITY_CATEGORIES, RETIRED_CATEGORY_IDS, SUBCATEGORIES } from "@shared/constants";

import { t } from "../i18n";
const DAYS: [string, string][] = [
  ["mon", t("Mon")],
  ["tue", t("Tue")],
  ["wed", t("Wed")],
  ["thu", t("Thu")],
  ["fri", t("Fri")],
  ["sat", t("Sat")],
  ["sun", t("Sun")],
];

export interface ActivityFormValues {
  title: string;
  description: string;
  categoryId: string;
  subcategory: string;
  provider: string;
  providerWebsite: string;
  locationLabel: string;
  address: string;
  city: string;
  country: string;
  lat: string;
  lng: string;
  priceType: string;
  priceCents: string;
  priceBand: string;
  durationMin: string;
  minParticipants: string;
  maxParticipants: string;
  minAge: string;
  indoorOutdoor: string;
  accessibility: string;
  hours: Record<string, string>;
  websiteUrl: string;
  bookingUrl: string;
  ticketUrl: string;
  imageUrl: string;
  imageSource: string;
  imageAttribution: string;
  tags: string;
  source: string;
  sourceUrl: string;
  status: string;
  active: boolean;
}

export const EMPTY_ACTIVITY_FORM: ActivityFormValues = {
  title: "",
  description: "",
  categoryId: ACTIVITY_CATEGORIES[0]!.id,
  subcategory: "",
  provider: "",
  providerWebsite: "",
  locationLabel: "",
  address: "",
  city: "",
  country: "BE",
  lat: "",
  lng: "",
  priceType: "per_person",
  priceCents: "",
  priceBand: "free",
  durationMin: "",
  minParticipants: "",
  maxParticipants: "",
  minAge: "",
  indoorOutdoor: "",
  accessibility: "",
  hours: {},
  websiteUrl: "",
  bookingUrl: "",
  ticketUrl: "",
  imageUrl: "",
  imageSource: "",
  imageAttribution: "",
  tags: "",
  source: "admin",
  sourceUrl: "",
  status: "needs_review",
  active: true,
};

/** Values -> the exact body shape activityInput (worker-side) expects. */
export function activityFormToBody(v: ActivityFormValues) {
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
  const strOrNull = (s: string) => (s.trim() === "" ? null : s.trim());
  return {
    title: v.title.trim(),
    description: v.description.trim(),
    categoryId: v.categoryId,
    subcategory: strOrNull(v.subcategory),
    provider: strOrNull(v.provider),
    providerWebsite: strOrNull(v.providerWebsite),
    locationLabel: v.locationLabel.trim() || `${v.provider || v.title}, ${v.city}`.trim(),
    address: strOrNull(v.address),
    city: strOrNull(v.city),
    country: v.country.trim() || "BE",
    lat: numOrNull(v.lat),
    lng: numOrNull(v.lng),
    priceType: v.priceType,
    priceCents: numOrNull(v.priceCents),
    priceBand: v.priceBand,
    durationMin: numOrNull(v.durationMin),
    minParticipants: numOrNull(v.minParticipants),
    maxParticipants: numOrNull(v.maxParticipants),
    minAge: numOrNull(v.minAge),
    indoorOutdoor: v.indoorOutdoor || null,
    accessibility: strOrNull(v.accessibility),
    openingHours: Object.fromEntries(Object.entries(v.hours).filter(([, h]) => h.trim())),
    websiteUrl: strOrNull(v.websiteUrl),
    bookingUrl: strOrNull(v.bookingUrl),
    ticketUrl: strOrNull(v.ticketUrl),
    imageUrl: strOrNull(v.imageUrl),
    imageSource: strOrNull(v.imageSource),
    imageAttribution: strOrNull(v.imageAttribution),
    tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean),
    source: v.source.trim() || "admin",
    sourceUrl: strOrNull(v.sourceUrl),
    status: v.status,
    active: v.active,
  };
}

function safeJsonArray(s: unknown): string[] {
  if (typeof s !== "string") return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function safeJsonObject(s: unknown): Record<string, string> {
  if (typeof s !== "string") return {};
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** A raw `activities` DB row (snake_case) -> the edit form values. */
export function dbRowToFormValues(a: Record<string, unknown>): ActivityFormValues {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    title: s(a.title),
    description: s(a.description),
    categoryId: s(a.category_id),
    subcategory: s(a.subcategory),
    provider: s(a.provider),
    providerWebsite: s(a.provider_website),
    locationLabel: s(a.location_label),
    address: s(a.address),
    city: s(a.city),
    country: s(a.country) || "BE",
    lat: a.lat != null ? String((a.lat as number) / 1e6) : "",
    lng: a.lng != null ? String((a.lng as number) / 1e6) : "",
    priceType: s(a.price_type) || "per_person",
    priceCents: a.price_cents != null ? String(a.price_cents) : "",
    priceBand: s(a.price_band) || "free",
    durationMin: a.duration_min != null ? String(a.duration_min) : "",
    minParticipants: a.min_participants != null ? String(a.min_participants) : "",
    maxParticipants: a.max_participants != null ? String(a.max_participants) : "",
    minAge: a.min_age != null ? String(a.min_age) : "",
    indoorOutdoor: s(a.indoor_outdoor),
    accessibility: s(a.accessibility),
    hours: safeJsonObject(a.opening_hours),
    websiteUrl: s(a.website_url),
    bookingUrl: s(a.booking_url),
    ticketUrl: s(a.ticket_url),
    imageUrl: s(a.image_url),
    imageSource: s(a.image_source),
    imageAttribution: s(a.image_attribution),
    tags: safeJsonArray(a.tags).join(", "),
    source: s(a.source) || "admin",
    sourceUrl: s(a.source_url),
    status: s(a.status) || "needs_review",
    active: a.active !== 0,
  };
}

export function ActivityForm({
  value,
  onChange,
  onSubmit,
  onCancel,
  submitLabel,
  busy,
  error,
}: {
  value: ActivityFormValues;
  onChange: (v: ActivityFormValues) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  submitLabel: string;
  busy?: boolean;
  error?: string | null;
}) {
  const set = <K extends keyof ActivityFormValues>(k: K, v: ActivityFormValues[K]) =>
    onChange({ ...value, [k]: v });
  const [urlWarning, setUrlWarning] = useState<string | null>(null);

  const checkUrls = () => {
    if (value.websiteUrl && !value.bookingUrl && !value.ticketUrl) {
      setUrlWarning(
        t("Only a website URL is set — that's fine, but don't add a booking/ticket CTA unless that page genuinely sells tickets."),
      );
    } else {
      setUrlWarning(null);
    }
  };

  return (
    <div className="space-y-4">
      <Panel title={t("A · Basic info")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t("Title *")}>
              <Input value={value.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
          </div>
          <Field label={t("Category *")}>
            <Select value={value.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              {ACTIVITY_CATEGORIES.filter((c) => !RETIRED_CATEGORY_IDS.includes(c.id) || c.id === value.categoryId).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {RETIRED_CATEGORY_IDS.includes(c.id) ? t("(no longer offered)") : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("Subcategory")} hint={t("what kind of place it is")}>
            <Select value={value.subcategory} onChange={(e) => set("subcategory", e.target.value)}>
              <option value="">—</option>
              {[...(SUBCATEGORIES[value.categoryId] ?? []), ...(value.subcategory && !(SUBCATEGORIES[value.categoryId] ?? []).includes(value.subcategory) ? [value.subcategory] : [])].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("Provider / venue name")}>
            <Input value={value.provider} onChange={(e) => set("provider", e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t("Description")}>
              <textarea
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[13px] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                rows={3}
                value={value.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel title={t("B · Location")} subtitle={t("Coordinates must be the real location — never a random guess")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t("Address")}>
              <Input value={value.address} onChange={(e) => set("address", e.target.value)} />
            </Field>
          </div>
          <Field label={t("City")}>
            <Input value={value.city} onChange={(e) => set("city", e.target.value)} />
          </Field>
          <Field label={t("Country")}>
            <Input value={value.country} onChange={(e) => set("country", e.target.value.toUpperCase())} maxLength={2} />
          </Field>
          <Field label={t("Latitude")} hint={t("decimal degrees, e.g. 50.8503")}>
            <Input value={value.lat} onChange={(e) => set("lat", e.target.value)} inputMode="decimal" />
          </Field>
          <Field label={t("Longitude")} hint={t("decimal degrees, e.g. 4.3517")}>
            <Input value={value.lng} onChange={(e) => set("lng", e.target.value)} inputMode="decimal" />
          </Field>
          <Field label={t("Location label")} hint={t("shown on the card, e.g. 'Venue name, City' — auto-filled if left blank")}>
            <Input value={value.locationLabel} onChange={(e) => set("locationLabel", e.target.value)} />
          </Field>
        </div>
      </Panel>

      <Panel
        title={t("C · Website & links")}
        subtitle={t("Only mark something a booking/ticket link if that destination genuinely sells one")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Official website")}>
            <Input value={value.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} onBlur={checkUrls} placeholder="https://…" />
          </Field>
          <Field label={t("Provider website")} hint={t("if different from the official site above")}>
            <Input value={value.providerWebsite} onChange={(e) => set("providerWebsite", e.target.value)} placeholder="https://…" />
          </Field>
          <Field label={t("Booking URL")}>
            <Input value={value.bookingUrl} onChange={(e) => set("bookingUrl", e.target.value)} onBlur={checkUrls} placeholder="https://…" />
          </Field>
          <Field label={t("Ticket URL")}>
            <Input value={value.ticketUrl} onChange={(e) => set("ticketUrl", e.target.value)} onBlur={checkUrls} placeholder="https://…" />
          </Field>
        </div>
        {urlWarning && <p className="mt-2 text-xs text-amber-700">{urlWarning}</p>}
      </Panel>

      <Panel title={t("D · Image")} subtitle={t("Only a real photo of this place/activity — never a stock or AI image passed off as real")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t("Image URL")}>
              <Input value={value.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} placeholder="https://…" />
            </Field>
          </div>
          <Field label={t("Image source")} hint={t("e.g. Wikimedia Commons, provider")}>
            <Input value={value.imageSource} onChange={(e) => set("imageSource", e.target.value)} />
          </Field>
          <Field label={t("Image attribution")}>
            <Input value={value.imageAttribution} onChange={(e) => set("imageAttribution", e.target.value)} />
          </Field>
        </div>
        {value.imageUrl && (
          <img src={value.imageUrl} alt="" className="mt-3 h-28 w-44 rounded object-cover" />
        )}
      </Panel>

      <Panel title={t("E · Price")}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("Price type")}>
            <Select value={value.priceType} onChange={(e) => set("priceType", e.target.value)}>
              <option value="free">{t("Free")}</option>
              <option value="per_person">{t("Per person")}</option>
              <option value="per_group">{t("Per group")}</option>
              <option value="from_per_person">{t("From (per person)")}</option>
              <option value="varies">{t("Varies")}</option>
            </Select>
          </Field>
          <Field label={t("Price (cents)")} hint={t("leave blank if unknown — never €0 as a guess")}>
            <Input
              value={value.priceCents}
              onChange={(e) => set("priceCents", e.target.value)}
              inputMode="numeric"
              disabled={value.priceType === "free"}
            />
          </Field>
          <Field label={t("Price band *")}>
            <Select value={value.priceBand} onChange={(e) => set("priceBand", e.target.value)}>
              <option value="free">{t("Free")}</option>
              <option value="0_10">€0 - €10</option>
              <option value="10_25">€10 - €25</option>
              <option value="25_50">€25 - €50</option>
              <option value="50_100">€50 - €100</option>
              <option value="100_plus">€100+</option>
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel title={t("F · Opening hours")} subtitle={t("Leave a day blank if unknown — never invent hours")}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {DAYS.map(([key, label]) => (
            <Field key={key} label={label}>
              <Input
                placeholder="9:00-18:00"
                value={value.hours[key] ?? ""}
                onChange={(e) => set("hours", { ...value.hours, [key]: e.target.value })}
              />
            </Field>
          ))}
        </div>
      </Panel>

      <Panel title={t("G · Logistics")} bodyClassName="p-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t("Duration (min)")}>
            <Input value={value.durationMin} onChange={(e) => set("durationMin", e.target.value)} inputMode="numeric" />
          </Field>
          <Field label={t("Min participants")}>
            <Input value={value.minParticipants} onChange={(e) => set("minParticipants", e.target.value)} inputMode="numeric" />
          </Field>
          <Field label={t("Max participants")}>
            <Input value={value.maxParticipants} onChange={(e) => set("maxParticipants", e.target.value)} inputMode="numeric" />
          </Field>
          <Field label={t("Min age")}>
            <Input value={value.minAge} onChange={(e) => set("minAge", e.target.value)} inputMode="numeric" />
          </Field>
          <Field label={t("Indoor / outdoor")}>
            <Select value={value.indoorOutdoor} onChange={(e) => set("indoorOutdoor", e.target.value)}>
              <option value="">{t("Unspecified")}</option>
              <option value="indoor">{t("Indoor")}</option>
              <option value="outdoor">{t("Outdoor")}</option>
              <option value="both">{t("Both")}</option>
            </Select>
          </Field>
          <div className="sm:col-span-3">
            <Field label={t("Accessibility notes")}>
              <Input value={value.accessibility} onChange={(e) => set("accessibility", e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-4">
            <Field label={t("Tags")} hint="comma-separated">
              <Input value={value.tags} onChange={(e) => set("tags", e.target.value)} />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel title={t("H · Source & verification")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Source")} hint={t("e.g. admin, osm, web")}>
            <Input value={value.source} onChange={(e) => set("source", e.target.value)} />
          </Field>
          <Field label={t("Source URL")}>
            <Input value={value.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} placeholder="https://…" />
          </Field>
          <Field label={t("Status")}>
            <Select value={value.status} onChange={(e) => set("status", e.target.value)}>
              <option value="needs_review">{t("Needs review")}</option>
              <option value="verified">{t("Verified")}</option>
              <option value="outdated">{t("Outdated")}</option>
              <option value="inactive">{t("Inactive")}</option>
            </Select>
          </Field>
          <Field label={t("Active")}>
            <Select value={value.active ? "1" : "0"} onChange={(e) => set("active", e.target.value === "1")}>
              <option value="1">{t("Active (visible in swipe)")}</option>
              <option value="0">{t("Inactive (hidden)")}</option>
            </Select>
          </Field>
        </div>
      </Panel>

      {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <Btn variant="primary" loading={busy} onClick={onSubmit}>
          {submitLabel}
        </Btn>
        {onCancel && (
          <Btn variant="ghost" onClick={onCancel}>
            {t("Cancel")}
          </Btn>
        )}
      </div>
    </div>
  );
}
