import { useCallback, useEffect, useMemo, useState } from "react";
import { cc } from "../api";
import { activeAdminLang, t } from "../i18n";
import { useDebounced, useResource } from "../lib";
import { RoleBadge } from "../roles";
import { ConfirmDialog } from "../storage/dialogs";
import { Badge, Btn, ErrorNote, Input, Loading, PageTitle, Panel } from "../ui";

interface Person {
  id: string;
  name: string;
  role: string;
  status: string;
  lastAt: number | null;
  week: number;
  month: number;
  denied: number;
}
type Kind = "change" | "delete" | "read" | "send" | "security" | "other";
interface Entry {
  id: string;
  at: number;
  person: { id: string; name: string; role: string } | null;
  action: string;
  kind: Kind;
  targetType: string | null;
  targetId: string | null;
  label: string;
  details: Record<string, string>;
  undoable: boolean;
  undone: { at: number; by: string | null } | null;
}
type Only = "" | "undoable" | "reads" | "denied" | "changes";

/**
 * What an action says, in a sentence (English; the dictionary has the Dutch). {label} is what it was about, {name} the person's own name for it.
 * An action that is not on this list is shown as its code made readable, so a new kind of action is never hidden.
 */
const SENTENCES: Record<string, string> = {
  "activity.update": "Edited the activity {label}",
  "activity.delete": "Removed the activity {label} (hidden, not erased)",
  "activity.verify": "Marked the activity {label} as checked",
  "category.update": "Changed the category {label}",
  "storage.upload": "Uploaded the file {label}",
  "storage.view": "Opened the file {label}",
  "storage.download": "Downloaded the file {label}",
  "storage.file_trash": "Put the file {label} in the bin",
  "storage.file_restore": "Took the file {label} out of the bin",
  "storage.file_rename": "Renamed a file to {label}",
  "storage.file_move": "Moved the file {label}",
  "storage.file_note": "Changed the note of a file",
  "storage.folder_create": "Made the folder {label}",
  "storage.folder_rename": "Renamed a folder to {label}",
  "storage.folder_move": "Moved the folder {label}",
  "storage.folder_trash": "Put the folder {label} in the bin",
  "storage.folder_restore": "Took the folder {label} out of the bin",
  "storage.purge": "Deleted something from the bin for good",
  "storage.empty_trash": "Emptied the bin for good",
  "storage.denied": "Tried to open something in the file storage that is not theirs (refused)",
  "rbac.denied": "Tried to open a page that is not theirs (refused)",
  "team.invite_created": "Invited a new team member",
  "team.invite_revoked": "Cancelled an invitation",
  "team.invite_accepted": "Accepted the invitation and joined the team",
  "team.developer_added": "Gave someone access to the admin",
  "team.developer_removed": "Removed someone from the team",
  "team.permissions_changed": "Changed the rights of {label}",
  "user.role_changed": "Changed the role of a user",
  "user.two_step_off": "Switched off a user's two-step verification",
  "user.deleted": "Deleted a user",
  "user.bulk_deleted": "Deleted several users at once",
  "signups.status": "Marked a company request as {status}",
  "signups.delete": "Removed someone from the wait list",
  "signups.purge": "Wiped a whole sign-up list",
  "signups.export": "Downloaded the sign-up list",
  "signups.welcome_toggle": "Switched the welcome mail on or off",
  "signups.welcome_send": "Sent the waiting welcome mails",
  "credential.viewed": "Looked at a stored key or password",
  "credential.created": "Stored a new key or password",
  "credential.updated": "Changed a stored key or password",
  "credential.deleted": "Deleted a stored key or password",
  "contract.download": "Downloaded the contract {label}",
  "contract.status": "Changed the status of a contract",
  "contract.version": "Made a new version of a contract",
  "partner.create": "Added the company {label}",
  "partner.update": "Changed the company {label}",
  "partner.archive": "Archived the company {label}",
  "partner.restore": "Brought the company {label} back",
  "finance.create": "Added a finance entry",
  "finance.update": "Changed a finance entry",
  "finance.cancel": "Cancelled a finance entry",
  "database.export": "Downloaded part of the database as Excel",
  "database.edit": "Edited a value in the database",
  "database.import_apply": "Imported an Excel file into the database",
  "database.undo": "Undid a database change",
  "admin.request": "Made a change ({method} {path})",
  "milestones.rules_changed": "Changed the milestones",
  "milestones.rules_reset": "Put the milestones back to the standard",
  "files.write": "Saved a project file",
  "files.create": "Made a project file",
  "deal.create": "Added the group deal {label}",
  "deal.update": "Changed the group deal {label}",
  "deal.delete": "Deleted the group deal {label}",
  "reward.create": "Added the reward {label}",
  "reward.update": "Changed the reward {label}",
  "reward.delete": "Deleted the reward {label}",
  "venue.link": "Made a new secret link for {label}",
  "venue.revoke": "Withdrew a company's link",
  "redemption.confirm": "Confirmed a code for {label} by hand",
  "redemption.cancel": "Cancelled a code for {label}",
  "points.rules": "Changed how many points things earn",
  "deals.export": "Downloaded the list of codes",
};

