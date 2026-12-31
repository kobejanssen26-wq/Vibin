
import { t, adminLocale } from "../i18n";/** Types and small helpers shared by the File Manager (Bestanden) screens. They mirror what routes/admin-storage.ts answers. */

export type Area = "general" | "company" | "contracts" | "finance" | "owner";
export type TypeGroup = "pdf" | "image" | "video" | "document" | "sheet" | "presentation" | "text" | "archive";

export interface FolderDto {
  id: string;
  parentId: string | null;
  name: string;
  area: Area;
  companyId: string | null;
  system: boolean;
  createdAt: number;
}
export interface FolderEntry extends FolderDto {
  folderCount: number;
  fileCount: number;
  size: number;
}
export interface FileDto {
  id: string;
  folderId: string;
  name: string;
  ext: string;
  mime: string;
  size: number;
  group: TypeGroup | "other";
  sha256: string;
  companyId: string | null;
  linkType: string | null;
  linkId: string | null;
  note: string;
  uploadedBy: string | null;
  createdAt: number;
  updatedAt: number;
  canPreview: boolean;
  isImage: boolean;
}
export interface SearchFile extends FileDto {
  folderPath: string;
}
export interface Crumb {
  id: string;
  name: string;
}
export interface Listing {
  folder: FolderDto & { canWrite: boolean };
  path: Crumb[];
  folders: FolderEntry[];
  files: FileDto[];
  total: number;
  bytes: number;
  offset: number;
  limit: number;
}
export interface TreeNode {
  id: string;
  parentId: string | null;
  name: string;
  area: Area;
  companyId: string | null;
  system: boolean;
  hasChildren: boolean;
}
export interface TreeResp {
  rootId: string;
  open: string;
  nodes: TreeNode[];
}
export interface StorageConfig {
  rootId: string;
  role: string | null;
  isOwner: boolean;
  canWrite: boolean;
  areas: Record<Area, { read: boolean; write: boolean }>;
  maxFileBytes: number;
  allowedExtensions: string;
  typeGroups: { id: TypeGroup; label: string }[];
  usage: { files: number; usedBytes: number; trashBytes: number; limitBytes: number };
}
export interface FileInfo {
  file: FileDto;
  folder: FolderDto;
  path: Crumb[];
  canWrite: boolean;
}
export interface TrashItem {
  type: "file" | "folder";
  id: string;
  name: string;
  deletedAt: number;
  deletedBy: string | null;
  from: string;
  size: number | null;
  canWrite: boolean;
}

export const AREA_LABEL: Record<Area, string> = {
  general: t("General"),
  company: t("Company"),
  contracts: t("Contracts"),
  finance: t("Financial"),
  owner: t("Owner only"),
};

/** Who can open a folder, in a sentence — shown wherever someone might wonder "why can I (not) see this?". */
export const AREA_WHO: Record<Area, string> = {
  general: t("Everyone who may use file storage."),
  company: t("Whoever may view the company data (Companies & Partners)."),
  contracts: t("Only whoever may view contracts."),
  finance: t("Only whoever may view the financial data."),
  owner: t("Only the owner."),
};

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

export const GROUP_STYLE: Record<TypeGroup | "other", { label: string; box: string }> = {
  pdf: { label: "PDF", box: "bg-rose-100 text-rose-700" },
  image: { label: t("Image"), box: "bg-violet-100 text-violet-700" },
  video: { label: "Video", box: "bg-fuchsia-100 text-fuchsia-700" },
  document: { label: t("Word / text"), box: "bg-sky-100 text-sky-700" },
  sheet: { label: "Excel / csv", box: "bg-emerald-100 text-emerald-700" },
  presentation: { label: t("Presentation"), box: "bg-amber-100 text-amber-800" },
  text: { label: t("Text"), box: "bg-slate-200 text-slate-700" },
  archive: { label: "Zip", box: "bg-slate-200 text-slate-700" },
  other: { label: t("File"), box: "bg-slate-200 text-slate-700" },
};

export const contentUrl = (id: string, inline = false): string => `/api/admin/cc/storage/files/${encodeURIComponent(id)}/content${inline ? "?disposition=inline" : ""}`;

export function fmtWhen(sec: number): string {
  return new Date(sec * 1000).toLocaleString(adminLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
