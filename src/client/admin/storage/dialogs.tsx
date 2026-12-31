import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Overlay } from "../../components/Overlay";
import { AdminApiError } from "../api";
import { Btn, ErrorNote, Input } from "../ui";
import { FolderTree } from "./FolderTree";
import { Icon } from "./icons";
import type { Area, TreeNode } from "./types";
import { useFolderTree } from "./useFolderTree";
import { t } from "../i18n";

export const errText = (e: unknown): string => (e instanceof AdminApiError || e instanceof Error ? e.message : t("Something went wrong. Please try again."));

/** One look for every popup of the File Manager: bottom sheet on a phone, card on a computer; the close button never scrolls away. */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Overlay onClose={onClose} label={title} placement="sheet" backdropClassName="bg-slate-900/50">
      <div
        className={`flex max-h-[calc(100vh-1rem)] [max-height:calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[min(90dvh,42rem)] sm:rounded-2xl ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 pl-4 pr-1">
          <h2 className="min-w-0 truncate py-3 text-sm font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("Close")} className="grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <Icon name="close" className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
        {footer && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>}
      </div>
    </Overlay>
  );
}

/** Ask for one name: a new folder, or the new name of a folder / file. */
export function NameDialog({
  title,
  label,
  initial = "",
  confirmLabel,
  hint,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  hint?: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name.trim());
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Btn type="button" onClick={onClose}>
            {t("Cancel")}
          </Btn>
          <Btn type="submit" variant="primary" form="name-form" loading={busy} disabled={!name.trim()}>
            {confirmLabel}
          </Btn>
        </>
      }
    >
      <form id="name-form" onSubmit={submit} className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700" htmlFor="name-input">
          {label}
        </label>
        <Input
          id="name-input"
          autoFocus
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => {
            // when renaming a file, select the part before the extension
            const dot = initial.lastIndexOf(".");
            if (dot > 0) e.currentTarget.setSelectionRange(0, dot);
            else e.currentTarget.select();
          }}
          className="w-full"
          autoComplete="off"
          spellCheck={false}
        />
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
        {error && <ErrorNote message={error} />}
      </form>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Btn type="button" onClick={onClose}>
            {t("Cancel")}
          </Btn>
          <Btn type="button" variant={danger ? "danger" : "primary"} loading={busy} onClick={() => void go()}>
            {confirmLabel}
          </Btn>
        </>
      }
    >
      <div className="space-y-2 text-[13px] leading-relaxed text-slate-700">{children}</div>
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
    </Dialog>
  );
}

/**
 * Pick the folder to move something to. A folder is offered only when the move is allowed: the same kind of folder (same access,
 * so nobody suddenly sees — or loses — a file), the same company, and never the folder itself or one of its own sub-folders.
 * The server checks all of this again.
 */
export function MoveDialog({
  title,
  area,
  companyId,
  isOwner,
  currentFolderId,
  blockedFolderId,
  onSubmit,
  onClose,
}: {
  title: string;
  area: Area;
  companyId: string | null;
  isOwner: boolean;
  currentFolderId: string;
  /** moving a folder: it and everything inside it are not valid targets (and it must stay within its own company) */
  blockedFolderId?: string;
  onSubmit: (targetId: string) => Promise<void>;
  onClose: () => void;
}) {
  const tree = useFolderTree();
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void tree.load(currentFolderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inside = (n: TreeNode): boolean => {
    if (!blockedFolderId) return false;
    for (let cur: TreeNode | undefined = n; cur; cur = cur.parentId ? tree.nodes.get(cur.parentId) : undefined) if (cur.id === blockedFolderId) return true;
    return false;
  };
  const allowed = (n: TreeNode): boolean => {
    if (inside(n)) return false;
    if (n.system && n.name === "Bedrijven") return false; // only holds company dossiers
    if (!isOwner && n.area !== area) return false;
    // a company's files and folders stay in that company's dossier; a loose file may join a dossier
    if (companyId !== null ? n.companyId !== companyId : blockedFolderId && n.companyId !== null) return false;
    return true;
  };
  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(target);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <Btn type="button" onClick={onClose}>
            {t("Cancel")}
          </Btn>
          <Btn type="button" variant="primary" loading={busy} disabled={!target || target === currentFolderId} onClick={() => void submit()}>
            {t("Move here")}
          </Btn>
        </>
      }
    >
      <p className="mb-2 text-xs text-slate-500">
        {t("Choose the folder it should go to.")} {isOwner ? t("As the owner you can go anywhere.") : t("You can only go to folders with the same access (otherwise other people would suddenly see it or no longer see it).")}
        {companyId ? t("A company's files stay within that company's file.") : ""}
      </p>
      <div className="max-h-[50dvh] overflow-y-auto rounded-md border border-slate-200 p-1">
        <FolderTree
          tree={tree}
          current={target}
          onOpen={(id) => setTarget(id)}
          disabled={(n) => !allowed(n)}
        />
      </div>
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
    </Dialog>
  );
}