const humanize = (action: string): string => {
  const s = action.replace(/[._]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function sentenceOf(e: Pick<Entry, "action" | "label" | "details">): string {
  if (e.action === "team.undo") {
    // "Put back a change by Dana: edited the activity “X”": the original action, said again with the same name
    const what = e.details.undid ? sentenceOf({ action: e.details.undid, label: e.label, details: {} }) : "";
    return t("Put back a change by {who}: {what}", { who: e.details.by ?? "", what: what.charAt(0).toLowerCase() + what.slice(1) }).trim();
  }
  const base = SENTENCES[e.action];
  if (!base) return e.label ? `${humanize(e.action)}: ${e.label}` : humanize(e.action);
  const vars: Record<string, string> = { label: e.label ? `“${e.label}”` : "", status: e.details.status ?? "", undid: e.details.undid ?? "", method: e.details.method ?? "", path: e.details.path ?? "" };
  return t(base, vars).replace(/\s+/g, " ").replace(/ ([,.:])/g, "$1").trim();
}

const KIND_TONE: Record<Kind, "blue" | "red" | "slate" | "amber" | "violet" | "green"> = {
  change: "blue",
  delete: "red",
  read: "slate",
  send: "violet",
  security: "amber",
  other: "slate",
};
const kindLabel = (k: Kind): string =>
  ({ change: t("change"), delete: t("removed"), read: t("opened"), send: t("sent"), security: t("security"), other: t("other") })[k];

const locale = () => (activeAdminLang() === "nl" ? "nl-BE" : "en-GB");
const timeOf = (sec: number) => new Date(sec * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const dayKey = (sec: number) => new Date(sec * 1000).toDateString();
function dayLabel(sec: number): string {
  const d = new Date(sec * 1000);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86400_000);
  if (d.toDateString() === today.toDateString()) return t("Today");
  if (d.toDateString() === yesterday.toDateString()) return t("Yesterday");
  return d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
function ago(sec: number | null): string {
  if (!sec) return t("never");
  const s = Math.max(0, Math.floor(Date.now() / 1000) - sec);
  if (s < 90) return t("just now");
  if (s < 3600) return t("{n} minutes ago", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} hours ago", { n: Math.floor(s / 3600) });
  const d = Math.floor(s / 86400);
  return d === 1 ? t("1 day ago") : t("{n} days ago", { n: d });
}
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** The admin's "What is my team doing?" page (owner only): per person, who did what, and "put this back" where that is safe. */
export function TeamLog() {
  const people = useResource<{ people: Person[] }>(() => cc<{ people: Person[] }>("/team-log/people"), "team-log-people");
  const [person, setPerson] = useState("");
  const [only, setOnly] = useState<Only>("");
  const [text, setText] = useState("");
  const q = useDebounced(text, 300);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [putting, setPutting] = useState<Entry | null>(null);
  const [preview, setPreview] = useState<{ field: string; from: string; to: string }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const query = useCallback(
    (before?: string) => {
      const p = new URLSearchParams({ limit: "40" });
      if (person) p.set("person", person);
      if (only) p.set("only", only);
      if (q) p.set("q", q);
      if (before) p.set("before", before);
      return cc<{ entries: Entry[]; next: string | null }>(`/team-log?${p.toString()}`);
    },
    [person, only, q],
  );

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    query()
      .then((r) => {
        if (!live) return;
        setEntries(r.entries);
        setNext(r.next);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [query, nonce]);

  const more = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const r = await query(next);
      setEntries((list) => [...list, ...r.entries]);
      setNext(r.next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const open = async (e: Entry) => {
    setPutting(e);
    setPreview([]);
    try {
      const r = await cc<{ preview: { field: string; from: string; to: string }[] }>(`/team-log/${e.id}`);
      setPreview(r.preview);
    } catch {
      /* the confirmation still works without the preview */
    }
  };

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Entry[] }[] = [];
    for (const e of entries) {
      const key = dayKey(e.at);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(e);
      else out.push({ key, label: dayLabel(e.at), items: [e] });
    }
    return out;
  }, [entries]);

  const list = people.data?.people ?? [];
  const chosen = list.find((p) => p.id === person);
  const FILTERS: [Only, string][] = [
    ["", t("Everything")],
    ["undoable", t("Can be put back")],
    ["changes", t("Changes")],
    ["reads", t("Opened or downloaded")],
    ["denied", t("Refused")],
  ];

  return (
    <>
      <PageTitle title={t("What is my team doing?")} />
      <p className="-mt-2 mb-4 max-w-3xl text-[13px] text-slate-600">
        {t("Everything somebody does in the admin is written down here, with their name and the time. Only you can see this. Where a change can be put back safely, there is a button for it.")}
      </p>

      {people.error && <ErrorNote message={people.error} onRetry={people.reload} />}
      <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" data-team-people>
        <button
          type="button"
          aria-pressed={person === ""}
          onClick={() => setPerson("")}
          className={`rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${person === "" ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-300"}`}
        >
          <p className="text-[13px] font-semibold text-slate-900">{t("Everybody")}</p>
          <p className="mt-0.5 text-xs text-slate-500">{t("{n} people work in the admin", { n: list.length })}</p>
        </button>
        {list.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={person === p.id}
            data-person={p.id}
            onClick={() => setPerson(person === p.id ? "" : p.id)}
            className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${person === p.id ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-300"}`}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white" aria-hidden="true">
              {initials(p.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold text-slate-900">{p.name}</span>
                <RoleBadge role={p.role} />
                {p.status === "suspended" && <Badge tone="amber">{t("Paused")}</Badge>}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                {t("Last active {when}", { when: ago(p.lastAt) })} · {t("{n} this week", { n: p.week })}
              </span>
              {p.denied > 0 && <span className="mt-1 block text-xs font-medium text-amber-700">{t("{n} refused attempts this month", { n: p.denied })}</span>}
            </span>
          </button>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Show")}>
          {FILTERS.map(([id, label]) => (
            <button
              key={id || "all"}
              type="button"
              aria-pressed={only === id}
              onClick={() => setOnly(id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${only === id ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search the log…")} aria-label={t("Search the log")} className="ml-auto w-full sm:w-64" />
      </div>

      {notice && (
        <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-700" data-notice>
          {notice}
        </p>
      )}
      {error && <ErrorNote message={error} />}

      <Panel
        bodyClassName="p-0"
        title={chosen ? t("What {name} did", { name: chosen.name }) : t("Everything the team did")}
      >
        {loading && entries.length === 0 ? (
          <Loading />
        ) : entries.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-slate-500" data-empty>
            {t("Nothing here yet. As soon as somebody on the team does something in the admin, you see it here.")}
          </p>
        ) : (
          <div data-team-log>
            {groups.map((g) => (
              <section key={g.key}>
                <h3 className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{g.label}</h3>
                <ul className="divide-y divide-slate-100">
                  {g.items.map((e) => (
                    <li key={e.id} className="px-4 py-2.5" data-entry={e.action}>
                      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                        <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-slate-400">{timeOf(e.at)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] text-slate-800">
                            <strong className="font-semibold">{e.person?.name ?? t("The system")}</strong> {sentenceOf(e)}
                          </p>
                          {Object.keys(e.details).length > 0 && (
                            <details className="mt-0.5 text-xs text-slate-500">
                              <summary className="cursor-pointer select-none hover:text-slate-700">{t("Details")}</summary>
                              <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5">
                                {Object.entries(e.details).map(([k, v]) => (
                                  <div key={k} className="contents">
                                    <dt className="text-slate-400">{k}</dt>
                                    <dd className="break-words text-slate-600">{v}</dd>
                                  </div>
                                ))}
                              </dl>
                            </details>
                          )}
                        </div>
                        <Badge tone={KIND_TONE[e.kind]}>{kindLabel(e.kind)}</Badge>
                        {e.undoable && (
                          <Btn variant="neutral" onClick={() => void open(e)} data-undo>
                            {t("Put back")}
                          </Btn>
                        )}
                        {e.undone && (
                          <span className="text-xs text-slate-500" data-undone>
                            {t("Put back by {name} at {time}", { name: e.undone.by ?? "—", time: timeOf(e.undone.at) })}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {next && (
              <div className="border-t border-slate-100 p-3 text-center">
                <Btn variant="neutral" loading={loading} onClick={() => void more()}>
                  {t("Show older")}
                </Btn>
              </div>
            )}
          </div>
        )}
      </Panel>

      {putting && (
        <ConfirmDialog
          title={t("Put this back?")}
          confirmLabel={t("Put back")}
          onClose={() => setPutting(null)}
          onConfirm={async () => {
            const e = putting;
            await cc(`/team-log/${e.id}/undo`, { method: "POST", body: {} });
            setPutting(null);
            setNotice(t("Done. It is as it was before."));
            setNonce((n) => n + 1);
            people.reload();
          }}
        >
          <p>
            <strong>{putting.person?.name}</strong> {sentenceOf(putting)}
          </p>
          {preview.length > 0 && (
            <ul className="mt-2 space-y-1 rounded-md bg-slate-50 p-2 text-xs" data-undo-preview>
              {preview.map((l) => (
                <li key={l.field}>
                  <span className="font-medium text-slate-700">{l.field}</span>: <span className="text-slate-500 line-through">{l.from}</span> → <span className="font-medium text-slate-800">{l.to}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500">{t("Nothing else is touched. If it was changed again since, you will be told and nothing is overwritten.")}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
