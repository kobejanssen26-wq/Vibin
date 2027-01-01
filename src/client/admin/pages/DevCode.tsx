import { useState } from "react";
import { Link } from "react-router-dom";
import { cc } from "../api";
import { useResource } from "../lib";
import { adminLocale, t, tr } from "../i18n";
import { HUBS } from "../nav";
import type { DevCode as Resp, DevPage, DevRoute } from "../developer/types";
import { Badge, ErrorNote, Input, Loading, PageTitle, Panel, Table, Td, Th, Tr } from "../ui";

/**
 * The developer's map of the project: which screen is which file (website and admin), every API route of the server with the file
 * that answers it, and the main folders. "Code" opens the file in Bestanden → Project files, where HTML and pictures can be previewed.
 */
const TABS = [
  { id: "site", label: () => t("Website screens") },
  { id: "admin", label: () => t("Admin screens") },
  { id: "api", label: () => t("Server (API)") },
  { id: "folders", label: () => t("Folders") },
] as const;
type TabId = (typeof TABS)[number]["id"];

const FOLDERS: { path: string; side: "web" | "server" | "both"; about: () => string }[] = [
  { path: "index.html", side: "web", about: () => t("The single HTML page the website starts from.") },
  { path: "src/client/pages", side: "web", about: () => t("The screens of the website.") },
  { path: "src/client/components", side: "web", about: () => t("Building blocks of the screens (cards, buttons, menus).") },
  { path: "src/client/lib", side: "web", about: () => t("Shared code of the website (texts, sign-in, talking to the server).") },
  { path: "src/client/admin", side: "web", about: () => t("This admin panel.") },
  { path: "public", side: "web", about: () => t("Pictures and small files, served as they are.") },
  { path: "src/worker/routes", side: "server", about: () => t("The API: one file per group of routes.") },
  { path: "src/worker/lib", side: "server", about: () => t("The rules of the server (what happens).") },
  { path: "src/worker/db", side: "server", about: () => t("The design of the database (tables).") },
  { path: "migrations", side: "server", about: () => t("Every change to the database, in order.") },
  { path: "src/shared", side: "both", about: () => t("Used by both the website and the server.") },
  { path: "tests", side: "both", about: () => t("Automatic checks.") },
  { path: "docs", side: "both", about: () => t("Notes and instructions.") },
  { path: "documents", side: "both", about: () => t("Letters, contracts and policy texts.") },
];

const codeLink = (file: string) => `/admin/files?open=${encodeURIComponent(file)}`;
const dirLink = (dir: string) => `/admin/files?dir=${encodeURIComponent(dir)}`;
const act = "whitespace-nowrap rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50";

function who(access: string): string {
  if (access === "public") return t("Everyone");
  if (access === "logged-out") return t("Only when signed out");
  if (access === "signed-in") return t("Signed in (guests too)");
  if (access === "account") return t("With an account");
  if (access === "owner") return t("Owner only");
  if (access === "staff") return t("Every team member");
  return access;
}
const routeWho = (r: DevRoute) => (r.access === "admin" ? who(Array.isArray(r.need) ? r.need.join(" / ") : (r.need ?? "owner")) : r.access === "signed-in" ? who("signed-in") : r.access === "public" ? who("public") : "—");

