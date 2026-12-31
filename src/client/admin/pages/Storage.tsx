import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { AdminApiError, cc } from "../api";
import { useDebounced, useMedia, useResource } from "../lib";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Panel, Select } from "../ui";
import { ConfirmDialog, Dialog, MoveDialog, NameDialog, errText } from "../storage/dialogs";
import { FolderTree } from "../storage/FolderTree";
import { FolderBadge, Icon, TypeBadge } from "../storage/icons";
import {
  AREA_LABEL,
  AREA_WHO,
  GROUP_STYLE,
  contentUrl,
  fmtWhen,
  formatBytes,
  type Crumb,
  type FileDto,
  type FileInfo,
  type FolderEntry,
  type Listing,
  type SearchFile,
  type StorageConfig,
  type TrashItem,
} from "../storage/types";
import { useFolderTree } from "../storage/useFolderTree";
import { useUploads, type UploadItem } from "../storage/useUploads";

import { t } from "../i18n";
/**
 * Bestanden — the VIBIN File Manager: private documents (contracts, invoices, logos, Excel files) in folders, with company
 * dossiers. It is a page of its own, not a window inside a window: folder tree on the left, the current folder in the middle
 * (list or tiles, with breadcrumbs, search, type filter, sorting), details of the selected file on the right (a sheet on a
 * phone). Everything is decided by the server per folder and per area; this page only shows what the server allows.
 */

type SearchResp = { files: SearchFile[]; folders: (FolderEntry & { folderPath: string })[] };
type Dlg =
  | { kind: "newFolder" }
  | { kind: "rename"; type: "file" | "folder"; id: string; name: string }
  | { kind: "move"; type: "file" | "folder"; id: string; name: string; area: FolderEntry["area"]; companyId: string | null; fromId: string }
  | { kind: "delete"; type: "file" | "folder"; id: string; name: string }
  | { kind: "image"; file: FileDto }
  | { kind: "text"; file: FileDto }
  | { kind: "folder"; folder: FolderEntry }
  | { kind: "tree" }
  | { kind: "purge"; item: TrashItem }
  | { kind: "emptyTrash" };

const VIEW_KEY = "vibin.storage.view";

/**
 * How wide is this block (not the screen)? The list needs more columns only when the block itself has room: with the folder tree on
 * the left and the details on the right the middle is often narrower than a tablet, even on a big monitor.
 */
