import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { api, ApiRequestError } from "../lib/api";
import { SwipeCard, type SwipeDir } from "../components/SwipeCard";
import { ActivityExpanded } from "../components/ActivityExpanded";
import { MatchCelebration } from "../components/MatchCelebration";
import { EmptyState, ErrorState } from "../components/ui";
import { SwipeSkeleton } from "../components/SwipeSkeleton";
import { track } from "../lib/track";
import { useConfirm } from "../components/Confirm";
import { labelFor, useLang } from "../lib/i18n";
import {
  IconArrowLeft,
  IconCalendar,
  IconCheck,
  IconClose,
  IconHeart,
  IconRestart,
  IconStar,
  IconTag,
  IconUndo,
} from "../components/icons";
import { useAuth } from "../lib/auth";
import { GuestSave } from "../components/GuestSave";
import { WishesSheet } from "../components/WishesSheet";
import { BUDGET_BANDS, GUEST_MIN_SWIPES, LIMITS } from "@shared/constants";
import type { DealDTO } from "@shared/rewards";
import type {
  MatchDTO,
  SwipeCardDTO,
  SwipeStateDTO,
} from "@shared/types";

/** Pull the next batch once the local queue runs this low. */
const PREFETCH_AT = 8;

type Meta = Omit<SwipeStateDTO, "queue">;

