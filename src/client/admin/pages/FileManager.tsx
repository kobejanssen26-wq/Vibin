import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FILE_LEVELS, type FileLevel } from "@shared/constants";
import { cc } from "../api";
import { AdminApiError } from "../api";
import { Badge, Btn, ErrorNote, Loading, PageTitle, Panel } from "../ui";
import { kindFor } from "./language";

/**
 * File Manager: browse the project (the GitHub repository), open a file, edit it in a CodeMirror
 * editor and save it as a commit. Everything that matters is enforced on the server (permissions,
 * path validation, protected files); this page only presents it.
 *
 * `mode="documents"` is the same screen limited to the Documents folder (letters, contracts, policy texts):
 * it needs `documents.read` instead of `files.read`, and offers "New document".
 */
const CodeEditor = lazy(() => import("./CodeEditor"));

interface Entry {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
  /** Files only: who may change it (1 = only the owner, 2 = + beheerders, 3 = + developers) and whether YOU may. */
  writeLevel?: FileLevel;
  canChange?: boolean;
}

/** "Owner only" / "Owner + administrators" / … for a level. */
const whoMayChange = (level: FileLevel | undefined) => FILE_LEVELS.find((l) => l.level === level)?.who ?? "";
interface Config {
  configured: boolean;
  /** Why it can't run even though a token exists (e.g. it was pointed at the live branch). */
  problem?: string | null;
  repo: string | null;
  branch: string | null;
  /** Owner only: GitHub page where the review branch is compared with the live branch and merged. */
  reviewUrl?: string | null;
  role?: string | null;
  canWrite: boolean;
  canReadFiles?: boolean;
  canReadDocuments?: boolean;
  canCreateDocuments?: boolean;
  documentsRoot?: string;
  maxEditBytes: number;
}
interface OpenFile {
  path: string;
  name: string;
  kind: "text" | "binary" | "too_large";
  sha: string;
  size: number;
  content: string | null;
  readLevel: FileLevel;
  writeLevel: FileLevel;
  canEdit: boolean;
  branch: string;
  /** false until the first save: the file shown is read from the live branch. */
  branchExists?: boolean;
  viewing?: string;
}
interface DirState {
  entries?: Entry[];
  loading?: boolean;
  error?: string;
}

const errText = (e: unknown) =>
  e instanceof AdminApiError || e instanceof Error ? e.message : "Something went wrong.";

const DISCARD = "You have unsaved changes in this file. Discard them?";

