import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AdminApiError, cc } from "../api";
import { useCan } from "../auth";
import { errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, Panel } from "../ui";
import { AreaRow, CheckRow, Row, SelectRow, TextRow } from "./form";
import { PartyForm } from "./PartyForm";
import { eur, parseEuro, parsePercent, todayIso, type Company, type Contact, type ContractKind } from "./types";

import { t } from "../i18n";
type Mode = "percentage" | "fixed_per_booking";
interface Draft {
  kind: ContractKind | "";
  contactId: string;
  title: string;
  commissionMode: Mode;
  commissionPercentage: string;
  commissionFixed: string;
  paymentDays: string;
  trackingMethod: string;
  platformName: string;
  fixedFee: string;
  fixedFeePeriod: "month" | "year" | "period";
  reporting: "monthly" | "on_request";
  startDate: string;
  openEnded: boolean;
  durationMonths: string;
  autoRenew: boolean;
  noticeDays: string;
  responsibilities: string;
  photoTextUse: "allowed" | "with_approval" | "not_allowed";
  listingOnVibin: boolean;
  otherTerms: string;
  minLiability: string;
  activities: { name: string; address: string; website: string; remark: string }[];
}
type ApiTerms = Record<string, unknown>;

const blank = (): Draft => ({ kind: "", contactId: "", title: "", commissionMode: "percentage", commissionPercentage: "", commissionFixed: "", paymentDays: "30", trackingMethod: "", platformName: "", fixedFee: "", fixedFeePeriod: "month", reporting: "monthly", startDate: todayIso(), openEnded: true, durationMonths: "12", autoRenew: false, noticeDays: "30", responsibilities: "", photoTextUse: "allowed", listingOnVibin: true, otherTerms: "", minLiability: "", activities: [] });

const KINDS: { id: ContractKind; label: string; text: string }[] = [
  { id: "commission", label: t("Commission per booking"), text: t("The partner pays VIBIN a commission (percentage or amount) for bookings that come in through a VIBIN partner link.") },
  { id: "fixed", label: t("Fixed fee (featured listing)"), text: t("The partner pays a fixed amount to be extra visible. Always recognisable as “Sponsored”.") },
  { id: "affiliate", label: t("Affiliate (through a platform)"), text: t("Like commission, but the bookings are tracked through an affiliate platform (e.g. Awin).") },
  { id: "other", label: t("Other agreement"), text: t("A partnership without commission or fee, or with your own agreements that you describe yourself.") },
];

/** The wizard turns what was typed into the terms the server validates. The server checks everything again. */
export function toTerms(d: Draft): ApiTerms {
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
  const t: ApiTerms = {
    kind: d.kind,
    startDate: d.startDate,
    durationMonths: d.openEnded ? null : (num(d.durationMonths) ?? null),
    autoRenew: d.openEnded ? false : d.autoRenew,
    noticeDays: num(d.noticeDays) ?? 30,
    paymentDays: num(d.paymentDays) ?? 30,
    photoTextUse: d.photoTextUse,
    listingOnVibin: d.listingOnVibin,
    responsibilities: d.responsibilities,
    otherTerms: d.otherTerms,
    activities: d.activities.filter((a) => a.name.trim()).map((a) => ({ name: a.name, address: a.address, website: a.website, remark: a.remark })),
  };
  if (d.contactId) t.contactId = d.contactId;
  if (d.kind === "commission" || d.kind === "affiliate") {
    t.commissionMode = d.commissionMode;
    if (d.commissionMode === "percentage") {
      const p = parsePercent(d.commissionPercentage);
      if (p !== null) t.commissionPercentage = p;
    } else {
      const c = parseEuro(d.commissionFixed);
      if (c !== null) t.commissionFixedCents = c;
    }
    t.trackingMethod = d.trackingMethod;
  }
  if (d.kind === "affiliate") t.platformName = d.platformName;
  if (d.kind === "fixed") {
    const c = parseEuro(d.fixedFee);
    if (c !== null) t.fixedFeeCents = c;
    t.fixedFeePeriod = d.fixedFeePeriod;
    t.reporting = d.reporting;
  }
  const liab = parseEuro(d.minLiability);
  if (liab !== null && d.minLiability.trim()) t.minLiabilityCents = liab;
  return t;
}

