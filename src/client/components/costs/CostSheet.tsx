import type { ReactNode } from "react";
import { Overlay } from "../Overlay";
import { IconClose } from "../icons";
import { useLang } from "../../lib/i18n";

/** The bottom sheet of the cost screens: a title, a close button and content that scrolls. */
export function CostSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLang();
  return (
    <Overlay onClose={onClose} labelledBy="cost-sheet-title" placement="sheet">
      <div className="sheet-card card-raised relative flex w-full max-w-md animate-slide-up flex-col overflow-hidden rounded-b-none sm:rounded-b-3xl">
        <button type="button" onClick={onClose} aria-label={t("ui.close")} className="absolute right-3 top-3 z-20 grid h-11 w-11 place-items-center rounded-full bg-paper-soft text-navy hover:bg-navy/10">
          <IconClose size={20} />
        </button>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
          <h2 id="cost-sheet-title" className="pr-12 text-xl font-extrabold text-navy">
            {title}
          </h2>
          {children}
        </div>
      </div>
    </Overlay>
  );
}