export function FileManager({ mode = "files" }: { mode?: "files" | "documents" }) {
  const docs = mode === "documents";
  const rootPath = docs ? "documents" : "";
  const title = docs ? "Documents" : "File Manager";
  const [config, setConfig] = useState<Config | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [tree, setTree] = useState<Record<string, DirState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([rootPath]));
  const [creating, setCreating] = useState(false);
  const [file, setFile] = useState<OpenFile | null>(null);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string; reload?: boolean } | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [explorerOpen, setExplorerOpen] = useState(false);

  const dirty = file?.kind === "text" && text !== saved;
  const dirtyRef = useRef(false);
  dirtyRef.current = !!dirty;

  /* ------------------------------ tree loading ----------------------------- */
  const loadDir = useCallback(async (path: string) => {
    setTree((t) => ({ ...t, [path]: { ...t[path], loading: true, error: undefined } }));
    try {
      const r = await cc<{ entries: Entry[] }>(`/files/list?path=${encodeURIComponent(path)}`);
      setTree((t) => ({ ...t, [path]: { entries: r.entries } }));
    } catch (e) {
      setTree((t) => ({ ...t, [path]: { error: errText(e) } }));
    }
  }, []);

  useEffect(() => {
    cc<Config>("/files/config")
      .then((c) => {
        setConfig(c);
        if (c.configured) void loadDir(rootPath);
      })
      .catch((e) => setConfigError(errText(e)));
  }, [loadDir, rootPath]);

  const toggleDir = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else {
        next.add(path);
        if (!tree[path]?.entries) void loadDir(path);
      }
      return next;
    });
  };

  /* ------------------------------ open / save ------------------------------ */
  const openFile = useCallback(
    async (path: string) => {
      if (dirtyRef.current && !window.confirm(DISCARD)) return;
      setOpening(path);
      setNotice(null);
      try {
        const f = await cc<OpenFile>(`/files/read?path=${encodeURIComponent(path)}`);
        setFile(f);
        setText(f.content ?? "");
        setSaved(f.content ?? "");
        setCursor({ line: 1, col: 1 });
        setEditorKey((k) => k + 1);
        setExplorerOpen(false);
      } catch (e) {
        setNotice({ tone: "error", text: errText(e) });
      } finally {
        setOpening(null);
      }
    },
    [],
  );

  const save = useCallback(async () => {
    if (!file || !file.canEdit || file.kind !== "text" || saving || text === saved) return;
    setSaving(true);
    setNotice(null);
    try {
      const r = await cc<{ sha: string; commit: { sha: string; url: string | null } }>("/files/write", {
        method: "PUT",
        body: { path: file.path, content: text, sha: file.sha },
      });
      setFile((f) => (f ? { ...f, sha: r.sha } : f));
      setSaved(text);
      setNotice({
        tone: "ok",
        text: `Saved to the review branch ${file.branch} (commit ${r.commit.sha.slice(0, 7)}). It is NOT live: the owner reviews and merges it on GitHub first.`,
      });
      setFile((f) => (f ? { ...f, branchExists: true, viewing: f.branch } : f));
    } catch (e) {
      const conflict = e instanceof AdminApiError && e.status === 409;
      setNotice({ tone: "error", text: errText(e), reload: conflict });
    } finally {
      setSaving(false);
    }
  }, [file, saving, text, saved]);

  const reload = useCallback(async () => {
    if (!file) return;
    if (dirtyRef.current && !window.confirm(DISCARD)) return;
    setText(saved); // so openFile doesn't ask twice
    dirtyRef.current = false;
    await openFile(file.path);
  }, [file, saved, openFile]);

  /* ------------------------ unsaved-changes protection --------------------- */
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    // In-app navigation (sidebar links etc.): ask before leaving with unsaved edits.
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      if (a.pathname === window.location.pathname) return;
      if (!window.confirm(DISCARD)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !e.defaultPrevented) {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  const saveRef = useRef(save);
  saveRef.current = save;

  const lang = useMemo(() => (file ? kindFor(file.name).label : ""), [file]);

  /* --------------------------------- render -------------------------------- */
  if (configError) return <ErrorNote message={configError} />;
  if (!config) return <Loading label={docs ? "Loading documents…" : "Loading File Manager…"} />;

  if (!config.configured) {
    return (
      <>
        <PageTitle title={title} />
        <Panel
          title="Koppel de bestanden (eenmalig, ±5 minuten)"
          subtitle="De File Manager en de Documents-pagina lezen de bestanden uit GitHub. Zolang die koppeling er niet is, is hier niets te zien."
        >
          <div className="space-y-3 text-[13px] leading-relaxed text-slate-700">
            {config.problem && (
              <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                {config.problem}
              </p>
            )}
            <p>
              Waarom? VIBIN draait op Cloudflare en heeft zelf geen mappen: alle bestanden van de site (en de map met documenten) staan op
              GitHub. Met een persoonlijk <b>token</b> (een soort sleuteltje) mag deze pagina ze lezen en aanpassen. Alleen de
              eigenaar kan dit instellen.
            </p>
            <ol className="list-decimal space-y-3 pl-5">
              <li>
                <b>Maak een token op GitHub.</b>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-600">
                  <li>
                    Log in op <b>github.com</b>, klik rechtsboven op je profielfoto en kies <b>Settings</b>.
                  </li>
                  <li>
                    Helemaal onderaan in het linkermenu: <b>Developer settings</b> → <b>Personal access tokens</b> →{" "}
                    <b>Fine-grained tokens</b> → <b>Generate new token</b>.
                  </li>
                  <li>
                    Naam: <b>VIBIN</b>. Bij <b>Expiration</b> kies je bv. 1 jaar.
                  </li>
                  <li>
                    Bij <b>Repository access</b> kies je <b>Only select repositories</b> en selecteer je <b>Vibin</b>.
                  </li>
                  <li>
                    Bij <b>Permissions</b> → <b>Repository permissions</b> → <b>Contents</b> kies je <b>Read and write</b>. Laat al het
                    andere op "No access".
                  </li>
                  <li>
                    Klik <b>Generate token</b> en <b>kopieer</b> het token (je ziet het maar één keer).
                  </li>
                </ul>
              </li>
              <li>
                <b>Zet het token in Cloudflare.</b>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-600">
                  <li>
                    Ga naar <b>dash.cloudflare.com</b> → <b>Workers &amp; Pages</b> → klik op <b>vibin</b> → <b>Settings</b> →{" "}
                    <b>Variables and Secrets</b> → <b>Add</b>.
                  </li>
                  <li>
                    Type: <b>Secret</b> (niet "Text"). Naam:{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">GITHUB_TOKEN</code> (precies zo). Waarde: plak het
                    token. Klik <b>Deploy</b>.
                  </li>
                </ul>
              </li>
              <li>
                <b>Ververs deze pagina.</b> Je ziet nu de mappen en bestanden.
              </li>
            </ol>
            <p className="rounded-md bg-slate-50 px-3 py-2 text-slate-600">
              <b>Let op:</b> plak het token nergens anders (niet in een e-mail of chat). Het blijft op de server en gaat nooit naar de browser.
              Wijzigingen die je hier opslaat komen op een aparte tak (
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">{config.branch ?? "admin-edits"}</code>
              ) en gaan <b>nooit rechtstreeks live</b>.
            </p>
            <p className="text-xs text-slate-500">
              For developers: the same thing is{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">npx wrangler secret put GITHUB_TOKEN</code>;{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">GITHUB_REPO</code> and{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">GITHUB_BRANCH</code> (a review branch, never{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">main</code>) are plain vars in{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">wrangler.jsonc</code>. Only the owner can connect GitHub; everyone else:
              ask the owner.
            </p>
          </div>
        </Panel>
      </>
    );
  }

  const root = tree[rootPath];

  const explorer = (
    <div className="flex h-full min-h-0 flex-col bg-[#252526] text-[13px] text-slate-300">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <span className="truncate">{docs ? "documents/" : config.repo}</span>
        <button
          className="rounded px-1.5 py-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
          onClick={() => void loadDir(rootPath)}
          title="Refresh"
          aria-label="Refresh file list"
        >
          ↻
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1" role="tree" aria-label={docs ? "Documents" : "Project files"}>
        {root?.loading && !root.entries && <p className="px-3 py-2 text-slate-500">Loading…</p>}
        {root?.error && <p className="px-3 py-2 text-rose-300">{root.error}</p>}
        {root?.entries?.map((e) => (
          <TreeNode
            key={e.path}
            entry={e}
            depth={0}
            tree={tree}
            expanded={expanded}
            activePath={file?.path ?? null}
            opening={opening}
            onToggle={toggleDir}
            onOpen={openFile}
          />
        ))}
      </div>
    </div>
  );

  return (
    <>
      <PageTitle
        title={title}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="slate">Review branch: {config.branch}</Badge>
            {docs
              ? !config.canCreateDocuments && <Badge tone="amber">View only</Badge>
              : !config.canWrite && <Badge tone="amber">View only</Badge>}
            {docs && config.canCreateDocuments && (
              <Btn variant="primary" className="!py-1 !text-xs" onClick={() => setCreating((v) => !v)}>
                {creating ? "Cancel" : "New document"}
              </Btn>
            )}
            {config.reviewUrl && (
              <a
                href={config.reviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
              >
                Review &amp; merge on GitHub
              </a>
            )}
          </div>
        }
      />
      {docs && creating && (
        <NewDocument
          open={file}
          text={text}
          onCancel={() => setCreating(false)}
          onCreated={async (path) => {
            setCreating(false);
            const parent = path.split("/").slice(0, -1).join("/");
            // refresh the folder the new file landed in (and the ones above it, in case a folder was created)
            const chain = parent.split("/").reduce<string[]>((acc, seg) => [...acc, acc.length ? `${acc[acc.length - 1]}/${seg}` : seg], []);
            for (const dir of chain) await loadDir(dir);
            setExpanded((prev) => new Set([...prev, ...chain]));
            await openFile(path);
          }}
        />
      )}
      <div className="flex h-[calc(100vh-10rem)] min-h-[440px] overflow-hidden rounded-lg border border-slate-700 bg-[#1e1e1e] shadow-sm">
        {/* explorer: always visible on large screens, a drawer on small ones */}
        <aside className="hidden w-64 shrink-0 border-r border-black/40 lg:block">{explorer}</aside>
        {explorerOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button className="absolute inset-0 bg-black/50" aria-label="Close file list" onClick={() => setExplorerOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">{explorer}</div>
          </div>
        )}

        <section className="flex min-w-0 flex-1 flex-col">
          {/* tab / toolbar */}
          <div className="flex items-center gap-2 border-b border-black/40 bg-[#2d2d2d] px-2 py-1.5 text-[13px] text-slate-200">
            <button
              className="rounded px-2 py-1 text-slate-300 hover:bg-white/10 lg:hidden"
              onClick={() => setExplorerOpen(true)}
              aria-label="Open file list"
            >
              ☰ Files
            </button>
            {file ? (
              <>
                <span className="flex min-w-0 items-center gap-1.5 rounded-t bg-[#1e1e1e] px-3 py-1" title={file.path}>
                  <span className="truncate font-medium">{file.name}</span>
                  {dirty && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" title="Unsaved changes" aria-label="Unsaved changes" />
                  )}
                </span>
                <span className="hidden min-w-0 truncate text-xs text-slate-400 md:inline">{file.path}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1.5">
                  <span
                    className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-slate-300 sm:inline"
                    title="Who may change this file. The owner sets this under File access."
                  >
                    Editable by: {whoMayChange(file.writeLevel)}
                  </span>
                  {file.kind === "text" && file.canEdit ? (
                    <Btn variant="primary" className="!py-1 !text-xs" disabled={!dirty} loading={saving} onClick={() => void save()}>
                      Save
                    </Btn>
                  ) : (
                    <Badge tone="amber">Read-only</Badge>
                  )}
                  <Btn variant="ghost" className="!py-1 !text-xs !text-slate-300 hover:!bg-white/10" onClick={() => void reload()}>
                    Reload
                  </Btn>
                </span>
              </>
            ) : (
              <span className="px-2 text-xs text-slate-400">No file open</span>
            )}
          </div>

          {notice && (
            <div
              role={notice.tone === "error" ? "alert" : "status"}
              className={`flex items-center justify-between gap-3 px-3 py-1.5 text-xs ${
                notice.tone === "ok" ? "bg-emerald-900/60 text-emerald-100" : "bg-rose-900/70 text-rose-100"
              }`}
            >
              <span>{notice.text}</span>
              <span className="flex shrink-0 gap-2">
                {notice.reload && (
                  <button className="font-semibold underline" onClick={() => void reload()}>
                    Reload file
                  </button>
                )}
                <button aria-label="Dismiss" className="opacity-70 hover:opacity-100" onClick={() => setNotice(null)}>
                  ✕
                </button>
              </span>
            </div>
          )}

          {/* editor area */}
          <div className="relative min-h-0 flex-1">
            {opening && (
              <div className="absolute inset-0 z-10 grid place-items-center bg-[#1e1e1e]/70 text-sm text-slate-300">Opening…</div>
            )}
            {!file && (
              <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-400">
                <div>
                  <p className="text-base font-semibold text-slate-200">{docs ? "Choose a document" : "Choose a file"}</p>
                  <p className="mt-1">
                    {docs
                      ? `Pick a document in the list to read or edit it. Changes are saved on the review branch ${config.branch}; documents are not part of the website.`
                      : `Pick a file in the list to view or edit it. Saving creates a commit on the review branch ${config.branch}, not on the live site.`}
                  </p>
                </div>
              </div>
            )}
            {file && file.kind !== "text" && (
              <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-400">
                <div>
                  <p className="text-base font-semibold text-slate-200">
                    {file.kind === "binary" ? "Binary file" : "File too large for the editor"}
                  </p>
                  <p className="mt-1">
                    {file.kind === "binary"
                      ? "This file isn't text, so it can't be shown or edited here."
                      : `Files over ${Math.round(config.maxEditBytes / 1000)} KB can't be edited in the admin panel.`}
                  </p>
                </div>
              </div>
            )}
            {file && file.kind === "text" && (
              <Suspense fallback={<div className="grid h-full place-items-center text-sm text-slate-400">Loading editor…</div>}>
                <CodeEditor
                  key={editorKey}
                  value={file.content ?? ""}
                  filename={file.name}
                  readOnly={!file.canEdit}
                  onChange={setText}
                  onSave={() => void saveRef.current()}
                  onCursor={(line, col) => setCursor({ line, col })}
                />
              </Suspense>
            )}
          </div>

          {/* status bar */}
          <div className="flex items-center gap-3 border-t border-black/40 bg-[#0e639c] px-3 py-1 text-[11px] text-white">
            <span className="truncate">{file ? file.path : config.repo}</span>
            {file?.kind === "text" && (
              <>
                <span className="ml-auto hidden sm:inline">
                  Ln {cursor.line}, Col {cursor.col}
                </span>
                <span>{lang}</span>
                <span>{dirty ? "● Unsaved" : saving ? "Saving…" : "Saved"}</span>
              </>
            )}
          </div>
        </section>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {docs ? (
          <>
            Documents are saved on the review branch <b>{config.branch}</b> in {config.repo}. They are not part of the website, so nothing on
            the live site changes; the owner can merge the branch on GitHub to keep the main copy up to date. Never put passwords, keys or
            users' personal data in a document.
          </>
        ) : (
          <>
            Edits are committed to the review branch <b>{config.branch}</b> in {config.repo} (created from the live branch on the first
            save). Nothing reaches the live site until the owner merges that branch on GitHub and deploys. Server code and deployment
            files can only be changed by the owner. Environment files, keys and credentials are never shown.
          </>
        )}
      </p>
    </>
  );
}

function NewDocument({
  open,
  text,
  onCancel,
  onCreated,
}: {
  open: OpenFile | null;
  text: string;
  onCancel: () => void;
  onCreated: (path: string) => void | Promise<void>;
}) {
  const parentOfOpen = open && open.path.includes("/") ? open.path.split("/").slice(0, -1).join("/") : "documents/letters";
  const [folder, setFolder] = useState(parentOfOpen.startsWith("documents") ? parentOfOpen : "documents/letters");
  const [name, setName] = useState("");
  const [fromOpen, setFromOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const clean = (t: string) => t.trim().replace(/^\/+|\/+$/g, "");
  const fileName = /\.[a-z]+$/i.test(name.trim()) ? name.trim() : `${name.trim()}.md`;
  const path = `${clean(folder)}/${fileName}`;
  const title = name.trim().replace(/\.[a-z]+$/i, "").replace(/[-_]+/g, " ");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const content = fromOpen && open?.kind === "text" ? text : `# ${title ? title[0]!.toUpperCase() + title.slice(1) : "Nieuw document"}\n\n`;
      await cc("/files/create", { method: "POST", body: { path, content, message: `Add ${path}` } });
      await onCreated(path);
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-3 rounded-lg border border-slate-300 bg-white p-4 text-[13px] shadow-sm" aria-label="New document">
      <p className="font-semibold text-slate-900">New document</p>
      <p className="mt-0.5 text-xs text-slate-500">
        It is added on the review branch, next to the other documents. Use a simple name (letters, digits, - _ .) that ends in .md, .txt or .html.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-slate-600">Folder</span>
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            placeholder="documents/letters"
            aria-label="Folder"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-600">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            placeholder="brief-aan-de-gemeente.md"
            aria-label="Document name"
            autoFocus
          />
        </label>
      </div>
      {open?.kind === "text" && (
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={fromOpen} onChange={(e) => setFromOpen(e.target.checked)} />
          Start from a copy of the open document <span className="font-mono text-slate-500">({open.name})</span>
        </label>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Will be created as <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{name.trim() ? path : `${clean(folder)}/…`}</code>
      </p>
      {err && (
        <p role="alert" className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
          {err}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Btn type="submit" variant="primary" className="!py-1 !text-xs" loading={busy} disabled={!name.trim()}>
          Create
        </Btn>
        <Btn type="button" variant="ghost" className="!py-1 !text-xs" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </form>
  );
}

function TreeNode({
  entry,
  depth,
  tree,
  expanded,
  activePath,
  opening,
  onToggle,
  onOpen,
}: {
  entry: Entry;
  depth: number;
  tree: Record<string, DirState>;
  expanded: Set<string>;
  activePath: string | null;
  opening: string | null;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  const pad = { paddingLeft: `${8 + depth * 14}px` };
  if (entry.type === "file") {
    const active = activePath === entry.path;
    const locked = entry.canChange === false; // you may open it, but not change it
    return (
      <button
        role="treeitem"
        aria-selected={active}
        onClick={() => onOpen(entry.path)}
        style={pad}
        className={`flex w-full items-center gap-1.5 py-[3px] pr-2 text-left hover:bg-white/10 ${
          active ? "bg-[#37373d] text-white" : ""
        } ${opening === entry.path ? "opacity-60" : ""}`}
        title={locked ? `${entry.path} (read-only for you; editable by: ${whoMayChange(entry.writeLevel).toLowerCase()})` : entry.path}
      >
        <span className="w-3 shrink-0 text-center text-[10px] text-slate-500">•</span>
        <span className="truncate">{entry.name}</span>
        {locked && <span className="ml-auto text-[10px] text-amber-300/80" aria-label="Read-only for you">🔒</span>}
      </button>
    );
  }
  const isOpen = expanded.has(entry.path);
  const state = tree[entry.path];
  return (
    <div role="group">
      <button
        role="treeitem"
        aria-expanded={isOpen}
        onClick={() => onToggle(entry.path)}
        style={pad}
        className="flex w-full items-center gap-1.5 py-[3px] pr-2 text-left font-medium text-slate-200 hover:bg-white/10"
      >
        <span className="w-3 shrink-0 text-center text-[10px] text-slate-400">{isOpen ? "▾" : "▸"}</span>
        <span className="truncate">{entry.name}</span>
      </button>
      {isOpen && (
        <>
          {state?.loading && !state.entries && (
            <p style={{ paddingLeft: `${8 + (depth + 1) * 14}px` }} className="py-1 text-xs text-slate-500">
              Loading…
            </p>
          )}
          {state?.error && (
            <p style={{ paddingLeft: `${8 + (depth + 1) * 14}px` }} className="py-1 text-xs text-rose-300">
              {state.error}
            </p>
          )}
          {state?.entries?.map((e) => (
            <TreeNode
              key={e.path}
              entry={e}
              depth={depth + 1}
              tree={tree}
              expanded={expanded}
              activePath={activePath}
              opening={opening}
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))}
        </>
      )}
    </div>
  );
}
