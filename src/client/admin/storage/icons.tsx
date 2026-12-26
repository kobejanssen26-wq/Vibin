import type { ReactNode } from "react";
import { GROUP_STYLE, type TypeGroup } from "./types";

/** Small line icons (24x24 grid) used by the File Manager. Decorative: every button that uses one also has a text label. */
const PATHS: Record<string, ReactNode> = {
  folder: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10Z" />,
  upload: <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16" />,
  newfolder: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10ZM12 11v5m-2.5-2.5h5" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  grid: <path d="M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z" />,
  trash: <path d="M5 7h14M10 7V5h4v2m-7 0 1 12.5h8L17 7M10 11v5m4-5v5" />,
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  download: <path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4" />,
  move: <path d="M4 12h14m0 0-4-4m4 4-4 4M20 5v14" />,
  eye: <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  restore: <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5" />,
  lock: <path d="M7 11V8a5 5 0 0 1 10 0v3m-11 0h12v9H6v-9Z" />,
  info: <path d="M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" />,
  folders: <path d="M4 6h16M4 12h16M4 18h16" />,
  back: <path d="m15 6-6 6 6 6" />,
};

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

/** A file's type as a coloured square with its extension ("PDF", "XLSX"). */
export function TypeBadge({ ext, group, size = "md" }: { ext: string; group: TypeGroup | "other"; size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "h-14 w-14 text-xs" : size === "sm" ? "h-8 w-8 text-[9px]" : "h-10 w-10 text-[10px]";
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-lg font-bold uppercase tracking-wide ${dim} ${GROUP_STYLE[group].box}`}>
      {ext.slice(0, 4) || "?"}
    </span>
  );
}

export function FolderBadge({ locked, size = "md" }: { locked?: boolean; size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "h-14 w-14" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700 ${dim}`}>
      <Icon name="folder" className={size === "lg" ? "h-7 w-7" : "h-5 w-5"} />
      {locked && <Icon name="lock" className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full bg-white p-px text-slate-500" />}
    </span>
  );
}
