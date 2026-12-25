/**
 * Database side of the VIBIN document store. The rules (names, file types, who may open which area, limits) live in
 * doc-store.ts; this file applies them to the tables `doc_folders`, `doc_files` and `doc_file_chunks`.
 *
 * Every function that takes a `Who` checks the person's rights itself, so a route can never forget to. Two rules shape all of it:
 *  - To open a folder you need the right for its area AND for every folder above it (a finance folder inside a company
 *    dossier needs both the finance and the company right). A folder you may not open does not appear at all, and asking
 *    for it by id answers "not found" — its existence is not revealed.
 *  - Nothing is deleted straight away: folders and files go to the trash (soft delete) and only the owner empties it.
 */
import type { Env } from "../env";
import { AppError, badRequest, conflict, forbidden, notFound } from "./errors";
import { newId } from "./id";
import {
  ALLOWED_EXTENSIONS_TEXT,
  ALLOWED_TYPES,
  COMPANY_SUBFOLDERS,
  MAX_FILE_BYTES,
  MAX_FOLDER_DEPTH,
  STANDARD_TREE,
  canUseArea,
  classify,
  cleanName,
  companyFolderId,
  contentMatches,
  extensionOf,
  extensionsOfGroup,
  maxTotalBytes,
  mayCrossAreas,
  nameKey,
  numberedName,
  readChunks,
  sha256Hex,
  svgActiveContent,
  sysFolderId,
  typeGroupOf,
  writeChunks,
  type Area,
  type Who,
} from "./doc-store";

type DB = D1Database;
const nowSec = () => Math.floor(Date.now() / 1000);

/* ------------------------------------------------------------------------------------------ *
 * Rows and what the browser gets to see
 * ------------------------------------------------------------------------------------------ */

export interface FolderRow {
  id: string;
  parent_id: string | null;
  parent_key: string;
  name: string;
  name_key: string;
  area: Area;
  company_id: string | null;
  system_key: string | null;
  created_by: string | null;
  created_at: number;
  deleted_at: number | null;
  deleted_by: string | null;
}

export interface FileRow {
  id: string;
  folder_id: string;
  name: string;
  name_key: string;
  ext: string;
  mime: string;
  size: number;
  sha256: string;
  company_id: string | null;
  link_type: string | null;
  link_id: string | null;
  note: string;
  uploaded_by: string | null;
  complete: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  deleted_by: string | null;
}

type FileRowWithWho = FileRow & { uploaded_by_name: string | null };

export const folderDto = (f: FolderRow) => ({
  id: f.id,
  parentId: f.parent_id,
  name: f.name,
  area: f.area,
  companyId: f.company_id,
  system: f.system_key !== null,
  createdAt: f.created_at,
});

export const fileDto = (f: FileRow | FileRowWithWho) => ({
  id: f.id,
  folderId: f.folder_id,
  name: f.name,
  ext: f.ext,
  mime: f.mime,
  size: f.size,
  group: typeGroupOf(f.ext),
  sha256: f.sha256,
  companyId: f.company_id,
  linkType: f.link_type,
  linkId: f.link_id,
  note: f.note,
  uploadedBy: "uploaded_by_name" in f ? f.uploaded_by_name : null,
  createdAt: f.created_at,
  updatedAt: f.updated_at,
  /** The browser may show it itself (PDF, pictures, plain text). Everything else is download-only. */
  canPreview: ALLOWED_TYPES[f.ext]?.inline === true,
  isImage: ALLOWED_TYPES[f.ext]?.group === "image",
});

const FILE_SELECT = `SELECT f.*, COALESCE(p.display_name, u.email) AS uploaded_by_name
  FROM doc_files f LEFT JOIN users u ON u.id = f.uploaded_by LEFT JOIN profiles p ON p.user_id = f.uploaded_by`;

const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

/* ------------------------------------------------------------------------------------------ *
 * The standard folder tree
 * ------------------------------------------------------------------------------------------ */

let treeReady = false;

/** Create the folders VIBIN keeps itself. Repeatable: existing ones are left exactly as they are. */
export async function ensureStandardTree(db: DB): Promise<void> {
  if (treeReady) return;
  const ts = nowSec();
  await db.batch(
    STANDARD_TREE.map((n) =>
      db
        .prepare(
          "INSERT OR IGNORE INTO doc_folders (id, parent_id, parent_key, name, name_key, area, system_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(sysFolderId(n.key), n.parent ? sysFolderId(n.parent) : null, n.parent ? sysFolderId(n.parent) : "", n.name, nameKey(n.name), n.area, n.key, ts),
    ),
  );
  treeReady = true;
}

/** Folders that only hold company dossiers: nobody adds loose files or folders there. */
const CONTAINER_ONLY = new Set(["bedrijven"]);

/**
 * The dossier of one company: `Bedrijven/<name>/{Contracten, Facturen, Betalingen, Contactgegevens, Afbeeldingen}`.
 * Repeatable (the ids derive from the company id). Called by the company module when a company is created.
 * Returns the id of the dossier folder.
 */
export async function ensureCompanyDossier(env: Env, args: { companyId: string; name: string; actorId?: string | null }): Promise<string> {
  const db = env.DB;
  await ensureStandardTree(db);
  const rootId = companyFolderId(args.companyId);
  const existing = await db.prepare("SELECT id FROM doc_folders WHERE id = ?").bind(rootId).first<{ id: string }>();
  if (existing) return rootId;

  const parent = sysFolderId("bedrijven");
  const taken = new Set(
    (await db.prepare("SELECT name_key FROM doc_folders WHERE parent_id = ? AND deleted_at IS NULL").bind(parent).all<{ name_key: string }>()).results.map((r) => r.name_key),
  );
  let name = cleanName(args.name) ?? "Bedrijf";
  for (let n = 2; taken.has(nameKey(name)); n++) name = numberedName(cleanName(args.name) ?? "Bedrijf", n);

  const ts = nowSec();
  const insert = db.prepare(
    "INSERT INTO doc_folders (id, parent_id, parent_key, name, name_key, area, company_id, system_key, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  await db.batch([
    insert.bind(rootId, parent, parent, name, nameKey(name), "company", args.companyId, "company", args.actorId ?? null, ts),
    ...COMPANY_SUBFOLDERS.map((s) =>
      insert.bind(companyFolderId(args.companyId, s.key), rootId, rootId, s.name, nameKey(s.name), s.area, args.companyId, `company_${s.key}`, args.actorId ?? null, ts),
    ),
  ]);
  return rootId;
}

