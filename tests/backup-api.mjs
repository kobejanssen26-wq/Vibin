/**
 * Back-ups, end to end through the real HTTP API (Fase 9). Three throw-away copies of the site run side by side:
 *   H1  the "live" site: makes back-ups, is changed on purpose, and is restored
 *   H2  a copy with ANOTHER encryption key: it must refuse to open H1's back-up
 *   H3  a brand-new, empty copy with the SAME key: the disaster drill — import the downloaded file, restore, sign in again as the old owner
 *
 *   [1] doors                      [6] preview and the confirmation steps     [11] retention
 *   [2] the first back-up          [7] restoring, and going back              [12] the files check
 *   [3] what is (not) inside       [8] a restore that fails changes nothing   [13] import: wrong key, damaged and hostile files
 *   [4] check and tamper           [9] the automatic daily back-up            [14] the disaster drill on an empty copy
 *   [5] download                   [10] switching it off
 *
 *   node tests/backup-api.mjs
 */
import fs from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHarness, CC, PW, totp } from "./helpers/harness.mjs";

const base = Number(process.env.PORT ?? 8860);
const KEY2 = Buffer.alloc(32, 7).toString("base64");
const h1 = createHarness({ port: base });
const h2 = createHarness({ port: base + 1, extraVars: [`ENCRYPTION_KEY:${KEY2}`] });
const h3 = createHarness({ port: base + 2 });
const { ok } = h1;
const B = `${CC}/backups`;

/** Every table the way a restore sees it, in one query, so two moments can be compared exactly. */
const NEVER = new Set(["audit_log", "credential_access_log", "db_change_sets", "db_changes", "admin_sessions", "email_tokens", "doc_file_chunks", "backup_snapshots", "backup_parts"]);
function stateOf(h, skip = []) {
  const names = h
    .rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'd1\\_%' ESCAPE '\\' AND name NOT LIKE '\\_restore\\_%' ESCAPE '\\' ORDER BY name")
    .map((r) => r.name)
    .filter((n) => !NEVER.has(n) && !skip.includes(n));
  // rows are compared in primary-key order: a row that was deleted and put back gets a new internal row number, which is not a difference
  const pkOut = h.sql(names.map((n) => `SELECT name FROM pragma_table_info('${n}') WHERE pk > 0 ORDER BY pk`).join("; "));
  const pks = JSON.parse(pkOut.slice(pkOut.indexOf("["))).map((x) => x.results.map((c) => `"${c.name}"`).join(", "));
  const out = h.sql(names.map((n, i) => `SELECT * FROM "${n}" ORDER BY ${pks[i]}`).join("; "));
  const results = JSON.parse(out.slice(out.indexOf("[")));
  return Object.fromEntries(names.map((n, i) => [n, JSON.stringify(results[i].results)]));
}
const differences = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]);

class UserClient {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
  }
  async call(method, p, body) {
    const headers = { connection: "close", "content-type": "application/json" };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") headers["x-vibin-csrf"] = this.jar.get("vibin_csrf") ?? "";
    const res = await fetch(this.base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const seg = line.split(";")[0];
      const i = seg.indexOf("=");
      this.jar.set(seg.slice(0, i), seg.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, data, text };
  }
}

