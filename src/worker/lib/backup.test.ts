import { describe, expect, it } from "vitest";
import { FORMAT_VERSION, NEVER_BACKED_UP, NEVER_RESTORED, RETENTION, orderByDependencies, parseManifest, pickPrunable, summarise, type PruneItem, type SnapshotRow } from "./backup";

const DAY = 86400;
const NOW = 1_800_000_000;
let n = 0;
const snap = (kind: PruneItem["kind"], daysAgo: number, over: Partial<PruneItem> = {}): PruneItem => ({ id: `s${++n}`, kind, status: "ok", createdAt: NOW - daysAgo * DAY, sizeBytes: 1000, ...over });
const GB = 1024 ** 3;

describe("pickPrunable", () => {
  it("keeps the newest 7 daily back-ups plus the newest of each of the 4 weeks before that", () => {
    const items = Array.from({ length: 60 }, (_, i) => snap("daily", i));
    const drop = new Set(pickPrunable(items, NOW, GB));
    const kept = items.filter((i) => !drop.has(i.id));
    expect(kept.slice(0, RETENTION.daily).map((i) => i.id)).toEqual(items.slice(0, RETENTION.daily).map((i) => i.id)); // the newest 7 stay
    expect(kept.length).toBe(RETENTION.daily + RETENTION.weekly);
    expect(kept.length).toBeLessThan(items.length);
    // the weekly ones are spread over different weeks
    const weeks = kept.slice(RETENTION.daily).map((i) => Math.floor(i.createdAt / (7 * DAY)));
    expect(new Set(weeks).size).toBe(RETENTION.weekly);
  });
  it("keeps the newest 10 manual, 5 restore points and 5 imported ones", () => {
    const items = [...Array.from({ length: 14 }, (_, i) => snap("manual", i)), ...Array.from({ length: 9 }, (_, i) => snap("pre_restore", i)), ...Array.from({ length: 8 }, (_, i) => snap("imported", i))];
    const kept = items.filter((i) => !pickPrunable(items, NOW, GB).includes(i.id));
    expect(kept.filter((i) => i.kind === "manual")).toHaveLength(RETENTION.manual);
    expect(kept.filter((i) => i.kind === "pre_restore")).toHaveLength(RETENTION.preRestore);
    expect(kept.filter((i) => i.kind === "imported")).toHaveLength(RETENTION.imported);
  });
  it("drops anything older than three months, whatever its kind, but never the newest good one", () => {
    const fresh = snap("manual", RETENTION.maxDays - 1);
    const old = [snap("manual", RETENTION.maxDays + 1), snap("pre_change", RETENTION.maxDays + 30), snap("imported", 400)];
    const drop = new Set(pickPrunable([snap("daily", 0), fresh, ...old], NOW, GB));
    expect(drop.has(fresh.id)).toBe(false);
    for (const o of old) expect(drop.has(o.id)).toBe(true);
    expect(pickPrunable([old[2]!], NOW, GB)).toEqual([]);
  });
  it("keeps the newest 5 safety back-ups taken before a risky change (access given, a list wiped)", () => {
    const items = [...Array.from({ length: 9 }, (_, i) => snap("pre_change", i)), snap("daily", 0)];
    const drop = new Set(pickPrunable(items, NOW, GB));
    const kept = items.filter((i) => !drop.has(i.id));
    expect(kept.filter((i) => i.kind === "pre_change")).toHaveLength(RETENTION.preChange);
    expect(kept.filter((i) => i.kind === "pre_change").map((i) => i.id)).toEqual(items.slice(0, RETENTION.preChange).map((i) => i.id)); // the newest ones
  });
  it("when space runs short the automatic ones go first and the safety ones last", () => {
    const items = [snap("daily", 1, { sizeBytes: 600 }), snap("pre_change", 2, { sizeBytes: 600 }), snap("pre_restore", 3, { sizeBytes: 600 }), snap("daily", 0, { sizeBytes: 100 })];
    const drop = pickPrunable(items, NOW, 1500);
    expect(drop).toContain(items[0]!.id); // the older daily goes first
    expect(drop).not.toContain(items[2]!.id);
    expect(drop).not.toContain(items[3]!.id); // the newest good one is never dropped
  });
  it("drops failed ones only after two weeks, so the error can still be read", () => {
    const fresh = snap("daily", 3, { status: "failed" });
    const old = snap("daily", 30, { status: "failed" });
    const items = [snap("daily", 0), fresh, old];
    const drop = pickPrunable(items, NOW, GB);
    expect(drop).toContain(old.id);
    expect(drop).not.toContain(fresh.id);
  });
  it("never drops the newest good back-up, even if it is over the size limit or the only one", () => {
    const only = snap("manual", 400, { sizeBytes: 10 * GB });
    expect(pickPrunable([only], NOW, GB)).toEqual([]);
    const items = [snap("daily", 0, { sizeBytes: 600 }), snap("daily", 1, { sizeBytes: 600 }), snap("daily", 2, { sizeBytes: 600 })];
    const drop = pickPrunable(items, NOW, 1000);
    expect(drop).not.toContain(items[0]!.id);
    expect(items.filter((i) => !drop.includes(i.id)).reduce((s, i) => s + i.sizeBytes, 0)).toBeLessThanOrEqual(1000);
  });
  it("when the total is too big, the automatic ones go first and the oldest first", () => {
    const manual = snap("manual", 5, { sizeBytes: 500 });
    const d0 = snap("daily", 0, { sizeBytes: 500 });
    const d1 = snap("daily", 1, { sizeBytes: 500 });
    const d2 = snap("daily", 2, { sizeBytes: 500 });
    const drop = pickPrunable([manual, d0, d1, d2], NOW, 1100);
    expect(drop).toEqual(expect.arrayContaining([d2.id, d1.id]));
    expect(drop).not.toContain(manual.id);
    expect(drop).not.toContain(d0.id);
  });
  it("leaves an empty or tiny set alone", () => {
    expect(pickPrunable([], NOW, GB)).toEqual([]);
    expect(pickPrunable([snap("daily", 0)], NOW, GB)).toEqual([]);
  });
});

