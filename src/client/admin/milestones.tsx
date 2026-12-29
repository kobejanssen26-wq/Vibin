import { useCallback, useEffect, useState } from "react";
import { Confetti } from "../components/Confetti";
import { cc } from "./api";
import { t } from "./i18n";
import { fmtDate } from "./ui";

export interface MilestoneView {
  id: string;
  metric: string;
  threshold: number;
  reachedAt: number;
  /** A celebration this person has not seen yet. */
  unseen: boolean;
}

const fmt = (n: number) => n.toLocaleString("en-GB");

/** "1,000 people on the wait list": what a milestone says, in the language of the screen. */
export function milestoneText(metric: string, n: number): string {
  const v = { n: fmt(n) };
  switch (metric) {
    case "signups": return t("{n} people on the wait list", v);
    case "companies": return t("{n} companies have written in", v);
    case "visits": return t("{n} visits to the landing page", v);
    case "users": return t("{n} users", v);
    case "groups": return t("{n} groups", v);
    case "swipes": return t("{n} swipes", v);
    case "matches": return t("{n} matches", v);
    case "plans": return t("{n} plans made", v);
    case "messages": return t("{n} chat messages", v);
    case "activities": return t("{n} activities in the catalogue", v);
    case "partners": return t("{n} partner companies", v);
    default: return `${metric}: ${fmt(n)}`;
  }
}

/** What a metric counts, for the settings list. */
export function metricLabel(metric: string): string {
  switch (metric) {
    case "signups": return t("People on the wait list");
    case "companies": return t("Companies that wrote in");
    case "visits": return t("Visits to the landing page");
    case "users": return t("Users");
    case "groups": return t("Groups");
    case "swipes": return t("Swipes");
    case "matches": return t("Matches");
    case "plans": return t("Plans made");
    case "messages": return t("Chat messages");
    case "activities": return t("Activities in the catalogue");
    case "partners": return t("Partner companies");
    default: return metric;
  }
}

/**
 * The party. Every person who works in the admin (owner, administrators, developers) gets each milestone once, on their Home page: confetti and one
 * sentence per milestone. Only the fact is shared, never today's numbers. Closing it (or leaving) writes "seen" so it does not come back.
 */
export function MilestoneParty() {
  const [unseen, setUnseen] = useState<MilestoneView[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    cc<{ unseen: MilestoneView[] }>("/milestones")
      .then((r) => {
        if (!alive || r.unseen.length === 0) return;
        setUnseen(r.unseen);
        setOpen(true);
      })
      .catch(() => {
        /* a party that cannot be loaded is no reason to bother anybody */
      });
    return () => {
      alive = false;
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    cc("/milestones/seen", { method: "POST" }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open || unseen.length === 0) return null;
  const list = unseen.slice(0, 5);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("A milestone!")}
      data-milestone-party
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="relative w-full max-w-sm overflow-hidden rounded-2xl bg-white p-6 text-center shadow-2xl">
        <Confetti fire />
        <p className="text-4xl" aria-hidden="true">🎉</p>
        <h2 className="mt-2 text-xl font-bold text-slate-900">{unseen.length === 1 ? t("A milestone!") : t("{n} milestones!", { n: unseen.length })}</h2>
        <ul className="mt-3 space-y-1.5">
          {list.map((m) => (
            <li key={m.id} className="rounded-lg bg-brand-50 px-3 py-2 text-[15px] font-semibold text-brand-700" data-milestone-item>
              {milestoneText(m.metric, m.threshold)}
            </li>
          ))}
        </ul>
        {unseen.length > list.length && <p className="mt-2 text-xs text-slate-500">{t("and {n} more", { n: unseen.length - list.length })}</p>}
        <p className="mt-3 text-[13px] text-slate-500">{t("Well done, team.")}</p>
        <button
          type="button"
          onClick={close}
          autoFocus
          className="mt-4 rounded-lg bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          {t("Hooray!")}
        </button>
      </div>
    </div>
  );
}

/** A short list of what was reached lately (Home), for the days nobody was there for the party. */
export function RecentMilestones({ items }: { items: MilestoneView[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="divide-y divide-slate-100" data-milestone-recent>
      {items.slice(0, 6).map((m) => (
        <li key={m.id} className="flex items-center gap-2 px-4 py-2 text-[13px]">
          <span aria-hidden="true">🎉</span>
          <span className="min-w-0 flex-1 text-slate-700">{milestoneText(m.metric, m.threshold)}</span>
          <span className="shrink-0 text-xs text-slate-400">{fmtDate(m.reachedAt)}</span>
        </li>
      ))}
    </ul>
  );
}