function fromTerms(t: Record<string, unknown>): Draft {
  const d = blank();
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  const cents = (v: unknown) => (typeof v === "number" ? (v / 100).toFixed(2).replace(".", ",") : "");
  return {
    ...d,
    kind: t.kind as ContractKind,
    contactId: s(t.contactId),
    commissionMode: (t.commissionMode as Mode) ?? "percentage",
    commissionPercentage: s(t.commissionPercentage).replace(".", ","),
    commissionFixed: cents(t.commissionFixedCents),
    paymentDays: s(t.paymentDays) || "30",
    trackingMethod: s(t.trackingMethod),
    platformName: s(t.platformName),
    fixedFee: cents(t.fixedFeeCents),
    fixedFeePeriod: (t.fixedFeePeriod as Draft["fixedFeePeriod"]) ?? "month",
    reporting: (t.reporting as Draft["reporting"]) ?? "monthly",
    startDate: s(t.startDate) || todayIso(),
    openEnded: t.durationMonths === null || t.durationMonths === undefined,
    durationMonths: s(t.durationMonths) || "12",
    autoRenew: t.autoRenew === true,
    noticeDays: s(t.noticeDays) || "30",
    responsibilities: s(t.responsibilities),
    photoTextUse: (t.photoTextUse as Draft["photoTextUse"]) ?? "allowed",
    listingOnVibin: t.listingOnVibin !== false,
    otherTerms: s(t.otherTerms),
    minLiability: cents(t.minLiabilityCents),
    activities: ((t.activities as { name: string; address?: string; website?: string; remark?: string }[]) ?? []).map((a) => ({ name: a.name, address: a.address ?? "", website: a.website ?? "", remark: a.remark ?? "" })),
  };
}

const FIELD_STEP: Record<string, number> = { kind: 1, contactId: 1, commissionMode: 2, commissionPercentage: 2, commissionFixedCents: 2, platformName: 2, trackingMethod: 2, paymentDays: 2, fixedFeeCents: 2, fixedFeePeriod: 2, reporting: 2, startDate: 3, durationMonths: 3, noticeDays: 3, otherTerms: 3, listingOnVibin: 3, activities: 3 };
const STEPS = [t("Type"), t("Money"), t("Conditions"), t("Check")];

interface PreviewOk {
  ok: true;
  title: string;
  text: string;
  missing: string[];
  legalFlags: { id: string; text: string }[];
  endDate: string | null;
}
interface PreviewBad {
  ok: false;
  problems: { field: string; message: string }[];
}

/**
 * Contract Creator: 4 steps — what kind of agreement, the money, the terms, and a check of the generated text. Saving makes a
 * concept (version 1) with a PDF and a Word file in the company's dossier. Nothing is sent to anyone from here.
 */