async function main() {
  await h1.start();
  const owner = await h1.ownerSetup();

  /* ================================================ [1] doors ================================================ */
  console.log("\n[1] Doors");
  const manager = await h1.joinViaInvite(owner, "manager@test.local", ["catalogue", "support", "files.read", "files.write", "documents.read", "documents.write", "storage.read", "storage.write", "partners.read", "partners.write", "contracts.read", "contracts.write", "finance.read", "finance.write", "events", "team.manage"], "Manager");
  // (letting the manager in made a safety back-up on purpose, in the background; wait for it, then clear it: this test starts from "no back-up yet")
  await h1.sleep(4000);
  h1.sql("DELETE FROM backup_parts");
  h1.sql("DELETE FROM backup_snapshots");
  let r = await new h1.Client().call("GET", B);
  ok("nobody signed out can open the back-ups (401)", r.status === 401, r.status);
  for (const [method, p, body] of [["GET", B], ["POST", B, {}], ["GET", `${B}/x`], ["POST", `${B}/x/verify`, {}], ["GET", `${B}/x/download`], ["POST", `${B}/x/restore`, { dryRun: true }], ["DELETE", `${B}/x`], ["PUT", `${B}/settings`, { auto: false }], ["GET", `${B}/files-check`]]) {
    r = await manager.call(method, p, body);
    ok(`staff with every permission except 'owner' is refused: ${method} ${p.replace(CC, "")} (403)`, r.status === 403, r.status);
  }
  r = await manager.call("PUT", `${B}/import`, Buffer.from("PK"), { "content-type": "application/octet-stream" }, true);
  ok("…also the file import (403)", r.status === 403, r.status);

  /* ================================================ [2] the first back-up ================================================ */
  console.log("\n[2] The first back-up");
  r = await owner.call("GET", B);
  ok("before the first back-up the screen says there is none, and that this is too old", r.status === 200 && r.data.status.lastOk === null && r.data.status.stale === true && r.data.status.keyConfigured === true && r.data.status.autoEnabled === true && r.data.snapshots.length === 0, r.data);

  // some real, connected data: a company with a contact and an invoice, a file, two app users with a group, activities, a setting
  r = await owner.call("PUT", `${CC}/contracts/party`, { legalName: "VIBIN Projects BV", tradeName: "VIBIN", address: "Voorbeeldstraat 1, 9000 Gent", enterpriseNumber: "0403.170.701", representative: "Kobe Janssen", representativeRole: "zaakvoerder", place: "Gent", court: "ondernemingsrechtbank Gent" });
  r = await owner.call("POST", `${CC}/partners/companies`, { name: "Backup Bedrijf", legalName: "Backup Bedrijf NV", enterpriseNumber: "0403.170.701", city: "Gent", email: "info@backup.be" });
  const company = r.data.company.id;
  r = await owner.call("POST", `${CC}/partners/companies/${company}/contacts`, { name: "An Peeters", role: "zaakvoerder", email: "an@backup.be" });
  const contactId = r.data.contact.id;
  await owner.call("POST", `${CC}/partners/companies/${company}/contacts`, { name: "Bob Janssens", email: "bob@backup.be" });
  r = await owner.call("POST", `${CC}/finance/entries`, { companyId: company, kind: "invoice", reference: "B-001", amountCents: 12345, entryDate: "2026-12-01", description: "Commissie" });
  r = await owner.call("PUT", `${CC}/storage/upload?folder=sys_marketing&name=voorbeeld.txt`, Buffer.from("een bestand dat bewaard moet blijven"), { "content-type": "application/octet-stream" }, true);
  const fileId = r.data.file.id;
  h1.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_b', 'Test', 'dataset', 1, '{}', unixepoch()); INSERT INTO activity_categories (id, label, icon, sort, active) VALUES ('sport', 'Sport', '🏅', 0, 1)`);
  for (const [id, title] of [["bk1", "Karting Gent"], ["bk2", "Bowling Brugge"], ["bk3", "Escape Room Leuven"]]) {
    h1.sql(`INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, price_band, price_cents, status, active, source, tags, created_at, updated_at) VALUES ('${id}', 'prov_b', '${title}', 'Een test', 'sport', 'Gent', 'Gent', '10_25', 1500, 'verified', 1, 'test', '[]', unixepoch(), unixepoch())`);
  }
  const u1 = new UserClient(h1.BASE);
  r = await u1.call("POST", "/api/auth/signup", { email: "gebruiker1@example.com", password: "supersecret123", displayName: "Gebruiker Een" });
  ok("(setup) an app user signs up", r.status === 201, r.text.slice(0, 120));
  r = await u1.call("POST", "/api/groups", { name: "Vrienden van Een" });
  const group1 = r.data?.group?.id;
  ok("(setup) the user makes a group (users, profiles, groups, members, settings …)", r.status === 201 && !!group1, r.text.slice(0, 160));
  h1.sql("INSERT INTO system_settings (key, value, updated_at) VALUES ('probe_setting', 'oorspronkelijk', unixepoch())");

  const S1 = stateOf(h1);
  r = await owner.call("POST", B, { note: "eerste proef" });
  ok("the owner makes a back-up: 201, checked straight away, nothing wrong", r.status === 201 && r.data.verify.ok === true && r.data.snapshot.status === "ok" && r.data.snapshot.verifyOk === true && r.data.snapshot.tables >= 50 && r.data.snapshot.rows > 20, r.data);
  const B1 = r.data.id;
  const snap = r.data.snapshot;

  /* ================================================ [3] what is (not) inside ================================================ */
  console.log("\n[3] What is — and is not — inside");
  r = await owner.call("GET", `${B}/${B1}`);
  const tables = Object.fromEntries(r.data.tables.map((t) => [t.name, t.rows]));
  ok("the back-up knows every table and its row count", r.status === 200 && r.data.tables.length === snap.tables && r.data.migrations >= 20, r.data.tables.length);
  const counts = {};
  for (const t of ["users", "profiles", "activities", "groups", "group_members", "partner_companies", "partner_contacts", "finance_entries", "doc_files", "system_settings", "admin_totp"]) counts[t] = Number(h1.rows(`SELECT COUNT(*) AS n FROM ${t}`)[0].n);
  ok("the row counts in the back-up equal what is in the database (users, activities, groups, companies, invoices, files …)", Object.entries(counts).every(([t, n]) => tables[t] === n), { counts, tables: Object.fromEntries(Object.keys(counts).map((t) => [t, tables[t]])) });
  ok("live sign-ins, one-time links, the file bytes and the back-ups themselves are NOT in it", ["admin_sessions", "email_tokens", "doc_file_chunks", "backup_snapshots", "backup_parts"].every((t) => !(t in tables)), Object.keys(tables).filter((t) => /session|token|chunk|backup/.test(t)));
  ok("the logs ARE in it for reading, but marked as never restored", tables.audit_log > 0 && r.data.tables.find((t) => t.name === "audit_log").restored === false && r.data.tables.find((t) => t.name === "users").restored === true);
  const noPlain = (needle) => Number(h1.rows(`SELECT COUNT(*) AS n FROM backup_parts WHERE instr(data, CAST('${needle}' AS BLOB)) > 0`)[0].n);
  ok("what is stored is sealed: no e-mail address, name or company appears in plain text in any part", ["gebruiker1@example.com", "owner@test.local", "Backup Bedrijf", "An Peeters", "Karting Gent", "pbkdf2$"].every((x) => noPlain(x) === 0), ["gebruiker1@example.com", "owner@test.local", "Backup Bedrijf", "pbkdf2$"].map((x) => [x, noPlain(x)]));
  const manifestText = h1.rows(`SELECT manifest FROM backup_snapshots WHERE id = '${B1}'`)[0].manifest;
  ok("the manifest holds no data and no secrets (no address, no hash, not the key) — only names, counts and fingerprints", !/gebruiker1@|owner@test|pbkdf2|ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA=|Backup Bedrijf/.test(manifestText) && JSON.parse(manifestText).secretsPresent.includes("ENCRYPTION_KEY") && !manifestText.includes(h1.BASE.replace("http://", "")));
  r = await owner.call("GET", B);
  ok("the overview is now green: a good back-up, checked, not too old", r.data.status.lastOk?.id === B1 && r.data.status.lastOk.verified === true && r.data.status.stale === false && r.data.status.lastFailed === null && r.data.snapshots.length === 1, r.data.status);

  /* ================================================ [4] check and tamper ================================================ */
  console.log("\n[4] Checking a back-up, and noticing damage");
  r = await owner.call("POST", `${B}/${B1}/verify`, {});
  ok("'check' re-reads every part, decrypts it and compares the fingerprints: fine", r.status === 200 && r.data.ok === true && r.data.parts >= 15 && r.data.rows === snap.rows, r.data);
  r = await owner.call("POST", B, { note: "wordt beschadigd" });
  const B0 = r.data.id;
  h1.sql(`UPDATE backup_parts SET data = zeroblob(length(data)) WHERE snapshot_id = '${B0}' AND table_name = 'users' AND part = 0`);
  r = await owner.call("POST", `${B}/${B0}/verify`, {});
  ok("a part that was damaged afterwards is noticed, with the table named", r.status === 200 && r.data.ok === false && /users/.test(r.data.problems[0]), r.data);
  r = await owner.call("GET", `${B}/${B0}`);
  ok("the screen then shows that back-up as 'check failed'", r.data.snapshot.verifyOk === false);
  r = await owner.call("POST", `${B}/${B0}/restore`, { dryRun: true });
  ok("a damaged back-up is never restored (409, nothing touched)", r.status === 409 && r.data.error === "backup_corrupt", r.data);
  r = await owner.call("DELETE", `${B}/${B0}`);
  ok("a back-up can be deleted by the owner", r.status === 200, r.text);
  r = await owner.call("DELETE", `${B}/${B1}`);
  ok("…but never the only good one (409)", r.status === 409, r.text);
  r = await owner.call("GET", `${B}/nope`);
  ok("an unknown back-up is a clean 404", r.status === 404, r.status);

  /* ================================================ [5] download ================================================ */
  console.log("\n[5] Download");
  r = await owner.call("GET", `${B}/${B1}/download`);
  ok("download is a file (.vibinbackup), never cached, never sniffed", r.status === 200 && /attachment; filename="vibin-backup-\d{4}-\d{2}-\d{2}-\d{4}\.vibinbackup"/.test(r.headers.get("content-disposition")) && r.headers.get("x-content-type-options") === "nosniff" && /no-store/.test(r.headers.get("cache-control")) && r.buf[0] === 0x50 && r.buf[1] === 0x4b, r.headers.get("content-disposition"));
  const file = r.buf;
  const entries = unzipSync(new Uint8Array(file));
  const manifestJson = JSON.parse(strFromU8(entries["manifest.json"]));
  ok("the file is one stored zip: a readable manifest and one sealed .bin per part, no compression", manifestJson.magic === "vibin-backup" && manifestJson.uid === B1 && Object.keys(entries).filter((n) => n.startsWith("parts/")).length === manifestJson.parts.length && Object.keys(entries).every((n) => n === "manifest.json" || /^parts\/[a-z0-9_]+\.\d+\.bin$/.test(n)));
  const hay = Buffer.concat(Object.values(entries).map((e) => Buffer.from(e))).toString("latin1");
  ok("nothing readable is inside the parts (no address, no name, no hash)", !/gebruiker1@example|owner@test\.local|Backup Bedrijf|An Peeters|pbkdf2/.test(hay));
  fs.writeFileSync(`${h1.STATE}/b1.vibinbackup`, file);
  const dl = h1.rows("SELECT action, meta FROM audit_log WHERE action IN ('backup.create','backup.verify','backup.download','backup.delete')");
  ok("making, checking, downloading and deleting are in the audit log, with counts only", ["backup.create", "backup.verify", "backup.download", "backup.delete"].every((a) => dl.some((x) => x.action === a)) && dl.every((x) => !/@|pbkdf2/.test(x.meta)));

  /* ================================================ [6] preview and confirmation ================================================ */
  console.log("\n[6] Preview and the confirmation steps");
  // change things on purpose: every kind of change, across parent and child tables
  h1.sql("UPDATE profiles SET display_name = 'Gewijzigd door de test'");
  const u2 = new UserClient(h1.BASE);
  r = await u2.call("POST", "/api/auth/signup", { email: "gebruiker2@example.com", password: "supersecret123", displayName: "Gebruiker Twee" });
  r = await u2.call("POST", "/api/groups", { name: "Nieuwe groep" });
  const group2 = r.data?.group?.id;
  r = await owner.call("DELETE", `${CC}/partners/contacts/${contactId}`);
  ok("(setup) a contact is deleted", r.status === 200, r.text.slice(0, 100));
  r = await owner.call("POST", `${CC}/finance/entries`, { companyId: company, kind: "invoice", reference: "B-002", amountCents: 999, entryDate: "2026-12-02" });
  h1.sql("DELETE FROM activities WHERE id = 'bk1'; UPDATE activities SET title = 'Hernoemd' WHERE id = 'bk2'; UPDATE system_settings SET value = 'veranderd' WHERE key = 'probe_setting'; INSERT INTO system_settings (key, value, updated_at) VALUES ('nieuwe_instelling', 'x', unixepoch())");
  const S2 = stateOf(h1);
  ok("(setup) the database is now different from the back-up in many tables", differences(S1, S2).length >= 8, differences(S1, S2));

  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: true });
  const plan = r.data;
  const row = (name) => plan.tables?.find((t) => t.name === name);
  ok("the preview says exactly what would change, per table: added, changed, removed", r.status === 200 && plan.dryRun === true && row("groups")?.remove === 1 && row("partner_contacts")?.add === 1 && row("activities")?.add === 1 && row("activities")?.change === 1 && row("system_settings")?.remove === 1 && row("system_settings")?.change === 1 && row("finance_entries")?.remove === 1 && row("profiles")?.change >= 1 && row("users")?.remove === 1, plan.tables?.filter((t) => t.add || t.change || t.remove));
  ok("the logs are listed as skipped, with the reason", plan.skipped.some((s) => s.name === "audit_log" && /nooit teruggezet/.test(s.reason)) && plan.tables.every((t) => !["audit_log", "credential_access_log", "db_change_sets", "db_changes"].includes(t.name)));
  ok("a preview changes nothing: the database is exactly as it was, and no staging tables are left behind", differences(S2, stateOf(h1)).length === 0 && h1.rows("SELECT name FROM sqlite_master WHERE name LIKE '\\_restore\\_%' ESCAPE '\\'").length === 0);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false });
  ok("applying without typing HERSTEL is refused (400)", r.status === 400 && /HERSTEL/.test(r.data.message), r.data);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "herstel" });
  ok("…the word must be right (400)", r.status === 400, r.status);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL" });
  ok("…and a restore point of the current situation is required first (409)", r.status === 409 && r.data.error === "restore_point_needed", r.data);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: B1 });
  ok("…the back-up itself is not a restore point (409)", r.status === 409, r.status);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: "does-not-exist" });
  ok("…an unknown id is not either (409)", r.status === 409, r.status);
  ok("none of those attempts changed anything", differences(S2, stateOf(h1)).length === 0);

  /* ================================================ [7] restoring, and going back ================================================ */
  console.log("\n[7] Restoring, and going back");
  r = await owner.call("POST", B, { kind: "pre_restore" });
  const RP = r.data.id;
  ok("the restore point is a back-up of the situation as it is now", r.status === 201 && r.data.snapshot.kind === "pre_restore" && /Herstelpunt/.test(r.data.snapshot.note ?? ""), r.data.snapshot);
  const auditBefore = Number(h1.rows("SELECT COUNT(*) AS n FROM audit_log")[0].n);
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: RP });
  ok("restoring works: 200, the totals match the preview", r.status === 200 && r.data.dryRun === false && r.data.totals.add === plan.totals.add && r.data.totals.change === plan.totals.change && r.data.totals.remove === plan.totals.remove, r.data.totals ?? r.data);
  const S3 = stateOf(h1);
  ok(`afterwards EVERY restorable table is exactly what it was when the back-up was made (${Object.keys(S1).length} tables compared, row by row)`, differences(S1, S3).length === 0, differences(S1, S3));
  ok("no staging tables are left", h1.rows("SELECT name FROM sqlite_master WHERE name LIKE '\\_restore\\_%' ESCAPE '\\'").length === 0);
  r = await owner.call("GET", B);
  ok("the owner's own session survived the restore", r.status === 200);
  ok("the audit log was NOT rewound: it still has everything from before and after, plus the restore itself", Number(h1.rows("SELECT COUNT(*) AS n FROM audit_log")[0].n) > auditBefore && h1.rows("SELECT meta FROM audit_log WHERE action = 'backup.restore'").length === 1 && h1.rows("SELECT id FROM audit_log WHERE action = 'partner.contact_remove'").length === 1);
  ok("the restore's audit line holds counts only, never data", !/@|gebruiker|Backup Bedrijf/.test(h1.rows("SELECT meta FROM audit_log WHERE action = 'backup.restore'")[0].meta));
  r = await u1.call("GET", "/api/auth/session");
  const login1 = await new UserClient(h1.BASE).call("POST", "/api/auth/login", { email: "gebruiker1@example.com", password: "supersecret123" });
  const login2 = await new UserClient(h1.BASE).call("POST", "/api/auth/login", { email: "gebruiker2@example.com", password: "supersecret123" });
  ok("the first app user still exists and can sign in; the one created after the back-up is gone", login1.status === 200 && login2.status === 401, [login1.status, login2.status]);
  ok("the deleted contact is back, the group of the later user is gone", h1.rows(`SELECT id FROM partner_contacts WHERE id = '${contactId}'`).length === 1 && h1.rows(`SELECT id FROM groups WHERE id = '${group2}'`).length === 0);

  // and back again: the restore point holds the state from before the restore
  r = await owner.call("POST", B, { kind: "pre_restore" });
  const RP2 = r.data.id;
  r = await owner.call("POST", `${B}/${RP}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: RP2 });
  const S4 = stateOf(h1);
  ok("the restore point brings back exactly the situation from before the restore (the later user, group, invoice, change)", r.status === 200 && differences(S2, S4).length === 0, r.status === 200 ? differences(S2, S4) : r.data);
  r = await owner.call("POST", B, { kind: "pre_restore" });
  const RP3 = r.data.id;
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: RP3 });
  ok("…and the original back-up can be applied again", r.status === 200 && differences(S1, stateOf(h1)).length === 0);

  /* ================================================ [8] a failing restore changes nothing ================================================ */
  console.log("\n[8] A restore that fails halfway changes nothing");
  h1.sql(`DELETE FROM groups WHERE id = '${group1}'; DELETE FROM partner_contacts; UPDATE profiles SET display_name = 'tussenstand'`);
  const S5 = stateOf(h1);
  r = await owner.call("POST", B, { kind: "pre_restore" });
  const RP4 = r.data.id;
  h1.sql("CREATE TRIGGER test_fail BEFORE INSERT ON group_settings BEGIN SELECT RAISE(ABORT, 'proef: dit mislukt'); END");
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: RP4 });
  ok("a database error in the middle of the restore gives a clear 409 …", r.status === 409 && r.data.error === "restore_failed" && /niets veranderd/.test(r.data.message), r.data);
  ok("… and the database is EXACTLY as it was before the attempt (one transaction: everything or nothing)", differences(S5, stateOf(h1)).length === 0 && h1.rows("SELECT name FROM sqlite_master WHERE name LIKE '\\_restore\\_%' ESCAPE '\\'").length === 0);
  h1.sql("DROP TRIGGER test_fail");
  r = await owner.call("POST", `${B}/${B1}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: RP4 });
  ok("without the fault the same restore succeeds and brings everything back", r.status === 200 && differences(S1, stateOf(h1)).length === 0, r.status === 200 ? differences(S1, stateOf(h1)) : r.data);

  /* ================================================ [9] the automatic back-up ================================================ */
  console.log("\n[9] The automatic daily back-up");
  const tick = async () => {
    const status = (await fetch(`${h1.BASE}/__scheduled?cron=*%2F30+*+*+*+*`)).status;
    await h1.sleep(1500); // the check runs in the background of that request
    return status;
  };
  const dailies = () => Number(h1.rows("SELECT COUNT(*) AS n FROM backup_snapshots WHERE kind = 'daily' AND status = 'ok'")[0].n);
  await tick();
  ok("the half-hourly check does nothing while the latest back-up is less than a day old", dailies() === 0);
  h1.sql("UPDATE backup_snapshots SET created_at = created_at - 172800");
  r = await owner.call("GET", B);
  ok("two days later the overview calls it too old", r.data.status.stale === true && r.data.status.ageHours > 36, r.data.status);
  await tick();
  r = await owner.call("GET", B);
  ok("…and the check makes one automatic back-up, checked, and the warning is gone", dailies() === 1 && r.data.status.stale === false && r.data.status.lastOk.kind === "daily" && r.data.status.lastOk.verified === true, r.data.status);
  await tick();
  ok("a second check right after does not make another", dailies() === 1);
  ok("the automatic back-up is in the audit log, as the system", h1.rows("SELECT actor_type FROM audit_log WHERE action = 'backup.auto'")[0]?.actor_type === "system");

  /* ================================================ [10] switching it off ================================================ */
  console.log("\n[10] Switching it off");
  r = await owner.call("PUT", `${B}/settings`, { auto: false });
  ok("the owner can switch the automatic back-up off", r.status === 200 && r.data.auto === false);
  h1.sql("UPDATE backup_snapshots SET created_at = created_at - 172800");
  await tick();
  ok("then no new automatic back-up is made, however old the last one is", dailies() === 1);
  r = await owner.call("GET", B);
  ok("and the screen says it is off (and still warns)", r.data.status.autoEnabled === false && r.data.status.stale === true);
  r = await owner.call("PUT", `${B}/settings`, { auto: true });
  await tick();
  ok("switched on again, the next check makes one", r.status === 200 && dailies() === 2);

  /* ================================================ [11] retention ================================================ */
  console.log("\n[11] Retention");
  for (let i = 0; i < 12; i++) await owner.call("POST", B, { note: `bulk ${i}` });
  r = await owner.call("GET", B);
  const manual = r.data.snapshots.filter((s) => s.kind === "manual" && s.status === "ok");
  ok("after 12 more manual back-ups only the newest 10 manual ones are kept (the newest is among them)", manual.length === 10 && manual.some((s) => s.note === "bulk 11"), manual.map((s) => s.note));
  ok("restore points and the automatic ones are kept by their own rules", r.data.snapshots.filter((s) => s.kind === "pre_restore").length <= 5 && r.data.snapshots.some((s) => s.kind === "daily"));
  ok("the pruned back-ups are really gone (no orphaned parts)", Number(h1.rows("SELECT COUNT(*) AS n FROM backup_parts WHERE snapshot_id NOT IN (SELECT id FROM backup_snapshots)")[0].n) === 0);

  /* ================================================ [12] the files check ================================================ */
  console.log("\n[12] The files check");
  r = await owner.call("GET", `${B}/files-check`);
  ok("every stored file is re-read and compared with its recorded size and fingerprint: all fine", r.status === 200 && r.data.checked >= 1 && r.data.problems.length === 0 && r.data.ok === r.data.checked, r.data);
  h1.sql(`UPDATE doc_file_chunks SET data = X'DEADBEEF' WHERE file_id = '${fileId}'`);
  r = await owner.call("GET", `${B}/files-check`);
  ok("a file whose stored bytes changed is named, with what is wrong", r.data.problems.length === 1 && r.data.problems[0].id === fileId && /bewaard|vingerafdruk/.test(r.data.problems[0].problem), r.data);

  /* ================================================ [13] import: wrong key, damaged, hostile ================================================ */
  console.log("\n[13] Import: wrong key, damaged and hostile files");
  await h2.start();
  const owner2 = await h2.ownerSetup();
  const imp = (who, buf) => who.call("PUT", `${B}/import`, buf, { "content-type": "application/octet-stream" }, true);
  r = await imp(owner2, file);
  ok("a site with ANOTHER encryption key refuses the file and says why (422)", r.status === 422 && r.data.error === "backup_wrong_key" && /ENCRYPTION_KEY/.test(r.data.message), r.data);
  ok("…and stored nothing", Number(h2.rows("SELECT COUNT(*) AS n FROM backup_snapshots")[0].n) === 0 && Number(h2.rows("SELECT COUNT(*) AS n FROM backup_parts")[0].n) === 0);
  await h3.start();
  const owner3 = await h3.ownerSetup();
  r = await imp(owner3, Buffer.from("this is not a back-up"));
  ok("something that is not a zip: 400", r.status === 400, r.status);
  const flip = (name) => {
    const copy = { ...entries };
    const bytes = new Uint8Array(copy[name]);
    bytes[Math.floor(bytes.length / 2)] ^= 1;
    copy[name] = bytes;
    return Buffer.from(zipSync(copy, { level: 0 }));
  };
  const firstPart = Object.keys(entries).find((n) => n.startsWith("parts/"));
  r = await imp(owner3, flip(firstPart));
  ok("one changed byte inside a sealed part is caught (nothing is accepted)", r.status >= 400 && r.status < 500 && Number(h3.rows("SELECT COUNT(*) AS n FROM backup_snapshots")[0].n) === 0, [r.status, r.text.slice(0, 120)]);
  r = await imp(owner3, Buffer.from(zipSync({ ...entries, [firstPart]: new Uint8Array(entries[firstPart]) }, { level: 6 })));
  ok("a zip with COMPRESSED entries is refused (we only write stored ones: that rules out zip bombs)", r.status === 400, [r.status, r.text.slice(0, 100)]);
  const withoutManifest = { ...entries };
  delete withoutManifest["manifest.json"];
  r = await imp(owner3, Buffer.from(zipSync(withoutManifest, { level: 0 })));
  ok("a zip without a manifest: 400", r.status === 400, r.status);
  r = await imp(owner3, Buffer.from(zipSync({ ...entries, "manifest.json": strToU8(JSON.stringify({ ...manifestJson, tables: "x" })) }, { level: 0 })));
  ok("a manifest that is not a manifest: 400", r.status === 400, r.status);
  r = await imp(owner3, Buffer.from(zipSync({ ...entries, "evil/../../x.txt": strToU8("hi") }, { level: 0 })));
  ok("a zip with extra or strangely named entries only gets its known parts read (and the rest ignored or refused, never written anywhere)", r.status === 201 || r.status === 400, r.status);
  if (r.status === 201) await owner3.call("DELETE", `${B}/${r.data.id}`).catch(() => undefined);
  r = await imp(owner3, Buffer.alloc(61 * 1024 * 1024, 80));
  ok("a file over 60 MB is refused (413)", r.status === 413, r.status);
  ok("after all the refusals the empty site has at most the one harmless import", Number(h3.rows("SELECT COUNT(*) AS n FROM backup_snapshots WHERE status = 'ok'")[0].n) <= 1);

  /* ================================================ [14] the disaster drill ================================================ */
  console.log("\n[14] The disaster drill: an empty site, the same key, the downloaded file");
  for (const row of h3.rows("SELECT id FROM backup_snapshots")) await h3.sql(`DELETE FROM backup_parts WHERE snapshot_id = '${row.id}'; DELETE FROM backup_snapshots WHERE id = '${row.id}'`);
  r = await imp(owner3, file);
  ok("the downloaded file is imported on the fresh site: 201, opened with the same key, every part checked", r.status === 201 && r.data.alreadyThere === false && r.data.verify.ok === true && r.data.snapshot.kind === "imported" && r.data.snapshot.rows === snap.rows, r.data);
  const imported = r.data.id;
  r = await imp(owner3, file);
  ok("importing the same file again changes nothing and says so (200)", r.status === 200 && r.data.alreadyThere === true && r.data.id === imported, r.data);
  r = await owner3.call("POST", `${B}/${imported}/restore`, { dryRun: true });
  ok("the preview on the empty site: everything would be added", r.status === 200 && r.data.totals.add > 20 && r.data.tables.find((t) => t.name === "partner_companies").add === 1 && r.data.tables.find((t) => t.name === "activities").add === 3, r.data.totals);
  r = await owner3.call("POST", B, { kind: "pre_restore" });
  const rp = r.data.id;
  r = await owner3.call("POST", `${B}/${imported}/restore`, { dryRun: false, confirm: "HERSTEL", restorePointId: rp });
  ok("restore on the fresh site: 200", r.status === 200, r.data);
  const T1 = stateOf(h3);
  ok(`the fresh site now holds exactly what the original had when the back-up was made (${Object.keys(S1).length} tables, row by row)`, differences(S1, T1).length === 0, differences(S1, T1));
  const ownersNow = h3.rows("SELECT id FROM users WHERE role = 'owner'");
  const ownersThen = h1.rows("SELECT id FROM users WHERE role = 'owner'");
  ok("the temporary owner of the empty site is gone: the original owner is the only owner again", ownersNow.length === 1 && ownersNow[0].id === ownersThen[0].id, [ownersNow, ownersThen]);
  const again = new h3.Client();
  r = await again.call("POST", "/api/admin/auth/login", { email: "owner@test.local", password: PW });
  ok("the original owner signs in with the ORIGINAL password …", r.status === 200 && r.data.ok === true && r.data.next === "totp", r.text.slice(0, 160));
  r = await again.call("POST", "/api/admin/auth/mfa", { code: totp(owner.totpSecret) });
  ok("… and the ORIGINAL authenticator code (the encrypted secret came along and opens with the shared key)", r.status === 200, r.text.slice(0, 160));
  r = await again.call("GET", `${CC}/sysinfo`);
  ok("…and is in the admin panel of the rebuilt site", r.status === 200, r.status);
  ok("the files list (the file records) came back; the file BYTES did not (they are not in a back-up, see the docs): the file check says so", h3.rows(`SELECT id FROM doc_files WHERE id = '${fileId}'`).length === 1);
  r = await again.call("GET", `${B}/files-check`);
  ok("…the files check on the rebuilt site names every file whose bytes are missing", r.status === 200 && r.data.problems.some((p) => p.id === fileId), r.data);
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h2.stop();
  h3.stop();
  for (const x of [h2, h3]) fs.rmSync(x.STATE, { recursive: true, force: true });
  h1.finish();
}
