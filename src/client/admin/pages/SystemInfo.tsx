import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dependencies, devDependencies, version as appVersion } from "../../../../package.json";
import { cc } from "../api";
import { useResource } from "../lib";
import { Badge, ErrorNote, Input, Loading, PageTitle, Panel, Table, Td, Th, Tr, fmtNum } from "../ui";

import { t, tr } from "../i18n";
/**
 * Admin → Systeeminformatie. An explanation of how VIBIN is put together, written for someone who is not a programmer.
 * Everything that can be known from the project itself (languages, libraries and their versions) is read from
 * package.json at build time; everything that depends on this installation (what is connected, database size, tables,
 * migrations) comes live from /api/admin/cc/sysinfo. Nothing here is invented, and secrets are never shown — only
 * whether they are set.
 */

interface Service {
  key: string;
  name: string;
  purpose: string;
  state: "connected" | "not_set_up";
  detail?: string;
}
interface Info {
  app: { env: string; appUrl: string; buildId: string | null; serverTime: number };
  schedule: { cron: string; what: string };
  database: {
    engine: string;
    name: string;
    sizeBytes: number | null;
    tables: { name: string; rows: number; note: string | null }[];
    migrations: { name: string; appliedAt: string | null }[];
  };
  services: Service[];
}

const DEPS: Record<string, string> = { ...(devDependencies as Record<string, string>), ...(dependencies as Record<string, string>) };
const ver = (name: string) => (DEPS[name] ?? "").replace(/^[\^~]/, "");

const TABS = [
  { id: "overzicht", label: t("Overview") },
  { id: "schema", label: "Schema" },
  { id: "techniek", label: t("Technology") },
  { id: "database", label: "Database" },
  { id: "integraties", label: t("Integrations") },
  { id: "faq", label: t("Frequently asked questions") },
] as const;
type TabId = (typeof TABS)[number]["id"];

