import { useRef, useState } from "react";
import { adminUpload, cc } from "../api";
import { useMedia, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Panel, Table, Td, Th, Tr, fmtDate } from "../ui";

interface Snapshot {
  id: string;
  kind: "daily" | "manual" | "pre_restore" | "imported" | "pre_change";
  status: "running" | "ok" | "failed";
  createdAt: number;
  finishedAt: number | null;
  sizeBytes: number;
  tables: number;
  rows: number;
  verifiedAt: number | null;
  verifyOk: boolean | null;
  note: string | null;
  error: string | null;
}
interface Status {
  keyConfigured: boolean;
  autoEnabled: boolean;
  count: number;
  totalBytes: number;
  lastOk: { id: string; at: number; kind: Snapshot["kind"]; verified: boolean } | null;
  lastFailed: { at: number; error: string | null } | null;
  running: boolean;
  stale: boolean;
  ageHours: number | null;
}
interface Overview {
  status: Status;
  snapshots: Snapshot[];
  notIncluded: string[];
  neverRestored: string[];
}
interface Plan {
  dryRun: boolean;
  snapshotAt: number;
  tables: Array<{ name: string; snapshotRows: number; currentRows: number; add: number; change: number; remove: number; columnsLost: string[]; columnsNew: string[] }>;
  skipped: Array<{ name: string; reason: string }>;
  warnings: string[];
  totals: { add: number; change: number; remove: number };
}

const KIND: Record<Snapshot["kind"], string> = { daily: "Automatisch", manual: "Handmatig", pre_restore: "Herstelpunt", imported: "Uit bestand", pre_change: "Veiligheidskopie" };
const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const age = (h: number | null) => (h === null ? "" : h < 1 ? "minder dan een uur geleden" : h < 48 ? `${Math.round(h)} uur geleden` : `${Math.round(h / 24)} dagen geleden`);

