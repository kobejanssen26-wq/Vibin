/**
 * Puts the starter files (src/worker/lib/starter-files.ts) into the folders of "Bestanden". The bytes are read from the build
 * through the Worker's own asset binding; every file goes through the normal storeFile() (type check, content check, SVG check, size,
 * quota, hash, free name), so nothing gets in that an upload could not. A file that is already in its folder is left alone — a
 * changed copy is never overwritten — and the work is done in small batches, so one request never does too much.
 */
import type { Env } from "../env";
import { storeFile } from "./doc-db";
import { MAX_FILE_BYTES, cleanName, nameKey, sysFolderId, type Who } from "./doc-store";
import { AppError } from "./errors";
import { STARTER_FILES, starterAssetPath, type StarterFile } from "./starter-files";

export interface StarterStatus {
  total: number;
  present: number;
  pending: number;
  /** false when this version of the site was built without the files (nothing can be added then). */
  available: boolean;
}

const finalName = (f: StarterFile): string => cleanName(f.name, { keepExtension: true }) ?? f.name;

async function existingKeys(env: Env): Promise<Set<string>> {
  const folders = [...new Set(STARTER_FILES.map((f) => sysFolderId(f.folder)))];
  const rows = await env.DB.prepare(`SELECT folder_id, name_key FROM doc_files WHERE deleted_at IS NULL AND folder_id IN (${folders.map(() => "?").join(", ")})`)
    .bind(...folders)
    .all<{ folder_id: string; name_key: string }>();
  return new Set(rows.results.map((r) => `${r.folder_id}|${r.name_key}`));
}
const keyOf = (f: StarterFile) => `${sysFolderId(f.folder)}|${nameKey(finalName(f))}`;

/** The file's bytes from the build, or null when it is not there. (The single-page-app fallback answers HTML for a missing path: that is "not there" too.) */
async function readAsset(env: Env, f: StarterFile): Promise<Uint8Array | null> {
  const res = await env.ASSETS.fetch(new Request(new URL(starterAssetPath(f.from), "https://assets.invalid").toString()));
  if (!res.ok || /text\/html/i.test(res.headers.get("content-type") ?? "")) {
    await res.body?.cancel();
    return null;
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function starterStatus(env: Env): Promise<StarterStatus> {
  const have = await existingKeys(env);
  const pending = STARTER_FILES.filter((f) => !have.has(keyOf(f)));
  let available = pending.length === 0;
  if (!available) available = (await readAsset(env, pending[0]!)) !== null;
  return { total: STARTER_FILES.length, present: STARTER_FILES.length - pending.length, pending: pending.length, available };
}

export interface StarterImportResult {
  added: Array<{ name: string; folder: string }>;
  failed: Array<{ name: string; problem: string }>;
  /** Still to do after this batch (failed ones are not counted: they would fail again). */
  remaining: number;
}

export async function importStarterFiles(env: Env, who: Who, actorId: string | null, limit = 10): Promise<StarterImportResult> {
  const have = await existingKeys(env);
  const result: StarterImportResult = { added: [], failed: [], remaining: 0 };
  let tried = 0;
  for (const f of STARTER_FILES) {
    if (have.has(keyOf(f))) continue;
    if (tried >= limit) {
      result.remaining++;
      continue;
    }
    tried++;
    try {
      const bytes = await readAsset(env, f);
      if (!bytes) throw new AppError(404, "not_found", "Het bestand zit niet in deze versie van de site.");
      if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) throw new AppError(400, "bad_request", "Het bestand is leeg of te groot.");
      const saved = await storeFile(env, who, { folderId: sysFolderId(f.folder), name: f.name, bytes, actorId, onConflict: "fail", note: f.note });
      result.added.push({ name: saved.name, folder: f.folder });
    } catch (e) {
      result.failed.push({ name: f.name, problem: e instanceof Error ? e.message.slice(0, 160) : "onbekende fout" });
    }
  }
  return result;
}
