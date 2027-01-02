import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SafeImage } from "../components/SafeImage";
import { BrandBackdrop, Wordmark } from "../components/Logo";
import { SiteFooter } from "../components/SiteFooter";
import { AvatarStack, LinkButton } from "../components/ui";
import { SwipeCard } from "../components/SwipeCard";
import { CategoryIcon, categoryBg } from "../components/CategoryIcon";
import { IconCalendar, IconCheck, IconClock, IconExternal, IconMapPin } from "../components/icons";
import { useAuth } from "../lib/auth";
import { demoActivity, demoNextActivity } from "../lib/demo";
import { formatDay, localizePrice } from "../lib/format";
import { ACTIVITY_CATEGORIES } from "@shared/constants";
import { labelFor, useLang } from "../lib/i18n";

const CREW = [
  { initials: "KJ", tone: "bg-brand-500" },
  { initials: "LP", tone: "bg-brand-600" },
  { initials: "SD", tone: "bg-navy-700" },
  { initials: "MV", tone: "bg-brand-700" },
  { initials: "EW", tone: "bg-navy-800" },
];

const STEPS = ["1", "2", "3"] as const;
const FAQ = ["1", "2", "3", "4", "5"] as const;

export function Landing() {
  const { t } = useLang();
  // Who is signed in is not asked to sign in again: the buttons lead to their groups instead. A guest (no account) keeps "Log in".
  const { user } = useAuth();
  const signedIn = !!user;
  const account = !!user && !user.isGuest;
  return (
    <div className="min-h-full overflow-x-clip bg-paper text-navy">
      {/* ---------- nav ---------- */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Wordmark />
        <nav className="flex items-center gap-2 text-sm font-semibold">
          {!account && (
            <Link to="/login" className="rounded-xl px-3 py-2 text-navy-500 hover:text-navy">
              {t("landing.nav.login")}
            </Link>
          )}
          {signedIn ? (
            <Link to="/app" className="btn-primary px-4 py-2" data-my-groups>
              {t("landing.nav.myGroups")}
            </Link>
          ) : (
            <Link to="/signup" className="btn-primary px-4 py-2">
              {t("landing.nav.getStarted")}
            </Link>
          )}
        </nav>
      </header>

      <main>
      {/* ---------- hero ---------- */}
      <section className="relative overflow-hidden">
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-8 md:grid-cols-[1.12fr_0.88fr] md:gap-14 md:pb-24 md:pt-12">
          <div>
            <h1 className="text-5xl font-extrabold leading-[0.95] tracking-[-0.035em] [text-wrap:balance] sm:text-[3.4rem] md:text-[3.6rem] lg:text-[4.4rem]">
              <span className="block">{t("landing.hero.title1")}</span>
              <span className="block text-brand-500">{t("landing.hero.title2")}</span>
            </h1>

            <p className="mt-5 max-w-md text-[17px] leading-relaxed text-navy-500">{t("landing.hero.subhead")}</p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {signedIn ? (
                <>
                  <LinkButton to="/app" className="px-6 text-base">
                    {t("landing.hero.cta.groups")}
                  </LinkButton>
                  {account && (
                    <LinkButton to="/groups/new" variant="outline" className="px-6 text-base">
                      {t("landing.hero.cta.create")}
                    </LinkButton>
                  )}
                </>
              ) : (
                <>
                  <LinkButton to="/signup" className="px-6 text-base">
                    {t("landing.hero.cta.create")}
                  </LinkButton>
                  <LinkButton to="/login" variant="outline" className="px-6 text-base">
                    {t("landing.hero.cta.join")}
                  </LinkButton>
                </>
              )}
            </div>

            {!signedIn && <p className="mt-4 text-xs font-medium text-navy-400">{t("landing.hero.disclaimer")}</p>}
          </div>

          <HeroCard />
        </div>
      </section>

      {/* ---------- the rule that makes VIBIN different ---------- */}
      <section className="bg-navy px-5 py-20 text-white md:py-28">
        <div className="mx-auto max-w-4xl text-center">
          <h2 className="mx-auto max-w-2xl text-3xl font-extrabold leading-tight md:text-5xl">
            {t("landing.mechanism.title")}
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-white/70">{t("landing.mechanism.body")}</p>

          <CrewStrip />
        </div>
      </section>

      {/* ---------- how it works, next to what you end up with ---------- */}
      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 md:py-28">
        <div className="grid items-center gap-12 md:grid-cols-2 md:gap-16">
          <div>
            <h2 className="text-2xl font-extrabold md:text-4xl">{t("landing.steps.title")}</h2>
            <ol className="mt-6 divide-y divide-paper-line">
              {STEPS.map((k) => (
                <li key={k} className="flex gap-4 py-5">
                  <span aria-hidden="true" className="w-6 shrink-0 text-xl font-extrabold leading-7 text-brand-500">
                    {k}
                  </span>
                  <div>
                    <h3 className="text-lg font-extrabold">{t(`landing.steps.${k}.title` as never)}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-navy-500">
                      {t(`landing.steps.${k}.body` as never)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <PlanPreview />
        </div>
      </section>

      {/* ---------- categories ---------- */}
      <section className="mx-auto max-w-6xl px-5">
        <h2 className="text-2xl font-extrabold md:text-4xl">{t("landing.category.title")}</h2>
        <p className="mt-2 text-navy-500">{t("landing.category.subhead")}</p>
        <ul className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-paper-line pt-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {ACTIVITY_CATEGORIES.map((c) => (
            <li key={c.id} className="flex items-center gap-3 font-bold leading-tight">
              <CategoryIcon category={c.id} size={26} className="shrink-0 text-brand-500" />
              {labelFor(t, "cat", c.id, c.label)}
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- FAQ ---------- */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-5 py-20 md:py-28">
        <h2 className="text-2xl font-extrabold md:text-4xl">{t("landing.faq.title")}</h2>
        <div className="mt-8 space-y-3">
          {FAQ.map((k) => (
            <Faq key={k} q={t(`landing.faq.${k}.q` as never)} a={t(`landing.faq.${k}.a` as never)} />
          ))}
        </div>
      </section>

      {/* ---------- CTA ---------- */}
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="relative overflow-hidden rounded-[2rem] bg-navy p-10 text-center text-white md:p-16">
          <BrandBackdrop onDark className="-bottom-16 -right-20 h-72 w-72 md:-right-6 md:bottom-auto md:top-1/2 md:h-80 md:w-80 md:-translate-y-1/2" />
          <h2 className="relative text-3xl font-extrabold md:text-5xl">{t("landing.cta.title")}</h2>
          <p className="relative mx-auto mt-4 max-w-md text-white/85">{t("landing.cta.body")}</p>
          <Link to={account ? "/groups/new" : "/signup"} className="btn-lime relative mt-8 px-7 text-base">
            {t("landing.cta.button")}
          </Link>
        </div>
      </section>

      </main>

      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function HeroCard() {
  const { t } = useLang();
  const activity = demoActivity(t);
  const next = demoNextActivity(t);
  return (
    // a picture of the product, not something to use: screen readers skip it.
    // The card is smaller here than on the swipe screen, so its description gets one line less.
    <div className="relative mx-auto w-full max-w-[280px] py-2 [&_.line-clamp-4]:[-webkit-line-clamp:3]" aria-hidden="true">
      {/* the mark stands behind the cards, wherever the grid puts them */}
      <BrandBackdrop className="left-1/2 top-1/2 h-[28rem] w-[28rem] -translate-x-1/2 -translate-y-1/2 md:h-[34rem] md:w-[34rem]" />
      <div className="relative aspect-[3/4.05] w-full">
        {/* the next card waiting underneath — revealed when the top one is swiped away */}
        <div className="absolute inset-0 translate-y-3 rotate-[5deg]">
          <SwipeCard activity={next} interactive={false} />
        </div>
        <div className="absolute inset-0 -rotate-2">
          {/* the product's own core moment on a loop: a card gets swiped
              right, then the group matches. Motion-reduced users get the
              still composition. */}
          <div className="hero-swipe absolute inset-0">
            <SwipeCard activity={activity} interactive={false} />
            <span className="hero-yes pointer-events-none absolute left-4 top-6 z-20 rounded-xl border-[3px] border-brand-500 bg-white/80 px-3 py-1 text-2xl font-extrabold uppercase tracking-wider text-brand-500 backdrop-blur">
              {t("swipeCard.stampYes")}
            </span>
          </div>
        </div>
      </div>

      <span className="hero-match absolute -top-2 right-0 z-10 inline-flex items-center gap-1.5 rounded-2xl bg-lime-400 px-3 py-1.5 text-sm font-extrabold text-navy shadow-pop">
        <IconCheck size={16} /> {t("landing.hero.card.match")}
      </span>

      <style>{`
        .hero-swipe { transform-origin: 50% 100%; animation: heroSwipe 8s cubic-bezier(0.16, 1, 0.3, 1) infinite; will-change: transform, opacity; }
        .hero-yes { opacity: 0; animation: heroYes 8s cubic-bezier(0.16, 1, 0.3, 1) infinite; }
        .hero-match { transform: rotate(6deg); animation: heroMatch 8s cubic-bezier(0.16, 1, 0.3, 1) infinite; }
        @keyframes heroSwipe {
          0%, 36% { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 1; }
          43% { transform: translate3d(34px, -6px, 0) rotate(3deg); opacity: 1; }
          52% { transform: translate3d(155%, -34px, 0) rotate(17deg); opacity: 1; }
          53% { transform: translate3d(155%, -34px, 0) rotate(17deg); opacity: 0; }
          54%, 68% { transform: translate3d(0, 14px, 0) scale(0.97); opacity: 0; }
          80%, 100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
        }
        @keyframes heroYes {
          0%, 38% { opacity: 0; transform: rotate(-13deg) scale(0.8); }
          45%, 51% { opacity: 1; transform: rotate(-13deg) scale(1); }
          53%, 100% { opacity: 0; transform: rotate(-13deg) scale(1); }
        }
        @keyframes heroMatch {
          0%, 36% { opacity: 1; transform: rotate(6deg) scale(1); }
          40%, 57% { opacity: 0; transform: rotate(6deg) scale(0.6); }
          62% { opacity: 1; transform: rotate(6deg) scale(1.08); }
          67%, 100% { opacity: 1; transform: rotate(6deg) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .hero-swipe, .hero-yes, .hero-match { animation: none; }
        }
      `}</style>
    </div>
  );
}

/** The Saturday after today, so the example plan never shows a date that has passed. */
function nextSaturday(): number {
  const day = new Date();
  day.setDate(day.getDate() + ((6 - day.getDay() + 7) % 7 || 7));
  day.setHours(12, 0, 0, 0);
  return Math.floor(day.getTime() / 1000);
}

function PlanPreview() {
  const { t } = useLang();
  const activity = demoActivity(t);
  return (
    <div className="overflow-hidden rounded-3xl border border-paper-line bg-paper-card shadow-card">
      <div className="relative h-44 w-full sm:h-56">
        <SafeImage
          src={activity.imageUrl!}
          alt={activity.title}
          className="h-full w-full object-cover"
          loading="lazy"
          fallback={
            <div className={`grid h-full w-full place-items-center text-white/80 ${categoryBg(activity.category)}`}>
              <CategoryIcon category={activity.category} size={56} />
            </div>
          }
        />
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-xl bg-lime-400 px-2.5 py-1 text-xs font-extrabold text-navy shadow-pop">
          <IconCheck size={13} /> {t("landing.hero.card.match")}
        </span>
      </div>
      <div className="p-6">
        <h3 className="text-xl font-extrabold">{activity.title}</h3>

        <div className="mt-4 space-y-2 text-sm text-navy-500">
          <p className="flex items-center gap-2">
            <IconCalendar size={16} className="shrink-0 text-navy-400" />
            {formatDay(nextSaturday())}
            <IconClock size={16} className="ml-2 shrink-0 text-navy-400" />
            14:30
          </p>
          <p className="flex items-center gap-2">
            <IconMapPin size={16} className="shrink-0 text-navy-400" />
            {activity.city} · {localizePrice(activity.priceLabel)}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <AvatarStack
            people={[
              { displayName: "Kobe", avatarUrl: null },
              { displayName: "Lina", avatarUrl: null },
              { displayName: "Sam", avatarUrl: null },
              { displayName: "Emma", avatarUrl: null },
            ]}
            size={32}
          />
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-navy">
            {t("landing.plan.bookNow")} <IconExternal size={14} />
          </span>
        </div>
      </div>
    </div>
  );
}

function CrewStrip() {
  const { t } = useLang();
  const [lit, setLit] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const io = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      io.disconnect();
      if (reduce) {
        setLit(CREW.length);
        return;
      }
      CREW.forEach((_, i) =>
        window.setTimeout(() => setLit(i + 1), 260 + i * 260),
      );
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className="mt-12 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
      {CREW.map((m, i) => {
        const on = i < lit;
        return (
          <div key={m.initials} className="relative">
            <span
              className={`grid h-11 w-11 place-items-center rounded-full text-sm font-bold text-white ring-2 transition-all duration-300 sm:h-12 sm:w-12 ${m.tone} ${
                on ? "ring-lime-400 scale-100 opacity-100" : "ring-white/15 scale-95 opacity-40"
              }`}
            >
              {m.initials}
            </span>
            <span
              className={`absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-lime-400 text-navy ring-2 ring-navy transition-all duration-300 ${
                on ? "scale-100 opacity-100" : "scale-0 opacity-0"
              }`}
            >
              <IconCheck size={12} />
            </span>
          </div>
        );
      })}
      <span
        className={`mt-2 basis-full text-lg font-extrabold transition-opacity duration-500 sm:ml-2 sm:mt-0 sm:basis-auto ${
          lit >= CREW.length ? "text-lime-400 opacity-100" : "opacity-0"
        }`}
      >
        {t("landing.mechanism.matchLabel")}
      </span>
    </div>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-paper-line bg-paper-card">
      <button
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-bold"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {q}
        <span
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-paper-soft text-navy-400 transition-transform"
          style={{ transform: open ? "rotate(45deg)" : "none" }}
        >
          <span className="text-lg leading-none">+</span>
        </span>
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-300 ease-out"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          <p className="px-5 pb-4 text-sm leading-relaxed text-navy-500">{a}</p>
        </div>
      </div>
    </div>
  );
}
