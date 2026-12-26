import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dependencies, devDependencies, version as appVersion } from "../../../../package.json";
import { cc } from "../api";
import { useResource } from "../lib";
import { Badge, ErrorNote, Input, Loading, PageTitle, Panel, Table, Td, Th, Tr, fmtNum } from "../ui";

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
  { id: "overzicht", label: "Overzicht" },
  { id: "schema", label: "Schema" },
  { id: "techniek", label: "Techniek" },
  { id: "database", label: "Database" },
  { id: "integraties", label: "Integraties" },
  { id: "faq", label: "Veelgestelde vragen" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const formatBytes = (n: number | null) => (n == null ? "onbekend" : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function SystemInfo() {
  const [tab, setTab] = useState<TabId>(() => {
    const h = window.location.hash.replace("#", "") as TabId;
    return TABS.some((t) => t.id === h) ? h : "overzicht";
  });
  const info = useResource<Info>(() => cc<Info>("/sysinfo"), "sysinfo");
  // the address (#schema, #faq …) and the browser's back/forward buttons stay in step with the tab
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace("#", "") as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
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
      <PageTitle title="Systeeminformatie" />
      <p className="mb-4 max-w-3xl text-[13px] text-slate-600">
        Hier staat in gewone taal hoe VIBIN in elkaar zit en waar alles staat. De gegevens komen uit het project zelf en uit de live omgeving, niets is verzonnen. Wachtwoorden
        en geheime sleutels worden hier nooit getoond.
      </p>

      <div role="tablist" aria-label="Onderdelen" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => go(t.id)}
            className={`rounded-md px-3 py-2 text-[13px] font-semibold transition-colors ${
              tab === t.id ? "bg-brand-500 text-white" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {t.label}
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
      <Panel title="VIBIN in één minuut">
        <p className="max-w-3xl text-[13px] leading-relaxed text-slate-700">
          VIBIN bestaat uit <strong>vier delen</strong>. Alles samen draait bij één bedrijf, <strong>Cloudflare</strong>. Er staat niets op een eigen server en
          niets op jouw computer (behalve wat jij zelf downloadt).
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Card title="1. De website">
            <p>
              Wat bezoekers zien: startpagina, swipen, groepen, plannen. Gebouwd met <em>React</em>. Het werkt op telefoon, tablet en computer. Dit beheerpaneel is
              dezelfde website, op het adres <code>/admin</code>.
            </p>
          </Card>
          <Card title="2. De server">
            <p>
              Een klein programma (een <em>Cloudflare Worker</em>). Het ontvangt de vragen van de website, controleert wie je bent en wat je mag, en praat dan met de
              database. De website praat <strong>nooit</strong> rechtstreeks met de database.
            </p>
          </Card>
          <Card title="3. De database">
            <p>
              <em>Cloudflare D1</em>: hier staan alle gegevens (gebruikers, groepen, activiteiten, swipes, plannen, het logboek). D1 is een SQLite-database die Cloudflare
              voor je beheert. Het is <strong>geen</strong> Microsoft SQL Server.
            </p>
          </Card>
          <Card title="4. De diensten eromheen">
            <p>
              Cloudflare (het adres vibin.be, snelheid, beveiliging), GitHub (de code), Resend (e-mail), Google Street View (foto's), Anthropic (eerste antwoord in de
              helpdesk). Een deel is optioneel: zie het tabblad <em>Integraties</em>.
            </p>
          </Card>
        </div>
      </Panel>

      <Panel title="Wat gebeurt er als iemand vibin.be opent?">
        <ol className="max-w-3xl list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>De browser vraagt vibin.be op. De aanvraag komt eerst bij <strong>Cloudflare</strong> (beveiliging, https, snelheid).</li>
          <li>Cloudflare geeft de aanvraag aan de <strong>VIBIN-server</strong>. Die zet beveiligingsregels op elk antwoord (alleen https, niet in andere sites in te sluiten, enzovoort).</li>
          <li>Voor een pagina geeft de server de <strong>website-bestanden</strong>; de website start in de browser.</li>
          <li>
            De website vraagt gegevens aan via <code>/api/…</code> (bijvoorbeeld de swipekaarten). De server controleert de <strong>login</strong>, de <strong>rechten</strong> en of er niet te vaak wordt
            gevraagd, en vraagt dan de <strong>database</strong>.
          </li>
          <li>De server stuurt alleen terug wat die persoon mag zien. De website toont het.</li>
        </ol>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Wie kan wat?">
          <ul className="space-y-1.5 text-[13px] leading-relaxed text-slate-700">
            <li>
              <strong>Eigenaar (jij):</strong> alles. Inloggen met wachtwoord <em>en</em> authenticator-app. Er is er maar één en die kan niet worden aangepast of weggehaald.
            </li>
            <li>
              <strong>Beheerder:</strong> alleen de onderdelen die jij aanvinkt (bijv. activiteiten, helpdesk).
            </li>
            <li>
              <strong>Developer:</strong> idem, plus eventueel bestanden. Zie <em>File access</em> voor welke bestanden (niveau 1, 2 of 3).
            </li>
            <li>
              <strong>Gebruiker:</strong> de gewone app; geen toegang tot het beheerpaneel.
            </li>
          </ul>
        </Panel>
        <Panel title="Huidige omgeving">
          {info ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="text-slate-500">Omgeving</dt>
              <dd className="font-medium">{info.app.env === "production" ? "Productie (live)" : info.app.env}</dd>
              <dt className="text-slate-500">Adres</dt>
              <dd className="font-medium">{info.app.appUrl}</dd>
              <dt className="text-slate-500">Versie van de code</dt>
              <dd className="font-medium">
                {appVersion}
                {info.app.buildId ? ` · build ${info.app.buildId}` : ""}
              </dd>
              <dt className="text-slate-500">Geplande taak</dt>
              <dd className="font-medium">{info.schedule.what}</dd>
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
          <Badge tone={state === "connected" ? "green" : "slate"}>{state === "connected" ? "verbonden" : "niet ingesteld"}</Badge>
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
      title="Hoe de onderdelen met elkaar verbonden zijn"
      subtitle="Getekend op basis van de echte instellingen. Doorgetrokken = verbonden, gestippeld = (nog) niet ingesteld of optioneel."
    >
      {loading && !info && <Loading />}
      <div className="mx-auto max-w-3xl">
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">Mensen</p>
        <div className="flex flex-wrap gap-2">
          <Node title="Bezoeker" sub="Website in de browser (telefoon, tablet, computer)" />
          <Node title="Jij en je team" sub="Beheerpaneel (/admin): wachtwoord + authenticator" />
          <Node title="Mobiele app" sub="Aparte app (Expo), praat met dezelfde server" dashed />
        </div>
        <Arrow label="internet · https://vibin.be" />
        <Node title="Cloudflare" sub="Adres vibin.be, beveiliging, snelheid" />
        <Arrow />
        <div className="rounded-xl border-2 border-brand-500/60 bg-brand-50/40 p-3">
          <p className="text-center text-[13px] font-bold text-brand-700">VIBIN-server (Cloudflare Worker)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Node title="Website-bestanden" sub="React-app + beheerpaneel" />
            <Node title="API (/api/…)" sub="Login, rechten, regels, antwoorden" />
            <Node title="Geplande taak" sub="Elke 30 min: live events" />
          </div>
        </div>
        <Arrow label="alleen via de server" />
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">Opslag</p>
        <div className="flex flex-wrap gap-2">
          <Node title="Database (D1)" sub="Alle gegevens én de privédocumenten: gebruikers, groepen, activiteiten, contracten, logboek" state={st("d1") ?? undefined} />
          <Node title="KV-geheugen" sub="Sessies en tellers tegen misbruik" state={st("kv") ?? undefined} />
          <Node title="R2-bestandsopslag" sub="Profielfoto's (optioneel)" state={st("r2")} dashed />
        </div>
        <div className="my-3 border-t border-dashed border-slate-300" />
        <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">Externe diensten (de server roept ze aan)</p>
        <div className="flex flex-wrap gap-2">
          <Node title="Resend" sub="E-mail" state={st("email")} />
          <Node title="Google Street View" sub="Foto's van locaties" state={st("streetview")} />
          <Node title="Anthropic" sub="Eerste antwoord helpdesk" state={st("support_ai")} />
          <Node title="GitHub" sub="De code en de File Manager" state={st("github")} />
        </div>
        <p className="mt-4 text-[12px] leading-relaxed text-slate-500">
          Foto's van activiteiten staan niet bij VIBIN maar op de websites van de aanbieders; VIBIN bewaart alleen de link. Het schema laat zien dat de browser nooit
          rechtstreeks bij de database, de sleutels of de externe diensten komt: alles loopt via de server.
        </p>
      </div>
    </Panel>
  );
}

/* -------------------------------- technology ------------------------------- */

const TECH: { part: string; name: string; pkg?: string; what: string }[] = [
  { part: "Programmeertaal", name: "TypeScript", pkg: "typescript", what: "Eén taal voor website én server: JavaScript met extra controle op fouten, nog vóór iets live gaat." },
  { part: "Website", name: "React", pkg: "react", what: "Bouwt de schermen en houdt ze bij." },
  { part: "Website", name: "Vite", pkg: "vite", what: "Maakt van de code de uiteindelijke website-bestanden." },
  { part: "Website", name: "Tailwind CSS", pkg: "tailwindcss", what: "De opmaak: kleuren, afstanden, lettertypes, het verschil tussen telefoon en computer." },
  { part: "Website", name: "React Router", pkg: "react-router-dom", what: "Wisselen tussen pagina's zonder de site opnieuw te laden." },
  { part: "Server", name: "Cloudflare Workers", what: "Waar de servercode draait: wereldwijd, dicht bij de bezoeker, zonder dat je een server beheert." },
  { part: "Server", name: "Hono", pkg: "hono", what: "Ordent de aanvragen aan de server (welke URL doet wat) en zet de beveiligingsstappen in de juiste volgorde." },
  { part: "Server", name: "Zod", pkg: "zod", what: "Controleert alles wat binnenkomt (type, lengte, verboden tekens) voordat de server er iets mee doet." },
  { part: "Database", name: "Cloudflare D1 (SQLite)", what: "De database zelf. Spreekt SQL, de taal voor databases." },
  { part: "Database", name: "Drizzle ORM", pkg: "drizzle-orm", what: "Zorgt dat de server de database veilig bevraagt (met vaste vragen waar de waarden los in worden gezet), zodat ingetypte tekst nooit als opdracht wordt uitgevoerd." },
  { part: "Beheerpaneel", name: "CodeMirror", pkg: "@codemirror/view", what: "De code-editor in de File Manager." },
  { part: "Kwaliteit", name: "Vitest", pkg: "vitest", what: "Automatische tests die bij elke wijziging draaien." },
  { part: "Kwaliteit", name: "ESLint", pkg: "eslint", what: "Controleert de code op slordigheden en gevaarlijke patronen." },
  { part: "Uitrollen", name: "Wrangler", pkg: "wrangler", what: "De Cloudflare-tool waarmee de nieuwe versie live wordt gezet (dat doet deploy.bat)." },
];

const GLOSSARY: [string, string][] = [
  ["Frontend", "Het deel dat in de browser draait: wat je ziet en aanraakt."],
  ["Backend / server", "Het deel dat op afstand draait: regels, login, database-toegang."],
  ["API", "De 'balie' van de server: de website stelt er vragen aan via adressen die met /api beginnen."],
  ["Worker", "Een programma dat Cloudflare voor je draait, op afroep, zonder eigen server."],
  ["Database", "De plek waar gegevens in tabellen staan, zoals Excel-bladen die aan elkaar gekoppeld zijn."],
  ["SQL", "De taal waarmee je een database iets vraagt of laat doen (SELECT = bekijken, UPDATE = wijzigen, DELETE = wissen)."],
  ["SQLite", "Een lichte soort database in één bestand. D1 is SQLite, door Cloudflare beheerd."],
  ["Migratie", "Een database-update (nieuwe tabel of kolom) die één keer wordt uitgevoerd. Ze staan in de map migrations."],
  ["Deploy", "Een nieuwe versie live zetten. Gebeurt met deploy.bat of automatisch via GitHub."],
  ["Secret", "Een geheime sleutel die alleen de server kent (niet in de code, niet in de browser)."],
  ["OAuth", "De standaard waarmee je een app toestemming geeft om bij jouw Google- of Microsoft-bestanden te komen, zonder je wachtwoord te geven."],
];

function Technology() {
  return (
    <div className="space-y-4">
      <Panel title="Waaruit VIBIN is gebouwd" subtitle="De versies komen rechtstreeks uit het bestand package.json van dit project.">
        <div className="hidden md:block">
          <Table>
            <thead>
              <tr>
                <Th>Onderdeel</Th>
                <Th>Techniek</Th>
                <Th>Versie</Th>
                <Th>Wat doet het</Th>
              </tr>
            </thead>
            <tbody>
              {TECH.map((t) => (
                <Tr key={t.name}>
                  <Td className="whitespace-nowrap text-slate-500">{t.part}</Td>
                  <Td className="whitespace-nowrap font-semibold">{t.name}</Td>
                  <Td mono>{t.pkg ? ver(t.pkg) || "–" : "beheerd door Cloudflare"}</Td>
                  <Td>{t.what}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
        <ul className="space-y-2 md:hidden">
          {TECH.map((t) => (
            <li key={t.name} className="rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t.part}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] font-bold text-slate-900">
                {t.name}
                <span className="font-mono text-[12px] font-normal text-slate-500">{t.pkg ? ver(t.pkg) : "beheerd door Cloudflare"}</span>
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{t.what}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-slate-500">
          De volledige lijst met alle gebruikte bibliotheken staat in <code>package.json</code> ({Object.keys(dependencies).length} voor de app zelf,{" "}
          {Object.keys(devDependencies).length} voor bouwen en testen).
        </p>
      </Panel>
      <Panel title="Woordenlijst">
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
  const tables = useMemo(() => (info?.database.tables ?? []).filter((t) => !q.trim() || `${t.name} ${t.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())), [info, q]);
  const totalRows = (info?.database.tables ?? []).reduce((a, t) => a + t.rows, 0);
  return (
    <div className="space-y-4">
      <Panel title="De database in cijfers">
        {loading && !info && <Loading />}
        {info && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Soort", info.database.engine],
              ["Naam", info.database.name],
              ["Grootte", formatBytes(info.database.sizeBytes)],
              ["Tabellen / rijen", `${info.database.tables.length} / ${fmtNum(totalRows)}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</dt>
                <dd className="mt-1 text-[14px] font-bold text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      <Panel title="Draait VIBIN op Microsoft SQL Server? Kan ik SSMS gebruiken?">
        <div className="max-w-3xl space-y-3 text-[13px] leading-relaxed text-slate-700">
          <p>
            <strong>Nee.</strong> VIBIN gebruikt <strong>Cloudflare D1</strong>, een SQLite-database. Dat zie je in het project: de verbinding staat in <code>wrangler.jsonc</code> (
            <code>d1_databases</code>), de code gebruikt <code>drizzle-orm/d1</code> en de instellingen zeggen <code>dialect: "sqlite"</code>.
          </p>
          <p>
            <strong>SQL Server Management Studio (SSMS)</strong> werkt alleen met Microsoft SQL Server en Azure SQL. Een D1-database heeft <strong>geen servernaam, geen poort en geen SQL-login</strong>: je bereikt
            hem alleen via Cloudflare. Je kunt SSMS er dus niet mee verbinden, ook niet met een tussenstap die je zelf zou kunnen instellen.
          </p>
          <p className="font-semibold text-slate-900">Wat je wél kunt gebruiken, van veilig naar technisch:</p>
          <div className="space-y-2">
            {[
              {
                t: "Dit beheerpaneel",
                d: (
                  <>
                    Gegevens bekijken en veilig wijzigen met controles, logboek en ongedaan maken: <strong>Admin → Databasebeheer</strong> (ook een Excel-export en -import met controle vooraf).
                  </>
                ),
                r: <Badge tone="green">laag risico</Badge>,
              },
              {
                t: "Cloudflare-dashboard",
                d: (
                  <>
                    dash.cloudflare.com → <em>Storage &amp; databases</em> → <em>D1 SQL database</em> → <code>vibin-db</code>: tabellen bekijken, SQL uitvoeren (Console).
                  </>
                ),
                r: <Badge tone="amber">middel: wijzigingen zijn direct definitief</Badge>,
              },
              {
                t: "Een kopie bekijken",
                d: (
                  <>
                    Op een computer met Node.js: <code className="break-all">npx wrangler d1 export vibin-db --remote --output=kopie.sql</code>. Open dat bestand in het gratis <em>DB Browser for SQLite</em>{" "}
                    (menu Bestand → Importeren → Database uit SQL-bestand). Je werkt dan op een kopie, niet op de echte database.
                  </>
                ),
                r: <Badge tone="green">laag risico (alleen een kopie)</Badge>,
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
          <p className="font-semibold text-slate-900">Doe dit liever niet rechtstreeks in de database-console:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <code>DELETE</code> of <code>UPDATE</code> zonder <code>WHERE</code>: dat wijzigt of wist <em>alle</em> rijen.
            </li>
            <li>
              <code>DROP TABLE</code> of kolommen verwijderen. Database-updates horen via een migratie, zodat de code en de database gelijk blijven.
            </li>
            <li>
              Tabellen aanpassen die over inloggen gaan (<code>users</code>, <code>admin_sessions</code>, <code>admin_totp</code>, <code>credentials</code>): je kunt jezelf of anderen buitensluiten of
              geheimen beschadigen.
            </li>
            <li>
              Aan <code>d1_migrations</code> komen: dan weet de database niet meer welke updates al zijn uitgevoerd.
            </li>
            <li>Grote wijzigingen zonder eerst een herstelpunt te kennen (zie het tabblad Veelgestelde vragen: back-up en herstel).</li>
          </ul>
        </div>
      </Panel>

      <Panel
        title="Wat zit er in de database"
        right={<Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek een tabel…" aria-label="Zoek een tabel" className="w-52" />}
        subtitle="Alle tabellen met het aantal rijen op dit moment."
      >
        {loading && !info && <Loading />}
        {info && (
          <ul className="divide-y divide-slate-100">
            {tables.map((t) => (
              <li key={t.name} className="py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <code className="break-all text-[12px] text-slate-800">{t.name}</code>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">{fmtNum(t.rows)}</span>
                </div>
                {t.note && <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{t.note}</p>}
              </li>
            ))}
            {tables.length === 0 && <li className="py-6 text-center text-[13px] text-slate-500">Geen tabel gevonden voor "{q}".</li>}
          </ul>
        )}
      </Panel>

      {info && info.database.migrations.length > 0 && (
        <Panel title={`Database-updates (migraties): ${info.database.migrations.length} uitgevoerd`}>
          <details>
            <summary className="cursor-pointer text-[13px] font-semibold text-brand-700">Toon de lijst</summary>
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
    title: "Eigen documentopslag in VIBIN (gekozen voor documenten)",
    verdict: "Beste keuze om mee te beginnen",
    tone: "green",
    body: (
      <>
        Documenten staan versleuteld-beschermd in dezelfde database, per bedrijf gescheiden, met dezelfde login en hetzelfde logboek als de rest. Niets is publiek.
        Geen extra account nodig. Grens: ± 10 MB per bestand en de grootte van de database (500 MB gratis, 10 GB betaald). Later is R2 of Google Drive eraan te
        koppelen zonder de rest te herschrijven.
      </>
    ),
  },
  {
    title: "Google Drive",
    verdict: "Kan, maar vraagt jouw toestemming en een Google-project",
    tone: "amber",
    body: (
      <>
        De Drive-API kan mappen maken, uploaden, downloaden, verplaatsen, hernoemen, verwijderen, zoeken en delen. Veilig koppelen gaat via <em>OAuth</em> met het
        smalste bereik (<code>drive.file</code>: alleen bestanden die VIBIN zelf maakt). Dat vraagt: een Google Cloud-project, een toestemmingsscherm, een
        client-ID en -geheim, en eenmalig jouw goedkeuring. De sleutel (refresh-token) hoort versleuteld op de server (de bestaande kluis), nooit in de browser. Let op: bij een
        app die nog in "testen" staat vervalt de toestemming na 7 dagen; daarvoor moet het project op "in productie" worden gezet. Dit kan ik niet zelf regelen: dat zijn jouw
        accounts.
      </>
    ),
  },
  {
    title: "Excel Online / OneDrive (Microsoft Graph)",
    verdict: "Kan, werkt het best met Microsoft 365",
    tone: "amber",
    body: (
      <>
        Via Microsoft Graph kan VIBIN een Excel-bestand in OneDrive lezen en wijzigingen opmerken (periodiek vragen "is het bestand veranderd?"). Nodig: een app-registratie bij
        Microsoft (Entra ID), een client-ID en -geheim en jouw toestemming. Het werkt het best voor bestanden in OneDrive for Business of SharePoint.
      </>
    ),
  },
  {
    title: "Google Sheets",
    verdict: "Kan, geschikt als je liever in Google werkt",
    tone: "amber",
    body: (
      <>
        Met de Sheets-API kan VIBIN cellen lezen en schrijven. Wijzigingen opmerken kan door periodiek de "laatst gewijzigd"-tijd te vragen. Zelfde Google-project en
        OAuth-toestemming als bij Drive.
      </>
    ),
  },
  {
    title: "Een Excel-bestand op je eigen computer",
    verdict: "Kan niet automatisch gevolgd worden",
    tone: "slate",
    body: (
      <>
        Een online server kan niet in jouw computer kijken. Werkbare routes: het bestand handmatig uploaden (dat bouwen we), of het bestand in een gesynchroniseerde
        OneDrive- of Google Drive-map zetten en dán de online kopie laten volgen.
      </>
    ),
  },
];

function Integrations({ info, loading }: { info: Info | null; loading: boolean }) {
  return (
    <div className="space-y-4">
      <Panel title="Wat is er nu gekoppeld?" subtitle="Alleen 'ja/nee': de sleutels zelf worden nooit getoond.">
        {loading && !info && <Loading />}
        {info && (
          <>
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>Dienst</Th>
                    <Th>Waarvoor</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {info.services.map((s) => (
                    <Tr key={s.key}>
                      <Td className="font-semibold">{s.name}</Td>
                      <Td className="text-slate-600">
                        {s.purpose}
                        {s.detail ? <span className="block text-[12px] text-slate-400">{s.detail}</span> : null}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Badge tone={s.state === "connected" ? "green" : "slate"}>{s.state === "connected" ? "verbonden" : "niet ingesteld"}</Badge>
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
                    <Badge tone={s.state === "connected" ? "green" : "slate"}>{s.state === "connected" ? "verbonden" : "niet ingesteld"}</Badge>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{s.purpose}</p>
                  {s.detail && <p className="mt-0.5 text-[12px] text-slate-400">{s.detail}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <Panel title="Mogelijke koppelingen (onderzocht)" subtitle="Dit is onderzoek, geen gebouwde koppeling. Wat er nog van jou nodig is staat erbij.">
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
      q: "Waar staat mijn database?",
      a: (
        <>
          Bij Cloudflare, als D1-database met de naam <code>vibin-db</code>
          {info ? ` (nu ${formatBytes(info.database.sizeBytes)}, ${info.database.tables.length} tabellen)` : ""}. Niet op jouw computer en niet in GitHub. Je ziet hem in het Cloudflare-dashboard
          onder <em>Storage &amp; databases → D1 SQL database → vibin-db</em>; daar staat ook in welke regio Cloudflare hem bewaart.
        </>
      ),
    },
    {
      q: "Hoe kan ik mijn database openen?",
      a: (
        <>
          Zie het tabblad <em>Database</em>: de veiligste manier is een kopie (<code>npx wrangler d1 export vibin-db --remote --output=kopie.sql</code>) bekijken in DB Browser for SQLite. Wil je
          in de echte database kijken, gebruik dan het Cloudflare-dashboard (Console). SSMS werkt niet: dit is geen SQL Server.
        </>
      ),
    },
    {
      q: "Welke programmeertaal gebruikt VIBIN?",
      a: (
        <>
          <strong>TypeScript</strong> (JavaScript met extra controle) voor zowel de website als de server, <strong>SQL</strong> voor de database en <strong>CSS</strong> (via Tailwind) voor de opmaak.
        </>
      ),
    },
    {
      q: "Hoe kan ik de website aanpassen?",
      a: (
        <>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Activiteiten</strong> (teksten, prijzen, foto-links): Admin → Activities. Dat is direct zichtbaar.
            </li>
            <li>
              <strong>Teksten in de app</strong>: bestand <code>src/client/lib/i18n.tsx</code>, via Admin → File Manager (als GitHub gekoppeld is). Zo'n wijziging gaat eerst naar een aparte tak (<code>admin-edits</code>);
              jij voegt hem op GitHub samen en zet hem live. Wie dit bestand mag aanpassen staat bij <em>File access</em>.
            </li>
            <li>
              <strong>Uiterlijk of nieuwe functies</strong>: dat is programmeerwerk. Vraag het aan een developer of aan Claude, dan wordt het getest en live gezet.
            </li>
          </ul>
        </>
      ),
    },
    {
      q: "Waar staan de afbeeldingen?",
      a: (
        <>
          Foto's van activiteiten staan op de websites van de aanbieders; VIBIN bewaart alleen de link (en toont een kleurvlak als de foto niet laadt). Logo's en iconen van VIBIN staan in de map <code>public</code> en{" "}
          <code>brand</code> in de code. Profielfoto's gaan naar R2 zodra dat is ingeschakeld (nu: {info?.services.find((s) => s.key === "r2")?.state === "connected" ? "ingeschakeld" : "niet ingeschakeld, dus initialen"}).
        </>
      ),
    },
    {
      q: "Waar staan mijn documenten (contracten, facturen, logo's, Excel-bestanden)?",
      a: (
        <>
          <p>
            In <strong>Admin → Bestanden</strong>. Die documenten staan <strong>privé in de database</strong> (in stukjes, per bestand gecontroleerd met een vingerafdruk), niet op een website of in GitHub. Ze hebben dus nooit een openbaar adres: elk bestand wordt alleen aan
            ingelogde mensen met de juiste rechten gegeven, en elke download komt in het logboek.
          </p>
          <p className="mt-1.5">
            Grenzen: maximaal 10 MB per bestand en samen standaard 300 MB (de database van de hele app mag op het gratis plan 500 MB zijn). Wat je verwijdert gaat eerst naar de prullenbak; alleen de eigenaar kan het voorgoed wissen. Omdat ze in de database staan, zitten ze ook in elke
            back-up van de database (zie hieronder).
          </p>
        </>
      ),
    },
    {
      q: "Hoe maak ik een contract met een bedrijf?",
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong>Admin → Bedrijven &amp; Partners</strong>: voeg het bedrijf toe (of neem het over uit de outreach-gegevens) en zet minstens de officiële naam en het ondernemingsnummer erin, plus een contactpersoon.
            </li>
            <li>
              Eenmalig, door de eigenaar: <strong>Contracten → Gegevens van VIBIN</strong> (juridische naam, adres, ondernemingsnummer, wie tekent, rechtbank). Dat wordt nooit geraden.
            </li>
            <li>
              Op de pagina van het bedrijf: <strong>Nieuw contract</strong> → soort (commissie, vaste vergoeding, affiliate, andere) → financiële afspraken → voorwaarden → controle van de tekst → <strong>Opslaan als concept</strong>.
            </li>
            <li>De PDF en het Word-bestand staan meteen in het dossier van het bedrijf (map Contracten). De eigenaar keurt goed; daarna maak je het contract als getekend en later actief.</li>
          </ol>
          <p className="mt-1.5">De tekst komt uit je eigen sjablonen in <code>documents/contracts</code> en is <strong>niet juridisch gecontroleerd</strong>: het scherm toont per contract waar een jurist naar moet kijken.</p>
        </>
      ),
    },
    {
      q: "Waar zie ik wat een bedrijf nog moet betalen?",
      a: (
        <>
          Op de pagina van het bedrijf, tabblad <strong>Financiën</strong> (en alle bedrijven samen bij <strong>Admin → Financiën</strong>): facturen, betalingen en creditnota’s. Wat nog openstaat wordt berekend uit de betalingen, niet ingetypt. Het is een administratie: VIBIN betaalt, verstuurt of int hier niets.
        </>
      ),
    },
    {
      q: "Hoe maak ik een back-up, en hoe zet ik die terug?",
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong>Admin → Systeem → Back-ups → Nu een back-up maken.</strong> Hij wordt meteen teruggelezen en gecontroleerd. Daarnaast maakt VIBIN elke dag zelf een back-up (aan/uit-vinkje op dezelfde pagina).
            </li>
            <li>
              <strong>Downloaden</strong> en op je eigen computer of schijf bewaren: alleen dan overleef je het verlies van de hele database. <strong>Bewaar ook de ENCRYPTION_KEY apart</strong>: zonder die sleutel is elke back-up onleesbaar.
            </li>
            <li>
              <strong>Terugzetten…</strong>: je ziet eerst wat er zou veranderen (toegevoegd, gewijzigd, verwijderd), typt het woord HERSTEL, en VIBIN maakt automatisch een herstelpunt van nu. Het terugzetten gebeurt in één keer of helemaal niet.
            </li>
          </ol>
          <p className="mt-1.5">
            De inhoud van de bestanden (de PDF&apos;s zelf) zit niet in een back-up, wel de lijst ervan; de knop “Bewaarde bestanden controleren” toont wat ontbreekt of beschadigd is. Alles staat uitgelegd in <code>docs/backups.md</code>.
          </p>
        </>
      ),
    },
    {
      q: "Hoe pas ik veel gegevens tegelijk aan (Excel)?",
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Ga naar <strong>Admin → Databasebeheer</strong>, kies de tabel (bijv. Activiteiten), zoek of filter eventueel en klik op <strong>Exporteren naar Excel</strong>.
            </li>
            <li>Pas in Excel alleen cellen in de <strong>blauwe</strong> kolommen aan en laat <code>id</code> en <code>_rev</code> met rust. Sla op als .xlsx.</li>
            <li>
              Klik op <strong>Importeren uit Excel</strong>. Je ziet eerst precies wat er zou veranderen (en welke rijen niet bruikbaar zijn, met de reden). Pas na jouw bevestiging wordt het toegepast.
            </li>
            <li>Past het niet? Via de tab <strong>Geschiedenis</strong> maak je de hele import in één keer ongedaan.</li>
          </ol>
          <p className="mt-1.5">Er worden alleen bestaande rijen bijgewerkt; nieuwe rijen toevoegen of verwijderen gebeurt niet via Excel. Heeft iemand een rij in VIBIN aangepast nadat jij de Excel maakte, dan wordt die rij niet overschreven maar apart gemeld.</p>
        </>
      ),
    },
    {
      q: "Hoe maak ik een backup?",
      a: (
        <>
          <p>
            Cloudflare maakt <strong>automatisch en continu</strong> herstelpunten (<em>Time Travel</em>): je kunt de database terugzetten naar elke minuut van de afgelopen <strong>7 dagen</strong> (gratis plan) of <strong>30 dagen</strong> (betaald plan).
            Dat staat altijd aan en kost niets extra.
          </p>
          <p className="mt-1.5">
            Een eigen kopie bewaren (aanrader, buiten Cloudflare): <code>npx wrangler d1 export vibin-db --remote --output=backup.sql</code> op een computer met Node.js, en het bestand op een veilige plek bewaren.
          </p>
        </>
      ),
    },
    {
      q: "Hoe herstel ik een backup?",
      a: (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Noteer eerst het huidige herstelpunt: <code>npx wrangler d1 time-travel info vibin-db</code>.
            </li>
            <li>
              Zet terug naar een moment: <code>npx wrangler d1 time-travel restore vibin-db --timestamp=&lt;unix-tijd&gt;</code> (of met <code>--bookmark=…</code>).
            </li>
            <li>Het commando toont ook het <em>vorige</em> herstelpunt. Bewaar dat: daarmee kun je het herstel ongedaan maken.</li>
          </ol>
          <p className="mt-1.5">
            Let op: dit zet de <strong>hele</strong> database terug. Alles wat na dat moment is gebeurd (nieuwe gebruikers, swipes) is dan weg.
          </p>
        </>
      ),
    },
    {
      q: "Hoe voeg ik een nieuwe activiteit toe?",
      a: (
        <>
          Admin → Activities → <em>+ Activity</em> voor één activiteit, of <em>Import CSV</em> voor een lijst. Bij een import zie je eerst een voorbeeld van wat er verandert voordat iets wordt opgeslagen.
        </>
      ),
    },
    {
      q: "Hoe werkt de login?",
      a: (
        <>
          <strong>Gebruikers:</strong> e-mail + wachtwoord. Het wachtwoord wordt nooit bewaard, alleen een onleesbare afgeleide (PBKDF2-SHA-256, ongeveer 600.000 rondes). Na het inloggen krijg je een
          sessie-cookie die niet door scripts uit te lezen is. <strong>Beheerpaneel:</strong> aparte login met wachtwoord <em>én</em> een code uit een authenticator-app, een eigen sessie van 12 uur, en herstelcodes
          voor noodgevallen. Te veel foute pogingen worden afgeremd.
        </>
      ),
    },
    {
      q: "Hoe werkt het beheerpaneel?",
      a: (
        <>
          Het is dezelfde website op het adres <code>/admin</code>. Wat je ziet hangt af van je rol en je rechten, maar de echte controle gebeurt altijd op de server: ook als iemand de knoppen in de browser zou
          aanpassen, weigert de server wat niet mag. Belangrijke acties komen in het logboek (Admin → Audit log).
        </>
      ),
    },
    {
      q: "Hoe worden gegevens opgeslagen?",
      a: (
        <>
          In tabellen in de database (zie het tabblad Database voor alle tabellen). Wachtwoorden en geheimen staan er alleen onleesbaar of versleuteld in. De server praat met de database via vaste vragen (geen
          losse SQL-teksten), zodat ingetypte tekst nooit als opdracht wordt uitgevoerd.
        </>
      ),
    },
  ];
  return (
    <Panel title="Veelgestelde vragen">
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
