
import { t, adminLocale } from "../i18n";/** Shapes of the Databasebeheer API (routes/admin-database.ts) and small display helpers. */
export type ColType = "text" | "int" | "real" | "bool" | "enum" | "url" | "time";
export type Scalar = string | number | null;

export interface ColMeta {
  key: string;
  label: string;
  type: ColType;
  editable: boolean;
  nullable: boolean;
  values?: string[];
  min?: number;
  max?: number;
  multiline: boolean;
  filter: boolean;
  list: boolean;
  pk: boolean;
  note: string | null;
}
export interface TableInfo {
  name: string;
  label: string;
  description: string;
  rows: number;
  editable: boolean;
  exportable: boolean;
  exportProblem: string | null;
}
export interface TableDetail {
  name: string;
  label: string;
  description: string;
  editable: boolean;
  exportable: boolean;
  exportProblem: string | null;
  columns: ColMeta[];
  defaultSort: { key: string; dir: "asc" | "desc" };
}
export interface RowsResp {
  columns: ColMeta[];
  rows: Record<string, Scalar>[];
  total: number;
  offset: number;
  limit: number;
  sort: string;
  dir: "asc" | "desc";
}
export interface RowResp {
  id: string;
  values: Record<string, Scalar>;
  rev: string;
  editable: boolean;
}
export interface ChangeLine {
  rowId: string;
  label: string;
  old: Record<string, Scalar>;
  next: Record<string, Scalar>;
  conflict: boolean;
}
export interface Problem {
  row: number;
  id: string | null;
  message: string;
}
export interface Counts {
  rows: number;
  unchanged: number;
  updates: number;
  conflicts: number;
  errors: number;
  unknown: number;
  duplicates: number;
}
export interface Preview {
  id: string;
  table: string;
  fileName: string;
  counts: Counts;
  warnings: string[];
  ignoredColumns: string[];
  problems: Problem[];
  changes: ChangeLine[];
  moreChanges: number;
  expiresInMinutes: number;
}
export type SetStatus = "previewed" | "applied" | "undone" | "discarded" | "failed";
export interface SetInfo {
  id: string;
  kind: "edit" | "import";
  table: string;
  tableLabel: string;
  status: SetStatus;
  fileName: string | null;
  by: string | null;
  createdAt: number;
  appliedAt: number | null;
  undoneAt: number | null;
  rows: number;
  columns: string[] | null;
  error: string | null;
}
export interface SetDetail {
  id: string;
  kind: "edit" | "import";
  table: string;
  tableLabel: string;
  status: SetStatus;
  fileName: string | null;
  createdAt: number;
  appliedAt: number | null;
  undoneAt: number | null;
  error: string | null;
  summary: { counts?: Counts; warnings?: string[]; problems?: Problem[] };
  total: number;
  offset: number;
  changes: ChangeLine[];
}

export const STATUS_LABEL: Record<SetStatus, { text: string; tone: "green" | "slate" | "amber" | "red" | "blue" }> = {
  previewed: { text: t("Check (not applied yet)"), tone: "amber" },
  applied: { text: t("Applied"), tone: "green" },
  undone: { text: t("Undone"), tone: "slate" },
  discarded: { text: t("Discarded"), tone: "slate" },
  failed: { text: t("Failed"), tone: "red" },
};

export function fmtCell(col: Pick<ColMeta, "type"> | undefined, v: Scalar | undefined, max = 80): string {
  if (v === null || v === undefined || v === "") return "—";
  if (col?.type === "bool") return v === 1 || v === "1" ? t("yes") : t("no");
  if (col?.type === "time" && typeof v === "number") return new Date(v * 1000).toLocaleString(adminLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const s = String(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export const when = (sec: number | null | undefined): string =>
  sec ? new Date(sec * 1000).toLocaleString(adminLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
