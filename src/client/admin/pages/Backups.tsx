import { useRef, useState } from "react";
import { adminUpload, cc } from "../api";
import { useMedia, useResource } from "../lib";
import { ConfirmDialog, Dialog, errText } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Panel, Table, Td, Th, Tr, fmtDate } from "../ui";

import { t, tr } from "../i18n";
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

const KIND: Record<Snapshot["kind"], string> = { daily: t("Automatic"), manual: t("Manual"), pre_restore: t("Restore point"), imported: t("From a file"), pre_change: t("Safety copy") };
const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const age = (h: number | null) => (h === null ? "" : h < 1 ? t("less than an hour ago") : h < 48 ? t("{h} hours ago", { h: Math.round(h) }) : t("{h} days ago", { h: Math.round(h / 24) }));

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
      return r.verify.ok ? t("Backup made and checked ({rows} rows).", { rows: r.verify.rows }) : t("Backup made, but the check does not add up.");
    });
  const verify = (s: Snapshot) =>
    run(`verify:${s.id}`, async () => {
      const r = await cc<{ ok: boolean; problems: string[]; rows: number }>(`/backups/${s.id}/verify`, { method: "POST", body: {} });
      if (!r.ok) throw new Error(t("The check found a problem: {problem}", { problem: r.problems[0] ?? t("unknown") }));
      return t("Checked: everything is in order ({rows} rows).", { rows: r.rows });
    });
  const download = (s: Snapshot) => {
    const a = document.createElement("a");
    a.href = `/api/admin/cc/backups/${s.id}/download`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setMsg(t("The download is starting. Keep the file somewhere safe outside VIBIN, and keep the ENCRYPTION_KEY too: without that key the file cannot be read."));
  };
  const importFile = (file: File) =>
    run("import", async () => {
      const r = (await adminUpload("/cc/backups/import", file)) as { alreadyThere: boolean; verify: { ok: boolean } };
      return r.alreadyThere ? t("This backup was already in the list.") : t("The backup in the file was opened, checked and added. You can restore it now.");
    });
  const toggleAuto = (auto: boolean) => run("auto", async () => {
    await cc("/backups/settings", { method: "PUT", body: { auto } });
    return auto ? t("Automatic backup is on.") : t("Automatic backup is off.");
  });

  if (d.loading && !d.data) return <Loading label={t("Loading backups…")} />;
  if (d.error || !d.data) return <ErrorNote message={d.error ?? t("Could not be loaded.")} onRetry={d.reload} />;
  const { status, snapshots } = d.data;
  const tone = !status.keyConfigured || (status.lastFailed && status.stale) ? "red" : status.stale ? "amber" : "green";
  const headline = !status.keyConfigured
    ? t("No backup can be made: the ENCRYPTION_KEY is missing.")
    : !status.lastOk
      ? t("No backup has been made yet.")
      : status.stale
        ? t("Your last backup is old ({ageHours}).", { ageHours: age(status.ageHours) })
        : t("All good: the last backup is from {ageHours}.", { ageHours: age(status.ageHours) });

  return (
    <div>
      <PageTitle title="Back-ups" right={<Btn variant="primary" loading={busy === "make"} disabled={!status.keyConfigured || busy !== null} onClick={() => void make()}>{t("Make a backup now")}</Btn>} />
      <p className="-mt-2 mb-3 max-w-3xl text-xs text-slate-500">{t("A backup is an encrypted copy of all VIBIN data. It helps when something is deleted or changed by accident, or when you have to rebuild the site. Only the owner sees this page.")}</p>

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

      <div className={`mb-3 rounded-lg border p-3 ${tone === "green" ? "border-emerald-200 bg-emerald-50" : tone === "amber" ? "border-amber-200 bg-amber-50" : "border-rose-200 bg-rose-50"}`} aria-label={t("Where things stand")}>
        <p className={`text-sm font-semibold ${tone === "green" ? "text-emerald-900" : tone === "amber" ? "text-amber-900" : "text-rose-900"}`}>{headline}</p>
        <ul className="mt-1.5 space-y-0.5 text-[13px] text-slate-700">
          {status.lastOk && (
            <li>
              {t("Last successful backup:")} <strong>{fmtDate(status.lastOk.at)}</strong> ({KIND[status.lastOk.kind].toLowerCase()}, {status.lastOk.verified ? t("checked") : t("not checked yet")}).
            </li>
          )}
          {status.lastFailed && (
            <li className="text-rose-800">
              {t("Last error:")} <strong>{fmtDate(status.lastFailed.at)}</strong> — {status.lastFailed.error ?? t("unknown")}
            </li>
          )}
          <li>
            {t("In total")} {status.count} {status.count === 1 ? t("backup") : t("backups")}{t(", together")} {size(status.totalBytes)}{t(". Old automatic backups are cleaned up by themselves: the last 7 days are kept, plus 4 weekly ones.")}
          </li>
        </ul>
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] font-medium text-slate-800">
          <input type="checkbox" className="h-4 w-4" checked={status.autoEnabled} disabled={busy !== null} onChange={(e) => void toggleAuto(e.target.checked)} />
          {t("Make a backup automatically every day (around midnight, as soon as the daily check finds one is needed)")}
        </label>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Btn disabled={busy !== null} onClick={() => fileInput.current?.click()} loading={busy === "import"}>
          {t("Add a backup from a file…")}
        </Btn>
        <Btn disabled={busy !== null} onClick={() => setFilesOpen(true)}>
          {t("Check stored files")}
        </Btn>
        <input
          ref={fileInput}
          type="file"
          accept=".vibinbackup,application/octet-stream"
          className="hidden"
          aria-label={t("Choose a backup file")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
      </div>

      <Panel title={t("All backups")} bodyClassName="p-0">
        {snapshots.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">{t("No backups yet. Make one above.")}</p>
        ) : wide ? (
          <Table>
            <thead>
              <tr>
                <Th>{t("Made")}</Th>
                <Th>{t("Type")}</Th>
                <Th>{t("Contents")}</Th>
                <Th>{t("Size")}</Th>
                <Th>{t("Check")}</Th>
                <Th>{t("Actions")}</Th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    {fmtDate(s.createdAt)}
                    {s.note && <span className="block max-w-[260px] truncate text-xs text-slate-500">{tr(s.note)}</span>}
                  </Td>
                  <Td>{KIND[s.kind]}</Td>
                  <Td>{s.status === "ok" ? t("{tables} tables, {rows} rows", { tables: s.tables, rows: s.rows }) : <StatusBadge s={s} />}</Td>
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
                {s.note && <p className="break-words text-xs text-slate-500">{tr(s.note)}</p>}
                {s.status === "ok" && (
                  <p className="text-xs text-slate-500">
                    {s.tables} {t("tables,")} {s.rows} {t("rows,")} {size(s.sizeBytes)}
                  </p>
                )}
                {s.status === "failed" && s.error && <p className="break-words text-xs text-rose-700">{s.error}</p>}
                <Actions s={s} busy={busy} onVerify={verify} onDownload={download} onRestore={setRestoring} onDelete={setDeleting} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={t("Good to know")} className="mt-3">
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
          <li>
            <strong>{t("What is in it:")}</strong> {t("all VIBIN data (users, groups, activities, companies, contracts, invoices, settings, the list of files …), encrypted with the ENCRYPTION_KEY.")}
          </li>
          <li>
            <strong>{t("What is not in it:")}</strong> {t("the contents of the files themselves (the bytes of a PDF), active sign-ins and one-time links. For the files, use the button “Check stored files” and keep your own copy of important contracts.")}
          </li>
          <li>
            <strong>{t("Keep the ENCRYPTION_KEY separately")}</strong> {t("(for example in a password manager). Without that key nobody can open a backup — not even you.")}
          </li>
          <li>
            <strong>{t("A copy outside VIBIN:")}</strong> {t("once in a while, download a backup and keep it on your own computer or disk. Only then will you survive losing the whole database.")}
          </li>
          <li>
            <strong>{t("Restoring is safe:")}</strong> {t("first a preview (what is added, changed, removed), then an automatic restore point of now, and only then the real restore — all at once or not at all. The logs are never restored.")}
          </li>
          <li>
            {t("Cloudflare also has its own “Time Travel” for the database (back to any moment of the last 30 days, only through the command")} <code>wrangler d1 time-travel</code>{t("). See the guide.")}
          </li>
        </ul>
      </Panel>

      {restoring && <RestoreDialog snapshot={restoring} onClose={() => setRestoring(null)} onDone={(text) => { setRestoring(null); setMsg(text); d.reload(); }} />}
      {deleting && (
        <ConfirmDialog
          title={t("Delete backup?")}
          confirmLabel={t("Delete")}
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await cc(`/backups/${deleting.id}`, { method: "DELETE" });
            setDeleting(null);
            setMsg(t("The backup was deleted."));
            d.reload();
          }}
        >
          <p>{t("The backup of")} {fmtDate(deleting.createdAt)} {t("will be deleted for good. Your last successful backup cannot be deleted.")}</p>
        </ConfirmDialog>
      )}
      {filesOpen && <FilesDialog onClose={() => setFilesOpen(false)} />}
    </div>
  );
}

