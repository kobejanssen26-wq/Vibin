/**
 * On the group page, when everyone chooses their own: what counts for you, and a way to change it. The organiser's wishes are the
 * group's setup itself.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { WishesSheet } from "./WishesSheet";
import { useWishSummary } from "./wishSummary";
import { useLang } from "../lib/i18n";
import type { GroupDTO } from "@shared/types";

export function MyWishesCard({ group, onDone }: { group: GroupDTO; onDone: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const summary = useWishSummary();
  const settings = group.settings;
  const mine = group.myWishes;
  if (!settings?.ownWishes || !mine || group.status === "planned" || group.status === "archived") return null;
  const canChange = group.isCreator ? group.status === "configuring" || group.status === "swiping" : true;
  return (
    <section className="card p-4" data-my-wishes>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold">{t("wishes.title")}</p>
          <p className="mt-0.5 text-sm text-navy-500">{summary(mine)}</p>
          <p className="mt-1 text-xs text-navy-400">
            {group.isCreator ? t("wishes.organiserNote") : mine.own ? t("wishes.ownNote") : t("wishes.sameNote")}
          </p>
        </div>
        {canChange &&
          (group.isCreator ? (
            <Link to={`/groups/${group.id}/configure`} className="btn-outline shrink-0 px-3 py-1.5 text-sm">
              {t("wishes.change")}
            </Link>
          ) : (
            <button type="button" className="btn-outline shrink-0 px-3 py-1.5 text-sm" onClick={() => setOpen(true)}>
              {t("wishes.change")}
            </button>
          ))}
      </div>
      {open && <WishesSheet groupId={group.id} defaults={settings} current={mine} onClose={() => setOpen(false)} onSaved={onDone} />}
    </section>
  );
}