export function DevCode() {
  const code = useResource<Resp>(() => cc<Resp>("/developer/code"), "developer-code");
  const [tab, setTab] = useState<TabId>("site");
  if (code.error) return <ErrorNote message={code.error} />;
  if (!code.data) return <Loading label={t("Reading the project…")} />;
  const d = code.data;
  const count = (prefix: string) => d.files.filter((f) => f.path === prefix || f.path.startsWith(`${prefix}/`)).length;
  const num = (n: number) => n.toLocaleString(adminLocale());
  const migrations = d.files.filter((f) => /^migrations\/.*\.sql$/.test(f.path)).length;

  return (
    <div>
      <PageTitle
        title={t("Frontend & backend")}
        right={
          d.repoUrl && (
            <a href={d.repoUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
              {t("Open on GitHub")}
            </a>
          )
        }
      />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">{t("The website (frontend), the server (backend) and where each screen and address lives. Opening a file shows it in Project files.")}</p>
      {!d.configured && (
        <p role="status" className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          {d.problem ? tr(d.problem) : t("GitHub is not connected, so the files cannot be listed. The server routes below are still complete.")}
        </p>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card title={t("Frontend")} sub={t("What people see, in the browser")} lines={[d.configured ? t("{n} files in src/client", { n: num(count("src/client")) }) : "", t("{n} screens", { n: num(d.sitePages.length + d.adminPages.length) })]} />
        <Card title={t("Backend")} sub={t("The server, on Cloudflare")} lines={[d.configured ? t("{n} files in src/worker", { n: num(count("src/worker")) }) : "", t("{n} API routes", { n: num(d.routes.length) })]} />
        <Card title={t("The database")} sub={t("Where everything is kept (D1)")} lines={[d.configured ? t("{n} database changes (migrations)", { n: num(migrations) }) : ""]}>
          <Link to="/admin/developer/database" className="text-xs font-semibold text-brand-700 underline underline-offset-2">
            {t("Open the database overview")}
          </Link>
        </Card>
      </div>

      <div role="tablist" aria-label={t("Sections")} className="mb-3 flex flex-wrap gap-1.5">
        {TABS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold ${tab === x.id ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {x.label()}
          </button>
        ))}
      </div>

      {tab === "site" && <SitePages pages={d.sitePages} />}
      {tab === "admin" && <AdminPages pages={d.adminPages} />}
      {tab === "api" && <ApiRoutes routes={d.routes} />}
      {tab === "folders" && (
        <Panel bodyClassName="p-0">
          <Table>
            <thead>
              <tr>
                <Th>{t("Folder")}</Th>
                <Th>{t("Side")}</Th>
                <Th>{t("What is in it")}</Th>
                <Th>{t("Files")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {FOLDERS.map((f) => (
                <Tr key={f.path}>
                  <Td mono>{f.path}</Td>
                  <Td>
                    <Badge tone={f.side === "web" ? "blue" : f.side === "server" ? "violet" : "slate"}>{f.side === "web" ? t("Frontend") : f.side === "server" ? t("Backend") : t("Both")}</Badge>
                  </Td>
                  <Td>{f.about()}</Td>
                  <Td>{d.configured ? num(count(f.path)) : "—"}</Td>
                  <Td>
                    <Link to={f.path === "index.html" ? codeLink(f.path) : dirLink(f.path)} className={act}>
                      {t("Open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}

function Card({ title, sub, lines, children }: { title: string; sub: string; lines: string[]; children?: React.ReactNode }) {
  return (
    <Panel title={title} subtitle={sub}>
      <ul className="space-y-0.5 text-[13px] text-slate-700">
        {lines.filter(Boolean).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {children && <div className="mt-1.5">{children}</div>}
    </Panel>
  );
}

const Empty = () => <p className="p-8 text-center text-sm text-slate-500">{t("Nothing to show: the files are read from GitHub.")}</p>;

function SitePages({ pages }: { pages: DevPage[] }) {
  return (
    <Panel bodyClassName="p-0" title={t("Website screens")} subtitle={t("\"View\" opens the real page. While the site shows 'coming soon', you need the access code to see it.")}>
      {pages.length === 0 ? (
        <Empty />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("Address")}</Th>
              <Th>{t("Who")}</Th>
              <Th>{t("File")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => (
              <Tr key={p.path}>
                <Td mono>
                  <span className="font-semibold text-slate-900">{p.path}</span>
                </Td>
                <Td>{who(p.access)}</Td>
                <Td mono>{p.file ?? p.component}</Td>
                <Td>
                  <span className="flex justify-end gap-1.5">
                    {!/[:*]/.test(p.path) && (
                      <a href={p.path} target="_blank" rel="noopener noreferrer" className={act}>
                        {t("View")} ↗
                      </a>
                    )}
                    {p.file && (
                      <Link to={codeLink(p.file)} className={act}>
                        {t("Code")}
                      </Link>
                    )}
                  </span>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

function AdminPages({ pages }: { pages: DevPage[] }) {
  const tabs = HUBS.flatMap((h) => h.tabs.map((x) => ({ ...x, hub: h.label })));
  const named = (path: string) => {
    const hit = tabs.filter((x) => path === x.to || path.startsWith(`${x.to}/`)).sort((a, b) => b.to.length - a.to.length)[0];
    if (!hit) return path === "/admin" ? t("Home") : "—";
    return `${t(hit.hub)} → ${t(hit.label)}${path === hit.to ? "" : ` (${t("detail")})`}`;
  };
  return (
    <Panel bodyClassName="p-0" title={t("Admin screens")} subtitle={t("The same panel you are looking at.")}>
      {pages.length === 0 ? (
        <Empty />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("Menu")}</Th>
              <Th>{t("Address")}</Th>
              <Th>{t("Who")}</Th>
              <Th>{t("File")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => (
              <Tr key={p.path}>
                <Td>{named(p.path)}</Td>
                <Td mono>{p.path}</Td>
                <Td>{who(p.access)}</Td>
                <Td mono>{p.file ?? p.component}</Td>
                <Td>
                  <span className="flex justify-end gap-1.5">
                    {!p.path.includes(":") && (
                      <Link to={p.path} className={act}>
                        {t("Open")}
                      </Link>
                    )}
                    {p.file && (
                      <Link to={codeLink(p.file)} className={act}>
                        {t("Code")}
                      </Link>
                    )}
                  </span>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

const METHOD_TONE: Record<string, "green" | "blue" | "amber" | "red" | "slate"> = { GET: "green", POST: "blue", PUT: "amber", PATCH: "amber", DELETE: "red" };

function ApiRoutes({ routes }: { routes: DevRoute[] }) {
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const shown = q ? routes.filter((r) => `${r.method} ${r.path} ${r.file ?? ""}`.toLowerCase().includes(q)) : routes;
  const byFile = new Map<string, DevRoute[]>();
  for (const r of shown) byFile.set(r.file ?? "", [...(byFile.get(r.file ?? "") ?? []), r]);
  const files = [...byFile.keys()].sort();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search an address or file…")} aria-label={t("Search an address or file")} className="w-full sm:max-w-sm" />
        <span className="text-xs text-slate-500">{t("{n} routes in {f} files", { n: shown.length, f: files.filter(Boolean).length })}</span>
      </div>
      {files.map((file) => (
        <Panel
          key={file || "?"}
          bodyClassName="p-0"
          title={file || t("Not in a module")}
          right={
            file ? (
              <Link to={codeLink(file)} className={act}>
                {t("Code")}
              </Link>
            ) : undefined
          }
        >
          <ul className="divide-y divide-slate-100">
            {byFile.get(file)!.map((r) => (
              <li key={`${r.method} ${r.path}`} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="w-16 shrink-0">
                  <Badge tone={METHOD_TONE[r.method] ?? "slate"}>{r.method}</Badge>
                </span>
                <code className="min-w-0 flex-1 break-all font-mono text-xs text-slate-800">{r.path}</code>
                <span className="text-xs text-slate-500">{routeWho(r)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {files.length === 0 && <p className="text-sm text-slate-500">{t("Nothing found.")}</p>}
    </div>
  );
}
