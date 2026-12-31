import { Icon } from "./icons";
import { AREA_LABEL, type TreeNode } from "./types";
import type { useFolderTree } from "./useFolderTree";

import { t } from "../i18n";
type Tree = ReturnType<typeof useFolderTree>;

/**
 * The folder tree. `current` is highlighted; `disabled(node)` greys a folder out (the "Verplaatsen" picker uses it for folders
 * the item may not go to). Every row is two buttons: a big one that opens the folder and a small one that unfolds it.
 */
export function FolderTree({
  tree,
  current,
  onOpen,
  disabled,
  className = "",
}: {
  tree: Tree;
  current: string | null;
  onOpen: (id: string) => void;
  disabled?: (n: TreeNode) => boolean;
  className?: string;
}) {
  if (tree.error) return <p className="p-3 text-xs text-rose-600">{tree.error}</p>;
  if (!tree.rootId) return <p className="p-3 text-xs text-slate-500">{t("Loading folders…")}</p>;
  const root = tree.nodes.get(tree.rootId);
  if (!root) return null;

  const row = (n: TreeNode, depth: number) => {
    const open = tree.expanded.has(n.id);
    const off = disabled?.(n) ?? false;
    const kids = open ? tree.childrenOf(n.id) : [];
    return (
      <li key={n.id}>
        <div
          className={`group flex items-center rounded-md ${current === n.id ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100"}`}
          style={{ paddingLeft: depth * 12 }}
        >
          {n.hasChildren ? (
            <button
              type="button"
              onClick={() => void tree.toggle(n.id)}
              aria-label={open ? t("Collapse {name}", { name: n.name }) : t("Expand {name}", { name: n.name })}
              aria-expanded={open}
              className="grid h-8 w-7 shrink-0 place-items-center rounded-md text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
            >
              <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
            </button>
          ) : (
            <span className="w-7 shrink-0" />
          )}
          <button
            type="button"
            disabled={off}
            onClick={() => onOpen(n.id)}
            aria-current={current === n.id ? "true" : undefined}
            title={n.area !== "general" ? `${n.name} — ${AREA_LABEL[n.area]}` : n.name}
            className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="folder" className={`h-4 w-4 shrink-0 ${current === n.id ? "text-brand-600" : "text-amber-500"}`} />
            <span className="truncate">{n.name}</span>
            {n.area !== "general" && n.area !== "company" && <Icon name="lock" className="h-3 w-3 shrink-0 text-slate-400" />}
          </button>
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => row(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <nav aria-label={t("Folders")} className={className}>
      <ul>{row(root, 0)}</ul>
    </nav>
  );
}
