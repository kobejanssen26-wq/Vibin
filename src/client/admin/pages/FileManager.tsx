import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FILE_LEVELS, type FileLevel } from "@shared/constants";
import { AdminApiError, cc } from "../api";
import { useMedia } from "../lib";
import { Dialog } from "../storage/dialogs";
import { FolderBadge, Icon, TypeBadge } from "../storage/icons";
import { formatBytes, type TypeGroup } from "../storage/types";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Panel } from "../ui";
import { kindFor } from "./language";

/**
 * Project files and Documents — the files that live in the GitHub repository (the website's own code, and the Documents folder with
 * letters, contracts and policy texts), in the same layout as "Bestanden": a folder tree on the left, the open folder in the middle
 * (breadcrumbs, filter, list), the details of the selected file on the right (a sheet on a phone). "Openen" shows the file in the
 * editor in place of the list; saving makes a commit on the review branch. Everything that matters is enforced on the server
 * (permissions, path validation, protected files); this page only presents it.
 *
 * `mode="documents"` is the same screen limited to the Documents folder: it needs `documents.read` instead of `files.read`,
 * and offers "Nieuw document".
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

const errText = (e: unknown) => (e instanceof AdminApiError || e instanceof Error ? e.message : "Er ging iets mis.");

const DISCARD = "Je hebt wijzigingen in dit bestand die nog niet zijn opgeslagen. Weggooien?";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500";

const TEXT_EXT = new Set(["md", "txt", "json", "jsonc", "ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "html", "htm", "sql", "yml", "yaml", "toml", "sh", "bat", "ps1", "xml", "csv", "example", "lock", "map"]);
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "avif"]);
const extOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(dot + 1) : dot === 0 ? name.slice(1) : "").toLowerCase();
};
const groupOf = (name: string): TypeGroup | "other" => {
  const ext = extOf(name);
  return ext === "pdf" ? "pdf" : IMAGE_EXT.has(ext) ? "image" : TEXT_EXT.has(ext) ? "text" : "other";
};
const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const chainOf = (path: string): string[] => path.split("/").filter(Boolean).reduce<string[]>((acc, seg) => [...acc, acc.length ? `${acc[acc.length - 1]}/${seg}` : seg], []);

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

export function FileManager({ mode = "files" }: { mode?: "files" | "documents" }) {
  const docs = mode === "documents";
  const rootPath = docs ? "documents" : "";
  const title = docs ? "Documents" : "Project files";
  const rootLabel = docs ? "Documents" : "VIBIN (code)";
  const [config, setConfig] = useState<Config | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [tree, setTree] = useState<Record<string, DirState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([rootPath]));
  const [current, setCurrent] = useState(rootPath);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"folder" | "editor">("folder");
  const [file, setFile] = useState<OpenFile | null>(null);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string; reload?: boolean } | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [treeOpen, setTreeOpen] = useState(false);
  const docked = useMedia("(min-width: 1280px)");

  const dirty = file?.kind === "text" && text !== saved;
  const dirtyRef = useRef(false);
  dirtyRef.current = !!dirty;

  /* ------------------------------ folders ----------------------------- */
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

  const treeRef = useRef(tree);
  treeRef.current = tree;
  /** Unfold a folder and every folder above it (loading what has not been loaded yet). */
  const reveal = useCallback(
    (path: string) => {
      const chain = [rootPath, ...chainOf(path)].filter((v, i, a) => a.indexOf(v) === i);
      setExpanded((prev) => new Set([...prev, ...chain]));
      for (const dir of chain) if (!treeRef.current[dir]?.entries && !treeRef.current[dir]?.loading) void loadDir(dir);
    },
    [loadDir, rootPath],
  );

  const toggleDir = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else {
        next.add(path);
        if (!treeRef.current[path]?.entries) void loadDir(path);
      }
      return next;
    });
  };

  /** Go to a folder. Leaving an open file with unsaved changes asks first. */
  const go = useCallback(
    (path: string) => {
      if (dirtyRef.current && !window.confirm(DISCARD)) return false;
      dirtyRef.current = false;
      setView("folder");
      setFile(null);
      setNotice(null);
      setCurrent(path);
      setSelected(null);
      setFilter("");
      setTreeOpen(false);
      reveal(path);
      return true;
    },
    [reveal],
  );

  /* ------------------------------ open / save ------------------------------ */
  const openFile = useCallback(
    async (path: string) => {
      if (dirtyRef.current && !window.confirm(DISCARD)) return;
      dirtyRef.current = false;
      setOpening(path);
      setNotice(null);
      try {
        const f = await cc<OpenFile>(`/files/read?path=${encodeURIComponent(path)}`);
        setFile(f);
        setText(f.content ?? "");
        setSaved(f.content ?? "");
        setCursor({ line: 1, col: 1 });
        setEditorKey((k) => k + 1);
        setSelected(path);
        setCurrent(parentOf(path) || rootPath);
        reveal(parentOf(path) || rootPath);
        setView("editor");
      } catch (e) {
        setNotice({ tone: "error", text: errText(e) });
      } finally {
        setOpening(null);
      }
    },
    [reveal, rootPath],
  );

  const closeEditor = () => {
    if (dirtyRef.current && !window.confirm(DISCARD)) return;
    dirtyRef.current = false;
    setView("folder");
    setFile(null);
    setNotice(null);
  };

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
        text: `Opgeslagen op de reviewtak ${file.branch} (commit ${r.commit.sha.slice(0, 7)}). Het staat NIET live: de eigenaar bekijkt en voegt het eerst samen op GitHub.`,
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

  useEffect(() => {
    if (notice?.tone !== "ok") return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  const lang = useMemo(() => (file ? kindFor(file.name).label : ""), [file]);
  const listing = tree[current];
  const entries = useMemo(() => {
    const all = listing?.entries ?? [];
    const q = filter.trim().toLowerCase();
    const list = q ? all.filter((e) => e.name.toLowerCase().includes(q)) : all;
    return [...list].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "nl", { numeric: true }) : a.type === "dir" ? -1 : 1));
  }, [listing, filter]);
  const selectedEntry = useMemo(() => (selected ? (tree[parentOf(selected) || rootPath]?.entries ?? []).find((e) => e.path === selected) ?? null : null), [selected, tree, rootPath]);

  /* --------------------------------- render -------------------------------- */
  if (configError) return <ErrorNote message={configError} />;
  if (!config) return <Loading label={docs ? "Documenten laden…" : "Projectbestanden laden…"} />;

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


  const crumbs = [{ path: rootPath, name: rootLabel }, ...chainOf(current).filter((p) => p !== rootPath && (!docs || p !== "documents")).map((p) => ({ path: p, name: p.split("/").pop() ?? p }))];
  const readOnly = docs ? !config.canCreateDocuments : !config.canWrite;

  const intro = docs
    ? "De documenten van VIBIN (brieven, contracten en beleidstekst) staan in GitHub, in de map documents. Je opent ze hier en kunt ze aanpassen; een wijziging komt op een aparte reviewtak en gaat nooit rechtstreeks live. Zet nooit wachtwoorden, sleutels of persoonsgegevens in een document."
    : "De bestanden van het VIBIN-project zelf (de code) staan in GitHub. Je opent ze hier en kunt ze aanpassen als je daar het recht voor hebt; een wijziging komt op een aparte reviewtak en gaat pas live als de eigenaar die samenvoegt en online zet. Sleutels en geheime bestanden worden nooit getoond.";

  const treeRow = (path: string, name: string, depth: number): React.ReactNode => {
    const open = expanded.has(path);
    const state = tree[path];
    const folders = (state?.entries ?? []).filter((e) => e.type === "dir");
    const loaded = !!state?.entries;
    const hasKids = !loaded || folders.length > 0;
    const here = current === path && view === "folder";
    return (
      <li key={path || "root"}>
        <div className={`group flex items-center rounded-md ${current === path ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100"}`} style={{ paddingLeft: depth * 12 }}>
          {hasKids ? (
            <button
              type="button"
              onClick={() => toggleDir(path)}
              aria-label={open ? `Klap ${name} dicht` : `Klap ${name} open`}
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
            onClick={() => void go(path)}
            aria-current={here ? "true" : undefined}
            title={path || rootLabel}
            className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
          >
            <Icon name="folder" className={`h-4 w-4 shrink-0 ${current === path ? "text-brand-600" : "text-amber-500"}`} />
            <span className="truncate">{name}</span>
          </button>
        </div>
        {open && state?.loading && !state.entries && <p style={{ paddingLeft: (depth + 1) * 12 + 28 }} className="py-1 text-xs text-slate-500">Laden…</p>}
        {open && state?.error && <p style={{ paddingLeft: (depth + 1) * 12 + 28 }} className="py-1 text-xs text-rose-600">{state.error}</p>}
        {open && folders.length > 0 && <ul>{folders.map((f) => treeRow(f.path, f.name, depth + 1))}</ul>}
      </li>
    );
  };
  const folderTree = (
    <nav aria-label="Mappen">
      <ul>{treeRow(rootPath, rootLabel, 0)}</ul>
    </nav>
  );

  return (
    <div>
      <PageTitle
        title={title}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="slate">Reviewtak: {config.branch}</Badge>
            {readOnly && <Badge tone="amber">Alleen lezen</Badge>}
            {config.reviewUrl && (
              <a href={config.reviewUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
                Bekijken en samenvoegen op GitHub
              </a>
            )}
          </div>
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">{intro}</p>

      {notice && (
        <div role={notice.tone === "error" ? "alert" : "status"} className={`mb-3 flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-[13px] ${notice.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          <span>{notice.text}</span>
          <span className="flex shrink-0 items-center gap-2">
            {notice.reload && (
              <button type="button" className="font-semibold underline" onClick={() => void reload()}>
                Bestand opnieuw laden
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} aria-label="Melding sluiten" className="grid h-6 w-6 shrink-0 place-items-center rounded hover:bg-black/5">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </span>
        </div>
      )}

      {docs && creating && (
        <NewDocument
          open={file}
          text={text}
          onCancel={() => setCreating(false)}
          onCreated={async (path) => {
            setCreating(false);
            const parent = parentOf(path);
            // refresh the folder the new file landed in (and the ones above it, in case a folder was created)
            for (const dir of chainOf(parent)) await loadDir(dir);
            reveal(parent);
            await openFile(path);
          }}
        />
      )}

      <div className={`grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] ${view === "folder" ? "xl:grid-cols-[15rem_minmax(0,1fr)_20rem]" : ""}`}>
        <aside className="hidden lg:block">
          <Panel title="Mappen" bodyClassName="p-1.5" right={<button type="button" onClick={() => void loadDir(current)} title="Lijst vernieuwen" aria-label="Lijst vernieuwen" className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">↻</button>}>
            {folderTree}
          </Panel>
        </aside>

        <div className="min-w-0 space-y-3">
          <Panel bodyClassName="p-0">
            <div className="flex items-center gap-1 border-b border-slate-200 px-2 py-1.5">
              <button type="button" onClick={() => setTreeOpen(true)} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-100 lg:hidden">
                <Icon name="folders" className="h-4 w-4" /> Mappen
              </button>
              <nav aria-label="Waar je bent" className="min-w-0 flex-1 overflow-x-auto">
                <ol className="flex min-h-[44px] items-center gap-0.5 whitespace-nowrap text-[13px]">
                  {crumbs.map((c, i) => {
                    const last = i === crumbs.length - 1 && view === "folder";
                    return (
                      <li key={c.path || "root"} className="flex items-center gap-0.5">
                        {i > 0 && <Icon name="chevron" className="h-3.5 w-3.5 text-slate-300" />}
                        {last ? (
                          <span aria-current="page" className="rounded px-1.5 py-1 font-semibold text-slate-900">
                            {c.name}
                          </span>
                        ) : (
                          <button type="button" onClick={() => void go(c.path)} className="rounded px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                            {c.name}
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {view === "editor" && file && (
                    <li className="flex items-center gap-0.5">
                      <Icon name="chevron" className="h-3.5 w-3.5 text-slate-300" />
                      <span aria-current="page" className="rounded px-1.5 py-1 font-semibold text-slate-900">
                        {file.name}
                      </span>
                      {dirty && <span className="ml-1 h-2 w-2 shrink-0 rounded-full bg-amber-500" title="Niet opgeslagen wijzigingen" aria-label="Niet opgeslagen wijzigingen" />}
                    </li>
                  )}
                </ol>
              </nav>
            </div>

            {view === "folder" ? (
              <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                {docs && config.canCreateDocuments && (
                  <Btn variant="primary" onClick={() => setCreating((v) => !v)}>
                    <Icon name="newfolder" /> {creating ? "Annuleren" : "Nieuw document"}
                  </Btn>
                )}
                <div className="relative min-w-[10rem] flex-1 sm:max-w-xs">
                  <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Zoek in deze map…" aria-label="Zoek in deze map" className="w-full pl-8" />
                </div>
                <span className="ml-auto text-xs text-slate-500">
                  {listing?.entries ? `${listing.entries.filter((e) => e.type === "dir").length} mappen · ${listing.entries.filter((e) => e.type === "file").length} bestanden` : ""}
                </span>
              </div>
            ) : (
              file && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <Btn onClick={closeEditor}>
                    <Icon name="back" /> Terug naar de map
                  </Btn>
                  <span className="hidden rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-600 sm:inline" title="Wie dit bestand mag aanpassen. De eigenaar stelt dat in bij File access.">
                    Editable by: {whoMayChange(file.writeLevel)}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    {file.kind === "text" && file.canEdit ? (
                      <Btn variant="primary" disabled={!dirty} loading={saving} onClick={() => void save()}>
                        Opslaan
                      </Btn>
                    ) : (
                      <Badge tone="amber">Alleen lezen</Badge>
                    )}
                    <Btn variant="ghost" onClick={() => void reload()}>
                      Opnieuw laden
                    </Btn>
                  </span>
                </div>
              )
            )}
          </Panel>

          {view === "folder" ? (
            <Panel bodyClassName="p-0">
              {listing?.loading && !listing.entries ? (
                <div className="p-6">
                  <Loading label="Map laden…" />
                </div>
              ) : listing?.error ? (
                <div className="space-y-3 p-6">
                  <ErrorNote message={listing.error} />
                  <Btn onClick={() => void loadDir(current)}>Opnieuw proberen</Btn>
                </div>
              ) : (
                <FolderList entries={entries} empty={!!filter} selected={selected} opening={opening} onFolder={(p) => void go(p)} onSelect={(e) => setSelected(e.path)} onOpen={(e) => void openFile(e.path)} />
              )}
            </Panel>
          ) : (
            file && (
              <Panel bodyClassName="p-0">
                <div className="relative h-[calc(100dvh-20rem)] min-h-[380px] overflow-hidden rounded-b-lg bg-[#282c34]">
                  {opening && <div className="absolute inset-0 z-10 grid place-items-center bg-[#282c34]/70 text-sm text-slate-200">Openen…</div>}
                  {file.kind !== "text" && (
                    <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-400">
                      <div>
                        <p className="text-base font-semibold text-slate-200">{file.kind === "binary" ? "Geen tekstbestand" : "Te groot voor de editor"}</p>
                        <p className="mt-1">{file.kind === "binary" ? "Dit bestand is geen tekst, dus het kan hier niet getoond of aangepast worden." : `Bestanden boven ${Math.round(config.maxEditBytes / 1000)} KB kunnen niet in het beheerpaneel aangepast worden.`}</p>
                      </div>
                    </div>
                  )}
                  {file.kind === "text" && (
                    <Suspense fallback={<div className="grid h-full place-items-center text-sm text-slate-400">Editor laden…</div>}>
                      <CodeEditor key={editorKey} value={file.content ?? ""} filename={file.name} readOnly={!file.canEdit} onChange={setText} onSave={() => void saveRef.current()} onCursor={(line, col) => setCursor({ line, col })} />
                    </Suspense>
                  )}
                </div>
                <div className="flex items-center gap-3 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
                  <span className="truncate">{file.path}</span>
                  {file.kind === "text" && (
                    <>
                      <span className="ml-auto hidden sm:inline">
                        Ln {cursor.line}, Col {cursor.col}
                      </span>
                      <span>{lang}</span>
                      <span className={dirty ? "font-semibold text-amber-700" : ""}>{dirty ? "● Niet opgeslagen" : saving ? "Opslaan…" : "Opgeslagen"}</span>
                    </>
                  )}
                </div>
              </Panel>
            )
          )}
        </div>

        {view === "folder" && docked && selectedEntry && selectedEntry.type === "file" && (
          <aside className="min-w-0">
            <Panel title="Details" right={<button type="button" onClick={() => setSelected(null)} aria-label="Details sluiten" className="grid h-7 w-7 place-items-center rounded hover:bg-slate-100"><Icon name="close" className="h-4 w-4" /></button>}>
              <Details entry={selectedEntry} root={rootPath} rootLabel={rootLabel} opening={opening === selectedEntry.path} onOpen={() => void openFile(selectedEntry.path)} onFolder={(p) => void go(p)} />
            </Panel>
          </aside>
        )}
      </div>

      {view === "folder" && !docked && selectedEntry && selectedEntry.type === "file" && (
        <Dialog title={selectedEntry.name} onClose={() => setSelected(null)}>
          <Details entry={selectedEntry} root={rootPath} rootLabel={rootLabel} opening={opening === selectedEntry.path} onOpen={() => void openFile(selectedEntry.path)} onFolder={(p) => { setSelected(null); void go(p); }} />
        </Dialog>
      )}
      {treeOpen && (
        <Dialog title="Mappen" onClose={() => setTreeOpen(false)}>
          {folderTree}
        </Dialog>
      )}

      <p className="mt-3 text-xs text-slate-500">
        {docs ? (
          <>
            Wijzigingen worden opgeslagen op de reviewtak <b>{config.branch}</b> in {config.repo}. Documenten maken geen deel uit van de website, dus er verandert niets op de live site; de eigenaar kan de tak op GitHub samenvoegen om de hoofdkopie bij te werken.
          </>
        ) : (
          <>
            Wijzigingen gaan als commit naar de reviewtak <b>{config.branch}</b> in {config.repo} (die bij de eerste keer opslaan wordt aangemaakt vanaf de live tak). Er komt niets op de live site totdat de eigenaar die tak op GitHub samenvoegt en online zet. Servercode en bestanden voor het online zetten kan alleen de eigenaar aanpassen.
          </>
        )}
      </p>
    </div>
  );
}

/* -------------------------------- the list -------------------------------- */

function FolderList({ entries, empty, selected, opening, onFolder, onSelect, onOpen }: { entries: Entry[]; empty: boolean; selected: string | null; opening: string | null; onFolder: (path: string) => void; onSelect: (e: Entry) => void; onOpen: (e: Entry) => void }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const full = width >= 720; // room for the extra columns (type, size, who may change)
  const cols = full ? "grid-cols-[2.5rem_minmax(0,1fr)_9rem_5rem_14rem]" : "grid-cols-[2.5rem_minmax(0,1fr)]";
  if (entries.length === 0) {
    return (
      <div ref={ref} className="grid place-items-center gap-1 p-10 text-center">
        <FolderBadge size="lg" />
        <p className="mt-2 text-sm font-semibold text-slate-700">{empty ? "Niets gevonden in deze map" : "Deze map is leeg (of je mag er niets zien)"}</p>
        <p className="max-w-sm text-xs text-slate-500">{empty ? "Wis het zoekveld om weer alles te zien." : "Wat je niet mag openen, wordt niet getoond."}</p>
      </div>
    );
  }
  return (
    <div ref={ref}>
      {full && (
        <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_9rem_5rem_14rem_2.75rem] gap-3 border-b border-slate-200 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <span />
          <span>Naam</span>
          <span>Soort</span>
          <span className="text-right">Grootte</span>
          <span>Wie mag dit aanpassen</span>
          <span />
        </div>
      )}
      <ul aria-label="Inhoud van de map" className="divide-y divide-slate-100">
        {entries.map((e) =>
          e.type === "dir" ? (
            <li key={e.path} data-name={e.name} className="flex items-center">
              <button type="button" onClick={() => onFolder(e.path)} className={`grid min-h-[56px] min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left hover:bg-slate-50 ${FOCUS} ${cols}`}>
                <FolderBadge />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{e.name}</span>
                  {!full && <span className="block truncate text-xs text-slate-500">Map</span>}
                </span>
                {full && (
                  <>
                    <span className="text-xs text-slate-500">Map</span>
                    <span />
                    <span />
                  </>
                )}
              </button>
              <span className="mr-2 w-11 shrink-0" />
            </li>
          ) : (
            <li key={e.path} data-name={e.name} className={`flex items-center ${selected === e.path ? "bg-brand-50" : ""} ${opening === e.path ? "opacity-60" : ""}`}>
              <button type="button" onClick={() => onSelect(e)} onDoubleClick={() => onOpen(e)} aria-pressed={selected === e.path} className={`grid min-h-[56px] min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left hover:bg-slate-50 ${FOCUS} ${cols}`}>
                <TypeBadge ext={extOf(e.name)} group={groupOf(e.name)} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-slate-900">
                    <span className="truncate">{e.name}</span>
                    {e.canChange === false && <Icon name="lock" className="h-3 w-3 shrink-0 text-slate-400" />}
                  </span>
                  {!full && (
                    <span className="block truncate text-xs text-slate-500">
                      {kindFor(e.name).label} · {formatBytes(e.size)}
                    </span>
                  )}
                </span>
                {full && (
                  <>
                    <span className="truncate text-xs text-slate-500">{kindFor(e.name).label}</span>
                    <span className="text-right text-xs tabular-nums text-slate-500">{formatBytes(e.size)}</span>
                    <span className="truncate text-xs text-slate-500">{whoMayChange(e.writeLevel)}</span>
                  </>
                )}
              </button>
              <button type="button" onClick={() => onSelect(e)} aria-label={`Details van ${e.name}`} title={`Details van ${e.name}`} className={`mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 ${FOCUS}`}>
                <Icon name="more" className="h-5 w-5" />
              </button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function Details({ entry, root, rootLabel, opening, onOpen, onFolder }: { entry: Entry; root: string; rootLabel: string; opening: boolean; onOpen: () => void; onFolder: (path: string) => void }) {
  const parents = [{ path: root, name: rootLabel }, ...chainOf(parentOf(entry.path)).filter((p) => p !== root).map((p) => ({ path: p, name: p.split("/").pop() ?? p }))];
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <TypeBadge ext={extOf(entry.name)} group={groupOf(entry.name)} size="lg" />
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-slate-900">{entry.name}</p>
          <p className="text-xs text-slate-500">
            {kindFor(entry.name).label} · {formatBytes(entry.size)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" loading={opening} onClick={onOpen}>
          <Icon name="eye" /> Openen
        </Btn>
      </div>
      <dl className="space-y-2 text-[13px]">
        <DetailRow label="Staat in">
          <span className="flex flex-wrap items-center gap-x-1">
            {parents.map((c, i) => (
              <span key={c.path || "root"} className="inline-flex items-center gap-1">
                {i > 0 && <span className="text-slate-300">/</span>}
                <button type="button" onClick={() => onFolder(c.path)} className="rounded text-brand-700 hover:underline">
                  {c.name}
                </button>
              </span>
            ))}
          </span>
        </DetailRow>
        <DetailRow label="Pad in de repository">
          <code className="break-all text-[11px] text-slate-600">{entry.path}</code>
        </DetailRow>
        <DetailRow label="Wie mag dit aanpassen?">{whoMayChange(entry.writeLevel) || "—"}</DetailRow>
        <DetailRow label="Mag jij dit aanpassen?">{entry.canChange === false ? "Nee, alleen bekijken" : "Ja"}</DetailRow>
      </dl>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="break-words text-slate-800">{children}</dd>
    </div>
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
    <form onSubmit={submit} className="mb-3 rounded-lg border border-slate-300 bg-white p-4 text-[13px] shadow-sm" aria-label="Nieuw document">
      <p className="font-semibold text-slate-900">Nieuw document</p>
      <p className="mt-0.5 text-xs text-slate-500">
        Het komt op de reviewtak, naast de andere documenten. Gebruik een eenvoudige naam (letters, cijfers, - _ .) die eindigt op .md, .txt of .html.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-slate-600">Map</span>
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            placeholder="documents/letters"
            aria-label="Map"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-600">Naam</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            placeholder="brief-aan-de-gemeente.md"
            aria-label="Naam van het document"
            autoFocus
          />
        </label>
      </div>
      {open?.kind === "text" && (
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={fromOpen} onChange={(e) => setFromOpen(e.target.checked)} />
          Begin met een kopie van het geopende document <span className="font-mono text-slate-500">({open.name})</span>
        </label>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Wordt aangemaakt als <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{name.trim() ? path : `${clean(folder)}/…`}</code>
      </p>
      {err && (
        <p role="alert" className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
          {err}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Btn type="submit" variant="primary" className="!py-1 !text-xs" loading={busy} disabled={!name.trim()}>
          Maken
        </Btn>
        <Btn type="button" variant="ghost" className="!py-1 !text-xs" onClick={onCancel}>
          Annuleren
        </Btn>
      </div>
    </form>
  );
}