/** Admin → Back-ups: make, check, download, import and restore the database back-ups. Owner only. */
export function Backups() {
  const d = useResource<Overview>(() => cc<Overview>("/backups"), "backups");
  const wide = useMedia("(min-width: 900px)");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<Snapshot | null>(null);
  const [deleting, setDeleting] = useState<Snapshot | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setMsg(null);
    setError(null);
    try {
      setMsg(await fn());
      d.reload();
    } catch (e) {
      setError(errText(e));
      d.reload();
    } finally {
      setBusy(null);
    }
  };
  const make = () =>
    run("make", async () => {
      const r = await cc<{ verify: { ok: boolean; rows: number } }>("/backups", { method: "POST", body: { kind: "manual" } });
      return r.verify.ok ? `Back-up gemaakt en gecontroleerd (${r.verify.rows} rijen).` : "Back-up gemaakt, maar de controle klopt niet.";
    });
  const verify = (s: Snapshot) =>
    run(`verify:${s.id}`, async () => {
      const r = await cc<{ ok: boolean; problems: string[]; rows: number }>(`/backups/${s.id}/verify`, { method: "POST", body: {} });
      if (!r.ok) throw new Error(`De controle vond een probleem: ${r.problems[0] ?? "onbekend"}`);
      return `Gecontroleerd: alles is in orde (${r.rows} rijen).`;
    });
  const download = (s: Snapshot) => {
    const a = document.createElement("a");
    a.href = `/api/admin/cc/backups/${s.id}/download`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setMsg("De download start. Bewaar het bestand op een veilige plek buiten VIBIN, en bewaar ook de ENCRYPTION_KEY: zonder die sleutel is het bestand onleesbaar.");
  };
  const importFile = (file: File) =>
    run("import", async () => {
      const r = (await adminUpload("/cc/backups/import", file)) as { alreadyThere: boolean; verify: { ok: boolean } };
      return r.alreadyThere ? "Deze back-up stond al in de lijst." : "De back-up uit het bestand is geopend, gecontroleerd en toegevoegd. Je kunt hem nu terugzetten.";
    });
  const toggleAuto = (auto: boolean) => run("auto", async () => {
    await cc("/backups/settings", { method: "PUT", body: { auto } });
    return auto ? "De automatische back-up staat aan." : "De automatische back-up staat uit.";
  });

  if (d.loading && !d.data) return <Loading label="Back-ups laden…" />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? "Niet te laden."} onRetry={d.reload} />;
  const { status, snapshots } = d.data;
  const tone = !status.keyConfigured || (status.lastFailed && status.stale) ? "red" : status.stale ? "amber" : "green";
  const headline = !status.keyConfigured
    ? "Er kan geen back-up gemaakt worden: de ENCRYPTION_KEY ontbreekt."
    : !status.lastOk
      ? "Er is nog geen back-up gemaakt."
      : status.stale
        ? `Je laatste back-up is oud (${age(status.ageHours)}).`
        : `Alles in orde: de laatste back-up is van ${age(status.ageHours)}.`;

  return (
    <div>
      <PageTitle title="Back-ups" right={<Btn variant="primary" loading={busy === "make"} disabled={!status.keyConfigured || busy !== null} onClick={() => void make()}>Nu een back-up maken</Btn>} />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">Een back-up is een versleutelde kopie van alle gegevens van VIBIN. Hij is nuttig als er per ongeluk iets wordt gewist of aangepast, of als je de site opnieuw moet opbouwen. Alleen de eigenaar ziet deze pagina.</p>

      {msg && (
        <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {msg}
        </p>
      )}
      {error && (
        <div className="mb-3" role="alert">
          <ErrorNote message={error} />
        </div>
      )}

      <div className={`mb-3 rounded-lg border p-3 ${tone === "green" ? "border-emerald-200 bg-emerald-50" : tone === "amber" ? "border-amber-200 bg-amber-50" : "border-rose-200 bg-rose-50"}`} aria-label="Stand van zaken">
        <p className={`text-sm font-semibold ${tone === "green" ? "text-emerald-900" : tone === "amber" ? "text-amber-900" : "text-rose-900"}`}>{headline}</p>
        <ul className="mt-1.5 space-y-0.5 text-[13px] text-slate-700">
          {status.lastOk && (
            <li>
              Laatste geslaagde back-up: <strong>{fmtDate(status.lastOk.at)}</strong> ({KIND[status.lastOk.kind].toLowerCase()}, {status.lastOk.verified ? "gecontroleerd" : "nog niet gecontroleerd"}).
            </li>
          )}
          {status.lastFailed && (
            <li className="text-rose-800">
              Laatste fout: <strong>{fmtDate(status.lastFailed.at)}</strong> — {status.lastFailed.error ?? "onbekend"}
            </li>
          )}
          <li>
            In totaal {status.count} back-up{status.count === 1 ? "" : "s"}, samen {size(status.totalBytes)}. Oude automatische back-ups worden vanzelf opgeruimd: de laatste 7 dagen blijven, plus 4 wekelijkse.
          </li>
        </ul>
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] font-medium text-slate-800">
          <input type="checkbox" className="h-4 w-4" checked={status.autoEnabled} disabled={busy !== null} onChange={(e) => void toggleAuto(e.target.checked)} />
          Elke dag automatisch een back-up maken (rond middernacht, zodra de dagelijkse controle hem nodig vindt)
        </label>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Btn disabled={busy !== null} onClick={() => fileInput.current?.click()} loading={busy === "import"}>
          Back-up uit een bestand toevoegen…
        </Btn>
        <Btn disabled={busy !== null} onClick={() => setFilesOpen(true)}>
          Bewaarde bestanden controleren
        </Btn>
        <input
          ref={fileInput}
          type="file"
          accept=".vibinbackup,application/octet-stream"
          className="hidden"
          aria-label="Kies een back-upbestand"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
      </div>

      <Panel title="Alle back-ups" bodyClassName="p-0">
        {snapshots.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Nog geen back-ups. Maak er hierboven een.</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>Gemaakt</Th>
                <Th>Soort</Th>
                <Th>Inhoud</Th>
                <Th>Grootte</Th>
                <Th>Controle</Th>
                <Th>Acties</Th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    {fmtDate(s.createdAt)}
                    {s.note && <span className="block max-w-[260px] truncate text-xs text-slate-500">{s.note}</span>}
                  </Td>
                  <Td>{KIND[s.kind]}</Td>
                  <Td>{s.status === "ok" ? `${s.tables} tabellen, ${s.rows} rijen` : <StatusBadge s={s} />}</Td>
                  <Td>{s.status === "ok" ? size(s.sizeBytes) : "—"}</Td>
                  <Td>{s.status === "ok" ? <Check s={s} /> : <StatusBadge s={s} />}</Td>
                  <Td>
                    <Actions s={s} busy={busy} onVerify={verify} onDownload={download} onRestore={setRestoring} onDelete={setDeleting} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <ul className="divide-y divide-slate-100">
            {snapshots.map((s) => (
              <li key={s.id} className="space-y-1.5 px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-900">
                  {fmtDate(s.createdAt)} <Badge tone="blue">{KIND[s.kind]}</Badge> {s.status === "ok" ? <Check s={s} /> : <StatusBadge s={s} />}
                </p>
                {s.note && <p className="break-words text-xs text-slate-500">{s.note}</p>}
                {s.status === "ok" && (
                  <p className="text-xs text-slate-500">
                    {s.tables} tabellen, {s.rows} rijen, {size(s.sizeBytes)}
                  </p>
                )}
                {s.status === "failed" && s.error && <p className="break-words text-xs text-rose-700">{s.error}</p>}
                <Actions s={s} busy={busy} onVerify={verify} onDownload={download} onRestore={setRestoring} onDelete={setDeleting} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Goed om te weten" className="mt-3">
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            <strong>Wat zit erin:</strong> alle gegevens van VIBIN (gebruikers, groepen, activiteiten, bedrijven, contracten, facturen, instellingen, de lijst van bestanden …), versleuteld met de ENCRYPTION_KEY.
          </li>
          <li>
            <strong>Wat zit er niet in:</strong> de inhoud van de bestanden zelf (de bytes van een PDF), lopende aanmeldingen en eenmalige links. Gebruik voor de bestanden de knop “Bewaarde bestanden controleren” en houd je eigen kopie van belangrijke contracten.
          </li>
          <li>
            <strong>Bewaar de ENCRYPTION_KEY apart</strong> (bijvoorbeeld in een wachtwoordmanager). Zonder die sleutel kan niemand een back-up openen — ook jij niet.
          </li>
          <li>
            <strong>Een kopie buiten VIBIN:</strong> download af en toe een back-up en bewaar hem op je eigen computer of schijf. Alleen dan overleef je het verlies van de hele database.
          </li>
          <li>
            <strong>Terugzetten is veilig:</strong> eerst een voorbeeld (wat wordt toegevoegd, gewijzigd, verwijderd), dan een automatisch herstelpunt van nu, dan pas het echte terugzetten — in één keer of helemaal niet. De logboeken worden nooit teruggezet.
          </li>
          <li>
            Daarnaast heeft Cloudflare zelf een “Time Travel” voor de database (terug naar elk moment van de laatste 30 dagen, alleen via het commando <code>wrangler d1 time-travel</code>). Zie de handleiding.
          </li>
        </ul>
      </Panel>

      {restoring && <RestoreDialog snapshot={restoring} onClose={() => setRestoring(null)} onDone={(text) => { setRestoring(null); setMsg(text); d.reload(); }} />}
      {deleting && (
        <ConfirmDialog
          title="Back-up verwijderen?"
          confirmLabel="Verwijderen"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await cc(`/backups/${deleting.id}`, { method: "DELETE" });
            setDeleting(null);
            setMsg("De back-up is verwijderd.");
            d.reload();
          }}
        >
          <p>De back-up van {fmtDate(deleting.createdAt)} wordt definitief verwijderd. Je laatste geslaagde back-up kan niet verwijderd worden.</p>
        </ConfirmDialog>
      )}
      {filesOpen && <FilesDialog onClose={() => setFilesOpen(false)} />}
    </div>
  );
}

