/**
 * Who is in: name, how far they are and whether they count. The organiser also sees how each one came in / what they use.
 * Tapping somebody opens their profile.
 */
import { useState, type ReactNode } from "react";
import { Avatar } from "./ui";
import { MemberProfileSheet } from "./MemberProfileSheet";
import { IconChevronRight } from "./icons";
import { api, ApiRequestError } from "../lib/api";
import { useLang, type Key } from "../lib/i18n";
import { LIMITS } from "@shared/constants";
import type { GroupDTO, GroupMemberDTO } from "@shared/types";

export function Crew({ group, actions }: { group: GroupDTO; actions: (m: GroupMemberDTO) => ReactNode }) {
  const { t } = useLang();
  const round = group.roundSize ?? LIMITS.deckSize;
  const swiping = group.status !== "configuring";
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = group.members.find((m) => m.id === openId);
  return (
    <div className="hairline">
      {shown && <MemberProfileSheet groupId={group.id} member={shown} canPlanSurprise={!group.members.some((m) => m.isYou && m.isGuest)} onClose={() => setOpenId(null)} />}
      {group.members.map((m) => {
        const via = m.lastVia ?? m.joinedVia;
        const parts = [m.role === "creator" ? t("group.roleCreator") : m.isGuest ? t("guest.badge") : t("group.roleMember")];
        if (m.status !== "active") parts.push(m.status);
        if (m.blockedByYou) parts.push(t("block.tag"));
        if (swiping && m.status === "active") {
          const swiped = m.swiped ?? 0;
          parts.push(m.done ? t("crew.done") : swiped === 0 ? t("crew.notStarted") : t("crew.progress", { done: Math.min(swiped, round), total: round }));
          if (m.counts === false) parts.push(t("crew.notCounting"));
        }
        return (
          <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3.5">
            <button type="button" className="flex min-w-[11rem] flex-1 items-center gap-3 text-left" aria-label={t("profileOf.open", { name: m.displayName })} onClick={() => setOpenId(m.id)}>
              <Avatar name={m.displayName} url={m.avatarUrl} size={36} tone={m.tone} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {m.displayName}
                  {m.isYou && t("group.you")}
                  {group.isCreator && (
                    <span className="ml-2 whitespace-nowrap rounded-full bg-paper-soft px-2 py-0.5 text-[11px] font-bold text-navy-500">
                      {t(`crew.via.${via ?? "unknown"}` as Key)}
                    </span>
                  )}
                </span>
                <span className="block text-xs text-navy-400">{parts.join(" · ")}</span>
              </span>
              <IconChevronRight size={16} className="shrink-0 text-navy-300" />
            </button>
            <div className="ml-auto">{actions(m)}</div>
          </div>
        );
      })}
    </div>
  );
}

/** "We are with N": optional; no match before that many count. */
export function ExpectedStepper({ group, onDone }: { group: GroupDTO; onDone: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = group.expectedMembers ?? null;
  const counting = group.countingCount ?? 0;

  const set = async (expected: number | null) => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/groups/${group.id}/expected`, { method: "PUT", body: { expected } });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    } finally {
      setBusy(false);
    }
  };
  // "no number" sits below 2; going up from it starts at the current group size
  const up = () => void set(n == null ? Math.max(2, group.memberCount) : Math.min(LIMITS.maxActiveMembers, n + 1));
  const down = () => void set(n == null || n <= 2 ? null : n - 1);
  const Step = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled: boolean; children: ReactNode }) => (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid h-10 w-10 place-items-center rounded-full border border-paper-line bg-paper text-lg font-bold disabled:opacity-40">
      {children}
    </button>
  );

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-bold">{t("crew.expectedTitle")}</p>
        <div className="flex items-center gap-3">
          <Step label={t("crew.less")} onClick={down} disabled={busy || n == null}>−</Step>
          <span className="min-w-[2.5rem] text-center text-sm font-extrabold">{n ?? t("crew.expectedOff")}</span>
          <Step label={t("crew.more")} onClick={up} disabled={busy || (n ?? 0) >= LIMITS.maxActiveMembers}>+</Step>
        </div>
      </div>
      <p className="mt-2 text-xs text-navy-400">
        {n == null
          ? t("crew.expectedNone")
          : counting >= n
            ? counting === 1 ? t("crew.expectedMetOne") : t("crew.expectedMet", { n: counting })
            : counting === 1 ? t("crew.expectedHintOne", { min: n }) : t("crew.expectedHint", { n: counting, min: n })}
      </p>
      {err && <p className="mt-1 text-xs font-medium text-danger-600">{err}</p>}
    </div>
  );
}