describe("orderByDependencies", () => {
  const deps = (o: Record<string, string[]>) => new Map(Object.entries(o).map(([k, v]) => [k, new Set(v)]));
  it("puts parents before children", () => {
    const order = orderByDependencies(deps({ matches: ["groups", "activities"], groups: ["users"], activities: [], users: [], messages: ["groups", "users"] }));
    const at = (x: string) => order.indexOf(x);
    expect(at("users")).toBeLessThan(at("groups"));
    expect(at("groups")).toBeLessThan(at("matches"));
    expect(at("activities")).toBeLessThan(at("matches"));
    expect(at("groups")).toBeLessThan(at("messages"));
    expect(order).toHaveLength(5);
  });
  it("is deterministic and independent of the input order", () => {
    const a = orderByDependencies(deps({ b: ["a"], a: [], c: ["a"], d: [] }));
    const b = orderByDependencies(deps({ d: [], c: ["a"], a: [], b: ["a"] }));
    expect(a).toEqual(b);
  });
  it("does not hang on a cycle: it breaks it and still lists every table once", () => {
    const order = orderByDependencies(deps({ a: ["b"], b: ["a"], c: [] }));
    expect([...order].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("parseManifest / summarise", () => {
  const good = { format: FORMAT_VERSION, uid: "abcdef123456", createdAt: NOW, kind: "manual", migrations: ["0000_init"], tables: [{ name: "users", columns: ["id", "email"], pk: ["id"], rows: 3 }], parts: [{ table: "users", part: 0, rows: 3, bytes: 100, sha256: "a".repeat(64) }], secretsPresent: ["ENCRYPTION_KEY"], note: null };
  it("accepts a well-formed manifest", () => {
    expect(parseManifest(JSON.stringify(good)).tables[0]!.rows).toBe(3);
  });
  it("refuses anything else with a clear error (no crash, no half-read manifest)", () => {
    for (const bad of [null, "", "{", "[]", JSON.stringify({ ...good, format: 2 }), JSON.stringify({ ...good, tables: [{ ...good.tables[0], name: "users; DROP TABLE x" }] }), JSON.stringify({ ...good, parts: [{ ...good.parts[0], sha256: "zz" }] }), JSON.stringify({ ...good, kind: "weird" }), JSON.stringify({ ...good, tables: [{ ...good.tables[0], columns: [] }] })]) {
      expect(() => parseManifest(bad as string | null), String(bad).slice(0, 40)).toThrow();
    }
  });
  it("lists what is never backed up and what is never restored", () => {
    expect(NEVER_BACKED_UP.has("admin_sessions")).toBe(true);
    expect(NEVER_BACKED_UP.has("email_tokens")).toBe(true);
    expect(NEVER_BACKED_UP.has("auth_challenges")).toBe(true);
    expect(NEVER_BACKED_UP.has("doc_file_chunks")).toBe(true);
    expect(NEVER_BACKED_UP.has("backup_parts")).toBe(true);
    expect(NEVER_RESTORED.has("audit_log")).toBe(true);
    for (const t of NEVER_RESTORED) expect(NEVER_BACKED_UP.has(t), t).toBe(false); // the logs ARE in a snapshot, they are just never written back
  });
  const row = (over: Partial<SnapshotRow>): SnapshotRow => ({ id: "x", uid: "x", kind: "manual", status: "ok", created_at: Math.floor(Date.now() / 1000), finished_at: null, created_by: null, size_bytes: 10, manifest: JSON.stringify(good), error: null, verified_at: null, verify_ok: null, note: null, ...over });
  it("counts tables and rows from the manifest", () => {
    const s = summarise(row({}));
    expect(s.tables).toBe(1);
    expect(s.rows).toBe(3);
    expect(s.verifyOk).toBeNull();
    expect(summarise(row({ verify_ok: 1 })).verifyOk).toBe(true);
    expect(summarise(row({ verify_ok: 0 })).verifyOk).toBe(false);
  });
  it("shows a back-up that has been 'running' for ages as failed (the server was interrupted)", () => {
    const stuck = summarise(row({ status: "running", created_at: Math.floor(Date.now() / 1000) - 3600 }));
    expect(stuck.status).toBe("failed");
    expect(stuck.error).toMatch(/onderbroken|gestopt/);
    expect(summarise(row({ status: "running" })).status).toBe("running");
  });
  it("survives a damaged manifest in the summary", () => {
    expect(summarise(row({ manifest: "{oops" })).tables).toBe(0);
  });
});
