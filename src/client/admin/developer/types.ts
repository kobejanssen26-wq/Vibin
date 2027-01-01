/** What /api/admin/cc/developer sends (see worker/routes/admin-developer.ts). */
export interface DevColumn {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  /** Position in the primary key (1-based), 0 = not part of it. */
  pk: number;
  hidden: boolean;
}
export interface DevForeignKey {
  column: string;
  refTable: string;
  refColumn: string;
  onDelete: string;
}
export interface DevIndex {
  name: string;
  unique: boolean;
  columns: string[];
}
export interface DevTable {
  name: string;
  group: string;
  columns: DevColumn[];
  foreignKeys: DevForeignKey[];
  indexes: DevIndex[];
  sql: string;
  rows: number;
  note: string | null;
}
export interface DevDatabase {
  sizeBytes: number | null;
  migrations: number;
  groups: string[];
  tables: DevTable[];
}

export interface DevCell {
  v: string | number | null;
  hidden?: true;
  cut?: true;
}
export interface DevRows {
  table: string;
  columns: string[];
  rows: DevCell[][];
  total: number;
  sortedBy: string[];
}

export interface DevPage {
  path: string;
  component: string;
  file: string | null;
  access: string;
}
export interface DevRoute {
  method: string;
  path: string;
  file: string | null;
  access: "public" | "signed-in" | "admin" | null;
  need?: string | string[];
}
export interface DevCode {
  configured: boolean;
  problem: string | null;
  branch: string | null;
  repoUrl: string | null;
  files: { path: string; size: number }[];
  truncated: boolean;
  sitePages: DevPage[];
  adminPages: DevPage[];
  routes: DevRoute[];
}

export interface DevCommit {
  sha: string;
  title: string;
  at: number;
}
export interface DevRun {
  sha: string;
  title: string;
  status: string;
  conclusion: string | null;
  at: number | null;
  url: string | null;
}
export interface DevLive {
  live: { sha: string | null; since: number | null };
  configured: boolean;
  problem: string | null;
  repoUrl: string | null;
  state: "current" | "rolling_out" | "failed" | "behind" | "unknown";
  head: DevCommit | null;
  current: DevCommit | null;
  /** Changes that are not live yet; null when that can't be told. */
  waiting: DevCommit[] | null;
  runs: DevRun[] | null;
  recent: DevCommit[];
}