/** Keep a dossier's folder name in step with the company's name (a no-op when it already matches or is taken). */
export async function renameCompanyDossier(env: Env, companyId: string, newName: string): Promise<void> {
  const name = cleanName(newName);
  if (!name) return;
  const db = env.DB;
  const row = await db.prepare("SELECT parent_id, name_key FROM doc_folders WHERE id = ?").bind(companyFolderId(companyId)).first<{ parent_id: string; name_key: string }>();
  if (!row || row.name_key === nameKey(name)) return;
  const clash = await db.prepare("SELECT 1 FROM doc_folders WHERE parent_id = ? AND name_key = ? AND deleted_at IS NULL").bind(row.parent_id, nameKey(name)).first();
  if (clash) return;
  await db.prepare("UPDATE doc_folders SET name = ?, name_key = ? WHERE id = ?").bind(name, nameKey(name), companyFolderId(companyId)).run();
}

/* ------------------------------------------------------------------------------------------ *
 * Looking folders up (and who may reach them)
 * ------------------------------------------------------------------------------------------ */

export async function loadFolders(db: DB, opts: { includeDeleted?: boolean } = {}): Promise<Map<string, FolderRow>> {
  const sql = opts.includeDeleted ? "SELECT * FROM doc_folders" : "SELECT * FROM doc_folders WHERE deleted_at IS NULL";
  const rows = await db.prepare(sql).all<FolderRow>();
  return new Map(rows.results.map((r) => [r.id, r]));
}

/** The chain from the top folder down to `id` (inclusive). Stops at a missing parent. */
export function pathOf(map: Map<string, FolderRow>, id: string): FolderRow[] {
  const out: FolderRow[] = [];
  let cur = map.get(id);
  for (let guard = 0; cur && guard < 32; guard++) {
    out.unshift(cur);
    cur = cur.parent_id ? map.get(cur.parent_id) : undefined;
  }
  return out;
}

/** Does the person's right cover this folder and every folder above it? */
export function reachable(map: Map<string, FolderRow>, who: Who, id: string, mode: "read" | "write"): boolean {
  const chain = pathOf(map, id);
  if (chain.length === 0) return false;
  const last = chain[chain.length - 1]!;
  if (!canUseArea(who, last.area, mode)) return false;
  // above it only reading is needed: you may add to a folder you can reach, without being allowed to change its parents
  return chain.slice(0, -1).every((f) => canUseArea(who, f.area, "read"));
}

/** The folder, or "not found" — never "forbidden", so a hidden folder looks like one that does not exist. */
function requireReadable(map: Map<string, FolderRow>, who: Who, id: string): FolderRow {
  const f = map.get(id);
  if (!f || !reachable(map, who, id, "read")) throw notFound("Die map bestaat niet (meer).");
  return f;
}

function requireWritable(map: Map<string, FolderRow>, who: Who, id: string): FolderRow {
  const f = requireReadable(map, who, id);
  if (!reachable(map, who, id, "write")) throw forbidden("Je hebt geen rechten om in deze map iets te wijzigen.");
  return f;
}

/* ------------------------------------------------------------------------------------------ *
 * Listing, tree and search
 * ------------------------------------------------------------------------------------------ */

export interface ListOptions {
  q?: string;
  type?: string;
  sort?: "name" | "date" | "size";
  dir?: "asc" | "desc";
  offset?: number;
  limit?: number;
}

