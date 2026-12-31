import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { FILE_LEVELS, type FileLevel } from "@shared/constants";
import { AdminApiError, cc } from "../api";
import { Badge, Btn, ErrorNote, Field, Input, Loading, PageTitle, Panel, Select, Table, Td, Th, Tr } from "../ui";

import { t, tr } from "../i18n";
/**
 * File access (owner only): who may OPEN and who may CHANGE which file. Every file or folder has a level —
 * 1 = only the owner, 2 = + beheerders, 3 = + developers. The owner sees all rules in one overview, can tighten or
 * loosen the ones that are not locked, and can add rules of their own. Locked rules (login, rights, database,
 * deployment, this admin panel) are always level 1: nothing here can change them, so the owner stays on top.
 * The server enforces all of it (lib/file-access.ts); this page only edits the owner's adjustments.
 */

interface CustomRule {
  pattern: string;
  read: FileLevel;
  write: FileLevel;
}
interface RuleRow {
  pattern: string;
  group: string;
  title: string;
  note: string | null;
  read: FileLevel;
  write: FileLevel;
  locked: boolean;
  source: "default" | "adjusted" | "custom";
  defaultRead: FileLevel | null;
  defaultWrite: FileLevel | null;
}
interface AccessResp {
  rules: RuleRow[];
  custom: CustomRule[];
  maxCustomRules: number;
}
interface CheckResp {
  path: string;
  secret?: boolean;
  message?: string;
  read: FileLevel;
  write: FileLevel;
  decidedBy: string | null;
  source: "custom" | "default" | "fallback";
  locked: boolean;
  roles: Record<"owner" | "admin" | "developer", { open: boolean; change: boolean }>;
}

const errText = (e: unknown) => (e instanceof AdminApiError || e instanceof Error ? e.message : t("Something went wrong."));
const keyOf = (pattern: string) => pattern.toLowerCase();
const levelLabel = (n: FileLevel) => tr(FILE_LEVELS.find((l) => l.level === n)?.label ?? String(n));
const clampWrite = (read: FileLevel, write: FileLevel): FileLevel => (Math.min(read, write) as FileLevel);

const LEVEL_BLURB: Record<FileLevel, string> = {
  1: t("The most important things: signing in and permissions, the database, going live and this admin itself."),
  2: t("Important, but not the keys to the house: texts, public files, documentation and policies."),
  3: t("The ordinary parts of the app: pages, layout, tests and letters."),
};
const ROLE_NAMES = { owner: t("Owner (you)"), admin: t("Administrator"), developer: "Developer" } as const;

/** The levels a new rule's path has today, taken from the closest saved folder rule around it (default: level 1). */
function inherited(pattern: string, saved: RuleRow[]): { read: FileLevel; write: FileLevel } {
  const p = keyOf(pattern);
  let best: RuleRow | undefined;
  for (const r of saved) {
    if (!r.pattern.endsWith("/")) continue;
    const dir = keyOf(r.pattern);
    if (p.startsWith(dir) && (!best || dir.length > best.pattern.length)) best = r;
  }
  return best ? { read: best.read, write: best.write } : { read: 1, write: 1 };
}

/** Cell styling: stacked blocks on a phone, real table cells from `md` up. */
const CELL = "block py-1 md:table-cell md:border-b md:border-slate-100 md:px-3 md:py-2 md:align-middle";

/** The small caption above a selector. Only needed on a phone, where there are no column headings. */
function FieldLabel({ children }: { children: string }) {
  return <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{children}</span>;
}

function LevelSelect({
  value,
  onChange,
  label,
}: {
  value: FileLevel;
  onChange: (v: FileLevel) => void;
  label: string;
}) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value) as FileLevel)} className="w-full min-w-0">
      {FILE_LEVELS.map((l) => (
        <option key={l.level} value={l.level}>
          {l.level} · {tr(l.label)}
        </option>
      ))}
    </Select>
  );
}