export function Swipe() {
  const { t } = useLang();
  const { id = "" } = useParams();
  const nav = useNavigate();
  const confirm = useConfirm();
  const guest = !!useAuth().user?.isGuest;
  const guestRef = useRef(guest);
  guestRef.current = guest;
  /** "Don't miss anything?" — asked once per group, after the first match or the end of the round. */
  const [saveOpen, setSaveOpen] = useState(false);
  const afterSave = useRef<(() => void) | null>(null);
  const askSave = useCallback(
    (then?: () => void) => {
      const key = `vibin_save_asked_${id}`;
      let asked = true;
      try {
        asked = !guest || !!localStorage.getItem(key);
        if (!asked) localStorage.setItem(key, "1");
      } catch {
        /* storage unavailable: don't nag */
      }
      if (asked) return then?.();
      afterSave.current = then ?? null;
      setSaveOpen(true);
    },
    [guest, id],
  );

  const [meta, setMeta] = useState<Meta | null>(null);
  const [queue, setQueue] = useState<SwipeCardDTO[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [celebrate, setCelebrate] = useState<MatchDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<SwipeCardDTO | null>(null);
  const [wishesOpen, setWishesOpen] = useState(false);
  // "everyone chooses their own" is asked about once per group, and never again after "Later"
  const [wishHint, setWishHint] = useState(() => {
    try {
      return !localStorage.getItem(`vibin_wishes_hint_${id}`);
    } catch {
      return true;
    }
  });
  const closeHint = () => {
    setWishHint(false);
    try {
      localStorage.setItem(`vibin_wishes_hint_${id}`, "1");
    } catch {
      /* storage unavailable */
    }
  };
  /** places with a group deal right now, by activity */
  const [deals, setDeals] = useState<Map<string, DealDTO>>(new Map());
  useEffect(() => {
    api<{ deals: DealDTO[] }>("/deals/active")
      .then((r) => setDeals(new Map(r.deals.map((d) => [d.activityId, d]))))
      .catch(() => {});
  }, []);

  const seenMatchIds = useRef<Set<string>>(new Set());
  /** activityIds this client has voted on — never let a merge re-add them. */
  const votedLocally = useRef<Set<string>>(new Set());
  const extending = useRef(false);
  const initialised = useRef(false);

  /** Merge a server snapshot into local state without disturbing the queue head. */
  const applyServer = useCallback((s: SwipeStateDTO, replace: boolean) => {
    const { queue: serverQueue, ...rest } = s;
    setMeta(rest);

    // a guest who just walked in is not thrown a party for a match made before they took part
    if (guestRef.current && s.swipedByYou < GUEST_MIN_SWIPES && s.newMatch) seenMatchIds.current.add(s.newMatch.id);
    if (
      s.newMatch &&
      !seenMatchIds.current.has(s.newMatch.id) &&
      (s.status === "date_matching" || s.status === "planned")
    ) {
      seenMatchIds.current.add(s.newMatch.id);
      setCelebrate(s.newMatch);
    }

    setQueue((prev) => {
      if (replace || !initialised.current) {
        initialised.current = true;
        const open = serverQueue.filter((c) => !votedLocally.current.has(c.activity.id));
        const first = new URLSearchParams(window.location.search).get("first");
        return first ? [...open.filter((c) => c.activity.id === first), ...open.filter((c) => c.activity.id !== first)] : open;
      }
      // Poll / prefetch merge: keep the local queue and its order untouched,
      // only append cards the server has that we don't (a new batch, or another
      // member extended the pool). A locally-swiped card never comes back.
      const localIds = new Set(prev.map((c) => c.activity.id));
      const added = serverQueue.filter(
        (c) =>
          !localIds.has(c.activity.id) &&
          !votedLocally.current.has(c.activity.id),
      );
      return added.length ? [...prev, ...added] : prev;
    });
  }, []);

  const load = useCallback(
    async (replace = false) => {
      try {
        const s = await api<SwipeStateDTO>(`/groups/${id}/swipe`);
        applyServer(s, replace);
        setErr(null);
      } catch (e) {
        setErr(e instanceof ApiRequestError ? e.message : t("swipe.loadError"));
      } finally {
        setLoading(false);
      }
    },
    [id, applyServer],
  );

  const extend = useCallback(async () => {
    if (extending.current || !meta?.hasMore) return;
    extending.current = true;
    try {
      const s = await api<SwipeStateDTO>(`/groups/${id}/swipe/extend`, {
        method: "POST",
        body: {},
      });
      applyServer(s, false);
    } catch {
      /* a failed prefetch is silent — the next swipe retries */
    } finally {
      extending.current = false;
    }
  }, [id, meta?.hasMore, applyServer]);

  useEffect(() => {
    void load(true);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 5000);
    const onVis = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  // keep the buffer full
  useEffect(() => {
    if (queue.length <= PREFETCH_AT && meta?.hasMore) void extend();
  }, [queue.length, meta?.hasMore, extend]);

  // one impression per (group, activity) when a card reaches the top
  const topActivityId = queue[0]?.activity.id;
  useEffect(() => {
    if (!topActivityId) return;
    track({
      name: "activity_viewed",
      groupId: id,
      activityId: topActivityId,
      dedupeKey: `${id}:${topActivityId}:view`,
    });
  }, [id, topActivityId]);

  const vote = async (dir: SwipeDir) => {
    if (busy || queue.length === 0) return;
    const card = queue[0]!;
    setBusy(true);
    votedLocally.current.add(card.activity.id);
    setQueue((q) => q.slice(1)); // optimistic pop
    try {
      const res = await api<{ newMatch: MatchDTO | null }>(
        `/groups/${id}/swipe`,
        { method: "POST", body: { activityId: card.activity.id, value: dir } },
      );
      if (res.newMatch && !seenMatchIds.current.has(res.newMatch.id)) {
        seenMatchIds.current.add(res.newMatch.id);
        setCelebrate(res.newMatch);
      }
      // meta (member-vote pips, hasMore, deckSize) refreshes on the 5 s poll —
      // no GET per swipe, so a fast swiper doesn't hammer the API.
      setMeta((m) =>
        m ? { ...m, swipedByYou: m.swipedByYou + 1, lastVoted: card } : m,
      );
    } catch (e) {
      votedLocally.current.delete(card.activity.id);
      setErr(e instanceof ApiRequestError ? e.message : t("swipe.voteError"));
      await load(true);
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    setBusy(true);
    try {
      const res = await api<{ undoneActivityId: string }>(
        `/groups/${id}/swipe/undo`,
        { method: "POST", body: {} },
      );
      votedLocally.current.delete(res.undoneActivityId);
      await load(true); // undo re-orders the deck — take the server's queue wholesale
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("swipe.undoError"));
    } finally {
      setBusy(false);
    }
  };

  const swipeAgain = async () => {
    const ok = await confirm({
      title: t("swipe.startOverConfirmTitle"),
      message: t("swipe.startOverConfirmMessage"),
      confirmLabel: t("swipe.startOverConfirmLabel"),
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      votedLocally.current.clear();
      seenMatchIds.current.clear();
      const s = await api<SwipeStateDTO>(`/groups/${id}/swipe/reset`, {
        method: "POST",
        body: {},
      });
      applyServer(s, true);
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("swipe.restartError"));
    } finally {
      setBusy(false);
    }
  };

  const roundDone = !!meta && meta.deckSize > 0 && meta.swipedByYou >= Math.min(meta.roundSize ?? LIMITS.deckSize, meta.deckSize);
  const allSwiped = !!meta && queue.length === 0 && !meta.hasMore;
  useEffect(() => {
    if (guest && !celebrate && (roundDone || allSwiped)) askSave();
  }, [guest, celebrate, roundDone, allSwiped, askSave]);

  if (loading && !meta) return <SwipeSkeleton />;
  if (err && !meta) return <ErrorState message={err} onRetry={() => load(true)} />;
  if (!meta) return null;

  if (meta.status === "configuring") {
    return (
      <EmptyState
        icon={<IconTag size={28} />}
        title={t("swipe.notSwipingTitle")}
        message={t("swipe.notSwipingMessage")}
        action={
          <Link to={`/groups/${id}`} className="btn-ghost">
            {t("swipe.backToGroup")}
          </Link>
        }
      />
    );
  }

  const top = queue[0];
  const next = queue[1];
  // "empty right now" — but the backend may still have more coming
  const waitingForMore = queue.length === 0 && meta.hasMore;
  const trulyDone = queue.length === 0 && !meta.hasMore;

  return (
    <div className="swipe-page mx-auto flex w-full max-w-xl flex-col">
      <h1 className="sr-only">{t("title.swipe")}</h1>
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <Link
          to={`/groups/${id}`}
          className="-ml-2 inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-navy-500 hover:bg-navy/5"
        >
          <IconArrowLeft size={18} /> {t("swipe.back")}
        </Link>
        <div className="flex items-center gap-2">
          {meta.canChangeFilters &&
            (meta.status === "swiping" || meta.status === "date_matching") && (
              <button
                type="button"
                onClick={swipeAgain}
                disabled={busy}
                aria-label={t("swipe.startOverAria")}
                title={t("swipe.startOver")}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-navy-400 hover:bg-navy/5 hover:text-navy disabled:pointer-events-none disabled:opacity-40"
              >
                <IconRestart size={16} />
                <span className="hidden sm:inline">{t("swipe.startOver")}</span>
              </button>
            )}
          {meta.currentProgress && meta.currentProgress.total > 1 && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-paper-soft px-3 py-1.5 text-xs font-bold text-navy"
              aria-label={t("swipe.progressAria", {
                voted: meta.currentProgress.voted,
                total: meta.currentProgress.total,
              })}
            >
              <span className="flex gap-1">
                {Array.from({ length: meta.currentProgress.total }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-1.5 rounded-full ${
                      i < meta.currentProgress!.voted ? "bg-brand-500" : "bg-navy/15"
                    }`}
                  />
                ))}
              </span>
              {t("swipe.progressLabel", {
                voted: meta.currentProgress.voted,
                total: meta.currentProgress.total,
              })}
            </span>
          )}
        </div>
      </div>

      {meta.filters && (
        <FilterBar
          groupId={id}
          filters={meta.filters}
          canChange={meta.canChangeFilters}
          onWishes={meta.ownWishes && !meta.canChangeFilters && meta.myWishes ? () => setWishesOpen(true) : undefined}
        />
      )}

      {wishHint && meta.ownWishes && !meta.canChangeFilters && meta.myWishes && !meta.myWishes.own && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-lime-400/25 px-3 py-2 text-xs font-semibold text-navy" data-wish-hint>
          <span className="min-w-[12rem] flex-1">{t("swipe.wishesBanner")}</span>
          <button
            type="button"
            className="rounded-full bg-navy px-3 py-1.5 text-white"
            onClick={() => {
              closeHint();
              setWishesOpen(true);
            }}
          >
            {t("swipe.wishesSet")}
          </button>
          <button type="button" className="px-1 py-1.5 text-navy-500" onClick={closeHint}>
            {t("swipe.wishesLater")}
          </button>
        </div>
      )}

      {guest && meta.swipedByYou < Math.min(GUEST_MIN_SWIPES, meta.deckSize || GUEST_MIN_SWIPES) ? (
        <p className="mb-2 self-start rounded-full bg-paper-soft px-3 py-1.5 text-xs font-bold text-navy-500" role="status">
          {meta.swipedByYou === GUEST_MIN_SWIPES - 1 ? t("guest.untilCountOne") : t("guest.untilCount", { n: GUEST_MIN_SWIPES - meta.swipedByYou })}
        </p>
      ) : guest ? (
        <p className="mb-2 self-start rounded-full bg-lime-400 px-3 py-1.5 text-xs font-bold text-navy" role="status">{t("guest.counts")}</p>
      ) : null}

      {trulyDone && meta.nothingFits ? (
        <EmptyState
          icon={<IconTag size={28} />}
          title={t("swipe.nothingFitsTitle")}
          message={t("swipe.nothingFitsBody")}
          action={
            meta.canChangeFilters ? (
              <Link to={`/groups/${id}/configure`} className="btn-primary">
                {t("swipe.changeFilters")}
              </Link>
            ) : (
              <button type="button" className="btn-primary" onClick={() => setWishesOpen(true)}>
                {t("wishes.title")}
              </button>
            )
          }
        />
      ) : trulyDone ? (
        <EmptyState
          icon={
            meta.status === "planned" || meta.status === "date_matching" ? <IconCalendar size={28} /> : <IconCheck size={28} />
          }
          title={
            meta.status === "planned"
              ? t("swipe.planTitle")
              : meta.status === "date_matching"
                ? t("swipe.dateMatchingTitle")
                : meta.roundSize ? t("round.doneTitle") : t("swipe.doneTitle")
          }
          message={
            meta.status === "date_matching"
              ? t("swipe.dateMatchingMessage")
              : meta.status === "planned"
                ? t("swipe.planMessage")
                : meta.roundSize
                  ? t("round.doneMessage")
                  : meta.canChangeFilters
                  ? t("swipe.doneMessageCanChange")
                  : t("swipe.doneMessage")
          }
          action={
            meta.status === "date_matching" ? (
              <Link to={`/groups/${id}/date`} className="btn-primary">
                {t("swipe.voteOnDates")}
              </Link>
            ) : meta.status === "planned" ? (
              <Link to={`/groups/${id}/plan`} className="btn-primary">
                {t("swipe.viewPlan")}
              </Link>
            ) : meta.canChangeFilters ? (
              <div className="flex flex-col items-center gap-2">
                <Link to={`/groups/${id}/configure`} className="btn-primary">
                  {t("swipe.changeFilters")}
                </Link>
                <button type="button" onClick={swipeAgain} className="btn-ghost text-sm">
                  {t("swipe.startOverInstead")}
                </button>
              </div>
            ) : (
              <Link to={`/groups/${id}`} className="btn-outline">
                {t("swipe.backToGroup")}
              </Link>
            )
          }
        />
      ) : waitingForMore ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-navy-400">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-navy/15 border-t-brand-500" />
          <p className="text-sm font-medium">{t("swipe.loadingMore")}</p>
        </div>
      ) : (
        <>
          <div className="swipe-stage min-h-0 flex-1">
            <div className="swipe-stack relative mx-auto aspect-[3/4.1] w-full max-w-sm flex-1">
              {next && (
                <SwipeCard
                  key={next.activity.id}
                  activity={next.activity}
                  deal={deals.get(next.activity.id)}
                  interactive={false}
                  behind
                  z={1}
                  offset={16}
                />
              )}
              {top && (
                <SwipeCard
                  key={top.activity.id}
                  activity={top.activity}
                  distances={top.distances}
                  deal={deals.get(top.activity.id)}
                  onSwipe={vote}
                  onExpand={() => setExpanded(top)}
                  z={2}
                />
              )}
            </div>
          </div>

          <div className="swipe-buttons mt-4 flex shrink-0 items-center justify-center gap-4">
            <CircleBtn label={t("swipe.pass")} tone="pass" onClick={() => vote("nope")} disabled={busy}>
              <IconClose size={26} />
            </CircleBtn>
            <CircleBtn
              label={t("swipe.undo")}
              small
              tone="plain"
              onClick={undo}
              disabled={busy || !meta.lastVoted}
            >
              <IconUndo size={18} />
            </CircleBtn>
            <CircleBtn
              label={t("swipe.loveIt")}
              small
              tone="lime"
              onClick={() => vote("superlike")}
              disabled={busy}
            >
              <IconStar size={18} />
            </CircleBtn>
            <CircleBtn label={t("swipe.yes")} tone="like" onClick={() => vote("like")} disabled={busy}>
              <IconHeart size={24} />
            </CircleBtn>
          </div>
          {(meta.currentProgress?.total ?? 0) > 2 && meta.swipedByYou < 3 && (
            <p className="mt-2 shrink-0 text-center text-xs text-navy-400">{t("near.body")}</p>
          )}
          <p className="swipe-count mt-2 shrink-0 text-center text-xs text-navy-400">
            {!meta.roundSize && meta.swipedByYou > 0 && t("swipe.swipedCount", { n: meta.swipedByYou })}
            {meta.roundSize
              ? t("round.progress", { done: Math.min(meta.swipedByYou + 1, meta.deckSize), total: meta.deckSize })
              : t("swipe.toGo", { n: `${queue.length}${meta.hasMore ? "+" : ""}` })}
            {meta.filters?.openChoices && <span className="block" data-open-note>{t("choices.swipeNote")}</span>}
          </p>
        </>
      )}

      {expanded && (
        <ActivityExpanded
          activity={expanded.activity}
          distances={expanded.distances}
          deal={deals.get(expanded.activity.id)}
          groupId={id}
          onClose={() => setExpanded(null)}
        />
      )}

      {wishesOpen && meta.myWishes && meta.wishDefaults && (
        <WishesSheet
          groupId={id}
          defaults={meta.wishDefaults}
          current={meta.myWishes}
          onClose={() => setWishesOpen(false)}
          onSaved={() => void load(true)}
        />
      )}

      {saveOpen && !celebrate && (
        <GuestSave
          onClose={() => {
            setSaveOpen(false);
            afterSave.current?.();
            afterSave.current = null;
          }}
        />
      )}

      {celebrate && (
        <MatchCelebration
          match={celebrate}
          onContinue={() => {
            const m = celebrate;
            setCelebrate(null);
            askSave(() => {
              if (m.status === "complete") nav(`/groups/${id}/plan`);
              else if (m.needsDateMatch) nav(`/groups/${id}/date`);
              else void load(false);
            });
          }}
        />
      )}
    </div>
  );
}

/* --------------------------- active-filter bar --------------------------- */
function FilterBar({
  groupId,
  filters,
  canChange,
  onWishes,
}: {
  groupId: string;
  filters: NonNullable<SwipeStateDTO["filters"]>;
  canChange: boolean;
  /** everyone chooses their own: open my wishes */
  onWishes?: () => void;
}) {
  const { t } = useLang();
  const chips: string[] = [];
  chips.push(
    filters.allActivities
      ? t("swipe.filterAllActivities")
      : filters.categories.length === 1
        ? labelFor(t, "cat", filters.categories[0]!, cap(filters.categories[0]!))
        : t("swipe.filterCategoriesCount", { n: filters.categories.length }),
  );
  if (filters.locationLabel)
    chips.push(`${filters.locationLabel} · ${filters.radiusKm} km`);
  if (filters.budgetBand !== "any")
    chips.push(
      labelFor(t, "budget", filters.budgetBand, BUDGET_BANDS.find((b) => b.id === filters.budgetBand)?.label ?? ""),
    );
  if (filters.youngestAge != null) chips.push(t(`config.age.${filters.youngestAge}` as never));
  if (filters.dateKnown) chips.push(t("swipe.filterDateSet"));

  const inner = (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.filter(Boolean).map((c) => (
        <span
          key={c}
          className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-navy shadow-card"
        >
          {c}
        </span>
      ))}
      {(canChange || onWishes) && (
        <span className="rounded-full bg-brand-500 px-2.5 py-1 text-xs font-semibold text-white">
          {t(onWishes ? "swipe.myWishes" : "swipe.filterChange")}
        </span>
      )}
    </div>
  );

  return (
    <div className="swipe-filters mb-3 shrink-0">
      {canChange ? (
        <Link to={`/groups/${groupId}/configure`}>{inner}</Link>
      ) : onWishes ? (
        <button type="button" onClick={onWishes} className="text-left">
          {inner}
        </button>
      ) : (
        inner
      )}
    </div>
  );
}

function cap(s: string): string {
  return s.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());
}

type Tone = "pass" | "like" | "lime" | "plain";
function CircleBtn({
  children,
  label,
  onClick,
  disabled,
  tone = "plain",
  small,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: Tone;
  small?: boolean;
}) {
  // a little smaller on short screens so card + buttons still fit without scrolling
  const size = small ? "h-12 w-12" : "h-16 w-16 [@media(max-height:660px)]:h-14 [@media(max-height:660px)]:w-14";
  const toneCls: Record<Tone, string> = {
    pass: "bg-white text-navy hover:text-danger-500",
    like: "bg-brand-500 text-white shadow-pop hover:bg-brand-600",
    lime: "bg-lime-400 text-navy shadow-pop hover:bg-lime-300",
    plain: "bg-white text-navy-400 hover:text-navy",
  };
  return (
    <button
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid ${size} place-items-center rounded-full shadow-card transition
        active:scale-90 disabled:opacity-40 disabled:pointer-events-none
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-paper
        ${toneCls[tone]}`}
    >
      {children}
    </button>
  );
}