function StatusBadge({ s }: { s: Snapshot }) {
  return s.status === "running" ? <Badge tone="amber">bezig…</Badge> : s.status === "failed" ? <Badge tone="red">mislukt</Badge> : <Badge tone="green">gelukt</Badge>;
}
function Check({ s }: { s: Snapshot }) {
  return s.verifyOk === true ? <Badge tone="green">gecontroleerd</Badge> : s.verifyOk === false ? <Badge tone="red">controle mislukt</Badge> : <Badge tone="amber">nog niet gecontroleerd</Badge>;
}

function Actions({ s, busy, onVerify, onDownload, onRestore, onDelete }: { s: Snapshot; busy: string | null; onVerify: (s: Snapshot) => void; onDownload: (s: Snapshot) => void; onRestore: (s: Snapshot) => void; onDelete: (s: Snapshot) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {s.status === "ok" && (
        <>
          <Btn loading={busy === `verify:${s.id}`} disabled={busy !== null} onClick={() => void onVerify(s)}>
            Controleren
          </Btn>
          <Btn disabled={busy !== null} onClick={() => onDownload(s)}>
            Downloaden
          </Btn>
          <Btn disabled={busy !== null} onClick={() => onRestore(s)}>
            Terugzetten…
          </Btn>
        </>
      )}
      <Btn variant="ghost" disabled={busy !== null || s.status === "running"} onClick={() => onDelete(s)}>
        Verwijderen
      </Btn>
    </div>
  );
}