export function FileAccess() {
  const [server, setServer] = useState<AccessResp | null>(null);
  const [draft, setDraft] = useState<CustomRule[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [newPath, setNewPath] = useState("");
  const [newRead, setNewRead] = useState<FileLevel>(3);
  const [newWrite, setNewWrite] = useState<FileLevel>(3);
  const [addError, setAddError] = useState<string | null>(null);

  const [testPath, setTestPath] = useState("");
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckResp | null>(null);

  const apply = useCallback((r: AccessResp) => {
    setServer(r);
    setDraft(r.custom);
  }, []);

  const load = useCallback(() => {
    setLoadError(null);
    cc<AccessResp>("/files/access")
      .then(apply)
      .catch((e) => setLoadError(errText(e)));
  }, [apply]);
  useEffect(() => {
    load();
  }, [load]);

  /* ---------------------------- rows (saved + draft) ---------------------------- */
  const shipped = useMemo(() => (server?.rules ?? []).filter((r) => r.defaultRead !== null), [server]);

  /** What each row looks like WITH the unsaved changes applied. */
  const rows = useMemo(() => {
    const byKey = new Map(draft.map((r) => [keyOf(r.pattern), r]));
    const shippedKeys = new Set(shipped.map((r) => keyOf(r.pattern)));
    const out: RuleRow[] = shipped.map((d) => {
      const o = d.locked ? undefined : byKey.get(keyOf(d.pattern));
      return { ...d, read: o?.read ?? d.defaultRead!, write: o?.write ?? d.defaultWrite!, source: o ? "adjusted" : "default" };
    });
    for (const r of draft) {
      if (shippedKeys.has(keyOf(r.pattern))) continue;
      out.push({
        pattern: r.pattern,
        group: t("Own rules"),
        title: r.pattern.endsWith("/") ? t("Own folder") : t("Own file"),
        note: null,
        read: r.read,
        write: r.write,
        locked: false,
        source: "custom",
        defaultRead: null,
        defaultWrite: null,
      });
    }
    return out;
  }, [draft, shipped]);

  const dirty = useMemo(() => {
    const sig = (rs: CustomRule[]) =>
      rs
        .map((r) => `${keyOf(r.pattern)} ${r.read}/${r.write}`)
        .sort()
        .join("|");
    return sig(draft) !== sig(server?.custom ?? []);
  }, [draft, server]);

  const changeCount = useMemo(() => {
    const was = new Map((server?.custom ?? []).map((r) => [keyOf(r.pattern), `${r.read}/${r.write}`]));
    const now = new Map(draft.map((r) => [keyOf(r.pattern), `${r.read}/${r.write}`]));
    let n = 0;
    for (const [k, v] of now) if (was.get(k) !== v) n++;
    for (const k of was.keys()) if (!now.has(k)) n++;
    return n;
  }, [draft, server]);

  /** Set the levels of one row. Putting a shipped rule back to its default simply drops the adjustment. */
  const setLevels = (row: { pattern: string; defaultRead: FileLevel | null; defaultWrite: FileLevel | null }, read: FileLevel, write: FileLevel) => {
    const w = clampWrite(read, write);
    setNote(null);
    setDraft((prev) => {
      const rest = prev.filter((r) => keyOf(r.pattern) !== keyOf(row.pattern));
      if (row.defaultRead !== null && read === row.defaultRead && w === row.defaultWrite) return rest;
      return [...rest, { pattern: row.pattern, read, write: w }];
    });
  };
  /** Changing one side keeps the other consistent: you can't change what you can't open. */
  const onRead = (row: RuleRow, read: FileLevel) => setLevels(row, read, clampWrite(read, row.write));
  const onWrite = (row: RuleRow, write: FileLevel) => setLevels(row, Math.max(row.read, write) as FileLevel, write);
  const removeCustom = (pattern: string) => {
    setNote(null);
    setDraft((prev) => prev.filter((r) => keyOf(r.pattern) !== keyOf(pattern)));
  };

  /* --------------------------------- adding --------------------------------- */
  const addRule = (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const p = newPath.trim();
    if (!p) return;
    const locked = shipped.find((r) => r.locked && keyOf(r.pattern) === keyOf(p));
    if (locked) return setAddError(t("\"{p}\" is locked: only you can get there and that cannot be changed.", { p }));
    const shippedRow = shipped.find((r) => keyOf(r.pattern) === keyOf(p));
    if (shippedRow) {
      setLevels(shippedRow, newRead, newWrite);
      setNewPath("");
      return;
    }
    if (!draft.some((r) => keyOf(r.pattern) === keyOf(p)) && draft.length >= (server?.maxCustomRules ?? 200)) {
      return setAddError(t("You have reached the maximum number of own rules."));
    }
    setNote(null);
    setDraft((prev) => [...prev.filter((r) => keyOf(r.pattern) !== keyOf(p)), { pattern: p, read: newRead, write: clampWrite(newRead, newWrite) }]);
    setNewPath("");
  };

  /* --------------------------------- saving --------------------------------- */
  /** Things that are level 1 now and would open up to others: worth a second look before saving. */
  const loosened = useMemo(() => {
    if (!server) return [] as string[];
    const before = new Map(server.rules.map((r) => [keyOf(r.pattern), r]));
    const out: string[] = [];
    for (const r of rows) {
      // A brand-new rule starts from whatever the folder around it already says (nothing = only the owner).
      const was = before.get(keyOf(r.pattern)) ?? inherited(r.pattern, server.rules);
      if ((was.read === 1 && r.read > 1) || (was.write === 1 && r.write > 1)) out.push(`${r.pattern}  (${tr(r.title)})`);
    }
    return out;
  }, [rows, server]);

  const save = async () => {
    if (!dirty || saving) return;
    if (
      loosened.length > 0 &&
      !window.confirm(
        `${t("Careful: this also gives administrators or developers access to things that are only for you now:")}\n\n${loosened
          .slice(0, 12)
          .map((l) => `• ${l}`)
          .join("\n")}${loosened.length > 12 ? `\n${t("… and {n} more", { n: loosened.length - 12 })}` : ""}\n\n${t("Are you sure?")}`,
      )
    ) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const r = await cc<AccessResp & { ok: boolean }>("/files/access", { method: "PUT", body: { rules: draft } });
      apply(r);
      setNote(t("Saved. This applies to everyone straight away."));
    } catch (e) {
      setSaveError(errText(e));
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    if (draft.length === 0) return;
    if (window.confirm(t("Reset all own changes and rules to the default? (You still have to save afterwards.)"))) {
      setNote(null);
      setDraft([]);
    }
  };

  /* --------------------------------- testing -------------------------------- */
  const runTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!testPath.trim()) return;
    setTesting(true);
    setTestError(null);
    setResult(null);
    try {
      setResult(await cc<CheckResp>("/files/access/check", { method: "POST", body: { path: testPath } }));
    } catch (err) {
      setTestError(errText(err));
    } finally {
      setTesting(false);
    }
  };

  /* --------------------------------- layout --------------------------------- */
  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = q
      ? rows.filter((r) => `${r.pattern} ${r.title} ${r.group} ${r.note ?? ""}`.toLowerCase().includes(q))
      : rows;
    const map = new Map<string, RuleRow[]>();
    for (const r of visible) map.set(r.group, [...(map.get(r.group) ?? []), r]);
    // The most important groups first (lowest open level), your own rules last.
    return [...map.entries()]
      .map(([name, list], i) => ({ name, list, rank: name === t("Own rules") ? 99 : Math.min(...list.map((r) => r.read)), i }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i);
  }, [rows, search]);

  if (loadError) return <ErrorNote message={loadError} onRetry={load} />;
  if (!server) return <Loading label={t("Loading file permissions…")} />;

  return (
    <>
      <PageTitle title={t("File access")} />
      <p className="mb-4 max-w-3xl text-[13px] text-slate-600">
        {t("Here you decide who may")} <strong>{t("open")}</strong> en <strong>{t("edit")}</strong>{t(". Every file and every folder has a level: the lower the number, the more important. You can always get to everything.")}
      </p>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {FILE_LEVELS.map((l) => (
          <div key={l.level} className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("Level")} {l.level}</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">{tr(l.label)}</p>
            <p className="mt-1 text-xs text-slate-600">{LEVEL_BLURB[l.level]}</p>
          </div>
        ))}
      </div>
      <div className="mb-4 max-w-3xl space-y-1 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">
        <p>
          <strong>{t("🔒 Locked")}</strong> {t("means: always at level 1 and cannot be released, not even by you. That way nobody, not even an admin, can ever get at signing in, permissions, the database or going live. You stay in charge.")}
        </p>
        <p>
          {t("Besides the level, someone also needs the separate file or document permissions you set under")} <em>Team</em> {t(". Both must match. Changes never go live directly: they first go to an edit version that you review.")}
        </p>
      </div>

      <Panel title={t("Test a file or folder")} subtitle={t("See what each role may do with a path, according to the saved rules.")} className="mb-4">
        <form onSubmit={runTest} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1">
            <Field label={t("Path")} hint={t("For example src/worker/index.ts or documents/letters/")}>
              <Input value={testPath} onChange={(e) => setTestPath(e.target.value)} placeholder={t("folder/file.txt")} className="w-full font-mono" maxLength={300} />
            </Field>
          </div>
          <Btn type="submit" loading={testing} disabled={!testPath.trim()}>
            {t("Check it")}
          </Btn>
        </form>
        {dirty && <p className="mt-2 text-xs text-amber-700">{t("You have changes that are not saved yet; the test uses the saved rules.")}</p>}
        {testError && <p className="mt-2 text-xs font-medium text-rose-600" role="alert">{testError}</p>}
        {result?.secret && (
          <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700" role="status">
            {result.message}
          </p>
        )}
        {result && !result.secret && (
          <div className="mt-3" role="status" aria-live="polite">
            <p className="mb-2 text-xs text-slate-600">
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{result.path}</code> {t("— open: level")} {result.read}{t(", change: level")} {result.write}.{" "}
              {result.locked && <Badge tone="violet">{t("🔒 locked")}</Badge>}{" "}
              {result.decidedBy ? (
                <span>
                  {t("Determined by the rule")} <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{result.decidedBy}</code>
                  {result.source === "custom" ? t("(your own rule).") : "."}
                </span>
              ) : (
                <span>{t("There is no rule for it: then only you can get at it.")}</span>
              )}
            </p>
            <Table>
              <thead>
                <tr>
                  <Th>{t("Role")}</Th>
                  <Th>{t("Open")}</Th>
                  <Th>{t("Change")}</Th>
                </tr>
              </thead>
              <tbody>
                {(["owner", "admin", "developer"] as const).map((role) => (
                  <Tr key={role}>
                    <Td>{ROLE_NAMES[role]}</Td>
                    <Td>
                      <Badge tone={result.roles[role].open ? "green" : "red"}>{result.roles[role].open ? t("✓ may") : t("✗ may not")}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={result.roles[role].change ? "green" : "red"}>{result.roles[role].change ? t("✓ may") : t("✗ may not")}</Badge>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Search for a file or folder…")}
          aria-label={t("Search for a file or folder")}
          className="w-full max-w-xs"
        />
        <Btn variant="ghost" className="!text-xs" onClick={resetAll} disabled={draft.length === 0}>
          {t("Reset everything to the default")}
        </Btn>
      </div>

      <div className="space-y-4">
        {groups.map((g) => (
          <Panel key={g.name} title={tr(g.name)} subtitle={(g.list.length === 1 ? t("1 rule") : t("{n} rules", { n: g.list.length }))} bodyClassName="p-0">
            {/* A real table from `md` up; on a phone every row stacks into a small card (no sideways scrolling). */}
            <table className="w-full border-collapse text-[13px] md:table-fixed">
              <thead className="hidden md:table-header-group">
                <tr>
                  <Th className="w-[36%]">{t("File or folder")}</Th>
                  <Th className="w-[26%]">{t("Who may open")}</Th>
                  <Th className="w-[26%]">{t("Who may change")}</Th>
                  <Th className="w-[12%]" />
                </tr>
              </thead>
              <tbody className="block md:table-row-group">
                {g.list.map((r) => (
                  <tr key={r.pattern} className="block border-b border-slate-100 px-3 py-3 last:border-b-0 md:table-row md:p-0 md:transition-colors md:hover:bg-slate-50">
                    <td className={CELL}>
                      <code className="break-all font-mono text-xs text-slate-800">{r.pattern}</code>
                      <div className="mt-0.5 text-xs text-slate-600">
                        {tr(r.title)}
                        {r.note ? <span className="text-slate-500"> — {tr(r.note)}</span> : null}
                      </div>
                      {r.source === "adjusted" && (
                        <span className="mt-1 inline-block">
                          <Badge tone="amber">{t("Changed")}</Badge>
                        </span>
                      )}
                      {r.source === "custom" && (
                        <span className="mt-1 inline-block">
                          <Badge tone="blue">{t("Own rule")}</Badge>
                        </span>
                      )}
                    </td>
                    {r.locked ? (
                      <>
                        <td className={CELL}>
                          <FieldLabel>{t("Open and change")}</FieldLabel>
                          <Badge tone="violet">{t("🔒 Locked: only me")}</Badge>
                        </td>
                        {/* One badge says it all on a phone; the table has a column for each on a computer. */}
                        <td className={`${CELL} hidden md:table-cell`}>
                          <Badge tone="violet">{t("🔒 Locked: only me")}</Badge>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={CELL}>
                          <FieldLabel>{t("Who may open")}</FieldLabel>
                          <LevelSelect value={r.read} label={t("Who may open: {pattern}", { pattern: r.pattern })} onChange={(v) => onRead(r, v)} />
                        </td>
                        <td className={CELL}>
                          <FieldLabel>{t("Who may change")}</FieldLabel>
                          <LevelSelect value={r.write} label={t("Who may change: {pattern}", { pattern: r.pattern })} onChange={(v) => onWrite(r, v)} />
                        </td>
                      </>
                    )}
                    <td className={`${CELL} whitespace-nowrap md:text-right ${r.source === "default" || r.locked ? "hidden md:table-cell" : ""}`}>
                      {r.source === "custom" ? (
                        <Btn variant="ghost" className="!px-2 !py-1 !text-xs" onClick={() => removeCustom(r.pattern)}>
                          {t("Delete")}
                        </Btn>
                      ) : r.source === "adjusted" ? (
                        <Btn
                          variant="ghost"
                          className="!px-2 !py-1 !text-xs"
                          onClick={() => removeCustom(r.pattern)}
                          title={t("Back to: open {defaultRead}, change {defaultWrite}", { defaultRead: levelLabel(r.defaultRead!), defaultWrite: levelLabel(r.defaultWrite!) })}
                        >
                          {t("Restore")}
                        </Btn>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ))}
        {groups.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">{t("Nothing found for \"")}{search}".</p>
        )}
      </div>

      <Panel
        title={t("Add an own rule")}
        subtitle={t("For a folder or file that is not listed above. End with / for a whole folder, for example assets/ or docs/quotes/.")}
        className="mt-4"
      >
        <form onSubmit={addRule} className="grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_auto_auto_auto] sm:items-end">
          <Field label={t("Folder or file")} error={addError ?? undefined}>
            <Input
              value={newPath}
              onChange={(e) => {
                setNewPath(e.target.value);
                setAddError(null);
              }}
              placeholder={t("folder/ or folder/file.txt")}
              className="w-full font-mono"
              maxLength={300}
            />
          </Field>
          <Field label={t("Who may open")}>
            <LevelSelect
              value={newRead}
              label={t("Who may open (new rule)")}
              onChange={(v) => {
                setNewRead(v);
                setNewWrite((w) => clampWrite(v, w));
              }}
            />
          </Field>
          <Field label={t("Who may change")}>
            <LevelSelect value={newWrite} label={t("Who may change (new rule)")} onChange={(v) => setNewWrite(clampWrite(newRead, v))} />
          </Field>
          <Btn type="submit" disabled={!newPath.trim()}>
            {t("Add")}
          </Btn>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          {t("You cannot add anything inside a locked folder. Secret files (passwords, keys) always stay hidden for everyone.")}
        </p>
      </Panel>

      {/* Save bar: only when there is something to save. */}
      {(dirty || note || saveError) && (
        <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            {dirty ? (
              <>
                <span className="text-[13px] text-slate-700">
                  {changeCount} {changeCount === 1 ? "wijziging" : "wijzigingen"}{t(", not saved yet.")}
                </span>
                <Btn variant="primary" loading={saving} onClick={() => void save()}>
                  {t("Save")}
                </Btn>
                <Btn
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setDraft(server.custom);
                    setSaveError(null);
                  }}
                >
                  {t("Cancel")}
                </Btn>
              </>
            ) : (
              note && (
                <span className="text-[13px] font-medium text-emerald-700" role="status">
                  {note}
                </span>
              )
            )}
            {saveError && (
              <span className="text-[13px] font-medium text-rose-600" role="alert">
                {saveError}
              </span>
            )}
          </div>
        </div>
      )}
    </>
  );
}
