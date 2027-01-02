/**
 * On the group page of a surprise group: who it is for (that person is not in it and can't join). The organiser can let
 * the surprise out afterwards, so that person may join too.
 */
import { useState } from "react";
import { useConfirm } from "./Confirm";
import { api, ApiRequestError } from "../lib/api";
import { useLang } from "../lib/i18n";
import type { GroupDTO } from "@shared/types";

export function SurpriseBanner({ group, onDone }: { group: GroupDTO; onDone: () => void }) {
  const { t } = useLang();
  const confirm = useConfirm();
  const [err, setErr] = useState<string | null>(null);
  if (!group.surprise) return null;
  const name = group.surprise.name;

  const lift = async () => {
    if (!(await confirm({ title: t("surprise.liftTitle"), message: t("surprise.liftBody", { name }), confirmLabel: t("surprise.liftConfirm", { name }) }))) return;
    try {
      await api(`/groups/${group.id}/surprise`, { method: "DELETE", body: {} });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiRequestError ? e.message : t("ui.somethingWrong"));
    }
  };

  return (
    <section className="card flex items-start gap-3 p-4" data-surprise>
      <span className="text-2xl" aria-hidden="true">
        🎁
      </span>
      <div className="min-w-0">
        <p className="text-sm font-bold">{t("surprise.banner", { name })}</p>
        <p className="text-sm text-navy-500">{t("surprise.bannerBody", { name })}</p>
        {group.isCreator && (
          <button type="button" className="mt-1.5 text-sm font-semibold text-brand-600" onClick={() => void lift()}>
            {t("surprise.lift", { name })}
          </button>
        )}
        {err && <p className="mt-1 text-sm font-medium text-danger-600">{err}</p>}
      </div>
    </section>
  );
}