/** The restore, in three steps: look (nothing changes), make a restore point, type the word. */
function RestoreDialog({ snapshot, onClose, onDone }: { snapshot: Snapshot; onClose: () => void; onDone: (text: string) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [word, setWord] = useState("");
  const [step, setStep] = useState<"idle" | "point" | "apply">("idle");
  const started = useRef(false);

  const preview = async () => {
    setLoading(true);
    setError(null);
    try {
      setPlan(await cc<Plan>(`/backups/${snapshot.id}/restore`, { method: "POST", body: { dryRun: true } }));
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };
  if (!started.current) {
    started.current = true;
    void preview();
  }
  const apply = async () => {
    setError(null);
    try {
      setStep("point");
      const point = await cc<{ id: string }>("/backups", { method: "POST", body: { kind: "pre_restore" } });
      setStep("apply");
      await cc(`/backups/${snapshot.id}/restore`, { method: "POST", body: { dryRun: false, confirm: word, restorePointId: point.id } });
      onDone(`De back-up van ${fmtDate(snapshot.createdAt)} is teruggezet. Er is een herstelpunt gemaakt van de situatie ervoor: kies bij "Terugzetten…" dat herstelpunt als je terug wilt.`);
    } catch (e) {
      setError(errText(e));
      setStep("idle");
    }
  };
  const changes = plan ? plan.totals.add + plan.totals.change + plan.totals.remove : 0;
  return (
    <Dialog
      title={`Terugzetten: back-up van ${fmtDate(snapshot.createdAt)}`}
      onClose={step === "idle" ? onClose : () => undefined}
      wide
      footer={
        <>
          <Btn onClick={onClose} disabled={step !== "idle"}>
            Annuleren
          </Btn>
          <Btn variant="danger" disabled={!plan || word !== "HERSTEL" || step !== "idle"} loading={step !== "idle"} onClick={() => void apply()}>
            {step === "point" ? "Herstelpunt maken…" : step === "apply" ? "Terugzetten…" : "Nu terugzetten"}
          </Btn>
        </>
      }
    >
      {loading && <Loading label="Ik vergelijk de back-up met wat er nu is (er verandert niets)…" />}
      {error && (
        <div className="mb-2" role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      {plan && (
        <div className="space-y-3 text-[13px] text-slate-700">
          <p>
            Zo zou het eruitzien: <strong className="text-emerald-700">{plan.totals.add} toegevoegd</strong>, <strong className="text-amber-700">{plan.totals.change} gewijzigd</strong>, <strong className="text-rose-700">{plan.totals.remove} verwijderd</strong>. {changes === 0 && "De back-up is gelijk aan de huidige gegevens: er verandert niets."}
          </p>
          {plan.warnings.map((w) => (
            <p key={w} className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
              {w}
            </p>
          ))}
          <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-1.5 font-semibold">Tabel</th>
                  <th className="px-2 py-1.5 text-right font-semibold">+</th>
                  <th className="px-2 py-1.5 text-right font-semibold">~</th>
                  <th className="px-2 py-1.5 text-right font-semibold">−</th>
                </tr>
              </thead>
              <tbody>
                {plan.tables
                  .filter((t) => t.add || t.change || t.remove)
                  .map((t) => (
                    <tr key={t.name} className="border-t border-slate-100">
                      <td className="px-2 py-1 font-medium text-slate-800">{t.name}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-emerald-700">{t.add || ""}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-amber-700">{t.change || ""}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-rose-700">{t.remove || ""}</td>
                    </tr>
                  ))}
                {changes === 0 && (
                  <tr>
                    <td className="px-2 py-3 text-center text-slate-500" colSpan={4}>
                      Geen verschillen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">+ toegevoegd (bestond toen, nu niet meer) · ~ gewijzigd · − verwijderd (bestaat nu, stond er toen nog niet in). De logboeken ({plan.skipped.map((s) => s.name).join(", ") || "audit_log …"}) worden nooit teruggezet.</p>
          <label className="block text-[13px] font-medium text-slate-800" htmlFor="restore-word">
            Typ het woord <strong>HERSTEL</strong> om te bevestigen:
          </label>
          <Input id="restore-word" value={word} onChange={(e) => setWord(e.target.value)} className="w-full sm:w-64" autoComplete="off" disabled={step !== "idle"} />
          <p className="text-xs text-slate-500">Vlak voor het terugzetten maak ik automatisch een herstelpunt van de situatie nu. Het terugzetten gebeurt in één keer: lukt het niet, dan is er niets veranderd.</p>
        </div>
      )}
    </Dialog>
  );
}

/** Re-reads the stored files and compares them with their fingerprints, a hundred at a time. */
function FilesDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<{ checked: number; ok: number; problems: Array<{ id: string; name: string; problem: string }>; done: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    void (async () => {
      let after: string | null = null;
      const acc = { checked: 0, ok: 0, problems: [] as Array<{ id: string; name: string; problem: string }>, done: false };
      try {
        for (;;) {
          const r: { checked: number; ok: number; problems: typeof acc.problems; next: string | null } = await cc(`/backups/files-check${after ? `?after=${encodeURIComponent(after)}` : ""}`);
          acc.checked += r.checked;
          acc.ok += r.ok;
          acc.problems.push(...r.problems);
          setState({ ...acc });
          if (!r.next) break;
          after = r.next;
        }
        acc.done = true;
        setState({ ...acc });
      } catch (e) {
        setError(errText(e));
      }
    })();
  }
  return (
    <Dialog title="Bewaarde bestanden controleren" onClose={onClose} footer={<Btn onClick={onClose}>Sluiten</Btn>}>
      <p className="mb-2 text-xs text-slate-600">Elk bestand in de bestandsbeheerder wordt opnieuw gelezen en vergeleken met de vingerafdruk van toen het werd geüpload. Zo merk je het als er iets beschadigd is of ontbreekt.</p>
      {error && <ErrorNote message={error} />}
      {!state && !error && <Loading label="Bestanden lezen…" />}
      {state && (
        <div className="space-y-2 text-[13px]">
          <p>
            {state.done ? "Klaar." : "Bezig…"} <strong>{state.checked}</strong> bestand{state.checked === 1 ? "" : "en"} gecontroleerd, <strong className="text-emerald-700">{state.ok} in orde</strong>
            {state.problems.length > 0 && (
              <>
                , <strong className="text-rose-700">{state.problems.length} met een probleem</strong>
              </>
            )}
            .
          </p>
          {state.problems.length > 0 && (
            <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-900">
              {state.problems.map((p) => (
                <li key={p.id} className="break-words">
                  <strong>{p.name}</strong>: {p.problem}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}