export function ContractWizard({ company, contacts, edit }: { company: Company; contacts: Contact[]; edit?: { contractId: string; terms: Record<string, unknown>; title: string; kind: ContractKind } }) {
  const nav = useNavigate();
  const can = useCan();
  const [step, setStep] = useState(1);
  const [d, setD] = useState<Draft>(() => (edit ? { ...fromTerms(edit.terms), title: edit.title } : { ...blank(), contactId: contacts.find((c) => c.isPrimary)?.id ?? contacts[0]?.id ?? "" }));
  const [preview, setPreview] = useState<PreviewOk | PreviewBad | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partyMissing, setPartyMissing] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const problems = preview && !preview.ok ? Object.fromEntries(preview.problems.map((p) => [p.field, p.message])) : {};
  const terms = useMemo(() => toTerms(d), [d]);

  const runPreview = async () => {
    setLoading(true);
    setError(null);
    setPartyMissing(false);
    try {
      const r = await cc<PreviewOk | PreviewBad>("/contracts/preview", { method: "POST", body: { companyId: company.id, terms } });
      setPreview(r);
      if (!r.ok) {
        const first = Math.min(...r.problems.map((p) => FIELD_STEP[p.field] ?? 3));
        setStep(first);
      } else setStep(4);
    } catch (e) {
      if (e instanceof AdminApiError && (e.details as { code?: string } | undefined)?.code === "party_missing") setPartyMissing(true);
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (edit) {
        await cc(`/contracts/${edit.contractId}/versions`, { method: "POST", body: { terms, note: note || undefined } });
        nav(`/admin/contracts/${edit.contractId}`);
      } else {
        const r = await cc<{ contract: { id: string } }>("/contracts", { method: "POST", body: { companyId: company.id, title: d.title || undefined, terms } });
        nav(`/admin/contracts/${r.contract.id}`);
      }
    } catch (e) {
      setError(errText(e));
      setSaving(false);
    }
  };

  const nextFromStep = () => {
    setError(null);
    if (step === 1 && !d.kind) return setError(t("First choose which kind of partnership it is."));
    if (step < 3) return setStep(step + 1);
    void runPreview();
  };

  const kind = d.kind;
  return (
    <div className="space-y-3">
      <ol className="flex flex-wrap gap-1.5" aria-label={t("Steps")}>
        {STEPS.map((s, i) => (
          <li key={s}>
            <button type="button" onClick={() => i + 1 < step && setStep(i + 1)} disabled={i + 1 > step} aria-current={step === i + 1 ? "step" : undefined} className={`rounded-full border px-3 py-1 text-xs font-semibold ${step === i + 1 ? "border-brand-500 bg-brand-500 text-white" : i + 1 < step ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50" : "border-slate-200 bg-slate-50 text-slate-400"}`}>
              {i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-500">
        {t("Company:")} <strong className="text-slate-800">{company.name}</strong> {company.legalName && company.legalName !== company.name ? `(${company.legalName})` : ""} · {edit ? t("You are making a new version of “{title}”.", { title: edit.title }) : t("The contract is saved as a draft; nothing is sent.")}
      </p>
      {error && (
        <div role="alert" className="space-y-2">
          <ErrorNote message={error} />
        </div>
      )}
      {partyMissing && (
        <Panel title={t("VIBIN's own details")}>
          <p className="mb-3 text-xs text-slate-600">{t("Every contract states who VIBIN is. That has not been filled in yet.")}{!can("owner") && t("Only the owner can fill this in.")}</p>
          <PartyForm
            canEdit={can("owner")}
            onSaved={() => {
              // the data is saved: carry on with the check the person had asked for
              setPartyMissing(false);
              setError(null);
              void runPreview();
            }}
          />
        </Panel>
      )}

      {step === 1 && (
        <Panel title={t("Which kind of partnership?")}>
          <div className="space-y-2" role="radiogroup" aria-label={t("Kind of partnership")}>
            {KINDS.map((k) => (
              <label key={k.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${kind === k.id ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"} ${edit ? "cursor-not-allowed opacity-60" : ""}`}>
                <input type="radio" name="kind" value={k.id} checked={kind === k.id} disabled={!!edit} onChange={() => set("kind")(k.id)} className="mt-1 h-4 w-4" />
                <span>
                  <span className="block text-[13px] font-semibold text-slate-900">{k.label}</span>
                  <span className="block text-xs text-slate-600">{k.text}</span>
                </span>
              </label>
            ))}
          </div>
          {edit && <p className="mt-2 text-xs text-slate-500">{t("The kind of an existing contract cannot change. Make a new contract if the agreement is different.")}</p>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <SelectRow id="w-contact" label={t("Who signs for the company?")} value={d.contactId} onChange={set("contactId")} options={[{ value: "", label: contacts.length ? t("— mention nobody —") : t("— there are no contact people yet —") }, ...contacts.map((c) => ({ value: c.id, label: `${c.name}${c.role ? `, ${c.role}` : ""}${c.isPrimary ? t("(main contact)") : ""}` }))]} hint={t("Add contact people on the company's page.")} error={problems.contactId} />
            {!edit && <TextRow id="w-title" label={t("Title of the contract (optional)")} value={d.title} onChange={set("title")} maxLength={160} hint={t("Leave empty = automatic.")} />}
          </div>
        </Panel>
      )}

      {step === 2 && (
        <Panel title={t("Financial agreements")}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(kind === "commission" || kind === "affiliate") && (
              <>
                <SelectRow id="w-mode" label={t("How is the commission calculated?")} value={d.commissionMode} onChange={(v) => set("commissionMode")(v as Mode)} options={[{ value: "percentage", label: t("Percentage of the net ticket price") }, { value: "fixed_per_booking", label: t("Fixed amount per booking") }]} error={problems.commissionMode} />
                {d.commissionMode === "percentage" ? (
                  <TextRow id="w-pct" label={t("Commission percentage")} value={d.commissionPercentage} onChange={set("commissionPercentage")} required inputMode="decimal" placeholder="12,5" error={problems.commissionPercentage} hint={t("Between 0 and 100, in percent.")} />
                ) : (
                  <TextRow id="w-fix" label={t("Amount per booking (in euro)")} value={d.commissionFixed} onChange={set("commissionFixed")} required inputMode="decimal" placeholder="1,50" error={problems.commissionFixedCents} hint={parseEuro(d.commissionFixed) ? eur(parseEuro(d.commissionFixed)) : undefined} />
                )}
                <TextRow id="w-pay" label={t("Payment within (days after invoice date)")} value={d.paymentDays} onChange={set("paymentDays")} inputMode="numeric" error={problems.paymentDays} />
                <TextRow id="w-track" label={t("How are bookings tracked? (optional)")} value={d.trackingMethod} onChange={set("trackingMethod")} maxLength={200} placeholder={t("e.g. UTM parameters")} error={problems.trackingMethod} />
                {kind === "affiliate" && <TextRow id="w-platform" label={t("Name of the affiliate platform")} value={d.platformName} onChange={set("platformName")} required maxLength={120} placeholder={t("e.g. Awin")} error={problems.platformName} />}
              </>
            )}
            {kind === "fixed" && (
              <>
                <TextRow id="w-fee" label={t("Fixed fee (in euro, excl. VAT)")} value={d.fixedFee} onChange={set("fixedFee")} required inputMode="decimal" placeholder="250,00" error={problems.fixedFeeCents} hint={parseEuro(d.fixedFee) ? eur(parseEuro(d.fixedFee)) : undefined} />
                <SelectRow id="w-period" label={t("Applies…")} value={d.fixedFeePeriod} onChange={(v) => set("fixedFeePeriod")(v as Draft["fixedFeePeriod"])} options={[{ value: "month", label: t("per month") }, { value: "year", label: t("per year") }, { value: "period", label: t("for the whole term") }]} error={problems.fixedFeePeriod} />
                <TextRow id="w-pay" label={t("Payment within (days after invoice date)")} value={d.paymentDays} onChange={set("paymentDays")} inputMode="numeric" error={problems.paymentDays} />
                <SelectRow id="w-rep" label={t("Reporting to the partner")} value={d.reporting} onChange={(v) => set("reporting")(v as Draft["reporting"])} options={[{ value: "monthly", label: "maandelijks" }, { value: "on_request", label: t("on request") }]} />
              </>
            )}
            {kind === "other" && <p className="text-[13px] text-slate-600 sm:col-span-2">{t("With another agreement there are no fixed amounts of money. Describe the agreement in the next step under “Other agreements”.")}</p>}
          </div>
        </Panel>
      )}

      {step === 3 && (
        <Panel title={t("Conditions")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Row id="w-start" label={t("Start date")} required error={problems.startDate}>
              <Input id="w-start" type="date" value={d.startDate} onChange={(e) => set("startDate")(e.target.value)} className="w-full" />
            </Row>
            <TextRow id="w-notice" label={t("Notice period (days)")} value={d.noticeDays} onChange={set("noticeDays")} inputMode="numeric" error={problems.noticeDays} />
            <div className="sm:col-span-2">
              <CheckRow id="w-open" label={t("Indefinite term")} checked={d.openEnded} onChange={set("openEnded")} hint={t("Without an end date; each party can terminate with the notice period.")} />
              {!d.openEnded && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextRow id="w-months" label={t("Term (months)")} value={d.durationMonths} onChange={set("durationMonths")} inputMode="numeric" error={problems.durationMonths} />
                  <CheckRow id="w-renew" label={t("Then tacitly extended per month")} checked={d.autoRenew} onChange={set("autoRenew")} />
                </div>
              )}
            </div>
            <SelectRow id="w-photo" label={t("The partner's photos, logos and texts")} value={d.photoTextUse} onChange={(v) => set("photoTextUse")(v as Draft["photoTextUse"])} options={[{ value: "allowed", label: t("VIBIN may use them (standard template)") }, { value: "with_approval", label: t("Only with prior permission") }, { value: "not_allowed", label: t("Do not use (only factual data)") }]} hint={d.photoTextUse !== "allowed" ? t("This sentence is not in the original template: have it reviewed.") : undefined} />
            <div>
              <CheckRow id="w-listing" label={t("The activities are shown in the VIBIN app")} checked={d.listingOnVibin} onChange={set("listingOnVibin")} />
              {problems.listingOnVibin && <p className="text-xs font-medium text-rose-600">{problems.listingOnVibin}</p>}
            </div>
            <TextRow id="w-liab" label={t("Minimum liability (euro, optional)")} value={d.minLiability} onChange={set("minLiability")} inputMode="decimal" hint={t("Leave empty if you do not want to mention this. Have a lawyer review this.")} />
            <div className="sm:col-span-2">
              <AreaRow id="w-resp" label={t("Extra responsibilities of the partner (optional)")} value={d.responsibilities} onChange={set("responsibilities")} rows={2} maxLength={1500} hint={t("Is added as an extra point under “What the Partner does”.")} />
            </div>
            <div className="sm:col-span-2">
              <AreaRow id="w-other" label={kind === "other" ? t("The agreement (required)") : t("Other agreements (optional)")} value={d.otherTerms} onChange={set("otherTerms")} rows={4} maxLength={3000} error={problems.otherTerms} hint={t("Free text. Does not come from the template, so have it reviewed.")} />
            </div>
          </div>
          <fieldset className="mt-4">
            <legend className="mb-1 text-xs font-semibold text-slate-700">{t("Appendix: the partner's activities (optional, at most 30)")}</legend>
            {d.activities.map((a, i) => (
              <div key={i} className="mb-2 grid gap-2 rounded-md border border-slate-200 p-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]">
                <Input aria-label={t("Activity {i}: name", { i: i + 1 })} placeholder={t("Name")} value={a.name} onChange={(e) => set("activities")(d.activities.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <Input aria-label={t("Activity {i}: address", { i: i + 1 })} placeholder={t("Address")} value={a.address} onChange={(e) => set("activities")(d.activities.map((x, j) => (j === i ? { ...x, address: e.target.value } : x)))} />
                <Input aria-label={t("Activity {i}: website", { i: i + 1 })} placeholder="Website" value={a.website} onChange={(e) => set("activities")(d.activities.map((x, j) => (j === i ? { ...x, website: e.target.value } : x)))} />
                <Btn variant="ghost" aria-label={t("Remove activity {i}", { i: i + 1 })} onClick={() => set("activities")(d.activities.filter((_, j) => j !== i))}>
                  {t("Remove it")}
                </Btn>
              </div>
            ))}
            {d.activities.length < 30 && <Btn onClick={() => set("activities")([...d.activities, { name: "", address: "", website: "", remark: "" }])}>{t("Add activity")}</Btn>}
          </fieldset>
        </Panel>
      )}

      {step === 4 && preview?.ok && (
        <>
          <Panel title={t("Check the contract")}>
            <div className="mb-3 flex flex-wrap gap-2">
              <Badge tone="amber">{t("Draft — not legally checked yet")}</Badge>
              {preview.endDate ? <Badge tone="slate">{t("End date")} {preview.endDate}</Badge> : <Badge tone="slate">{t("Indefinite term")}</Badge>}
              {preview.missing.length > 0 && <Badge tone="red">{t("Missing:")} {preview.missing.join(", ")}</Badge>}
            </div>
            <div className="max-h-[55dvh] overflow-y-auto rounded-md border border-slate-200 bg-white p-4">
              <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-slate-800">{preview.text}</pre>
            </div>
          </Panel>
          <Panel title={t("What a lawyer should review")}>
            <p className="mb-2 text-xs text-slate-600">{t("The text comes from your own templates, which have not been reviewed by a lawyer yet. These are the points that matter:")}</p>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-800">
              {preview.legalFlags.map((f) => (
                <li key={f.id}>{f.text}</li>
              ))}
            </ul>
          </Panel>
          {edit && <TextRow id="w-note" label={t("What has changed? (optional)")} value={note} onChange={setNote} maxLength={300} />}
        </>
      )}
      {step === 4 && preview && !preview.ok && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">
          <p className="font-semibold">{t("Something is still not right:")}</p>
          <ul className="list-disc pl-5">
            {preview.problems.map((p) => (
              <li key={p.field + p.message}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      {preview && !preview.ok && step < 4 && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">
          <p className="font-semibold">{t("Fix this first:")}</p>
          <ul className="list-disc pl-5">
            {preview.problems.map((p) => (
              <li key={p.field + p.message}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {step > 1 && (
            <Btn onClick={() => setStep(step - 1)} disabled={saving || loading}>
              {t("Back")}
            </Btn>
          )}
          <Link to={edit ? `/admin/contracts/${edit.contractId}` : `/admin/partners/${company.id}#contracten`} className="inline-flex items-center rounded-md px-3 py-1.5 text-[13px] font-semibold text-slate-600 hover:bg-slate-100">
            {t("Cancel")}
          </Link>
        </div>
        {step < 4 ? (
          <Btn variant="primary" onClick={nextFromStep} loading={loading}>
            {step === 3 ? t("Check now") : t("Next")}
          </Btn>
        ) : (
          <Btn variant="primary" onClick={() => void save()} loading={saving} disabled={!preview?.ok || preview.missing.length > 0}>
            {edit ? t("Save new version") : t("Save as draft")}
          </Btn>
        )}
      </div>
      {loading && <Loading label={t("The contract is being checked…")} />}
    </div>
  );
}
