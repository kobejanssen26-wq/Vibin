import { useEffect, useState } from "react";
import { AdminApiError } from "../api";
import { cc } from "../api";
import { Badge, Btn, ErrorNote, Loading } from "../ui";
import {
  ActivityForm,
  EMPTY_ACTIVITY_FORM,
  activityFormToBody,
  dbRowToFormValues,
  type ActivityFormValues,
} from "./ActivityForm";
import type { SwipeCardData, TrashPreview } from "./swipe-types";
import { safeHref } from "../../lib/safe-url";

import { t, adminLocale, tr } from "../i18n";
const DAY_LABEL: Record<string, string> = { mon: "ma", tue: "di", wed: "wo", thu: "do", fri: "vr", sat: "za", sun: "zo" };
const EVIDENCE_LABEL: Record<string, string> = {
  verified: "bevestigd",
  likely: "waarschijnlijk",
  unverified: t("not confirmed"),
  invalid: "ongeldig",
  not_found: t("not found"),
  conflict: "tegenstrijdig",
};
const date = (sec?: number | null) => (sec ? new Date(sec * 1000).toLocaleDateString(adminLocale()) : "—");

/* -------------------------------------------------------------------------- */
/*  Details drawer                                                            */
/* -------------------------------------------------------------------------- */

export function DetailsDrawer({
  id,
  onClose,
  onDecide,
  onEdit,
  onReresearch,
  onPurge,
}: {
  id: string;
  onClose: () => void;
  onDecide: (card: SwipeCardData, decision: "keep" | "delete" | "later") => void;
  onEdit: (card: SwipeCardData) => void;
  onReresearch: (card: SwipeCardData, on: boolean) => void;
  onPurge: (card: SwipeCardData) => void;
}) {
  const [card, setCard] = useState<SwipeCardData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setCard(null);
    setErr(null);
    cc<{ card: SwipeCardData }>(`/swipe/activity/${encodeURIComponent(id)}`)
      .then((r) => live && setCard(r.card))
      .catch((e) => live && setErr(e instanceof Error ? e.message : t("Could not load the details.")));
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl" role="dialog" aria-label={t("Details")}>
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
          <h2 className="truncate text-base font-bold text-slate-900">{card?.title ?? "Details"}</h2>
          <Btn variant="ghost" onClick={onClose} aria-label={t("Close")}>
            {t("✕ Close")}
          </Btn>
        </header>
        {err && <div className="p-5"><ErrorNote message={err} /></div>}
        {!card && !err && <div className="p-8"><Loading /></div>}
        {card && (
          <div className="space-y-5 p-5 text-[13px] text-slate-700">
            {card.imageUrl && <img src={card.imageUrl} alt="" className="h-52 w-full rounded-xl object-cover" />}
            <div className="flex flex-wrap gap-2">
              {card.deleted ? (
                <>
                  <Btn variant="primary" onClick={() => onDecide(card, "keep")}>{t("↩ Reinstate")}</Btn>
                  <Btn variant="danger" onClick={() => onPurge(card)}>{t("🔥 Delete permanently…")}</Btn>
                </>
              ) : (
                <>
                  <Btn variant="primary" onClick={() => onDecide(card, "keep")}>{t("✓ Keep")}</Btn>
                  <Btn variant="danger" onClick={() => onDecide(card, "delete")}>{t("🗑 Delete")}</Btn>
                  <Btn onClick={() => onDecide(card, "later")}>{t("⏭ Review later")}</Btn>
                </>
              )}
              <Btn onClick={() => onEdit(card)}>{t("✎ Edit")}</Btn>
              {card.decision === "keep" && (
                <Btn onClick={() => onReresearch(card, !card.reresearch)}>
                  {card.reresearch ? t("✕ Withdraw research request") : t("🔍 Have it researched again")}
                </Btn>
              )}
            </div>

            <Section title={t("Decision")}>
              <p>
                {card.decision === "keep" && t("Kept by the owner.")}
                {card.decision === "delete" && t("In the trash: deleted by the owner (can be restored).")}
                {card.decision === "later" && t("Postponed: no final decision yet.")}
                {(!card.decision || card.decision === "none") && t("Not reviewed yet.")}
                {card.decidedAt ? t("Last changed: {decidedAt}.", { decidedAt: date(card.decidedAt) }) : ""}
              </p>
              <p className="mt-1 text-slate-500">
                {t("Kept does not mean the data is correct: the status below is the technical verification.")}
              </p>
            </Section>

            <Section title={t("Description")}>
              <p className="whitespace-pre-line leading-relaxed">{card.description || "—"}</p>
            </Section>

            <Section title={t("Location")}>
              <p>{[card.address, card.city, card.country].filter(Boolean).join(", ") || card.locationLabel}</p>
              {card.lat != null && card.lng != null && (
                <a
                  className="text-brand-700 underline"
                  target="_blank"
                  rel="noreferrer noopener"
                  href={`https://www.openstreetmap.org/?mlat=${card.lat}&mlon=${card.lng}#map=16/${card.lat}/${card.lng}`}
                >
                  {t("View on the map (")}{card.lat.toFixed(4)}, {card.lng.toFixed(4)})
                </a>
              )}
            </Section>

            <Section title={t("Website & contact")}>
              <p>
                {card.websiteUrl ? (
                  <a className="break-all text-brand-700 underline" href={safeHref(card.websiteUrl)} target="_blank" rel="noreferrer noopener">
                    {card.websiteUrl}
                  </a>
                ) : (
                  t("No website.")
                )}
                {card.webStatus && <span className="ml-2"><Badge tone={card.webStatus === "alive" ? "green" : "amber"}>site: {card.webStatus}</Badge></span>}
              </p>
              {card.contacts.length ? (
                <ul className="mt-1 space-y-1">
                  {card.contacts.map((c) => (
                    <li key={c.email} className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-medium">{c.email}</span>
                      <Badge tone={c.evidence === "verified" ? "green" : c.evidence === "likely" ? "blue" : "slate"}>
                        {EVIDENCE_LABEL[c.evidence] ?? c.evidence}
                      </Badge>
                      <span className="text-xs text-slate-500">{t("applies to:")} {c.scope === "organisation" ? t("whole organisation") : c.scope === "location" ? t("this location") : t("this activity")}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-slate-500">{t("No e-mail address linked.")}</p>
              )}
              {card.organisation && (
                <p className="mt-1 text-slate-500">
                  {t("Organisation:")} <span className="font-medium text-slate-700">{card.organisation.name}</span> ({card.organisation.domain}, {card.organisation.activityCount} {t("activity/activities)")}
                </p>
              )}
            </Section>

            <Section title={t("Price & opening hours")}>
              <p>
                {card.priceType === "free" ? t("Free") : card.priceCents != null ? `€${(card.priceCents / 100).toFixed(2)} (${card.priceType})` : t("Price unknown")} {t("· band")} {card.priceBand}
              </p>
              {card.openingHours && Object.keys(card.openingHours).length > 0 ? (
                <p className="mt-1">{Object.entries(card.openingHours).map(([d, h]) => `${DAY_LABEL[d] ?? d} ${h}`).join(" · ")}</p>
              ) : (
                <p className="mt-1 text-slate-500">{t("No opening hours known.")}</p>
              )}
            </Section>

            <Section title={t("Research & audit")}>
              <p>
                {t("Status in the database:")} <Badge tone={card.status === "verified" ? "green" : "amber"}>{card.status}</Badge>{" "}
                {!card.active && <Badge tone="slate">{t("not active")}</Badge>}
              </p>
              {card.audit && (
                <p className="mt-1">
                  {t("Audit:")} <span className="font-medium">{card.audit.outcome}</span> ({card.audit.source}) — {tr(card.audit.reason)}
                </p>
              )}
              {card.research ? (
                <>
                  <p className="mt-1">
                    {t("Research (")}{card.research.method}, {date(card.research.researchedAt)}{t("): exists")} <b>{card.research.existence}</b>{t(", suitable")} <b>{card.research.suitability}</b>{t(", verdict")} <b>{card.research.verdict}</b>.
                  </p>
                  {card.research.note && <p className="mt-1 rounded bg-slate-50 p-2">{card.research.note}</p>}
                </>
              ) : (
                <p className="mt-1 text-slate-500">{t("Not researched yet.")}</p>
              )}
              {card.corrections && card.corrections.length > 0 && (
                <div className="mt-2">
                  <p className="font-semibold text-slate-800">{t("Correction proposals (not applied yet)")}</p>
                  <ul className="mt-1 space-y-1">
                    {card.corrections.map((c, i) => (
                      <li key={i} className="rounded border border-amber-200 bg-amber-50 p-2">
                        <b>{c.field}</b>: <span className="line-through opacity-70">{c.from || "∅"}</span> → <b>{c.to}</b>
                        {c.confidence && <span className="ml-2 text-xs text-slate-500">{t("certainty:")} {c.confidence}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {card.evidence && card.evidence.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer font-semibold text-slate-800">{t("Evidence per field (")}{card.evidence.length})</summary>
                  <ul className="mt-1 space-y-1">
                    {card.evidence.map((e, i) => (
                      <li key={i} className="rounded border border-slate-200 p-2">
                        <b>{e.field}</b> — {e.status}: {e.verified || e.found}
                        {e.sourceUrl && (
                          <a className="ml-2 text-brand-700 underline" href={safeHref(e.sourceUrl)} target="_blank" rel="noreferrer noopener">{t("source")}</a>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </Section>
          </div>
        )}
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Edit / add modal                                                          */
/* -------------------------------------------------------------------------- */

interface Lookalike {
  id: string;
  title: string;
  city?: string | null;
  active?: boolean;
  reason: string;
}

export function ActivityEditorModal({
  activityId,
  onClose,
  onSaved,
  onShowDeleted,
}: {
  /** null = add a new activity */
  activityId: string | null;
  onClose: () => void;
  onSaved: (id: string) => void;
  /** jump to the "Verwijderd" list for a lookalike the owner removed earlier */
  onShowDeleted: (title: string) => void;
}) {
  const [form, setForm] = useState<ActivityFormValues | null>(activityId ? null : EMPTY_ACTIVITY_FORM);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [conflictInfo, setConflictInfo] = useState<{ code: string; duplicates: Lookalike[]; deleted: Lookalike[] } | null>(null);

  useEffect(() => {
    if (!activityId) return;
    let live = true;
    cc<{ activity: Record<string, unknown> }>(`/activities/${encodeURIComponent(activityId)}`)
      .then((r) => live && setForm(dbRowToFormValues(r.activity)))
      .catch((e) => live && setErr(e instanceof Error ? e.message : t("Could not load the activity.")));
    return () => {
      live = false;
    };
  }, [activityId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const save = async (flags: { force?: boolean; allowDuplicate?: boolean; allowExcluded?: boolean } = {}) => {
    if (!form) return;
    setBusy(true);
    setErr(null);
    setConflictInfo(null);
    try {
      if (activityId) {
        await cc(`/activities/${encodeURIComponent(activityId)}`, { method: "PUT", body: activityFormToBody(form) });
        onSaved(activityId);
      } else {
        const r = await cc<{ id: string }>("/swipe/activities", { method: "POST", body: { activity: activityFormToBody(form), ...flags } });
        onSaved(r.id);
      }
    } catch (e) {
      if (e instanceof AdminApiError) {
        const d = (e.details ?? {}) as { code?: string; duplicates?: Lookalike[]; deleted?: Lookalike[]; rule?: string };
        if (e.status === 409 && (d.code === "duplicate" || d.code === "previously_deleted")) {
          setConflictInfo({ code: d.code, duplicates: d.duplicates ?? [], deleted: d.deleted ?? [] });
        } else if (d.code === "quality_rule") {
          setErr(`${e.message}`);
          setConflictInfo({ code: "quality_rule", duplicates: [], deleted: [] });
        } else {
          setErr(e.message);
        }
      } else {
        setErr(e instanceof Error ? e.message : t("Saving failed."));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-start overflow-y-auto bg-slate-900/50 p-3 sm:p-8">
      <div className="mx-auto w-full max-w-3xl rounded-2xl bg-white shadow-2xl" role="dialog" aria-label={activityId ? t("Edit activity") : t("Add activity")}>
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-bold text-slate-900">{activityId ? t("Edit activity") : t("Add activity")}</h2>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>{t("✕ Close")}</Btn>
        </header>
        <div className="p-5">
          {!form && !err && <Loading />}
          {conflictInfo && (
            <div className="mb-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-[13px] text-amber-950">
              {conflictInfo.deleted.length > 0 && (
                <div>
                  <p className="font-bold">{t("You deleted a similar activity before:")}</p>
                  <ul className="ml-4 mt-1 list-disc">
                    {conflictInfo.deleted.map((d) => (
                      <li key={d.id}>
                        {d.title} — {tr(d.reason)}{" "}
                        <button className="font-semibold underline" onClick={() => onShowDeleted(d.title)}>
                          {t("show in “Deleted” to restore")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {conflictInfo.duplicates.length > 0 && (
                <div>
                  <p className="font-bold">{t("A similar activity already exists:")}</p>
                  <ul className="ml-4 mt-1 list-disc">
                    {conflictInfo.duplicates.map((d) => (
                      <li key={d.id}>
                        {d.title}
                        {d.city ? ` (${d.city})` : ""} — {tr(d.reason)}
                        {d.active === false ? t("· not active") : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {conflictInfo.code === "quality_rule" && (
                <p>{t("The quality rule would normally exclude this activity. As the owner you can add it anyway.")}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {conflictInfo.deleted.length > 0 && (
                  <Btn variant="danger" onClick={() => save({ allowExcluded: true, allowDuplicate: true, force: true })} loading={busy}>
                    {t("Add anyway (I give permission)")}
                  </Btn>
                )}
                {conflictInfo.deleted.length === 0 && conflictInfo.code === "duplicate" && (
                  <Btn variant="danger" onClick={() => save({ allowDuplicate: true, force: true })} loading={busy}>
                    {t("Add anyway as a new activity")}
                  </Btn>
                )}
                {conflictInfo.code === "quality_rule" && (
                  <Btn variant="danger" onClick={() => save({ force: true })} loading={busy}>{t("Add anyway")}</Btn>
                )}
                <Btn onClick={() => setConflictInfo(null)}>{t("Cancel")}</Btn>
              </div>
            </div>
          )}
          {form && (
            <ActivityForm
              value={form}
              onChange={setForm}
              onSubmit={() => save()}
              onCancel={onClose}
              submitLabel={activityId ? t("Save") : t("Add")}
              busy={busy}
              error={err}
            />
          )}
          {!form && err && <ErrorNote message={err} />}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Emptying the trash = deleting for good                                    */
/* -------------------------------------------------------------------------- */

const nl = (n: number) => n.toLocaleString(adminLocale());

export function PurgeDialog({
  ids,
  onClose,
  onDone,
}: {
  /** the activities to delete for good; undefined = the whole trash */
  ids?: string[];
  onClose: () => void;
  onDone: (purged: number) => void;
}) {
  const [p, setP] = useState<TrashPreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [phrase, setPhrase] = useState("");
  const [withInUse, setWithInUse] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const load = () => {
    setP(null);
    cc<TrashPreview>(`/swipe/trash${ids?.length ? `?ids=${encodeURIComponent(ids.join(","))}` : ""}`)
      .then(setP)
      .catch((e) => setErr(e instanceof Error ? e.message : t("Could not read the trash.")));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const count = p ? (withInUse ? p.total : p.deletable) : 0;
  const ready = !!p && phrase === p.phrase && count > 0 && !busy;

  const run = async () => {
    if (!p) return;
    setBusy(true);
    setErr(null);
    let total = 0;
    let expected = count;
    try {
      // one request deletes at most a few hundred; repeat until the trash is empty
      for (let i = 0; i < 60; i++) {
        const r = await cc<{ purged: number; remaining: number }>("/swipe/trash/purge", {
          method: "POST",
          body: { confirm: phrase, mode: ids?.length ? "selected" : "all", activityIds: ids, expectedCount: expected, includeInUse: withInUse },
        });
        total += r.purged;
        setDone(total);
        if (r.remaining <= 0 || r.purged === 0) break;
        expected = r.remaining;
      }
      onDone(total);
    } catch (e) {
      if (e instanceof AdminApiError && (e.details as { code?: string } | undefined)?.code === "count_changed") {
        setErr(t("{message} There are now {number}.", { message: e.message, number: (e.details as { count: number }).count }));
        setPhrase("");
        load();
      } else {
        setErr(e instanceof Error ? e.message : t("Deleting failed."));
      }
      if (total > 0) onDone(total); // part of it was already gone: refresh the screen
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-slate-900/60 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl" role="alertdialog" aria-label={t("Delete permanently")}>
        <header className="rounded-t-2xl bg-rose-600 px-5 py-3 text-white">
          <h2 className="text-base font-bold">🔥 {ids?.length === 1 ? t("Delete activity permanently") : t("Clear the trash")}</h2>
          <p className="text-[12.5px] text-rose-100">{t("This cannot be undone.")}</p>
        </header>
        <div className="space-y-3 p-5 text-[13px] text-slate-700">
          {!p && !err && <Loading />}
          {p && p.total === 0 && <p>{t("The trash is empty. There is nothing to delete.")}</p>}
          {p && p.total > 0 && (
            <>
              <p>
                <b className="text-slate-900">{nl(count)}</b> {count === 1 ? t("activity is") : t("activities are")} {t("erased")}
                {p.impact.votes + p.impact.deckSlots > 0 && (
                  <>{t(", together with")} {nl(p.impact.votes)} {t("votes and")} {nl(p.impact.deckSlots)} {t("places in group decks")}</>
                )}
                {t(". Their research results, audit and e-mail links also disappear. Sent mails stay in the log.")}
              </p>
              {p.sample.length > 0 && (
                <ul className="max-h-32 overflow-y-auto rounded-lg bg-slate-50 p-2 text-[12.5px]">
                  {p.sample.map((x) => (
                    <li key={x.id}>
                      {x.title}
                      {x.city ? ` (${x.city})` : ""} {x.inUse && <Badge tone="amber">match/plan</Badge>}
                    </li>
                  ))}
                  {p.total > p.sample.length && <li className="text-slate-500">{t("… and")} {nl(p.total - p.sample.length)} {t("others")}</li>}
                </ul>
              )}
              {p.inUse > 0 && (
                <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
                  <input type="checkbox" className="mt-0.5" checked={withInUse} onChange={(e) => setWithInUse(e.target.checked)} disabled={busy} />
                  <span>
                    <b>{nl(p.inUse)}</b> {p.inUse === 1 ? t("activity has") : t("activities have")} {t("a match or plan in a group (")}{nl(p.impact.matches)} matches, {nl(p.impact.plans)} {t("plans). Those stay in the trash by default. Tick to erase them too: those matches and plans then disappear for those groups.")}
                  </span>
                </label>
              )}
              <p className="text-slate-500">
                {t("An activity that is erased for good never comes back through import or research, unless you add it again yourself with permission.")}
              </p>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  {t("Type in")} <code className="rounded bg-slate-100 px-1">{p.phrase}</code> {t("to confirm")}
                </span>
                <input
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-[13px] focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t("Confirmation phrase")}
                />
              </label>
            </>
          )}
          {err && <ErrorNote message={err} />}
          {busy && <p className="text-slate-600">{t("Working…")} {done != null ? `${nl(done)} verwijderd` : ""}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <Btn onClick={onClose} disabled={busy}>{t("Cancel")}</Btn>
          <Btn variant="danger" disabled={!ready} loading={busy} onClick={() => void run()}>
            {count > 0 ? t("Delete permanently ({nl})", { nl: nl(count) }) : t("Delete permanently")}
          </Btn>
        </footer>
      </div>
    </div>
  );
}