function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Storage() {
  const [sp, setSp] = useSearchParams();
  const config = useResource(() => cc<StorageConfig>("/storage/config"), "storage-config");
  const rootId = config.data?.rootId ?? "sys_root";
  const folderId = sp.get("f") ?? rootId;
  const trashView = sp.get("view") === "trash";

  const [type, setType] = useState("all");
  const [sort, setSort] = useState<"name" | "date" | "size">("name");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [mode, setMode] = useState<"list" | "grid">(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  });
  const [searchText, setSearchText] = useState("");
  const q = useDebounced(searchText.trim(), 300);
  const searching = q.length >= 2;
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dlg | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const docked = useMedia("(min-width: 1280px)");

  const tree = useFolderTree();
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (type !== "all") p.set("type", type);
    p.set("sort", sort);
    p.set("dir", dir);
    p.set("limit", "300");
    return p.toString();
  }, [type, sort, dir]);
  const listing = useResource<Listing | null>(() => (trashView ? Promise.resolve(null) : cc<Listing>(`/storage/folders/${encodeURIComponent(folderId)}?${query}`)), `list:${trashView}:${folderId}:${query}`);
  const results = useResource<SearchResp | null>(
    () => (searching && !trashView ? cc<SearchResp>(`/storage/search?q=${encodeURIComponent(q)}${type !== "all" ? `&type=${type}` : ""}`) : Promise.resolve(null)),
    `search:${searching}:${q}:${type}:${trashView}`,
  );
  const trash = useResource<{ items: TrashItem[]; isOwner: boolean } | null>(() => (trashView ? cc<{ items: TrashItem[]; isOwner: boolean }>("/storage/trash") : Promise.resolve(null)), `trash:${trashView}`);
  const info = useResource<FileInfo | null>(() => (selected ? cc<FileInfo>(`/storage/files/${encodeURIComponent(selected)}`) : Promise.resolve(null)), `info:${selected}`);

  const refresh = useCallback(() => {
    listing.reload();
    config.reload();
    trash.reload();
    results.reload();
    void tree.load(folderId, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.reload, config.reload, trash.reload, results.reload, tree.load, folderId]);

  const uploads = useUploads(config.data, refresh);

  useEffect(() => {
    void tree.load(folderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.tone === "ok" ? 5000 : 12000);
    return () => clearTimeout(t);
  }, [notice]);

  const go = useCallback(
    (id: string) => {
      setSp(id === rootId ? {} : { f: id });
      setSelected(null);
      setSearchText("");
      setDialog(null);
    },
    [rootId, setSp],
  );
  const showTrash = () => {
    setSp({ view: "trash" });
    setSelected(null);
    setSearchText("");
  };
  const ok = (text: string) => setNotice({ tone: "ok", text });
  const fail = (e: unknown) => setNotice({ tone: "err", text: errText(e) });

  // The files VIBIN already has (logos, partner overview, templates, policies, letters, guides): the owner puts them in their folders with one click.
  const ownerNow = !!config.data?.isOwner;
  const starter = useResource<{ total: number; present: number; pending: number; available: boolean } | null>(() => (ownerNow ? cc("/storage/starter-files") : Promise.resolve(null)), `starter:${ownerNow}`);
  const [starting, setStarting] = useState<number | null>(null);
  const addStarter = async () => {
    setStarting(0);
    let added = 0;
    const failed: string[] = [];
    try {
      for (let round = 0; round < 40; round++) {
        const r = await cc<{ added: unknown[]; failed: { name: string; problem: string }[]; remaining: number }>("/storage/starter-files", { method: "POST", body: {} });
        added += r.added.length;
        failed.push(...r.failed.map((f) => `${f.name}: ${f.problem}`));
        setStarting(added);
        if (r.remaining === 0 || r.added.length === 0) break;
      }
      const text = added === 1 ? t("1 file added to the folders.") : t("{added} files added to the folders.", { added });
      if (failed.length) setNotice({ tone: "err", text: t("{text} {failed} did not work: {first}", { text, failed: failed.length, first: failed.slice(0, 2).join("; ") }) });
      else ok(text);
    } catch (e) {
      fail(e);
    } finally {
      setStarting(null);
      refresh();
      starter.reload();
    }
  };

  const setView = (m: "list" | "grid") => {
    setMode(m);
    try {
      localStorage.setItem(VIEW_KEY, m);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  };

  /* ------------------------------- actions ------------------------------- */
  const download = (f: FileDto) => {
    const a = document.createElement("a");
    a.href = contentUrl(f.id);
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const openFile = (f: FileDto) => {
    if (f.isImage) setDialog({ kind: "image", file: f });
    else if (f.ext === "pdf") window.open(contentUrl(f.id, true), "_blank", "noopener");
    else if (f.canPreview) setDialog({ kind: "text", file: f });
    else download(f);
  };
  const upload = (files: File[]) => {
    const l = listing.data;
    if (!l || !l.folder.canWrite) {
      setNotice({ tone: "err", text: t("You cannot upload anything into this folder.") });
      return;
    }
    if (files.length) uploads.add(files, l.folder.id, l.folder.name);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    upload([...e.dataTransfer.files]);
  };

  const canWrite = !!listing.data?.folder.canWrite;
  const isOwner = !!config.data?.isOwner;
  const crumbs: Crumb[] = trashView ? [{ id: rootId, name: "VIBIN" }, { id: "", name: t("Trash") }] : (listing.data?.path ?? []);

  return (
    <div>
      <PageTitle title={t("Files")} right={config.data ? <UsageMeter usage={config.data.usage} /> : null} />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">
        {t("Here are VIBIN's private documents: contracts, invoices, logos and Excel files. None of it is public: every file is only handed to signed-in people with the right permissions, and every download is written to the log. You only see the folders you have access to.")}
      </p>
      {config.error && <ErrorNote message={config.error} />}
      {starter.data && starter.data.pending > 0 && (
        <section aria-label={t("Starter files")} className="mb-3 rounded-lg border border-brand-200 bg-brand-50 p-3 text-[13px] text-slate-800">
          <p className="font-semibold text-slate-900">
            {starter.data.pending === 1 ? t("Starter files: 1 file is ready") : t("Starter files: {n} files are ready", { n: starter.data.pending })}
          </p>
          <p className="mt-0.5 max-w-3xl text-xs text-slate-600">
            {t("All logos and app icons, the image for sharing on social media, the partner overview (PDF), the contract templates, the policies, the letters and the guides. One click puts everything in the right folder. What is already there is left alone; nothing is overwritten.")}
          </p>
          {starter.data.available ? (
            <Btn variant="primary" className="mt-2" loading={starting !== null} onClick={() => void addStarter()}>
              {starting !== null ? t("Working… {starting} added", { starting }) : t("Add starter files")}
            </Btn>
          ) : (
            <p className="mt-2 text-xs text-amber-800">{t("This version of the site does not contain the starter files yet. They come with the next time the site goes online (deploy).")}</p>
          )}
        </section>
      )}
      {notice && (
        <div role={notice.tone === "err" ? "alert" : "status"} className={`mb-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-[13px] ${notice.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label={t("Dismiss message")} className="grid h-6 w-6 shrink-0 place-items-center rounded hover:bg-black/5">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_20rem]">
        {/* folder tree (computers); on a phone the same tree opens from the "Mappen" button */}
        <aside className="hidden lg:block">
          <Panel title={t("Folders")} bodyClassName="p-1.5">
            <FolderTree tree={tree} current={trashView ? null : folderId} onOpen={go} />
          </Panel>
        </aside>

        <div className="min-w-0 space-y-3">
          <Panel bodyClassName="p-0">
            {/* where am I */}
            <div className="flex items-center gap-1 border-b border-slate-200 px-2 py-1.5">
              <button type="button" onClick={() => setDialog({ kind: "tree" })} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-100 lg:hidden">
                <Icon name="folders" className="h-4 w-4" /> {t("Folders")}
              </button>
              <nav aria-label={t("Where you are")} className="min-w-0 flex-1 overflow-x-auto">
                <ol className="flex min-h-[44px] items-center gap-0.5 whitespace-nowrap text-[13px]">
                  {crumbs.map((c, i) => {
                    const last = i === crumbs.length - 1;
                    return (
                      <li key={`${c.id}-${i}`} className="flex items-center gap-0.5">
                        {i > 0 && <Icon name="chevron" className="h-3.5 w-3.5 text-slate-300" />}
                        {last ? (
                          <span aria-current="page" className="rounded px-1.5 py-1 font-semibold text-slate-900">
                            {c.name}
                          </span>
                        ) : (
                          <button type="button" onClick={() => go(c.id)} className="rounded px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                            {c.name}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </nav>
            </div>
            {/* what can I do */}
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <input
                ref={fileInput}
                type="file"
                multiple
                className="sr-only"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  upload([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
              {!trashView && (
                <>
                  <Btn variant="primary" disabled={!canWrite} title={canWrite ? undefined : t("You cannot add anything to this folder")} onClick={() => fileInput.current?.click()}>
                    <Icon name="upload" /> {t("Upload")}
                  </Btn>
                  <Btn disabled={!canWrite} title={canWrite ? undefined : t("You cannot create folders in this folder")} onClick={() => setDialog({ kind: "newFolder" })}>
                    <Icon name="newfolder" /> {t("New folder")}
                  </Btn>
                  <div className="relative min-w-[10rem] flex-1 sm:max-w-xs">
                    <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder={t("Search all folders…")} aria-label={t("Search by file name in all folders")} className="w-full pl-8" />
                  </div>
                  <Select value={type} onChange={(e) => setType(e.target.value)} aria-label={t("Filter by file type")}>
                    <option value="all">{t("All types")}</option>
                    {(config.data?.typeGroups ?? []).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </Select>
                  <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={t("Sort by")}>
                    <option value="name">{t("Name")}</option>
                    <option value="date">{t("Date")}</option>
                    <option value="size">{t("Size")}</option>
                  </Select>
                  <Btn onClick={() => setDir((d) => (d === "asc" ? "desc" : "asc"))} aria-label={dir === "asc" ? t("Ascending: click for descending") : t("Descending: click for ascending")} title={dir === "asc" ? t("Ascending") : t("Descending")}>
                    {dir === "asc" ? "A→Z" : "Z→A"}
                  </Btn>
                  <div className="inline-flex overflow-hidden rounded-md border border-slate-300" role="group" aria-label={t("Layout")}>
                    {(["list", "grid"] as const).map((m) => (
                      <button key={m} type="button" aria-pressed={mode === m} onClick={() => setView(m)} aria-label={m === "list" ? t("List") : t("Tiles")} title={m === "list" ? t("List") : t("Tiles")} className={`grid h-[34px] w-10 place-items-center ${mode === m ? "bg-brand-500 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>
                        <Icon name={m} />
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="ml-auto">
                {trashView ? (
                  <Btn onClick={() => go(rootId)}>
                    <Icon name="back" /> {t("Back to the files")}
                  </Btn>
                ) : (
                  <Btn variant="ghost" onClick={showTrash}>
                    <Icon name="trash" /> {t("Trash")}
                  </Btn>
                )}
              </div>
            </div>
          </Panel>

          {uploads.items.length > 0 && <UploadPanel uploads={uploads} onOpenFolder={go} />}

          <Panel bodyClassName="p-0">
            <div
              onDragEnter={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  setDragging(true);
                }
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = canWrite ? "copy" : "none";
                  setDragging(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={onDrop}
              className={`relative min-h-[14rem] ${dragging ? "outline outline-2 -outline-offset-2 outline-brand-500" : ""}`}
            >
              {dragging && (
                <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-brand-50/90 text-sm font-semibold text-brand-700">
                  {canWrite ? t("Drop to upload to “{name}”", { name: listing.data?.folder.name ?? "" }) : t("You cannot upload anything here")}
                </div>
              )}

              {trashView ? (
                <TrashList
                  data={trash.data}
                  loading={trash.loading}
                  error={trash.error}
                  isOwner={isOwner}
                  onRestore={async (it) => {
                    try {
                      const r = await cc<{ name: string; renamed: boolean }>("/storage/trash/restore", { method: "POST", body: { type: it.type, id: it.id } });
                      ok(r.renamed ? t("Restored as “{name}” (the old name was taken in the meantime).", { name: r.name }) : t("“{name}” has been restored.", { name: r.name }));
                      refresh();
                    } catch (e) {
                      fail(e);
                    }
                  }}
                  onPurge={(it) => setDialog({ kind: "purge", item: it })}
                  onEmpty={() => setDialog({ kind: "emptyTrash" })}
                />
              ) : searching ? (
                <SearchResults
                  q={q}
                  data={results.data}
                  loading={results.loading}
                  error={results.error}
                  onFolder={go}
                  onFile={(f) => {
                    setSelected(f.id);
                    if (!docked) setDialog(null);
                  }}
                />
              ) : listing.loading && !listing.data ? (
                <div className="p-6">
                  <Loading label={t("Loading folder…")} />
                </div>
              ) : listing.error ? (
                <div className="space-y-3 p-6">
                  <ErrorNote message={listing.error} />
                  <Btn onClick={() => go(rootId)}>{t("To the top")}</Btn>
                </div>
              ) : listing.data ? (
                <FolderContent
                  data={listing.data}
                  mode={mode}
                  selected={selected}
                  onFolder={go}
                  onFolderMenu={(f) => setDialog({ kind: "folder", folder: f })}
                  onSelect={(f) => setSelected(f.id)}
                  onOpen={openFile}
                  filtered={type !== "all"}
                />
              ) : null}
            </div>
          </Panel>
          {!trashView && !searching && listing.data && listing.data.total > listing.data.files.length && (
            <p className="text-xs text-slate-500">
              {t("The first")} {listing.data.files.length} {t("of")} {listing.data.total} {t("files are shown. Use search or a filter to find the rest.")}
            </p>
          )}
        </div>

        {/* details (computer) */}
        {docked && selected && (
          <aside className="min-w-0">
            <DetailsPanel
              info={info.data}
              loading={info.loading}
              error={info.error}
              onClose={() => setSelected(null)}
              onOpen={openFile}
              onDownload={download}
              onRename={(f) => setDialog({ kind: "rename", type: "file", id: f.id, name: f.name })}
              onMove={(i) => setDialog({ kind: "move", type: "file", id: i.file.id, name: i.file.name, area: i.folder.area, companyId: i.folder.companyId, fromId: i.folder.id })}
              onDelete={(f) => setDialog({ kind: "delete", type: "file", id: f.id, name: f.name })}
              onFolder={go}
              onNote={async (id, note) => {
                try {
                  await cc(`/storage/files/${id}`, { method: "PATCH", body: { note } });
                  ok(t("Note saved."));
                  info.reload();
                } catch (e) {
                  fail(e);
                }
              }}
            />
          </aside>
        )}
      </div>

      {/* details (phone and tablet): a sheet */}
      {!docked && selected && info.data && (
        <Dialog title={info.data.file.name} onClose={() => setSelected(null)}>
          <DetailsBody
            info={info.data}
            onOpen={openFile}
            onDownload={download}
            onRename={(f) => setDialog({ kind: "rename", type: "file", id: f.id, name: f.name })}
            onMove={(i) => setDialog({ kind: "move", type: "file", id: i.file.id, name: i.file.name, area: i.folder.area, companyId: i.folder.companyId, fromId: i.folder.id })}
            onDelete={(f) => setDialog({ kind: "delete", type: "file", id: f.id, name: f.name })}
            onFolder={(id) => {
              setSelected(null);
              go(id);
            }}
            onNote={async (id, note) => {
              try {
                await cc(`/storage/files/${id}`, { method: "PATCH", body: { note } });
                ok(t("Note saved."));
                info.reload();
              } catch (e) {
                fail(e);
              }
            }}
          />
        </Dialog>
      )}

      {/* popups */}
      {dialog?.kind === "tree" && (
        <Dialog title={t("Folders")} onClose={() => setDialog(null)}>
          <FolderTree tree={tree} current={trashView ? null : folderId} onOpen={go} />
        </Dialog>
      )}
      {dialog?.kind === "newFolder" && listing.data && (
        <NameDialog
          title={t("New folder")}
          label={t("Name of the new folder in “{name}”", { name: listing.data.folder.name })}
          confirmLabel={t("Create folder")}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const r = await cc<{ folder: { id: string; name: string } }>("/storage/folders", { method: "POST", body: { parentId: folderId, name } });
            setDialog(null);
            ok(t("Folder “{name}” was created.", { name: r.folder.name }));
            refresh();
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <NameDialog
          title={dialog.type === "file" ? t("Rename file") : t("Rename folder")}
          label={t("New name")}
          initial={dialog.name}
          hint={dialog.type === "file" ? t("The extension (e.g. .pdf) stays the same.") : undefined}
          confirmLabel={t("Rename")}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            await cc(`/storage/${dialog.type === "file" ? "files" : "folders"}/${dialog.id}`, { method: "PATCH", body: { name } });
            setDialog(null);
            ok(t("The name was changed."));
            refresh();
            if (dialog.type === "file") info.reload();
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <MoveDialog
          title={t("Move “{name}”", { name: dialog.name })}
          area={dialog.area}
          companyId={dialog.companyId}
          isOwner={isOwner}
          currentFolderId={dialog.fromId}
          blockedFolderId={dialog.type === "folder" ? dialog.id : undefined}
          onClose={() => setDialog(null)}
          onSubmit={async (target) => {
            if (dialog.type === "file") await cc(`/storage/files/${dialog.id}/move`, { method: "POST", body: { folderId: target } });
            else await cc(`/storage/folders/${dialog.id}/move`, { method: "POST", body: { parentId: target } });
            setDialog(null);
            setSelected(null);
            ok(t("“{name}” was moved.", { name: dialog.name }));
            refresh();
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title={dialog.type === "file" ? t("Delete file?") : t("Delete folder?")}
          confirmLabel={t("Move to trash")}
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await cc(`/storage/${dialog.type === "file" ? "files" : "folders"}/${dialog.id}`, { method: "DELETE" });
            setDialog(null);
            setSelected(null);
            ok(t("“{name}” is now in the trash. You can restore it from there.", { name: dialog.name }));
            refresh();
          }}
        >
          <p>
            <strong>{dialog.name}</strong> {t("goes to the trash")}{dialog.type === "folder" ? t(", with everything in it") : ""}{t(". It can then no longer be opened, but you can restore it. Only the owner can erase it for good.")}
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === "folder" && (
        <Dialog title={dialog.folder.name} onClose={() => setDialog(null)}>
          <FolderInfo
            folder={dialog.folder}
            canWrite={canWrite}
            onOpen={() => go(dialog.folder.id)}
            onRename={() => setDialog({ kind: "rename", type: "folder", id: dialog.folder.id, name: dialog.folder.name })}
            onMove={() => setDialog({ kind: "move", type: "folder", id: dialog.folder.id, name: dialog.folder.name, area: dialog.folder.area, companyId: dialog.folder.companyId, fromId: folderId })}
            onDelete={() => setDialog({ kind: "delete", type: "folder", id: dialog.folder.id, name: dialog.folder.name })}
          />
        </Dialog>
      )}
      {dialog?.kind === "image" && (
        <Dialog title={dialog.file.name} onClose={() => setDialog(null)} wide footer={<Btn onClick={() => download(dialog.file)}><Icon name="download" /> {t("Download")}</Btn>}>
          <img src={contentUrl(dialog.file.id)} alt={dialog.file.name} className="mx-auto max-h-[60dvh] max-w-full rounded-md border border-slate-200 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] [background-size:16px_16px] object-contain" />
        </Dialog>
      )}
      {dialog?.kind === "text" && <TextPreview file={dialog.file} onClose={() => setDialog(null)} onDownload={download} />}
      {dialog?.kind === "purge" && (
        <ConfirmDialog
          title={t("Delete for good?")}
          confirmLabel={t("Delete for good")}
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await cc("/storage/trash/purge", { method: "POST", body: { type: dialog.item.type, id: dialog.item.id } });
            setDialog(null);
            ok(t("“{name}” was erased for good.", { name: dialog.item.name }));
            refresh();
          }}
        >
          <p>
            <strong>{dialog.item.name}</strong> {t("will be erased for good. You can")} <strong>{t("not")}</strong> {t("undo this.")}
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === "emptyTrash" && (
        <ConfirmDialog
          title={t("Empty the trash?")}
          confirmLabel={t("Erase everything for good")}
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const r = await cc<{ files: number }>("/storage/trash/empty", { method: "POST", body: { confirm: true } });
            setDialog(null);
            ok(t("The trash is empty ({files} files erased).", { files: r.files }));
            refresh();
          }}
        >
          <p>
            {t("Everything in the trash will be erased for good. You can")} <strong>{t("not")}</strong> {t("undo this.")}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/* -------------------------------- pieces -------------------------------- */

function UsageMeter({ usage }: { usage: StorageConfig["usage"] }) {
  const pct = Math.min(100, Math.round((usage.usedBytes / Math.max(1, usage.limitBytes)) * 100));
  const tone = pct >= 95 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-brand-500";
  return (
    <div className="w-56 max-w-full text-right" title={usage.trashBytes ? t("{files} files, of which {size} in the trash", { files: usage.files, size: formatBytes(usage.trashBytes) }) : t("{files} files", { files: usage.files })}>
      <p className="text-[11px] text-slate-500">
        {t("Storage:")} <span className="font-semibold text-slate-700">{formatBytes(usage.usedBytes)}</span> {t("of")} {formatBytes(usage.limitBytes)}
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={t("Storage used")} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500";
const meta = (f: FileDto) => `${GROUP_STYLE[f.group].label} · ${formatBytes(f.size)}`;

function FolderContent({
  data,
  mode,
  selected,
  onFolder,
  onFolderMenu,
  onSelect,
  onOpen,
  filtered,
}: {
  data: Listing;
  mode: "list" | "grid";
  selected: string | null;
  onFolder: (id: string) => void;
  onFolderMenu: (f: FolderEntry) => void;
  onSelect: (f: FileDto) => void;
  onOpen: (f: FileDto) => void;
  filtered: boolean;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const full = width >= 720; // room for the extra columns (type, size, who, date)
  const cols = full ? "grid-cols-[2.5rem_minmax(0,1fr)_8rem_5rem_9rem_9rem]" : "grid-cols-[2.5rem_minmax(0,1fr)]";
  const empty = data.folders.length === 0 && data.files.length === 0;
  // one wrapper in every mode, so the width is always measured
  const wrap = (node: React.ReactNode) => <div ref={ref}>{node}</div>;
  if (empty) {
    return wrap(
      <div className="grid place-items-center gap-1 p-10 text-center">
        <FolderBadge size="lg" />
        <p className="mt-2 text-sm font-semibold text-slate-700">{filtered ? t("No files of this type in this folder") : t("This folder is still empty")}</p>
        <p className="max-w-sm text-xs text-slate-500">{data.folder.canWrite ? t("Drag files here, or click Upload. With New folder you make a subfolder.") : t("You can look in this folder but not add anything.")}</p>
      </div>,
    );
  }
  if (mode === "grid") {
    return wrap(
      <ul className={`grid grid-cols-2 gap-3 p-3 ${full ? "grid-cols-3 xl:grid-cols-4" : "sm:grid-cols-3"}`}>
        {data.folders.map((f) => (
          <li key={f.id} className="relative">
            <button type="button" onClick={() => onFolder(f.id)} className={`flex w-full flex-col items-start gap-2 rounded-lg border border-slate-200 p-3 text-left hover:border-brand-300 hover:bg-brand-50/40 ${FOCUS}`}>
              <FolderBadge locked={f.system} size="lg" />
              <span className="line-clamp-2 w-full break-words text-[13px] font-semibold text-slate-900">{f.name}</span>
              <span className="text-[11px] text-slate-500">{folderCounts(f)}</span>
            </button>
            <MoreButton label={t("Actions for folder {name}", { name: f.name })} onClick={() => onFolderMenu(f)} className="absolute right-1 top-1" />
          </li>
        ))}
        {data.files.map((f) => (
          <li key={f.id} className="relative">
            <button type="button" onClick={() => onSelect(f)} onDoubleClick={() => onOpen(f)} aria-pressed={selected === f.id} className={`flex w-full flex-col items-start gap-2 rounded-lg border p-3 text-left hover:border-brand-300 hover:bg-brand-50/40 ${FOCUS} ${selected === f.id ? "border-brand-500 bg-brand-50" : "border-slate-200"}`}>
              {f.isImage && f.size <= 1_500_000 ? (
                <img src={contentUrl(f.id)} alt="" loading="lazy" className="h-14 w-14 rounded-lg border border-slate-200 bg-slate-50 object-contain" />
              ) : (
                <TypeBadge ext={f.ext} group={f.group} size="lg" />
              )}
              <span className="line-clamp-2 w-full break-words text-[13px] font-semibold text-slate-900">{f.name}</span>
              <span className="text-[11px] text-slate-500">{meta(f)}</span>
            </button>
            <MoreButton label={t("Details of {name}", { name: f.name })} onClick={() => onSelect(f)} className="absolute right-1 top-1" />
          </li>
        ))}
      </ul>,
    );
  }
  return wrap(
    <>
      {full && (
        <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_8rem_5rem_9rem_9rem_2.75rem] gap-3 border-b border-slate-200 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <span />
          <span>{t("Name")}</span>
          <span>{t("Type")}</span>
          <span className="text-right">{t("Size")}</span>
          <span>{t("By")}</span>
          <span>{t("Date")}</span>
          <span />
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {data.folders.map((f) => (
          <li key={f.id} className="flex items-center">
            <button type="button" onClick={() => onFolder(f.id)} className={`grid min-h-[56px] min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left hover:bg-slate-50 ${FOCUS} ${cols}`}>
              <FolderBadge locked={f.system} />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-slate-900">{f.name}</span>
                {!full && <span className="block truncate text-xs text-slate-500">{folderCounts(f)}</span>}
              </span>
              {full && (
                <>
                  <span className="text-xs text-slate-500">{t("Folder")} {f.area !== "general" && f.area !== "company" ? <Badge tone="slate">{AREA_LABEL[f.area]}</Badge> : null}</span>
                  <span className="text-right text-xs tabular-nums text-slate-500">{f.fileCount ? formatBytes(f.size) : ""}</span>
                  <span className="truncate text-xs text-slate-500">{folderCounts(f)}</span>
                  <span />
                </>
              )}
            </button>
            <MoreButton label={t("Actions for folder {name}", { name: f.name })} onClick={() => onFolderMenu(f)} className="mr-2" />
          </li>
        ))}
        {data.files.map((f) => (
          <li key={f.id} className={`flex items-center ${selected === f.id ? "bg-brand-50" : ""}`}>
            <button type="button" onClick={() => onSelect(f)} onDoubleClick={() => onOpen(f)} aria-pressed={selected === f.id} className={`grid min-h-[56px] min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left hover:bg-slate-50 ${FOCUS} ${cols}`}>
              <TypeBadge ext={f.ext} group={f.group} />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-slate-900">{f.name}</span>
                {!full && (
                  <span className="block truncate text-xs text-slate-500">
                    {meta(f)} · {fmtWhen(f.createdAt)}
                  </span>
                )}
              </span>
              {full && (
                <>
                  <span className="text-xs text-slate-500">{GROUP_STYLE[f.group].label}</span>
                  <span className="text-right text-xs tabular-nums text-slate-500">{formatBytes(f.size)}</span>
                  <span className="truncate text-xs text-slate-500">{f.uploadedBy ?? "—"}</span>
                  <span className="truncate text-xs text-slate-500">{fmtWhen(f.createdAt)}</span>
                </>
              )}
            </button>
            <MoreButton label={t("Details of {name}", { name: f.name })} onClick={() => onSelect(f)} className="mr-2" />
          </li>
        ))}
      </ul>
    </>,
  );
}

const folderCounts = (f: FolderEntry): string => {
  const parts: string[] = [];
  if (f.folderCount) parts.push(f.folderCount === 1 ? t("1 folder") : t("{n} folders", { n: f.folderCount }));
  if (f.fileCount) parts.push(f.fileCount === 1 ? t("1 file") : t("{n} files", { n: f.fileCount }));
  return parts.join(" · ") || t("Empty");
};

function MoreButton({ label, onClick, className = "" }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={`grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 ${FOCUS} ${className}`}>
      <Icon name="more" className="h-5 w-5" />
    </button>
  );
}

function FolderInfo({ folder, canWrite, onOpen, onRename, onMove, onDelete }: { folder: FolderEntry; canWrite: boolean; onOpen: () => void; onRename: () => void; onMove: () => void; onDelete: () => void }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <FolderBadge locked={folder.system} size="lg" />
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-slate-900">{folder.name}</p>
          <p className="text-xs text-slate-500">{folderCounts(folder)}</p>
        </div>
      </div>
      <dl className="space-y-2 text-[13px]">
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t("Who can open this?")}</dt>
          <dd className="text-slate-800">{AREA_WHO[folder.area]}</dd>
        </div>
        {folder.system && (
          <div>
            <dt className="text-xs font-semibold text-slate-500">{t("Fixed folder")}</dt>
            <dd className="text-slate-800">{t("This folder belongs to VIBIN itself. You cannot rename, move or delete it. You can manage what is in it.")}</dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={onOpen}>
          <Icon name="folder" /> {t("Open")}
        </Btn>
        {!folder.system && canWrite && (
          <>
            <Btn onClick={onRename}>
              <Icon name="edit" /> {t("Rename")}
            </Btn>
            <Btn onClick={onMove}>
              <Icon name="move" /> {t("Move")}
            </Btn>
            <Btn variant="danger" onClick={onDelete}>
              <Icon name="trash" /> {t("Delete")}
            </Btn>
          </>
        )}
      </div>
    </div>
  );
}

function DetailsPanel({ info, loading, error, onClose, ...rest }: { info: FileInfo | null; loading: boolean; error: string | null; onClose: () => void } & Omit<DetailsBodyProps, "info">) {
  return (
    <Panel
      title="Details"
      right={
        <button type="button" onClick={onClose} aria-label={t("Close details")} className="grid h-8 w-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100">
          <Icon name="close" />
        </button>
      }
    >
      {loading && !info ? <Loading label={t("Loading…")} /> : error ? <ErrorNote message={error} /> : info ? <DetailsBody info={info} {...rest} /> : null}
    </Panel>
  );
}

interface DetailsBodyProps {
  info: FileInfo;
  onOpen: (f: FileDto) => void;
  onDownload: (f: FileDto) => void;
  onRename: (f: FileDto) => void;
  onMove: (i: FileInfo) => void;
  onDelete: (f: FileDto) => void;
  onFolder: (id: string) => void;
  onNote: (id: string, note: string) => Promise<void>;
}

function DetailsBody({ info, onOpen, onDownload, onRename, onMove, onDelete, onFolder, onNote }: DetailsBodyProps) {
  const f = info.file;
  const [note, setNote] = useState(f.note);
  const [saving, setSaving] = useState(false);
  useEffect(() => setNote(f.note), [f.id, f.note]);
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        {f.isImage && f.size <= 3_000_000 ? <img src={contentUrl(f.id)} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain" /> : <TypeBadge ext={f.ext} group={f.group} size="lg" />}
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-slate-900">{f.name}</p>
          <p className="text-xs text-slate-500">
            {GROUP_STYLE[f.group].label} · {formatBytes(f.size)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={() => onOpen(f)}>
          <Icon name="eye" /> {f.canPreview || f.isImage ? t("Open") : t("Download")}
        </Btn>
        {(f.canPreview || f.isImage) && (
          <Btn onClick={() => onDownload(f)}>
            <Icon name="download" /> {t("Download")}
          </Btn>
        )}
        {info.canWrite && (
          <>
            <Btn onClick={() => onRename(f)}>
              <Icon name="edit" /> {t("Rename")}
            </Btn>
            <Btn onClick={() => onMove(info)}>
              <Icon name="move" /> {t("Move")}
            </Btn>
            <Btn variant="danger" onClick={() => onDelete(f)}>
              <Icon name="trash" /> {t("Delete")}
            </Btn>
          </>
        )}
      </div>
      <dl className="space-y-2 text-[13px]">
        <Row label={t("Is in")}>
          <span className="flex flex-wrap items-center gap-x-1">
            {info.path.map((c, i) => (
              <span key={c.id} className="inline-flex items-center gap-1">
                {i > 0 && <span className="text-slate-300">/</span>}
                <button type="button" onClick={() => onFolder(c.id)} className="rounded text-brand-700 hover:underline">
                  {c.name}
                </button>
              </span>
            ))}
          </span>
        </Row>
        <Row label={t("Added by")}>{f.uploadedBy ?? "—"}</Row>
        <Row label={t("Added on")}>{fmtWhen(f.createdAt)}</Row>
        {f.updatedAt !== f.createdAt && <Row label={t("Last changed")}>{fmtWhen(f.updatedAt)}</Row>}
        <Row label={t("Who can open this?")}>{AREA_WHO[info.folder.area]}</Row>
        <Row label={t("Fingerprint (SHA-256)")}>
          <code className="break-all text-[11px] text-slate-600" title={f.sha256}>
            {f.sha256.slice(0, 16)}…
          </code>
        </Row>
      </dl>
      <div>
        <label htmlFor="file-note" className="mb-1 block text-xs font-semibold text-slate-500">
          {t("Note")}
        </label>
        <textarea id="file-note" value={note} onChange={(e) => setNote(e.target.value)} readOnly={!info.canWrite} maxLength={500} rows={3} className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-[13px] read-only:bg-slate-50" placeholder={info.canWrite ? t("E.g. what this file is for…") : ""} />
        {info.canWrite && note !== f.note && (
          <Btn
            className="mt-1.5"
            loading={saving}
            onClick={async () => {
              setSaving(true);
              await onNote(f.id, note);
              setSaving(false);
            }}
          >
            {t("Save note")}
          </Btn>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="break-words text-slate-800">{children}</dd>
    </div>
  );
}

function UploadPanel({ uploads, onOpenFolder }: { uploads: ReturnType<typeof useUploads>; onOpenFolder: (id: string) => void }) {
  const done = uploads.items.filter((i) => i.status === "done").length;
  return (
    <Panel
      title={uploads.working ? t("Uploading… ({done} of {items} done)", { done, items: uploads.items.length }) : t("Upload finished: {done} of {items} succeeded", { done, items: uploads.items.length })}
      right={
        !uploads.working ? (
          <Btn variant="ghost" onClick={uploads.clearFinished}>
            {t("Clear the list")}
          </Btn>
        ) : null
      }
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-slate-100" aria-live="polite">
        {uploads.items.map((i) => (
          <UploadRow key={i.key} item={i} onKeep={() => uploads.keepBoth(i.key)} onDismiss={() => uploads.dismiss(i.key)} onFolder={() => onOpenFolder(i.folderId)} />
        ))}
      </ul>
    </Panel>
  );
}

function UploadRow({ item, onKeep, onDismiss, onFolder }: { item: UploadItem; onKeep: () => void; onDismiss: () => void; onFolder: () => void }) {
  const pct = Math.round(item.progress * 100);
  const finished = item.status !== "up" && item.status !== "wait";
  return (
    <li className="px-4 py-2.5 text-[13px]">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold text-slate-900">{item.file.name}</p>
          <p className="text-xs text-slate-500">
            {formatBytes(item.file.size)} → {item.folderName}
          </p>
        </div>
        {finished && (
          <button type="button" onClick={onDismiss} aria-label={t("Remove {name} from the list", { name: item.file.name })} className="-mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <Icon name="close" />
          </button>
        )}
      </div>
      {item.status === "up" && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={t("Uploading {name}", { name: item.file.name })} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {item.status === "wait" && <Badge>{t("In the queue")}</Badge>}
        {item.status === "up" && <Badge tone="blue">{pct}%</Badge>}
        {item.status === "done" && (
          <>
            <Badge tone="green">{t("Done")}</Badge>
            {item.savedAs && <span className="min-w-0 break-words text-xs text-slate-500">{t("saved as “")}{item.savedAs}”</span>}
            <Btn variant="ghost" onClick={onFolder}>
              {t("Open folder")}
            </Btn>
          </>
        )}
        {item.status === "error" && <span className="min-w-0 break-words text-xs font-medium text-rose-700">{item.message}</span>}
        {item.status === "exists" && (
          <>
            <span className="text-xs font-medium text-amber-700">{t("Already exists.")}</span>
            <Btn onClick={onKeep}>{t("Keep both")}</Btn>
          </>
        )}
      </div>
    </li>
  );
}

function SearchResults({ q, data, loading, error, onFolder, onFile }: { q: string; data: SearchResp | null; loading: boolean; error: string | null; onFolder: (id: string) => void; onFile: (f: SearchFile) => void }) {
  if (loading && !data) return <div className="p-6"><Loading label={t("Search…")} /></div>;
  if (error) return <div className="p-6"><ErrorNote message={error} /></div>;
  const none = !data || (data.files.length === 0 && data.folders.length === 0);
  return (
    <div>
      <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-500">
        {t("Search results for")} <strong className="text-slate-800">“{q}”</strong> {t("in all folders you have access to")}
      </p>
      {none ? (
        <p className="p-8 text-center text-sm text-slate-500">{t("Nothing found. Check the spelling, or choose “All types”.")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {data!.folders.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onFolder(f.id)} className="grid min-h-[56px] w-full grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                <FolderBadge />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{f.name}</span>
                  <span className="block truncate text-xs text-slate-500">{t("Folder ·")} {f.folderPath || "VIBIN"}</span>
                </span>
              </button>
            </li>
          ))}
          {data!.files.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onFile(f)} className="grid min-h-[56px] w-full grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                <TypeBadge ext={f.ext} group={f.group} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{f.name}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {meta(f)} · {f.folderPath}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TrashList({ data, loading, error, isOwner, onRestore, onPurge, onEmpty }: { data: { items: TrashItem[] } | null; loading: boolean; error: string | null; isOwner: boolean; onRestore: (i: TrashItem) => Promise<void>; onPurge: (i: TrashItem) => void; onEmpty: () => void }) {
  if (loading && !data) return <div className="p-6"><Loading label={t("Loading trash…")} /></div>;
  if (error) return <div className="p-6"><ErrorNote message={error} /></div>;
  const items = data?.items ?? [];
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2">
        <p className="text-xs text-slate-500">{t("Deleted files and folders. Restore them, or (owner only) erase them for good.")}</p>
        {isOwner && items.length > 0 && (
          <Btn variant="danger" onClick={onEmpty}>
            {t("Empty the trash")}
          </Btn>
        )}
      </div>
      {items.length === 0 ? (
        <p className="p-10 text-center text-sm text-slate-500">{t("The trash is empty.")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((i) => (
            <li key={`${i.type}-${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-[13px] font-semibold text-slate-900">
                  {i.type === "folder" ? "📁 " : ""}
                  {i.name}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {t("Was in")} {i.from || "VIBIN"} {t("· deleted by")} {i.deletedBy ?? t("unknown")} op {fmtWhen(i.deletedAt)}
                  {i.size != null ? ` · ${formatBytes(i.size)}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                {i.canWrite && (
                  <Btn onClick={() => void onRestore(i)}>
                    <Icon name="restore" /> {t("Restore")}
                  </Btn>
                )}
                {isOwner && (
                  <Btn variant="danger" onClick={() => onPurge(i)}>
                    {t("Erase for good")}
                  </Btn>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TextPreview({ file, onClose, onDownload }: { file: FileDto; onClose: () => void; onDownload: (f: FileDto) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(contentUrl(file.id, true), { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new AdminApiError(r.status, "error", t("The file could not be opened."));
        return r.text();
      })
      .then((body) => live && setText(body.length > 100_000 ? `${body.slice(0, 100_000)}\n\n${t("… (only the beginning is shown; download the file for the rest)")}` : body))
      .catch((e) => live && setErr(errText(e)));
    return () => {
      live = false;
    };
  }, [file.id]);
  return (
    <Dialog title={file.name} onClose={onClose} wide footer={<Btn onClick={() => onDownload(file)}><Icon name="download" /> {t("Download")}</Btn>}>
      {err ? <ErrorNote message={err} /> : text === null ? <Loading label={t("Loading…")} /> : <pre className="whitespace-pre-wrap break-words rounded-md bg-slate-50 p-3 font-mono text-xs text-slate-800">{text}</pre>}
    </Dialog>
  );
}
