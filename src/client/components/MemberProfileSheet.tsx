/**
 * One member as the group sees them: since when they are in, what they want, how many cards they judged and, when the
 * organiser lets members see each other's choices, their yes and no for the cards you judged yourself.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useConfirm } from "./Confirm";
import { Overlay } from "./Overlay";
import { Avatar } from "./ui";
import { CategoryIcon } from "./CategoryIcon";
import { IconClose, IconStar } from "./icons";
import { useWishSummary } from "./wishSummary";
import { api, ApiRequestError } from "../lib/api";
import { formatDate } from "../lib/format";
import { useLang } from "../lib/i18n";
import type { GroupDTO, GroupMemberDTO, MemberProfileDTO } from "@shared/types";

/** How many choices are listed before "show all". */
const FIRST = 20;

export function MemberProfileSheet({
  groupId,
  member,
  canPlanSurprise,
  onClose,
}: {
  groupId: string;
  member: GroupMemberDTO;
  /** guests can't make groups */
  canPlanSurprise: boolean;
  onClose: () => void;
}) {
  const { t } = useLang();
  const nav = useNavigate();
  const confirm = useConfirm();
  const [making, setMaking] = useState(false);
  const summary = useWishSummary();
  const [profile, setProfile] = useState<MemberProfileDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ profile: MemberProfileDTO }>(`/groups/${groupId}/members/${member.id}`)
      .then((r) => live && setProfile(r.profile))
      .catch((e) => live && setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong")));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t() only words the error
  }, [groupId, member.id]);

  /** A new group without this person, which they can't join: for a birthday or another surprise. */
  const planSurprise = async () => {
    const name = member.displayName;
    if (!(await confirm({ title: t("surprise.confirmTitle", { name }), message: t("surprise.confirmBody", { name }), confirmLabel: t("surprise.confirm") }))) return;
    setMaking(true);
    setErr(null);
    try {
      const { group } = await api<{ group: GroupDTO }>("/groups", {
        method: "POST",
        body: { name: t("surprise.groupName", { name }).slice(0, 60), surpriseFor: { groupId, userId: member.id } },
      });
      onClose();
      nav(`/groups/${group.id}/configure`);
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setMaking(false);
    }
  };

  const wishes = profile?.wishes;
  const list = profile ? (all ? profile.choices : profile.choices.slice(0, FIRST)) : [];

  return (
    <Overlay onClose={onClose} labelledBy="member-profile-name" placement="sheet">
      <div className="sheet-card card-raised relative flex w-full max-w-md animate-slide-up flex-col overflow-hidden rounded-b-none sm:rounded-b-3xl">
        <button type="button" onClick={onClose} aria-label={t("ui.close")} className="absolute right-3 top-3 z-20 grid h-11 w-11 place-items-center rounded-full bg-paper-soft text-navy hover:bg-navy/10">
          <IconClose size={20} />
        </button>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]" data-member-profile>
          <div className="flex items-center gap-3 pr-12">
            <Avatar name={member.displayName} url={member.avatarUrl} size={56} tone={member.tone} />
            <div className="min-w-0">
              <h2 id="member-profile-name" className="truncate text-xl font-extrabold text-navy">
                {member.displayName}
                {member.isYou && t("group.you")}
              </h2>
              <p className="text-sm text-navy-400">
                {member.role === "creator" ? t("group.roleCreator") : member.isGuest ? t("guest.badge") : t("group.roleMember")}
                {profile && ` · ${t("profileOf.since", { date: formatDate(profile.joinedAt) })}`}
              </p>
            </div>
          </div>

          {err && <p className="text-sm font-medium text-danger-600">{err}</p>}
          {!profile && !err && <p className="text-sm text-navy-400">{t("ui.loading")}</p>}

          {profile && (
            <>
              <section>
                <h3 className="mb-1 text-sm font-semibold text-navy-700">{t("profileOf.wishes")}</h3>
                {wishes ? (
                  <p className="text-sm text-navy-500">
                    {summary(wishes)}
                    {!wishes.own && <span className="block text-xs text-navy-400">{t("profileOf.likeOrganiser")}</span>}
                  </p>
                ) : (
                  <p className="text-sm text-navy-500">
                    {summary(profile.groupWishes)}
                    <span className="block text-xs text-navy-400">{t("profileOf.sharedWishes")}</span>
                  </p>
                )}
              </section>

              <section className="grid grid-cols-3 gap-2 text-center">
                <Tile value={profile.swiped} label={t("profileOf.swiped")} />
                <Tile value={profile.open ? profile.liked : "–"} label={t("profileOf.yes")} />
                <Tile value={profile.open ? profile.passed : "–"} label={t("profileOf.no")} />
              </section>

              <section>
                <h3 className="mb-2 text-sm font-semibold text-navy-700">{t("profileOf.choices")}</h3>
                {!profile.open ? (
                  <p className="text-sm text-navy-400">{t("profileOf.private")}</p>
                ) : (
                  <>
                    {profile.choices.length === 0 && profile.hidden === 0 && !profile.olderPrivate && <p className="text-sm text-navy-400">{t("profileOf.nothingYet")}</p>}
                    <ul className="space-y-1.5">
                      {list.map((c) => (
                        <li key={c.activityId} className="flex items-center gap-2.5 rounded-xl bg-paper-soft px-3 py-2" data-choice={c.value}>
                          <CategoryIcon category={c.category} size={16} />
                          <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
                          {c.matched && <span className="rounded-full bg-lime-400/25 px-2 py-0.5 text-[11px] font-bold text-navy">{t("profileOf.match")}</span>}
                          <span className={`inline-flex items-center gap-1 text-xs font-bold ${c.value === "nope" ? "text-navy-400" : "text-brand-600"}`}>
                            {c.value === "superlike" && <IconStar size={13} />}
                            {t(c.value === "nope" ? "profileOf.no" : "profileOf.yes")}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {!all && profile.choices.length > FIRST && (
                      <button type="button" className="mt-2 text-sm font-semibold text-brand-600" onClick={() => setAll(true)}>
                        {t("profileOf.showAll", { n: profile.choices.length })}
                      </button>
                    )}
                    {profile.hidden > 0 && <p className="mt-2 text-xs text-navy-400">{profile.hidden === 1 ? t("profileOf.hiddenOne") : t("profileOf.hidden", { n: profile.hidden })}</p>}
                    {profile.olderPrivate && <p className="mt-1 text-xs text-navy-400">{t("profileOf.olderPrivate")}</p>}
                  </>
                )}
              </section>

              {/* small on purpose: an extra, not what VIBIN is about */}
              {!member.isYou && canPlanSurprise && (
                <section className="border-t border-navy/10 pt-4">
                  <button type="button" className="text-sm font-semibold text-brand-600 disabled:opacity-60" disabled={making} onClick={() => void planSurprise()} data-plan-surprise>
                    {t("surprise.plan", { name: member.displayName })}
                  </button>
                  <p className="mt-0.5 text-xs text-navy-400">{t("surprise.planHint", { name: member.displayName })}</p>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}

function Tile({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="rounded-2xl bg-paper-soft p-3">
      <p className="text-xl font-extrabold text-navy">{value}</p>
      <p className="text-xs text-navy-400">{label}</p>
    </div>
  );
}