export async function listFolder(env: Env, who: Who, folderId: string, opts: ListOptions = {}) {
  const db = env.DB;
  await ensureStandardTree(db);
  const folders = await loadFolders(db);
  const folder = requireReadable(folders, who, folderId);
  const path = pathOf(folders, folderId).map((f) => ({ id: f.id, name: f.name }));

  // sub-folders, with what is directly inside each
  const childrenOf = new Map<string, FolderRow[]>();
  for (const f of folders.values()) if (f.parent_id) (childrenOf.get(f.parent_id) ?? childrenOf.set(f.parent_id, []).get(f.parent_id)!).push(f);
  const visibleKids = (id: string) => (childrenOf.get(id) ?? []).filter((x) => canUseArea(who, x.area, "read"));
  const kids = visibleKids(folderId);
  const fileCounts = new Map<string, { n: number; size: number }>();
  const grouped = await db
    .prepare(
      "SELECT folder_id, COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM doc_files WHERE complete = 1 AND deleted_at IS NULL AND folder_id IN (SELECT id FROM doc_folders WHERE parent_id = ? AND deleted_at IS NULL) GROUP BY folder_id",
    )
    .bind(folderId)
    .all<{ folder_id: string; n: number; size: number }>();
  for (const g of grouped.results) fileCounts.set(g.folder_id, { n: g.n, size: g.size });

  // files of this folder
  const where = ["f.folder_id = ?", "f.complete = 1", "f.deleted_at IS NULL"];
  const binds: unknown[] = [folderId];
  const q = (opts.q ?? "").trim();
  if (q) {
    where.push("instr(f.name_key, ?) > 0");
    binds.push(nameKey(q));
  }
  const exts = opts.type && opts.type !== "all" ? extensionsOfGroup(opts.type) : null;
  if (exts) {
    if (exts.length === 0) where.push("0");
    else {
      where.push(`f.ext IN (${exts.map(() => "?").join(",")})`);
      binds.push(...exts);
    }
  }
  const col = opts.sort === "size" ? "size" : opts.sort === "date" ? "created_at" : "name_key"; // a fixed list: never user text
  const dir = opts.dir === "desc" ? "DESC" : "ASC";
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const offset = Math.max(opts.offset ?? 0, 0);
  const whereSql = where.join(" AND ");
  const [rows, total] = await db.batch([
    db.prepare(`${FILE_SELECT} WHERE ${whereSql} ORDER BY f.${col} ${dir}, f.id LIMIT ${limit} OFFSET ${offset}`).bind(...binds),
    db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(f.size), 0) AS bytes FROM doc_files f WHERE ${whereSql}`).bind(...binds),
  ]);
  const totals = (total!.results[0] ?? {}) as { total?: number; bytes?: number };

  return {
    folder: { ...folderDto(folder), canWrite: reachable(folders, who, folderId, "write") && !CONTAINER_ONLY.has(folder.system_key ?? "") },
    path,
    folders: kids
      .map((f) => ({
        ...folderDto(f),
        folderCount: visibleKids(f.id).length,
        fileCount: fileCounts.get(f.id)?.n ?? 0,
        size: fileCounts.get(f.id)?.size ?? 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "nl", { sensitivity: "base", numeric: true })),
    files: (rows!.results as unknown as FileRowWithWho[]).map(fileDto),
    total: totals.total ?? 0,
    bytes: totals.bytes ?? 0,
    offset,
    limit,
  };
}

/**
 * The folders the left-hand tree shows when the person is in `open`: the top folder's children plus the children of every
 * folder on the way down to `open` (so the tree is always unfolded to where you are). Other folders come when you unfold them.
 */
export async function treeFor(env: Env, who: Who, open: string | null) {
  const db = env.DB;
  await ensureStandardTree(db);
  const folders = await loadFolders(db);
  const focus = open && folders.has(open) && reachable(folders, who, open, "read") ? open : sysFolderId("root");
  const chain = pathOf(folders, focus).map((f) => f.id);
  const unfolded = new Set(chain);
  const hasKids = new Set<string>();
  for (const f of folders.values()) if (f.parent_id && canUseArea(who, f.area, "read")) hasKids.add(f.parent_id);
  const nodes = [...folders.values()]
    .filter((f) => (f.id === sysFolderId("root") || (f.parent_id && unfolded.has(f.parent_id))) && canUseArea(who, f.area, "read"))
    .map((f) => ({ id: f.id, parentId: f.parent_id, name: f.name, area: f.area, companyId: f.company_id, system: f.system_key !== null, hasChildren: hasKids.has(f.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "nl", { sensitivity: "base", numeric: true }));
  return { rootId: sysFolderId("root"), open: focus, nodes };
}

export async function searchFiles(env: Env, who: Who, q: string, opts: { type?: string; limit?: number } = {}) {
  const db = env.DB;
  await ensureStandardTree(db);
  const term = nameKey(q.trim());
  if (term.length < 2) throw badRequest("Typ minstens 2 tekens om te zoeken.");
  const folders = await loadFolders(db);
  const reach = (id: string) => reachable(folders, who, id, "read");
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);

  const exts = opts.type && opts.type !== "all" ? extensionsOfGroup(opts.type) : null;
  const typeSql = exts ? (exts.length ? `AND f.ext IN (${exts.map(() => "?").join(",")})` : "AND 0") : "";
  // fetch a few more than we will show: rows in folders the person cannot reach are dropped afterwards
  const rows = await db
    .prepare(`${FILE_SELECT} WHERE f.complete = 1 AND f.deleted_at IS NULL AND instr(f.name_key, ?) > 0 ${typeSql} ORDER BY f.created_at DESC LIMIT 500`)
    .bind(term, ...(exts ?? []))
    .all<FileRowWithWho>();
  const files = rows.results
    .filter((f) => folders.has(f.folder_id) && reach(f.folder_id))
    .slice(0, limit)
    .map((f) => ({ ...fileDto(f), folderPath: pathOf(folders, f.folder_id).map((x) => x.name).join(" / ") }));

  const matchedFolders = [...folders.values()]
    .filter((f) => f.name_key.includes(term) && reach(f.id))
    .slice(0, 50)
    .map((f) => ({ ...folderDto(f), folderPath: pathOf(folders, f.id).slice(0, -1).map((x) => x.name).join(" / ") }));
  return { files, folders: matchedFolders };
}

/* ------------------------------------------------------------------------------------------ *
 * Folders: create, rename, move, trash, restore
 * ------------------------------------------------------------------------------------------ */

function siblingTaken(map: Map<string, FolderRow>, parentId: string, key: string, exceptId?: string): boolean {
  for (const f of map.values()) if (f.parent_id === parentId && f.name_key === key && f.id !== exceptId) return true;
  return false;
}

const LOCKED = "Deze map hoort bij VIBIN zelf en kan niet gewijzigd, verplaatst of verwijderd worden.";

export async function createFolder(env: Env, who: Who, args: { parentId: string; name: unknown; actorId: string }) {
  const db = env.DB;
  await ensureStandardTree(db);
  const folders = await loadFolders(db);
  const parent = requireWritable(folders, who, args.parentId);
  if (CONTAINER_ONLY.has(parent.system_key ?? "")) throw forbidden("Bedrijfsmappen worden automatisch aangemaakt vanuit Bedrijven & Partners.");
  const name = cleanName(args.name);
  if (!name) throw badRequest("Geef de map een naam (zonder / \\ : * ? \" < > |).");
  if (pathOf(folders, parent.id).length >= MAX_FOLDER_DEPTH) throw badRequest(`Mappen mogen maximaal ${MAX_FOLDER_DEPTH} niveaus diep zijn.`);
  if (siblingTaken(folders, parent.id, nameKey(name))) throw conflict("Er staat hier al een map met die naam.");
  const id = newId();
  try {
    await db
      .prepare("INSERT INTO doc_folders (id, parent_id, parent_key, name, name_key, area, company_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, parent.id, parent.id, name, nameKey(name), parent.area, parent.company_id, args.actorId, nowSec())
      .run();
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("Er staat hier al een map met die naam.");
    throw e;
  }
  return { id, name, parentId: parent.id, area: parent.area };
}

export async function renameFolder(env: Env, who: Who, id: string, rawName: unknown) {
  const db = env.DB;
  const folders = await loadFolders(db);
  const f = requireWritable(folders, who, id);
  if (f.system_key) throw forbidden(LOCKED);
  const name = cleanName(rawName);
  if (!name) throw badRequest("Geef de map een naam (zonder / \\ : * ? \" < > |).");
  if (f.parent_id && siblingTaken(folders, f.parent_id, nameKey(name), f.id)) throw conflict("Er staat hier al een map met die naam.");
  try {
    await db.prepare("UPDATE doc_folders SET name = ?, name_key = ? WHERE id = ?").bind(name, nameKey(name), id).run();
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("Er staat hier al een map met die naam.");
    throw e;
  }
  return { id, from: f.name, name };
}

export async function moveFolder(env: Env, who: Who, id: string, newParentId: string) {
  const db = env.DB;
  const folders = await loadFolders(db);
  const f = requireWritable(folders, who, id);
  if (f.system_key) throw forbidden(LOCKED);
  const target = requireWritable(folders, who, newParentId);
  if (CONTAINER_ONLY.has(target.system_key ?? "")) throw forbidden("Bedrijfsmappen worden automatisch aangemaakt vanuit Bedrijven & Partners.");
  if (pathOf(folders, newParentId).some((x) => x.id === id)) throw badRequest("Je kunt een map niet in zichzelf of in een van haar submappen zetten.");
  if (target.area !== f.area && !mayCrossAreas(who)) {
    throw forbidden("Een map kan alleen naar een map met dezelfde toegang. Anders zouden andere mensen het ineens kunnen zien (of niet meer).");
  }
  if (target.company_id !== f.company_id) throw badRequest("Bestanden van verschillende bedrijven mogen niet door elkaar komen: een map blijft binnen het dossier van haar bedrijf.");
  const depth = (function deepest(fid: string): number {
    let max = 0;
    for (const k of folders.values()) if (k.parent_id === fid) max = Math.max(max, deepest(k.id));
    return max + 1;
  })(id);
  if (pathOf(folders, target.id).length + depth > MAX_FOLDER_DEPTH) throw badRequest(`Mappen mogen maximaal ${MAX_FOLDER_DEPTH} niveaus diep zijn.`);
  if (siblingTaken(folders, target.id, f.name_key, f.id)) throw conflict("In de doelmap staat al een map met die naam.");
  try {
    await db.prepare("UPDATE doc_folders SET parent_id = ?, parent_key = ? WHERE id = ?").bind(target.id, target.id, id).run();
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("In de doelmap staat al een map met die naam.");
    throw e;
  }
  return { id, name: f.name, fromId: f.parent_id, toId: target.id };
}

const SUBTREE = "WITH RECURSIVE sub(id) AS (SELECT id FROM doc_folders WHERE id = ? UNION ALL SELECT f.id FROM doc_folders f JOIN sub ON f.parent_id = sub.id WHERE f.deleted_at IS NULL)";

export async function trashFolder(env: Env, who: Who, id: string, actorId: string) {
  const db = env.DB;
  const folders = await loadFolders(db);
  const f = requireWritable(folders, who, id);
  if (f.system_key) throw forbidden(LOCKED);
  // everything inside must be the person's to remove too
  const inside = [...folders.values()].filter((x) => pathOf(folders, x.id).some((p) => p.id === id));
  if (inside.some((x) => x.system_key || !canUseArea(who, x.area, "write"))) throw forbidden("In deze map zit iets wat je niet mag verwijderen.");
  const ts = nowSec();
  const [files] = await db.batch([
    db.prepare(`${SUBTREE} UPDATE doc_files SET deleted_at = ?, deleted_by = ? WHERE folder_id IN (SELECT id FROM sub) AND deleted_at IS NULL`).bind(id, ts, actorId),
    db.prepare(`${SUBTREE} UPDATE doc_folders SET deleted_at = ?, deleted_by = ? WHERE id IN (SELECT id FROM sub) AND deleted_at IS NULL`).bind(id, ts, actorId),
  ]);
  return { id, name: f.name, folders: inside.length, files: files?.meta?.changes ?? 0 };
}

export async function restoreFolder(env: Env, who: Who, id: string) {
  const db = env.DB;
  const folders = await loadFolders(db, { includeDeleted: true });
  const f = folders.get(id);
  if (!f || f.deleted_at === null) throw notFound("Die map staat niet in de prullenbak.");
  if (!reachableAnyway(folders, who, f)) throw notFound("Die map staat niet in de prullenbak.");
  if (!canUseArea(who, f.area, "write")) throw forbidden("Je hebt geen rechten om deze map terug te zetten.");
  const parent = f.parent_id ? folders.get(f.parent_id) : null;
  if (parent && parent.deleted_at !== null) throw conflict("De map waar dit in stond zit zelf in de prullenbak. Zet eerst die terug.");
  // a name that was taken in the meantime: come back as "name (2)"
  const alive = new Map([...folders].filter(([, x]) => x.deleted_at === null));
  let name = f.name;
  for (let n = 2; f.parent_id && siblingTaken(alive, f.parent_id, nameKey(name)); n++) name = numberedName(f.name, n);
  const subtree = `WITH RECURSIVE sub(id) AS (SELECT id FROM doc_folders WHERE id = ?1 UNION ALL SELECT x.id FROM doc_folders x JOIN sub ON x.parent_id = sub.id WHERE x.deleted_at = ?2)`;
  await db.batch([
    db.prepare(`${subtree} UPDATE doc_files SET deleted_at = NULL, deleted_by = NULL WHERE deleted_at = ?2 AND folder_id IN (SELECT id FROM sub)`).bind(id, f.deleted_at),
    db.prepare(`${subtree} UPDATE doc_folders SET deleted_at = NULL, deleted_by = NULL WHERE id IN (SELECT id FROM sub)`).bind(id, f.deleted_at),
    db.prepare("UPDATE doc_folders SET name = ?, name_key = ? WHERE id = ?").bind(name, nameKey(name), id),
  ]);
  return { id, name, renamed: name !== f.name };
}

/** Area check for something in the trash: every folder above must be readable (trashed ancestors are fine, their areas still count). */
function reachableAnyway(map: Map<string, FolderRow>, who: Who, f: FolderRow): boolean {
  return pathOf(map, f.id).every((x) => canUseArea(who, x.area, "read"));
}

/* ------------------------------------------------------------------------------------------ *
 * Files: store, read, rename, move, trash, restore
 * ------------------------------------------------------------------------------------------ */

export const typeProblem = (v: Extract<ReturnType<typeof classify>, { ok: false }>): string =>
  v.reason === "blocked"
    ? "Programma's en scripts (zoals .exe, .bat, .js) worden om veiligheidsredenen nooit opgeslagen."
    : v.reason === "none"
      ? "Dit bestand heeft geen extensie (zoals .pdf of .docx), dus VIBIN weet niet wat het is."
      : `Het bestandstype .${v.ext} wordt niet ondersteund. Toegestaan: ${ALLOWED_EXTENSIONS_TEXT}.`;

export interface StoreArgs {
  folderId: string;
  name: unknown;
  bytes: Uint8Array;
  actorId: string | null;
  /** "fail" (default): refuse a name that is taken. "rename": store as "name (2)". */
  onConflict?: "fail" | "rename";
  note?: string;
  linkType?: string | null;
  linkId?: string | null;
}

/** Store one file. Checked in this order: rights, name, type, size, content, quota, free name. Nothing is visible until all pieces are written. */
export async function storeFile(env: Env, who: Who, args: StoreArgs) {
  const db = env.DB;
  await ensureStandardTree(db);
  const folders = await loadFolders(db);
  const folder = requireWritable(folders, who, args.folderId);
  if (CONTAINER_ONLY.has(folder.system_key ?? "")) throw forbidden("In deze map komen alleen bedrijfsmappen. Open eerst het dossier van een bedrijf.");

  const name = cleanName(args.name, { keepExtension: true });
  if (!name) throw badRequest("Dit bestand heeft geen bruikbare naam.");
  const verdict = classify(name);
  if (!verdict.ok) throw badRequest(typeProblem(verdict), { code: "file_type" });
  const size = args.bytes.length;
  if (size === 0) throw badRequest("Dit bestand is leeg.", { code: "empty" });
  if (size > MAX_FILE_BYTES) throw new AppError(413, "payload_too_large", `Dit bestand is te groot (maximaal ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB).`, { code: "too_large" });
  if (verdict.kind.sniff === "svg" && contentMatches("svg", args.bytes)) {
    const active = svgActiveContent(args.bytes);
    if (active) throw badRequest(`Dit SVG-bestand bevat ${active}. Een logo heeft dat niet nodig en het is een veiligheidsrisico. Gebruik een SVG zonder scripts of een PNG.`, { code: "active_content" });
  }
  if (!contentMatches(verdict.kind.sniff, args.bytes)) {
    throw badRequest(`De inhoud van dit bestand past niet bij de extensie .${verdict.ext}. Is het wel een echt ${verdict.ext.toUpperCase()}-bestand?`, { code: "content_mismatch" });
  }
  const used = await db.prepare("SELECT COALESCE(SUM(size), 0) AS used FROM doc_files").first<{ used: number }>();
  if ((used?.used ?? 0) + size > maxTotalBytes(env)) {
    throw new AppError(507, "storage_full", "De opslag voor documenten is vol. Verwijder oude bestanden (en leeg de prullenbak) of vraag de eigenaar de grens te verhogen.", { code: "storage_full" });
  }

  // a free name
  const taken = async (n: string) => !!(await db.prepare("SELECT 1 FROM doc_files WHERE folder_id = ? AND name_key = ? AND deleted_at IS NULL").bind(folder.id, nameKey(n)).first());
  let finalName = name;
  if (await taken(finalName)) {
    if (args.onConflict !== "rename") throw conflict("Er staat hier al een bestand met die naam.", { code: "name_taken", name });
    for (let n = 2; await taken(finalName); n++) finalName = numberedName(name, n);
  }

  // old half-finished uploads (a request that died in the middle) are cleaned out now and then
  const stale = nowSec() - 3600;
  await db.batch([
    db.prepare("DELETE FROM doc_file_chunks WHERE file_id IN (SELECT id FROM doc_files WHERE complete = 0 AND created_at < ?)").bind(stale),
    db.prepare("DELETE FROM doc_files WHERE complete = 0 AND created_at < ?").bind(stale),
  ]);

  const id = newId();
  const sha = await sha256Hex(args.bytes);
  const ts = nowSec();
  try {
    await db
      .prepare(
        "INSERT INTO doc_files (id, folder_id, name, name_key, ext, mime, size, sha256, company_id, link_type, link_id, note, uploaded_by, complete, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
      )
      .bind(id, folder.id, finalName, nameKey(finalName), verdict.ext, verdict.kind.mime, size, sha, folder.company_id, args.linkType ?? null, args.linkId ?? null, (args.note ?? "").slice(0, 500), args.actorId, ts, ts)
      .run();
    await writeChunks(db, id, args.bytes);
    await db.prepare("UPDATE doc_files SET complete = 1 WHERE id = ?").bind(id).run();
  } catch (e) {
    await db.prepare("DELETE FROM doc_file_chunks WHERE file_id = ?").bind(id).run().catch(() => undefined);
    await db.prepare("DELETE FROM doc_files WHERE id = ?").bind(id).run().catch(() => undefined);
    if (isUniqueViolation(e)) throw conflict("Er staat hier al een bestand met die naam.", { code: "name_taken", name });
    throw e;
  }
  return { id, name: finalName, requestedName: name, size, sha256: sha, folderId: folder.id, companyId: folder.company_id, area: folder.area, renamed: finalName !== name };
}

async function fileRow(db: DB, id: string): Promise<FileRowWithWho | null> {
  return db.prepare(`${FILE_SELECT} WHERE f.id = ? AND f.complete = 1`).bind(id).first<FileRowWithWho>();
}

/** A file the person may open: it exists, and so does a way to it (area of its folder and of every folder above). */
async function requireFile(env: Env, who: Who, id: string, mode: "read" | "write", opts: { inTrash?: boolean } = {}) {
  const db = env.DB;
  const f = await fileRow(db, id);
  if (!f) throw notFound("Dat bestand bestaat niet (meer).");
  if (opts.inTrash ? f.deleted_at === null : f.deleted_at !== null) throw notFound("Dat bestand bestaat niet (meer).");
  const folders = await loadFolders(db, { includeDeleted: true });
  const folder = folders.get(f.folder_id);
  if (!folder || !reachableAnyway(folders, who, folder)) throw notFound("Dat bestand bestaat niet (meer).");
  if (mode === "write" && !canUseArea(who, folder.area, "write")) throw forbidden("Je hebt geen rechten om dit bestand te wijzigen.");
  return { file: f, folder, folders };
}

export async function getFileInfo(env: Env, who: Who, id: string) {
  const { file, folder, folders } = await requireFile(env, who, id, "read");
  return { file: fileDto(file), folder: folderDto(folder), path: pathOf(folders, folder.id).map((x) => ({ id: x.id, name: x.name })), canWrite: canUseArea(who, folder.area, "write") };
}

/** The bytes of a file, checked against the fingerprint taken at upload: a damaged file is never handed out as if it were fine. */
export async function readFileForDownload(env: Env, who: Who, id: string) {
  const { file, folder } = await requireFile(env, who, id, "read");
  let bytes: Uint8Array;
  try {
    bytes = await readChunks(env.DB, id, file.size);
  } catch {
    throw new AppError(500, "file_damaged", "Dit bestand is beschadigd in de opslag en wordt niet verstuurd. Meld het aan de eigenaar.", { code: "damaged" });
  }
  if ((await sha256Hex(bytes)) !== file.sha256) throw new AppError(500, "file_damaged", "Dit bestand is beschadigd in de opslag en wordt niet verstuurd. Meld het aan de eigenaar.", { code: "damaged" });
  return { file, folder, bytes };
}

export async function renameFile(env: Env, who: Who, id: string, rawName: unknown) {
  const { file, folder } = await requireFile(env, who, id, "write");
  const name = cleanName(rawName, { keepExtension: true });
  if (!name) throw badRequest("Geef het bestand een geldige naam.");
  // the type of a file cannot be changed by renaming it (that would get round the file-type checks)
  if (extensionOf(name) !== file.ext) throw badRequest(`Het bestandstype blijft .${file.ext}. Houd de extensie gelijk.`);
  const clash = await env.DB.prepare("SELECT 1 FROM doc_files WHERE folder_id = ? AND name_key = ? AND id != ? AND deleted_at IS NULL").bind(folder.id, nameKey(name), id).first();
  if (clash) throw conflict("Er staat hier al een bestand met die naam.");
  try {
    await env.DB.prepare("UPDATE doc_files SET name = ?, name_key = ?, updated_at = ? WHERE id = ?").bind(name, nameKey(name), nowSec(), id).run();
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("Er staat hier al een bestand met die naam.");
    throw e;
  }
  return { id, from: file.name, name, folderId: folder.id };
}

export async function setFileNote(env: Env, who: Who, id: string, note: string) {
  await requireFile(env, who, id, "write");
  await env.DB.prepare("UPDATE doc_files SET note = ?, updated_at = ? WHERE id = ?").bind(note.slice(0, 500), nowSec(), id).run();
}

export async function moveFile(env: Env, who: Who, id: string, targetId: string, onConflict: "fail" | "rename" = "fail") {
  const db = env.DB;
  const { file, folder } = await requireFile(env, who, id, "write");
  const folders = await loadFolders(db);
  const target = requireWritable(folders, who, targetId);
  if (CONTAINER_ONLY.has(target.system_key ?? "")) throw forbidden("In deze map komen alleen bedrijfsmappen.");
  if (target.id === folder.id) throw badRequest("Het bestand staat al in die map.");
  if (target.area !== folder.area && !mayCrossAreas(who)) {
    throw forbidden("Een bestand kan alleen naar een map met dezelfde toegang. Anders zouden andere mensen het ineens kunnen zien (of niet meer).");
  }
  // a company's files stay in that company's dossier, and nothing of another company comes in
  if (file.company_id && file.company_id !== target.company_id) {
    throw badRequest("Bestanden van verschillende bedrijven mogen niet door elkaar komen: een dossierbestand blijft in het dossier van zijn bedrijf.");
  }
  let name = file.name;
  const taken = async (n: string) => !!(await db.prepare("SELECT 1 FROM doc_files WHERE folder_id = ? AND name_key = ? AND deleted_at IS NULL").bind(target.id, nameKey(n)).first());
  if (await taken(name)) {
    if (onConflict !== "rename") throw conflict("In de doelmap staat al een bestand met die naam.", { code: "name_taken", name });
    for (let n = 2; await taken(name); n++) name = numberedName(file.name, n);
  }
  try {
    await db
      .prepare("UPDATE doc_files SET folder_id = ?, name = ?, name_key = ?, company_id = ?, updated_at = ? WHERE id = ?")
      .bind(target.id, name, nameKey(name), target.company_id, nowSec(), id)
      .run();
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("In de doelmap staat al een bestand met die naam.", { code: "name_taken", name });
    throw e;
  }
  return { id, name, fromId: folder.id, toId: target.id };
}

export async function trashFile(env: Env, who: Who, id: string, actorId: string) {
  const { file, folder } = await requireFile(env, who, id, "write");
  await env.DB.prepare("UPDATE doc_files SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL").bind(nowSec(), actorId, id).run();
  return { id, name: file.name, folderId: folder.id };
}

export async function restoreFile(env: Env, who: Who, id: string) {
  const db = env.DB;
  const { file, folder } = await requireFile(env, who, id, "write", { inTrash: true });
  if (folder.deleted_at !== null) throw conflict("De map waar dit bestand in stond zit zelf in de prullenbak. Zet eerst die terug.");
  let name = file.name;
  const taken = async (n: string) => !!(await db.prepare("SELECT 1 FROM doc_files WHERE folder_id = ? AND name_key = ? AND deleted_at IS NULL").bind(folder.id, nameKey(n)).first());
  for (let n = 2; await taken(name); n++) name = numberedName(file.name, n);
  await db.prepare("UPDATE doc_files SET deleted_at = NULL, deleted_by = NULL, name = ?, name_key = ?, updated_at = ? WHERE id = ?").bind(name, nameKey(name), nowSec(), id).run();
  return { id, name, renamed: name !== file.name, folderId: folder.id };
}

/* ------------------------------------------------------------------------------------------ *
 * Trash
 * ------------------------------------------------------------------------------------------ */

export async function listTrash(env: Env, who: Who) {
  const db = env.DB;
  const folders = await loadFolders(db, { includeDeleted: true });
  const label = (f: FolderRow) => pathOf(folders, f.parent_id ?? "").map((x) => x.name).join(" / ");

  const topFolders = [...folders.values()].filter((f) => f.deleted_at !== null && (!f.parent_id || folders.get(f.parent_id)?.deleted_at === null) && reachableAnyway(folders, who, f));
  const fileRows = await db
    .prepare(`${FILE_SELECT} WHERE f.complete = 1 AND f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC LIMIT 500`)
    .all<FileRowWithWho & { deleted_by_name?: string | null }>();
  const files = fileRows.results.filter((f) => {
    const fo = folders.get(f.folder_id);
    return fo && fo.deleted_at === null && reachableAnyway(folders, who, fo);
  });

  // who deleted it
  const ids = [...new Set([...topFolders.map((f) => f.deleted_by), ...files.map((f) => f.deleted_by)].filter((x): x is string => !!x))].slice(0, 80);
  const names = new Map<string, string>();
  if (ids.length) {
    const r = await db
      .prepare(`SELECT u.id, COALESCE(p.display_name, u.email) AS name FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .all<{ id: string; name: string }>();
    for (const row of r.results) names.set(row.id, row.name);
  }
  const items = [
    ...topFolders.map((f) => ({ type: "folder" as const, id: f.id, name: f.name, deletedAt: f.deleted_at!, deletedBy: names.get(f.deleted_by ?? "") ?? null, from: label(f), size: null as number | null, canWrite: canUseArea(who, f.area, "write") })),
    ...files.map((f) => ({ type: "file" as const, id: f.id, name: f.name, deletedAt: f.deleted_at!, deletedBy: names.get(f.deleted_by ?? "") ?? null, from: pathOf(folders, f.folder_id).map((x) => x.name).join(" / "), size: f.size, canWrite: canUseArea(who, folders.get(f.folder_id)!.area, "write") })),
  ].sort((a, b) => b.deletedAt - a.deletedAt);
  return { items };
}

