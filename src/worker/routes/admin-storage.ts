/**
 * VIBIN File Manager API — private documents (contracts, invoices, logos, Excel files …). Mounted at /api/admin/cc/storage
 * behind withAdminSession + requireStaff + ccPermissionGate (which asks for `storage.read`). What a request may touch is decided
 * per folder in lib/doc-db.ts: the person needs the right for the folder's area (general / company / contracts / finance /
 * owner) and for every folder above it. Files never have a public address: a download is an authorised, audited request,
 * answered with the type taken from OUR list (never from what the uploader claimed), `nosniff`, a locked-down CSP and —
 * for everything a browser could run — `Content-Disposition: attachment`.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { parseBody, parseQuery } from "../lib/validate";
import { AppError, badRequest, forbidden } from "../lib/errors";
import { rateLimitLocal } from "../lib/ratelimit";
import { audit } from "../lib/audit";
import * as store from "../lib/doc-db";
import { importStarterFiles, starterStatus } from "../lib/starter-import";
import { ALLOWED_EXTENSIONS_TEXT, ALLOWED_TYPES, AREAS, MAX_FILE_BYTES, ROOT_FOLDER_ID, TYPE_GROUPS, canUseArea, contentDisposition, type Who } from "../lib/doc-store";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
});

const whoOf = (c: Context<Ctx>): Who => ({ role: c.get("adminRole"), perms: c.get("adminPerms") });
const actor = (c: Context<Ctx>): string => c.get("adminUserId") ?? "";
const isOwner = (c: Context<Ctx>) => c.get("adminRole") === "owner";

const groupIds = TYPE_GROUPS.map((g) => g.id) as [string, ...string[]];

/** Run an action; a refusal for lack of rights is written to the audit log (someone probing for areas they were not given). */
async function guarded<T>(c: Context<Ctx>, action: string, meta: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError && e.status === 403) {
      await audit(c, { action: "storage.denied", targetType: "storage", meta: { attempted: action, reason: e.message, ...meta } });
    }
    throw e;
  }
}

/* --------------------------------- config --------------------------------- */
app.get("/config", async (c) => {
  const who = whoOf(c);
  return c.json({
    rootId: ROOT_FOLDER_ID,
    role: c.get("adminRole"),
    isOwner: isOwner(c),
    canWrite: canUseArea(who, "general", "write"),
    areas: Object.fromEntries(AREAS.map((a) => [a, { read: canUseArea(who, a, "read"), write: canUseArea(who, a, "write") }])),
    maxFileBytes: MAX_FILE_BYTES,
    allowedExtensions: ALLOWED_EXTENSIONS_TEXT,
    typeGroups: TYPE_GROUPS,
    usage: await store.usage(c.env),
  });
});

/* ------------------------------ starter files ------------------------------ */
// The files VIBIN already has (logos, partner overview, templates, policies, letters, guides) in the right folders. Owner only:
// some of those folders (contracts) are not for everybody. One button in the screen; small batches.
app.get("/starter-files", async (c) => {
  if (!isOwner(c)) throw forbidden("Alleen de eigenaar kan de startbestanden toevoegen.");
  return c.json(await starterStatus(c.env));
});
app.post("/starter-files", async (c) => {
  if (!isOwner(c)) throw forbidden("Alleen de eigenaar kan de startbestanden toevoegen.");
  rateLimitLocal("storage-starter", actor(c) || "anon", 60, 10 * 60, c.env);
  const r = await importStarterFiles(c.env, whoOf(c), actor(c) || null, 10);
  await audit(c, { action: "storage.starter_files", targetType: "storage", meta: { added: r.added.length, failed: r.failed.length, remaining: r.remaining } });
  return c.json(r);
});

/* ------------------------------ tree / listing ------------------------------ */
app.get("/tree", async (c) => c.json(await store.treeFor(c.env, whoOf(c), c.req.query("open") ?? null)));