function StatusBadge({ s }: { s: Snapshot }) {
  return s.status === "running" ? <Badge tone="amber">{t("working…")}</Badge> : s.status === "failed" ? <Badge tone="red">{t("failed")}</Badge> : <Badge tone="green">{t("succeeded")}</Badge>;
}
function Check({ s }: { s: Snapshot }) {
  return s.verifyOk === true ? <Badge tone="green">{t("checked")}</Badge> : s.verifyOk === false ? <Badge tone="red">{t("check failed")}</Badge> : <Badge tone="amber">{t("not checked yet")}</Badge>;
}

function Actions({ s, busy, onVerify, onDownload, onRestore, onDelete }: { s: Snapshot; busy: string | null; onVerify: (s: Snapshot) => void; onDownload: (s: Snapshot) => void; onRestore: (s: Snapshot) => void; onDelete: (s: Snapshot) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {s.status === "ok" && (
        <>
          <Btn loading={busy === `verify:${s.id}`} disabled={busy !== null} onClick={() => void onVerify(s)}>
            {t("Verify")}
          </Btn>
          <Btn disabled={busy !== null} onClick={() => onDownload(s)}>
            {t("Download")}
          </Btn>
          <Btn disabled={busy !== null} onClick={() => onRestore(s)}>
            {t("Restore…")}
          </Btn>
        </>
      )}
      <Btn variant="ghost" disabled={busy !== null || s.status === "running"} onClick={() => onDelete(s)}>
        {t("Delete")}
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
      await cc(`/backups/${snapshot.id}/restore`, { method: "POST", body: { dryRun: false, confirm: "HERSTEL", restorePointId: point.id } });
      onDone(t("The backup of {createdAt} has been restored. A restore point was made of the situation before: choose that restore point under \"Restore…\" if you want to go back.", { createdAt: fmtDate(snapshot.createdAt) }));
    } catch (e) {
      setError(errText(e));
      setStep("idle");
    }
  };
  const changes = plan ? plan.totals.add + plan.totals.change + plan.totals.remove : 0;
  return (
    <Dialog
      title={t("Restore: backup of {createdAt}", { createdAt: fmtDate(snapshot.createdAt) })}
      onClose={step === "idle" ? onClose : () => undefined}
      wide
      footer={
        <>
          <Btn onClick={onClose} disabled={step !== "idle"}>
            {t("Cancel")}
          </Btn>
          <Btn variant="danger" disabled={!plan || word !== t("RESTORE") || step !== "idle"} loading={step !== "idle"} onClick={() => void apply()}>
            {step === "point" ? t("Make a restore point…") : step === "apply" ? t("Restore…") : t("Restore now")}
          </Btn>
        </>
      }
    >
      {loading && <Loading label={t("Comparing the backup with what is there now (nothing changes)…")} />}
      {error && (
        <div className="mb-2" role="alert">
          <ErrorNote message={error} />
        </div>
      )}
      {plan && (
        <div className="space-y-3 text-[13px] text-slate-700">
          <p>
            {t("This is what it would look like:")} <strong className="text-emerald-700">{plan.totals.add} {t("added")}</strong>, <strong className="text-amber-700">{plan.totals.change} {t("changed")}</strong>, <strong className="text-rose-700">{plan.totals.remove} {t("removed")}</strong>. {changes === 0 && t("The backup is the same as the current data: nothing changes.")}
          </p>
          {plan.warnings.map((w) => (
            <p key={w} className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
              {tr(w)}
            </p>
          ))}
          <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-1.5 font-semibold">{t("Table")}</th>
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
                      {t("No differences.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">{t("+ added (existed then, not any more) · ~ changed · − removed (exists now, was not in it then). The logs (")}{plan.skipped.map((s) => s.name).join(", ") || "audit_log …"}{t(") are never restored.")}</p>
          <label className="block text-[13px] font-medium text-slate-800" htmlFor="restore-word">
            {t("Type the word")} <strong>{t("RESTORE")}</strong> {t("to confirm:")}
          </label>
          <Input id="restore-word" value={word} onChange={(e) => setWord(e.target.value)} className="w-full sm:w-64" autoComplete="off" disabled={step !== "idle"} />
          <p className="text-xs text-slate-500">{t("Just before restoring I automatically make a restore point of the situation now. Restoring happens in one go: if it fails, nothing has changed.")}</p>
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
    <Dialog title={t("Check stored files")} onClose={onClose} footer={<Btn onClick={onClose}>{t("Close")}</Btn>}>
      <p className="mb-2 text-xs text-slate-600">{t("Every file in the file manager is read again and compared with its fingerprint from when it was uploaded. That way you notice if something is damaged or missing.")}</p>
      {error && <ErrorNote message={error} />}
      {!state && !error && <Loading label={t("Reading files…")} />}
      {state && (
        <div className="space-y-2 text-[13px]">
          <p>
            {state.done ? t("Done.") : t("Working…")} <strong>{state.checked}</strong> {state.checked === 1 ? t("file") : t("files")} {t("checked,")} <strong className="text-emerald-700">{state.ok} {t("in order")}</strong>
            {state.problems.length > 0 && (
              <>
                , <strong className="text-rose-700">{state.problems.length} {t("with a problem")}</strong>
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