/** Delete for good. Owner only (callers check): files, their pieces and the folders. */
export async function purge(env: Env, kind: "file" | "folder", id: string) {
  const db = env.DB;
  if (kind === "file") {
    const f = await db.prepare("SELECT name, size FROM doc_files WHERE id = ? AND deleted_at IS NOT NULL").bind(id).first<{ name: string; size: number }>();
    if (!f) throw notFound("Dat bestand staat niet in de prullenbak.");
    await db.batch([db.prepare("DELETE FROM doc_file_chunks WHERE file_id = ?").bind(id), db.prepare("DELETE FROM doc_files WHERE id = ?").bind(id)]);
    return { name: f.name, files: 1, bytes: f.size };
  }
  const f = await db.prepare("SELECT name, system_key FROM doc_folders WHERE id = ? AND deleted_at IS NOT NULL").bind(id).first<{ name: string; system_key: string | null }>();
  if (!f) throw notFound("Die map staat niet in de prullenbak.");
  if (f.system_key) throw forbidden(LOCKED);
  const all = "WITH RECURSIVE sub(id) AS (SELECT id FROM doc_folders WHERE id = ? UNION ALL SELECT x.id FROM doc_folders x JOIN sub ON x.parent_id = sub.id)";
  const stats = await db.prepare(`${all} SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM doc_files WHERE folder_id IN (SELECT id FROM sub)`).bind(id).first<{ n: number; bytes: number }>();
  await db.batch([
    db.prepare(`${all} DELETE FROM doc_file_chunks WHERE file_id IN (SELECT id FROM doc_files WHERE folder_id IN (SELECT id FROM sub))`).bind(id),
    db.prepare(`${all} DELETE FROM doc_files WHERE folder_id IN (SELECT id FROM sub)`).bind(id),
    db.prepare(`${all} DELETE FROM doc_folders WHERE id IN (SELECT id FROM sub)`).bind(id),
  ]);
  return { name: f.name, files: stats?.n ?? 0, bytes: stats?.bytes ?? 0 };
}