const formatBytes = (n: number | null) => (n == null ? t("unknown") : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function SystemInfo() {
  const [tab, setTab] = useState<TabId>(() => {
    const h = window.location.hash.replace("#", "") as TabId;
    return TABS.some((tt) => tt.id === h) ? h : "overzicht";
  });
  const info = useResource<Info>(() => cc<Info>("/sysinfo"), "sysinfo");
  // the address (#schema, #faq …) and the browser's back/forward buttons stay in step with the tab
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace("#", "") as TabId;
      if (TABS.some((tt) => tt.id === h)) setTab(h);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = (id: TabId) => {
    setTab(id);
    window.location.hash = id;
  };

  return (
    <>
      <PageTitle title={t("System information")} />
      <p className="mb-4 max-w-3xl text-[13px] text-slate-600">
        {t("Here it says in plain language how VIBIN is put together and where everything is. The data comes from the project itself and from the live environment, nothing is made up. Passwords and secret keys are never shown here.")}
      </p>

      <div role="tablist" aria-label={t("Sections")} className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((tt) => (
          <button
            key={tt.id}
            role="tab"
            aria-selected={tab === tt.id}
            onClick={() => go(tt.id)}
            className={`rounded-md px-3 py-2 text-[13px] font-semibold transition-colors ${
              tab === tt.id ? "bg-brand-500 text-white" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {tt.label}
          </button>
        ))}
      </div>

      {info.error && <ErrorNote message={info.error} onRetry={info.reload} />}
      {tab === "overzicht" && <Overview info={info.data} />}
      {tab === "schema" && <Schema info={info.data} loading={info.loading} />}
      {tab === "techniek" && <Technology />}
      {tab === "database" && <DatabaseTab info={info.data} loading={info.loading} />}
      {tab === "integraties" && <Integrations info={info.data} loading={info.loading} />}
      {tab === "faq" && <Faq info={info.data} />}
    </>
  );
}

/* --------------------------------- overview -------------------------------- */

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-[13px] font-bold text-slate-900">{title}</h3>
      <div className="mt-1.5 space-y-1.5 text-[13px] leading-relaxed text-slate-600">{children}</div>
    </div>
  );
}

function Overview({ info }: { info: Info | null }) {
  return (
    <div className="space-y-4">
      <Panel title={t("VIBIN in one minute")}>
        <p className="max-w-3xl text-[13px] leading-relaxed text-slate-700">
          {t("VIBIN consists of")} <strong>{t("four parts")}</strong>{t(". All of it runs at one company,")} <strong>Cloudflare</strong>{t(". Nothing is on a server of your own and nothing on your computer (except what you download yourself).")}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Card title={t("1. The website")}>
            <p>
              {t("What visitors see: start page, swiping, groups, plans. Built with")} <em>React</em>{t(". It works on phone, tablet and computer. This admin panel is the same website, at the address")} <code>/admin</code>.
            </p>
          </Card>
          <Card title={t("2. The server")}>
            <p>
              {t("A small program (a")} <em>Cloudflare Worker</em>{t("). It receives the website's questions, checks who you are and what you may do, and then talks to the database. The website")} <strong>{t("never")}</strong> {t("talks directly to the database.")}
            </p>
          </Card>
          <Card title={t("3. The database")}>
            <p>
              <em>Cloudflare D1</em>{t(": all data is here (users, groups, activities, swipes, plans, the log). D1 is an SQLite database that Cloudflare manages for you. It is")} <strong>{t("not a")}</strong> Microsoft SQL Server.
            </p>
          </Card>
          <Card title={t("4. The services around it")}>
            <p>
              {t("Cloudflare (the address vibin.be, speed, security), GitHub (the code), Resend (e-mail), Google Street View (photos), Anthropic (first answer in the helpdesk). Part of it is optional: see the tab")} <em>{t("Integrations")}</em>.
            </p>
          </Card>
        </div>
      </Panel>

      <Panel title={t("What happens when somebody opens vibin.be?")}>
        <ol className="max-w-3xl list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>{t("The browser asks for vibin.be. The request first reaches")} <strong>Cloudflare</strong> {t("(security, https, speed).")}</li>
          <li>{t("Cloudflare passes the request to the")} <strong>VIBIN-server</strong>{t(". It puts security rules on every answer (https only, cannot be embedded in other sites, and so on).")}</li>
          <li>{t("For a page the server gives the")} <strong>{t("website files")}</strong>{t("; the website starts in the browser.")}</li>
          <li>
            {t("The website asks for data through")} <code>/api/…</code> {t("(for example the swipe cards). The server checks the")} <strong>login</strong>{t(", the")} <strong>{t("permissions")}</strong> {t("and that there are not too many requests, and then asks the")} <strong>database</strong>.
          </li>
          <li>{t("The server only sends back what that person may see. The website shows it.")}</li>
        </ol>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t("Who can do what?")}>
          <ul className="space-y-1.5 text-[13px] leading-relaxed text-slate-700">
            <li>
              <strong>{t("Owner (you):")}</strong> {t("everything. Signing in with password")} <em>en</em> {t("authenticator app. There is only one and it cannot be changed or removed.")}
            </li>
            <li>
              <strong>{t("Administrator:")}</strong> {t("only the parts you tick (e.g. activities, helpdesk).")}
            </li>
            <li>
              <strong>Developer:</strong> {t("same, plus possibly files. See")} <em>File access</em> {t("for which files (level 1, 2 or 3).")}
            </li>
            <li>
              <strong>{t("User:")}</strong> {t("the ordinary app; no access to the admin panel.")}
            </li>
          </ul>
        </Panel>
        <Panel title={t("Current environment")}>
          {info ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="text-slate-500">{t("Environment")}</dt>
              <dd className="font-medium">{info.app.env === "production" ? t("Production (live)") : info.app.env}</dd>
              <dt className="text-slate-500">{t("Address")}</dt>
              <dd className="font-medium">{info.app.appUrl}</dd>
              <dt className="text-slate-500">{t("Version of the code")}</dt>
              <dd className="font-medium">
                {appVersion}
                {info.app.buildId ? ` · build ${info.app.buildId}` : ""}
              </dd>
              <dt className="text-slate-500">{t("Scheduled task")}</dt>
              <dd className="font-medium">{tr(info.schedule.what)}</dd>
            </dl>
          ) : (
            <Loading />
          )}
        </Panel>
      </div>
    </div>
  );
}

/* ---------------------------------- schema --------------------------------- */

function Node({ title, sub, state, dashed }: { title: string; sub?: string; state?: "connected" | "not_set_up"; dashed?: boolean }) {
  return (
    <div
      className={`min-w-[10rem] flex-1 rounded-lg border-2 bg-white px-3 py-2.5 text-center ${
        dashed || state === "not_set_up" ? "border-dashed border-slate-300 text-slate-500" : "border-slate-300 text-slate-900"
      }`}
    >
      <p className="text-[13px] font-bold">{title}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{sub}</p>}
      {state && (
        <p className="mt-1">
          <Badge tone={state === "connected" ? "green" : "slate"}>{state === "connected" ? "verbonden" : t("not set")}</Badge>
        </p>
      )}
    </div>
  );
}
const Arrow = ({ label }: { label?: string }) => (
  <div className="flex flex-col items-center py-1 text-slate-400" aria-hidden="true">
    <span className="text-lg leading-none">↓</span>
    {label && <span className="text-[11px]">{label}</span>}
  </div>
);

function Schema({ info, loading }: { info: Info | null; loading: boolean }) {
  const st = (key: string) => info?.services.find((s) => s.key === key)?.state;
  return (
    <Panel
      title={t("How the parts are connected")}
      subtitle={t("Drawn from the real settings. Solid = connected, dotted = (not yet) set up or optional.")}
    >
      {loading && !info && <Loading />}
      <div className="mx-auto max-w-3xl">
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("People")}</p>
        <div className="flex flex-wrap gap-2">
          <Node title={t("Visitor")} sub={t("Website in the browser (phone, tablet, computer)")} />
          <Node title={t("You and your team")} sub={t("Admin panel (/admin): password + authenticator")} />
          <Node title={t("Mobile app")} sub={t("Separate app (Expo), talks to the same server")} dashed />
        </div>
        <Arrow label="internet · https://vibin.be" />
        <Node title="Cloudflare" sub={t("Address vibin.be, security, speed")} />
        <Arrow />
        <div className="rounded-xl border-2 border-brand-500/60 bg-brand-50/40 p-3">
          <p className="text-center text-[13px] font-bold text-brand-700">{t("VIBIN server (Cloudflare Worker)")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Node title={t("Website files")} sub={t("React app + admin panel")} />
            <Node title="API (/api/…)" sub={t("Login, permissions, rules, answers")} />
            <Node title={t("Scheduled task")} sub={t("Every 30 min: live events")} />
          </div>
        </div>
        <Arrow label={t("only through the server")} />
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("Storage")}</p>
        <div className="flex flex-wrap gap-2">
          <Node title="Database (D1)" sub={t("All data and the private documents: users, groups, activities, contracts, log")} state={st("d1") ?? undefined} />
          <Node title={t("KV memory")} sub={t("Sessions and counters against misuse")} state={st("kv") ?? undefined} />
          <Node title={t("R2 file storage")} sub={t("Profile photos (optional)")} state={st("r2")} dashed />
        </div>
        <div className="my-3 border-t border-dashed border-slate-300" />
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("External services (the server calls them)")}</p>
        <div className="flex flex-wrap gap-2">
          <Node title="Resend" sub="E-mail" state={st("email")} />
          <Node title="Google Street View" sub={t("Photos of locations")} state={st("streetview")} />
          <Node title="Anthropic" sub={t("First answer helpdesk")} state={st("support_ai")} />
          <Node title="GitHub" sub={t("The code and the File Manager")} state={st("github")} />
        </div>
        <p className="mt-4 text-[12px] leading-relaxed text-slate-500">
          {t("Photos of activities are not at VIBIN but on the providers' websites; VIBIN only keeps the link. The schema shows that the browser never reaches the database, the keys or the external services directly: everything goes through the server.")}
        </p>
      </div>
    </Panel>
  );
}

/* -------------------------------- technology ------------------------------- */

const TECH: { part: string; name: string; pkg?: string; what: string }[] = [
  { part: t("Programming language"), name: "TypeScript", pkg: "typescript", what: t("One language for website and server: JavaScript with extra checking for mistakes, even before anything goes live.") },
  { part: "Website", name: "React", pkg: "react", what: t("Builds the screens and keeps them up to date.") },
  { part: "Website", name: "Vite", pkg: "vite", what: t("Turns the code into the final website files.") },
  { part: "Website", name: "Tailwind CSS", pkg: "tailwindcss", what: t("The styling: colours, spacing, fonts, the difference between phone and computer.") },
  { part: "Website", name: "React Router", pkg: "react-router-dom", what: t("Switching between pages without reloading the site.") },
  { part: "Server", name: "Cloudflare Workers", what: t("Where the server code runs: worldwide, close to the visitor, without you managing a server.") },
  { part: "Server", name: "Hono", pkg: "hono", what: t("Organises the requests to the server (which URL does what) and puts the security steps in the right order.") },
  { part: "Server", name: "Zod", pkg: "zod", what: t("Checks everything that comes in (type, length, forbidden characters) before the server does anything with it.") },
  { part: "Database", name: "Cloudflare D1 (SQLite)", what: t("The database itself. Speaks SQL, the language for databases.") },
  { part: "Database", name: "Drizzle ORM", pkg: "drizzle-orm", what: t("Makes sure the server queries the database safely (with fixed questions in which the values are put separately), so typed text is never run as a command.") },
  { part: t("Admin panel"), name: "CodeMirror", pkg: "@codemirror/view", what: t("The code editor in the File Manager.") },
  { part: t("Quality"), name: "Vitest", pkg: "vitest", what: t("Automatic tests that run with every change.") },
  { part: t("Quality"), name: "ESLint", pkg: "eslint", what: t("Checks the code for sloppiness and dangerous patterns.") },
  { part: t("Rolling out"), name: "Wrangler", pkg: "wrangler", what: t("The Cloudflare tool that puts the new version live (GitHub does this automatically after every change; deploy.bat is the manual route).") },
];

const GLOSSARY: [string, string][] = [
  ["Frontend", t("The part that runs in the browser: what you see and touch.")],
  ["Backend / server", t("The part that runs remotely: rules, login, database access.")],
  ["API", t("The 'counter' of the server: the website asks it questions through addresses that start with /api.")],
  ["Worker", t("A program that Cloudflare runs for you, on demand, without a server of your own.")],
  ["Database", t("The place where data is kept in tables, like Excel sheets that are linked together.")],
  ["SQL", t("The language you use to ask a database something or make it do something (SELECT = look, UPDATE = change, DELETE = erase).")],
  ["SQLite", t("A light kind of database in one file. D1 is SQLite, managed by Cloudflare.")],
  [t("Migration"), t("A database update (new table or column) that is run once. They are in the folder migrations.")],
  ["Deploy", t("Putting a new version live. Happens automatically via GitHub after every change (deploy.bat is the manual route).")],
  ["Secret", t("A secret key that only the server knows (not in the code, not in the browser).")],
  ["OAuth", t("The standard with which you give an app permission to reach your Google or Microsoft files, without giving your password.")],
];

function Technology() {
  return (
    <div className="space-y-4">
      <Panel title={t("What VIBIN is built from")} subtitle={t("The versions come straight from the package.json file of this project.")}>
        <div className="hidden md:block">
          <Table>
            <thead>
              <tr>
                <Th>{t("Component")}</Th>
                <Th>{t("Technology")}</Th>
                <Th>{t("Version")}</Th>
                <Th>{t("What it does")}</Th>
              </tr>
            </thead>
            <tbody>
              {TECH.map((tt) => (
                <Tr key={tt.name}>
                  <Td className="whitespace-nowrap text-slate-500">{tt.part}</Td>
                  <Td className="whitespace-nowrap font-semibold">{tt.name}</Td>
                  <Td mono>{tt.pkg ? ver(tt.pkg) || "–" : t("managed by Cloudflare")}</Td>
                  <Td>{tt.what}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
        <ul className="space-y-2 md:hidden">
          {TECH.map((tt) => (
            <li key={tt.name} className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tt.part}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] font-bold text-slate-900">
                {tt.name}
                <span className="font-mono text-[12px] font-normal text-slate-500">{tt.pkg ? ver(tt.pkg) : t("managed by Cloudflare")}</span>
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{tt.what}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-slate-500">
          {t("The full list of all libraries used is in")} <code>package.json</code> ({Object.keys(dependencies).length} {t("for the app itself,")}{" "}
          {Object.keys(devDependencies).length} {t("for building and testing).")}
        </p>
      </Panel>
      <Panel title={t("Glossary")}>
        <dl className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
          {GLOSSARY.map(([term, text]) => (
            <div key={term}>
              <dt className="text-[13px] font-bold text-slate-900">{term}</dt>
              <dd className="text-[13px] leading-relaxed text-slate-600">{text}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}

/* ---------------------------------- database ------------------------------- */

function DatabaseTab({ info, loading }: { info: Info | null; loading: boolean }) {
  const [q, setQ] = useState("");
  const tables = useMemo(() => (info?.database.tables ?? []).filter((tt) => !q.trim() || `${tt.name} ${tt.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())), [info, q]);
  const totalRows = (info?.database.tables ?? []).reduce((a, tt) => a + tt.rows, 0);
  return (
    <div className="space-y-4">
      <Panel title={t("The database in numbers")}>
        {loading && !info && <Loading />}
        {info && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [t("Type"), info.database.engine],
              [t("Name"), info.database.name],
              [t("Size"), formatBytes(info.database.sizeBytes)],
              [t("Tables / rows"), `${info.database.tables.length} / ${fmtNum(totalRows)}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</dt>
                <dd className="mt-1 text-[14px] font-bold text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      <Panel title={t("Does VIBIN run on Microsoft SQL Server? Can I use SSMS?")}>
        <div className="max-w-3xl space-y-3 text-[13px] leading-relaxed text-slate-700">
          <p>
            <strong>{t("No, it does not.")}</strong> {t("VIBIN uses")} <strong>Cloudflare D1</strong>{t(", an SQLite database. You can see that in the project: the connection is in")} <code>wrangler.jsonc</code> (
            <code>d1_databases</code>{t("), the code uses")} <code>drizzle-orm/d1</code> {t("and the settings say")} <code>dialect: "sqlite"</code>.
          </p>
          <p>
            <strong>SQL Server Management Studio (SSMS)</strong> {t("only works with Microsoft SQL Server and Azure SQL. A D1 database has")} <strong>{t("no server name, no port and no SQL login")}</strong>{t(": you only reach it through Cloudflare. So you cannot connect SSMS to it, not even with an intermediate step you could set up yourself.")}
          </p>
          <p className="font-semibold text-slate-900">{t("What you can use, from safe to technical:")}</p>
          <div className="space-y-2">
            {[
              {
                t: t("This admin panel"),
                d: (
                  <>
                    {t("View data and change it safely, with checks, log and undo:")} <strong>{t("Admin → Database management")}</strong> {t("(also an Excel export and import with a check beforehand).")}
                  </>
                ),
                r: <Badge tone="green">{t("low risk")}</Badge>,
              },
              {
                t: "Cloudflare-dashboard",
                d: (
                  <>
                    dash.cloudflare.com → <em>Storage &amp; databases</em> → <em>D1 SQL database</em> → <code>vibin-db</code>{t(": view tables, run SQL (Console).")}
                  </>
                ),
                r: <Badge tone="amber">{t("medium: changes are final immediately")}</Badge>,
              },
              {
                t: t("View a copy"),
                d: (
                  <>
                    {t("On a computer with Node.js:")} <code className="break-all">npx wrangler d1 export vibin-db --remote --output=kopie.sql</code>{t(". Open that file in the free")} <em>DB Browser for SQLite</em>{" "}
                    {t("(menu File → Import → Database from SQL file). You then work on a copy, not on the real database.")}
                  </>
                ),
                r: <Badge tone="green">{t("low risk (only a copy)")}</Badge>,
              },
            ].map((x) => (
              <div key={x.t} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-bold text-slate-900">{x.t}</p>
                  {x.r}
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{x.d}</p>
              </div>
            ))}
          </div>
          <p className="font-semibold text-slate-900">{t("Preferably do not do this directly in the database console:")}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <code>DELETE</code> of <code>UPDATE</code> {t("without")} <code>WHERE</code>{t(": that changes or erases")} <em>{t("all")}</em> {t("rows.")}
            </li>
            <li>
              <code>DROP TABLE</code> {t("or removing columns. Database updates belong in a migration, so that the code and the database stay in step.")}
            </li>
            <li>
              {t("Changing tables that are about signing in (")}<code>users</code>, <code>admin_sessions</code>, <code>admin_totp</code>, <code>credentials</code>{t("): you can lock yourself or others out or damage secrets.")}
            </li>
            <li>
              {t("Touching")} <code>d1_migrations</code> {t(": then the database no longer knows which updates have been run already.")}
            </li>
            <li>{t("Big changes without knowing a restore point first (see the tab Frequently asked questions: backup and restore).")}</li>
          </ul>
        </div>
      </Panel>

      <Panel
        title={t("What is in the database")}
        right={<Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search for a table…")} aria-label={t("Search for a table")} className="w-52" />}
        subtitle={t("All tables with the number of rows right now.")}
      >
        {loading && !info && <Loading />}
        {info && (
          <ul className="divide-y divide-slate-100">
            {tables.map((tt) => (
              <li key={tt.name} className="py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <code className="break-all text-[12px] text-slate-800">{tt.name}</code>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">{fmtNum(tt.rows)}</span>
                </div>
                {tt.note && <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{tr(tt.note)}</p>}
              </li>
            ))}
            {tables.length === 0 && <li className="py-6 text-center text-[13px] text-slate-500">{t("No table found for \"")}{q}".</li>}
          </ul>
        )}
      </Panel>

      {info && info.database.migrations.length > 0 && (
        <Panel title={t("Database updates (migrations): {migrations} run", { migrations: info.database.migrations.length })}>
          <details>
            <summary className="cursor-pointer text-[13px] font-semibold text-brand-700">{t("Show the list")}</summary>
            <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
              {info.database.migrations.map((m) => (
                <li key={m.name} className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1 text-[12px]">
                  <code>{m.name}</code>
                  <span className="shrink-0 text-slate-400">{m.appliedAt ? String(m.appliedAt).slice(0, 10) : ""}</span>
                </li>
              ))}
            </ul>
          </details>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------- integrations ------------------------------ */

const RESEARCH: { title: string; verdict: string; tone: "green" | "amber" | "slate"; body: ReactNode }[] = [
  {
    title: t("VIBIN's own document storage (chosen for documents)"),
    verdict: t("Best choice to start with"),
    tone: "green",
    body: (
      <>
        {t("Documents are stored in encrypted-protected form in the same database, kept separate per company, with the same login and the same log as everything else. Nothing is public. No extra account needed. Limit: about 10 MB per file and the size of the database (500 MB free, 10 GB paid). Later R2 or Google Drive can be linked without rewriting the rest.")}
      </>
    ),
  },
  {
    title: "Google Drive",
    verdict: t("Possible, but needs your permission and a Google project"),
    tone: "amber",
    body: (
      <>
        {t("The Drive API can make folders, upload, download, move, rename, delete, search and share. Linking safely goes through")} <em>OAuth</em> {t("with the narrowest scope (")}<code>drive.file</code>{t(": only files that VIBIN makes itself). That needs: a Google Cloud project, a consent screen, a client ID and secret, and your approval once. The key (refresh token) belongs encrypted on the server (the existing vault), never in the browser. Note: with an app that is still in \"testing\" the permission expires after 7 days; for that the project has to be set to \"in production\". I cannot arrange this myself: those are your accounts.")}
      </>
    ),
  },
  {
    title: "Excel Online / OneDrive (Microsoft Graph)",
    verdict: t("Possible, works best with Microsoft 365"),
    tone: "amber",
    body: (
      <>
        {t("Through Microsoft Graph VIBIN can read an Excel file in OneDrive and notice changes (periodically asking \"has the file changed?\"). Needed: an app registration at Microsoft (Entra ID), a client ID and secret and your permission. It works best for files in OneDrive for Business or SharePoint.")}
      </>
    ),
  },
  {
    title: "Google Sheets",
    verdict: t("Possible, suitable if you prefer working in Google"),
    tone: "amber",
    body: (
      <>
        {t("With the Sheets API VIBIN can read and write cells. Noticing changes is possible by periodically asking for the \"last changed\" time. Same Google project and OAuth permission as with Drive.")}
      </>
    ),
  },
  {
    title: t("An Excel file on your own computer"),
    verdict: t("Cannot be followed automatically"),
    tone: "slate",
    body: (
      <>
        {t("An online server cannot look into your computer. Workable routes: upload the file by hand (we build that), or put the file in a synchronised OneDrive or Google Drive folder and then let the online copy be followed.")}
      </>
    ),
  },
];

function Integrations({ info, loading }: { info: Info | null; loading: boolean }) {
  return (
    <div className="space-y-4">
      <Panel title={t("What is connected now?")} subtitle={t("Only 'yes/no': the keys themselves are never shown.")}>
        {loading && !info && <Loading />}
        {info && (
          <>
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Service")}</Th>
                    <Th>{t("What for")}</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {info.services.map((s) => (
                    <Tr key={s.key}>
                      <Td className="font-semibold">{s.name}</Td>
                      <Td className="text-slate-600">
                        {tr(s.purpose)}
                        {s.detail ? <span className="block text-[12px] text-slate-400">{s.detail}</span> : null}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Badge tone={s.state === "connected" ? "green" : "slate"}>{s.state === "connected" ? t("connected") : t("not set")}</Badge>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            <ul className="space-y-2 md:hidden">
              {info.services.map((s) => (
                <li key={s.key} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] font-bold text-slate-900">{s.name}</p>
                    <Badge tone={s.state === "connected" ? "green" : "slate"}>{s.state === "connected" ? "verbonden" : t("not set")}</Badge>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{tr(s.purpose)}</p>
                  {s.detail && <p className="mt-0.5 text-[12px] text-slate-400">{s.detail}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <Panel title={t("Possible links (researched)")} subtitle={t("This is research, not a built link. What is still needed from you is listed with it.")}>
        <div className="space-y-3">
          {RESEARCH.map((r) => (
            <div key={r.title} className="rounded-lg border border-slate-200 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[13px] font-bold text-slate-900">{r.title}</h3>
                <Badge tone={r.tone}>{r.verdict}</Badge>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{r.body}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------ FAQ ---------------------------------- */

function Faq({ info }: { info: Info | null }) {
  const qa: { q: string; a: ReactNode }[] = [
    {
      q: t("Where is my database?"),
      a: (
        <>
          {t("At Cloudflare, as a D1 database with the name")} <code>vibin-db</code>
          {info ? t("(now {sizeBytes}, {tables} tables)", { sizeBytes: formatBytes(info.database.sizeBytes), tables: info.database.tables.length }) : ""}{t(". Not on your computer and not in GitHub. You see it in the Cloudflare dashboard under")} <em>Storage &amp; databases → D1 SQL database → vibin-db</em>{t("; there it also says in which region Cloudflare keeps it.")}
        </>
      ),
    },
    {
      q: t("How can I open my database?"),
      a: (
        <>
          {t("See the tab")} <em>Database</em>{t(": the safest way is a copy (")}<code>npx wrangler d1 export vibin-db --remote --output=kopie.sql</code>{t(") to view in DB Browser for SQLite. If you want to look in the real database, use the Cloudflare dashboard (Console). SSMS does not work: this is not SQL Server.")}
        </>
      ),
    },
    {
      q: t("Which programming language does VIBIN use?"),
      a: (
        <>
          <strong>TypeScript</strong> {t("(JavaScript with extra checking) for both the website and the server,")} <strong>SQL</strong> {t("for the database and")} <strong>CSS</strong> {t("(via Tailwind) for the styling.")}
        </>
      ),
    },
    {
      q: t("How can I change the website?"),
      a: (
        <>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>{t("Activities")}</strong> {t("(texts, prices, photo links): Admin → Activities. That is visible immediately.")}
            </li>
            <li>
              <strong>{t("Texts in the app")}</strong>{t(": file")} <code>src/client/lib/i18n.tsx</code>{t(", through Admin → File Manager (if GitHub is linked). Such a change first goes to a separate branch (")}<code>admin-edits</code>{t("); you merge it on GitHub and put it live. Who may change this file is under")} <em>File access</em>.
            </li>
            <li>
              <strong>{t("Looks or new features")}</strong>{t(": that is programming work. Ask a developer or Claude, then it is tested and put live.")}
            </li>
          </ul>
        </>
      ),
    },
    {
      q: t("Where are the images?"),
      a: (
        <>
          {t("Photos of activities are on the providers' websites; VIBIN only keeps the link (and shows a colour block if the photo does not load). VIBIN's logos and icons are in the folder")} <code>public</code> en{" "}
          <code>brand</code> {t("in the code. Profile photos go to R2 as soon as that is switched on (now:")} {info?.services.find((s) => s.key === "r2")?.state === "connected" ? "ingeschakeld" : t("not switched on, so initials")}).
        </>
      ),
    },
    {
      q: t("Where are my documents (contracts, invoices, logos, Excel files)?"),
      a: (
        <>
          <p>
            In <strong>{t("Admin → File storage")}</strong>{t(". Those documents are")} <strong>{t("private in the database")}</strong> {t("(in pieces, each file checked with a fingerprint), not on a website or in GitHub. So they never have a public address: every file is only handed to signed-in people with the right permissions, and every download is written to the log.")}
          </p>
          <p className="mt-1.5">
            {t("Limits: at most 10 MB per file and by default 300 MB together (the database of the whole app may be 500 MB on the free plan). What you delete goes to the trash first; only the owner can erase it for good. Because they are in the database, they are also in every backup of the database (see below).")}
          </p>
        </>
      ),
    },
    {
      q: t("How do I make a contract with a company?"),
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong>{t("Admin → Companies & Partners")}</strong>{t(": add the company (or take it over from the outreach data) and fill in at least the official name and the company number, plus a contact person.")}
            </li>
            <li>
              {t("Once, by the owner:")} <strong>{t("Contracts → VIBIN's details")}</strong> {t("(legal name, address, company number, who signs, court). That is never guessed.")}
            </li>
            <li>
              {t("On the company's page:")} <strong>{t("New contract")}</strong> {t("→ type (commission, fixed fee, affiliate, other) → financial agreements → conditions → check of the text →")} <strong>{t("Save as draft")}</strong>.
            </li>
            <li>{t("The PDF and the Word file are straight in the company's file (folder Contracts). The owner approves; after that you mark the contract as signed and later active.")}</li>
          </ol>
          <p className="mt-1.5">{t("The text comes from your own templates in")} <code>documents/contracts</code> {t("and is")} <strong>{t("not legally checked")}</strong>{t(": the screen shows per contract what a lawyer has to look at.")}</p>
        </>
      ),
    },
    {
      q: t("Where do I see what a company still has to pay?"),
      a: (
        <>
          {t("On the company's page, tab")} <strong>{t("Finance")}</strong> {t("(and all companies together under")} <strong>{t("Admin → Finance")}</strong>{t("): invoices, payments and credit notes. What is still outstanding is calculated from the payments, not typed in. It is bookkeeping: VIBIN does not pay, send or collect anything here.")}
        </>
      ),
    },
    {
      q: t("How do I make a backup, and how do I restore it?"),
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong>{t("Admin → Data & backups → Backups → Make a backup now.")}</strong> {t("It is read back and checked straight away. In addition VIBIN makes a backup by itself every day (on/off tick on the same page).")}
            </li>
            <li>
              <strong>{t("Download")}</strong> {t("and keep it on your own computer or disk: only then will you survive losing the whole database.")} <strong>{t("Also keep the ENCRYPTION_KEY separately")}</strong>{t(": without that key every backup is unreadable.")}
            </li>
            <li>
              <strong>{t("Restore…")}</strong>{t(": you first see what would change (added, changed, removed), type the word RESTORE, and VIBIN automatically makes a restore point of now. Restoring happens in one go or not at all.")}
            </li>
          </ol>
          <p className="mt-1.5">
            {t("The contents of the files (the PDFs themselves) are not in a backup, but the list of them is; the button “Check stored files” shows what is missing or damaged. Everything is explained in")} <code>docs/backups.md</code>.
          </p>
        </>
      ),
    },
    {
      q: t("How do I change a lot of data at once (Excel)?"),
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              {t("Go to")} <strong>{t("Admin → Database management")}</strong>{t(", choose the table (e.g. Activities), search or filter if you like and click")} <strong>{t("Export to Excel")}</strong>.
            </li>
            <li>{t("In Excel only change cells in the")} <strong>{t("blue")}</strong> {t("columns and leave")} <code>id</code> en <code>_rev</code> {t("alone. Save as .xlsx.")}</li>
            <li>
              {t("Click on")} <strong>{t("Import from Excel")}</strong>{t(". You first see exactly what would change (and which rows cannot be used, with the reason). Only after your confirmation is it applied.")}
            </li>
            <li>{t("Does it not fit? Through the tab")} <strong>{t("History")}</strong> {t("you undo the whole import in one go.")}</li>
          </ol>
          <p className="mt-1.5">{t("Only existing rows are updated; adding or deleting new rows is not done through Excel. If somebody changed a row in VIBIN after you made the Excel, that row is not overwritten but reported separately.")}</p>
        </>
      ),
    },
    {
      q: t("How do I take a backup?"),
      a: (
        <>
          <p>
            {t("Cloudflare makes")} <strong>{t("automatically and continuously")}</strong> {t("restore points (")}<em>Time Travel</em>{t("): you can restore the database to any minute of the past")} <strong>{t("7 days")}</strong> {t("(free plan) or")} <strong>{t("30 days")}</strong> {t("(paid plan). That is always on and costs nothing extra.")}
          </p>
          <p className="mt-1.5">
            {t("Keep a copy of your own (recommended, outside Cloudflare):")} <code>npx wrangler d1 export vibin-db --remote --output=backup.sql</code> {t("on a computer with Node.js, and keep the file somewhere safe.")}
          </p>
        </>
      ),
    },
    {
      q: t("How do I restore a backup?"),
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              {t("First note the current restore point:")} <code>npx wrangler d1 time-travel info vibin-db</code>.
            </li>
            <li>
              {t("Restore to a moment:")} <code>npx wrangler d1 time-travel restore vibin-db --timestamp=&lt;unix-tijd&gt;</code> {t("(or with")} <code>--bookmark=…</code>).
            </li>
            <li>{t("The command also shows the")} <em>{t("previous")}</em> {t("restore point. Keep that: with it you can undo the restore.")}</li>
          </ol>
          <p className="mt-1.5">
            {t("Careful: this restores the")} <strong>{t("whole")}</strong> {t("database. Everything that happened after that moment (new users, swipes) is then gone.")}
          </p>
        </>
      ),
    },
    {
      q: t("How do I add a new activity?"),
      a: (
        <>
          {t("Admin → Activities →")} <em>{t("+ Activity")}</em> {t("for one activity, or")} <em>{t("Import CSV")}</em> {t("for a list. With an import you first see a preview of what changes before anything is saved.")}
        </>
      ),
    },
    {
      q: t("How does the login work?"),
      a: (
        <>
          <strong>{t("Users:")}</strong> {t("e-mail + password. The password is never stored, only an unreadable derivative (PBKDF2-SHA-256, about 600,000 rounds). After signing in you get a session cookie that scripts cannot read.")} <strong>{t("Admin panel:")}</strong> {t("separate login with password")} <em>{t("and")}</em> {t("a code from an authenticator app, a session of its own of 12 hours, and recovery codes for emergencies. Too many wrong attempts are slowed down.")}
        </>
      ),
    },
    {
      q: t("How does the admin panel work?"),
      a: (
        <>
          {t("It is the same website at the address")} <code>/admin</code>{t(". What you see depends on your role and your permissions, but the real check always happens on the server: even if somebody changed the buttons in the browser, the server refuses what is not allowed. Important actions go in the log (Admin → Audit log).")}
        </>
      ),
    },
    {
      q: t("How is data stored?"),
      a: (
        <>
          {t("In tables in the database (see the Database tab for all tables). Passwords and secrets are only in there unreadable or encrypted. The server talks to the database through fixed questions (no loose SQL texts), so typed text is never run as a command.")}
        </>
      ),
    },
  ];
  return (
    <Panel title={t("Frequently asked questions")}>
      <div className="divide-y divide-slate-200">
        {qa.map((x) => (
          <details key={x.q} className="group py-1">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 py-2 text-[13px] font-semibold text-slate-900 marker:hidden">
              {x.q}
              <span className="text-slate-400 transition-transform group-open:rotate-90" aria-hidden="true">
                ›
              </span>
            </summary>
            <div className="max-w-3xl pb-3 text-[13px] leading-relaxed text-slate-600">{x.a}</div>
          </details>
        ))}
      </div>
    </Panel>
  );
}