const listQuery = z.object({
  q: z.string().max(100).optional(),
  type: z.enum(["all", ...groupIds]).optional(),
  sort: z.enum(["name", "date", "size"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

app.get("/folders/:id", async (c) => c.json(await store.listFolder(c.env, whoOf(c), c.req.param("id"), parseQuery(c, listQuery))));

app.get("/search", async (c) => {
  const q = parseQuery(c, z.object({ q: z.string().min(1).max(100), type: z.enum(["all", ...groupIds]).optional() }));
  return c.json(await store.searchFiles(c.env, whoOf(c), q.q, { type: q.type }));
});

app.get("/company/:companyId", async (c) => {
  const who = whoOf(c);
  if (!canUseArea(who, "company", "read")) throw forbidden("Je hebt geen toegang tot bedrijfsdossiers.");
  return c.json({ folder: await store.companyDossier(c.env, who, c.req.param("companyId")) });
});

/* --------------------------------- folders --------------------------------- */
app.post("/folders", async (c) => {
  const body = await parseBody(c, z.object({ parentId: z.string().min(1).max(64), name: z.string().min(1).max(300) }));
  const made = await guarded(c, "folder_create", { parent: body.parentId }, () => store.createFolder(c.env, whoOf(c), { parentId: body.parentId, name: body.name, actorId: actor(c) }));
  await audit(c, { action: "storage.folder_create", targetType: "doc_folder", targetId: made.id, meta: { name: made.name, parent: made.parentId, area: made.area } });
  return c.json({ folder: made }, 201);
});

app.patch("/folders/:id", async (c) => {
  const body = await parseBody(c, z.object({ name: z.string().min(1).max(300) }));
  const id = c.req.param("id");
  const r = await guarded(c, "folder_rename", { id }, () => store.renameFolder(c.env, whoOf(c), id, body.name));
  await audit(c, { action: "storage.folder_rename", targetType: "doc_folder", targetId: id, label: r.name, undo: { kind: "storage.rename", type: "folder", id, from: r.from, to: r.name }, meta: { from: r.from, to: r.name } });
  return c.json({ ok: true, name: r.name });
});

app.post("/folders/:id/move", async (c) => {
  const body = await parseBody(c, z.object({ parentId: z.string().min(1).max(64) }));
  const id = c.req.param("id");
  const r = await guarded(c, "folder_move", { id }, () => store.moveFolder(c.env, whoOf(c), id, body.parentId));
  await audit(c, {
    action: "storage.folder_move",
    targetType: "doc_folder",
    targetId: id,
    label: r.name,
    undo: r.fromId && r.toId ? { kind: "storage.move", type: "folder", id, fromId: r.fromId, toId: r.toId } : null,
    meta: { name: r.name, from: r.fromId, to: r.toId },
  });
  return c.json({ ok: true });
});

app.delete("/folders/:id", async (c) => {
  const id = c.req.param("id");
  const r = await guarded(c, "folder_trash", { id }, () => store.trashFolder(c.env, whoOf(c), id, actor(c)));
  await audit(c, { action: "storage.folder_trash", targetType: "doc_folder", targetId: id, label: r.name, undo: { kind: "storage.restore", type: "folder", id }, meta: { name: r.name, folders: r.folders, files: r.files } });
  return c.json({ ok: true, folders: r.folders, files: r.files });
});

/* ---------------------------------- files ---------------------------------- */

/**
 * Upload one file. The body IS the file (application/octet-stream) — no base64, no multipart — so a 10 MB file costs
 * 10 MB of memory here, not three times that. The name, folder and what to do when the name is taken travel in the
 * address. The CSRF header is required exactly like on every other write (the gate in withAdminSession runs first).
 */
app.put("/upload", async (c) => {
  rateLimitLocal("storage-upload", actor(c) || "anon", 80, 10 * 60, c.env);
  const folder = c.req.query("folder") ?? "";
  const name = (c.req.query("name") ?? "").slice(0, 400);
  const onConflict = c.req.query("conflict") === "rename" ? "rename" : "fail";
  if (!folder || !name) throw badRequest("Kies een map en een bestand.");
  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > MAX_FILE_BYTES) {
    throw new AppError(413, "payload_too_large", `Dit bestand is te groot (maximaal ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB).`, { code: "too_large" });
  }
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  try {
    const saved = await guarded(c, "upload", { folder }, () => store.storeFile(c.env, whoOf(c), { folderId: folder, name, bytes, actorId: actor(c), onConflict }));
    await audit(c, { action: "storage.upload", targetType: "doc_file", targetId: saved.id, label: saved.name, meta: { name: saved.name, size: saved.size, sha256: saved.sha256, folder: saved.folderId, area: saved.area, company: saved.companyId } });
    return c.json({ file: { id: saved.id, name: saved.name, size: saved.size, renamed: saved.renamed } }, 201);
  } catch (e) {
    const code = e instanceof AppError ? (e.details as { code?: string } | undefined)?.code : undefined;
    if (code === "file_type" || code === "too_large" || code === "content_mismatch" || code === "active_content" || code === "empty" || code === "storage_full") {
      await audit(c, { action: "storage.upload_rejected", targetType: "doc_folder", targetId: folder, meta: { reason: code, name: name.slice(0, 120), size: bytes.length } });
    }
    throw e;
  }
});

app.get("/files/:id", async (c) => c.json(await store.getFileInfo(c.env, whoOf(c), c.req.param("id"))));

/**
 * The file itself. Always served from here (never from a public address), with the type from our own list. Only formats that
 * cannot run script (PDF, pictures, plain text) may be shown inside the browser, and only when asked (`?disposition=inline`);
 * everything else is a download. A pictures-only `sandbox` + `default-src 'none'` CSP keeps even a hostile file inert.
 */
app.get("/files/:id/content", async (c) => {
  rateLimitLocal("storage-download", actor(c) || "anon", 400, 10 * 60, c.env);
  const id = c.req.param("id");
  const { file, folder, bytes } = await store.readFileForDownload(c.env, whoOf(c), id);
  const kind = ALLOWED_TYPES[file.ext];
  const inline = c.req.query("disposition") === "inline" && kind?.inline === true;
  await audit(c, { action: inline ? "storage.view" : "storage.download", targetType: "doc_file", targetId: id, label: file.name, meta: { name: file.name, size: file.size, area: folder.area, company: file.company_id } });
  const pdf = file.ext === "pdf";
  return new Response(bytes, {
    headers: {
      "content-type": kind?.mime ?? "application/octet-stream",
      "content-length": String(bytes.length),
      "content-disposition": contentDisposition(inline ? "inline" : "attachment", file.name),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "cross-origin-resource-policy": "same-origin",
      "content-security-policy": pdf ? "default-src 'none'; frame-ancestors 'none'" : "default-src 'none'; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'",
    },
  });
});

app.patch("/files/:id", async (c) => {
  const body = await parseBody(c, z.object({ name: z.string().min(1).max(300).optional(), note: z.string().max(500).optional() }));
  const id = c.req.param("id");
  if (body.name === undefined && body.note === undefined) throw badRequest("Er is niets om te wijzigen.");
  let name: string | undefined;
  if (body.name !== undefined) {
    const r = await guarded(c, "file_rename", { id }, () => store.renameFile(c.env, whoOf(c), id, body.name));
    name = r.name;
    await audit(c, { action: "storage.file_rename", targetType: "doc_file", targetId: id, label: r.name, undo: { kind: "storage.rename", type: "file", id, from: r.from, to: r.name }, meta: { from: r.from, to: r.name } });
  }
  if (body.note !== undefined) {
    await guarded(c, "file_note", { id }, () => store.setFileNote(c.env, whoOf(c), id, body.note ?? ""));
    await audit(c, { action: "storage.file_note", targetType: "doc_file", targetId: id });
  }
  return c.json({ ok: true, name });
});

app.post("/files/:id/move", async (c) => {
  const body = await parseBody(c, z.object({ folderId: z.string().min(1).max(64), conflict: z.enum(["fail", "rename"]).optional() }));
  const id = c.req.param("id");
  const r = await guarded(c, "file_move", { id }, () => store.moveFile(c.env, whoOf(c), id, body.folderId, body.conflict ?? "fail"));
  await audit(c, {
    action: "storage.file_move",
    targetType: "doc_file",
    targetId: id,
    label: r.name,
    undo: r.fromId && r.toId ? { kind: "storage.move", type: "file", id, fromId: r.fromId, toId: r.toId } : null,
    meta: { name: r.name, from: r.fromId, to: r.toId },
  });
  return c.json({ ok: true, name: r.name });
});

app.delete("/files/:id", async (c) => {
  const id = c.req.param("id");
  const r = await guarded(c, "file_trash", { id }, () => store.trashFile(c.env, whoOf(c), id, actor(c)));
  await audit(c, { action: "storage.file_trash", targetType: "doc_file", targetId: id, label: r.name, undo: { kind: "storage.restore", type: "file", id }, meta: { name: r.name, folder: r.folderId } });
  return c.json({ ok: true });
});

/* ---------------------------------- trash ---------------------------------- */
app.get("/trash", async (c) => c.json({ ...(await store.listTrash(c.env, whoOf(c))), isOwner: isOwner(c) }));

const trashItem = z.object({ type: z.enum(["file", "folder"]), id: z.string().min(1).max(64) });

app.post("/trash/restore", async (c) => {
  const body = await parseBody(c, trashItem);
  const r = await guarded(c, "restore", { id: body.id }, () => (body.type === "file" ? store.restoreFile(c.env, whoOf(c), body.id) : store.restoreFolder(c.env, whoOf(c), body.id)));
  await audit(c, { action: body.type === "file" ? "storage.file_restore" : "storage.folder_restore", targetType: body.type === "file" ? "doc_file" : "doc_folder", targetId: body.id, meta: { name: r.name, renamed: r.renamed } });
  return c.json({ ok: true, name: r.name, renamed: r.renamed });
});

/** Deleting for good cannot be undone, so it is the owner's alone — however the permissions were set. */
app.post("/trash/purge", async (c) => {
  if (!isOwner(c)) {
    await audit(c, { action: "storage.denied", targetType: "storage", meta: { attempted: "purge" } });
    throw forbidden("Alleen de eigenaar kan bestanden definitief verwijderen.");
  }
  const body = await parseBody(c, trashItem);
  const r = await store.purge(c.env, body.type, body.id);
  await audit(c, { action: "storage.purge", targetType: body.type === "file" ? "doc_file" : "doc_folder", targetId: body.id, meta: { name: r.name, files: r.files, bytes: r.bytes } });
  return c.json({ ok: true, ...r });
});

app.post("/trash/empty", async (c) => {
  if (!isOwner(c)) {
    await audit(c, { action: "storage.denied", targetType: "storage", meta: { attempted: "empty_trash" } });
    throw forbidden("Alleen de eigenaar kan de prullenbak leegmaken.");
  }
  await parseBody(c, z.object({ confirm: z.literal(true) }));
  const r = await store.emptyTrash(c.env);
  await audit(c, { action: "storage.empty_trash", targetType: "storage", meta: { files: r.files, bytes: r.bytes } });
  return c.json({ ok: true, ...r });
});

export default app;