export async function emptyTrash(env: Env) {
  const db = env.DB;
  const where = "(deleted_at IS NOT NULL OR folder_id IN (SELECT id FROM doc_folders WHERE deleted_at IS NOT NULL))";
  const stats = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM doc_files WHERE ${where}`).first<{ n: number; bytes: number }>();
  await db.batch([
    db.prepare(`DELETE FROM doc_file_chunks WHERE file_id IN (SELECT id FROM doc_files WHERE ${where})`),
    db.prepare(`DELETE FROM doc_files WHERE ${where}`),
    db.prepare("DELETE FROM doc_folders WHERE deleted_at IS NOT NULL AND system_key IS NULL"),
  ]);
  return { files: stats?.n ?? 0, bytes: stats?.bytes ?? 0 };
}

/* ------------------------------------------------------------------------------------------ *
 * Usage
 * ------------------------------------------------------------------------------------------ */

export async function usage(env: Env) {
  const r = await env.DB
    .prepare("SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes, COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN size ELSE 0 END), 0) AS trash_bytes FROM doc_files WHERE complete = 1")
    .first<{ files: number; bytes: number; trash_bytes: number }>();
  return { files: r?.files ?? 0, usedBytes: r?.bytes ?? 0, trashBytes: r?.trash_bytes ?? 0, limitBytes: maxTotalBytes(env) };
}

/** The dossier folder of a company, if there is one the person may open. */
export async function companyDossier(env: Env, who: Who, companyId: string) {
  const folders = await loadFolders(env.DB);
  const f = folders.get(companyFolderId(companyId));
  if (!f || !reachable(folders, who, f.id, "read")) return null;
  return { id: f.id, name: f.name };
}
