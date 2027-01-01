/**
 * The developer overview: secrets stay secret, and the map of screens and API routes keeps matching the real code.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getTableColumns, getTableName, is, Table } from "drizzle-orm";
import * as schema from "../db/schema";
import * as rewardsSchema from "../db/schema-rewards";
import { isHiddenColumn, isSecretSettingKey } from "./db-explore";
import { parsePages, resolveImport } from "./page-map";
import { listRoutes } from "./route-map";

const exported: unknown[] = [...Object.values(schema), ...Object.values(rewardsSchema)];
const columns: { table: string; column: string }[] = exported
  .filter((t): t is Table => is(t, Table))
  .flatMap((t) => Object.values(getTableColumns(t)).map((c) => ({ table: getTableName(t), column: c.name })));

describe("what the database overview never shows", () => {
  it("hides passwords, keys, codes and private content", () => {
    const secrets = [
      "users.password_hash", "admin_totp.secret_enc", "admin_recovery_codes.code_hash", "credentials.secret_enc", "credentials.notes", "credentials.username",
      "guest_tokens.token_hash", "email_tokens.token_hash", "developer_invites.token_hash", "venue_access.token_hash", "push_tokens.token", "web_push_subs.endpoint",
      "web_push_subs.p256dh", "web_push_subs.auth", "group_invites.code", "redemptions.code", "messages.body", "messages.meta", "doc_file_chunks.data", "backup_parts.data",
      "providers.config", "event_sources.config", "outbox.data", "notifications.data", "notifications.body",
    ];
    for (const s of secrets) {
      const [table, column] = s.split(".") as [string, string];
      expect(columns.some((c) => c.table === table && c.column === column), `${s} still exists`).toBe(true);
      expect(isHiddenColumn(table, column), s).toBe(true);
    }
  });

  it("never shows a column that is named like a password, secret or token", () => {
    const shown = columns.filter((c) => /(password|secret|token|_enc$)/i.test(c.column) && !isHiddenColumn(c.table, c.column));
    expect(shown.map((c) => `${c.table}.${c.column}`)).toEqual([]);
  });

  it("hides a new secret-looking column without anyone having to remember it", () => {
    for (const name of ["api_key", "webhook_secret", "client_token", "pin_code", "private_note"]) expect(isHiddenColumn("something_new", name), name).toBe(true);
  });

  it("still shows the ordinary columns", () => {
    for (const s of ["users.email", "users.role", "activities.title", "feature_flags.key", "system_settings.key", "partner_companies.postal_code", "support_messages.body", "doc_folders.system_key", "events.dedupe_hash"]) {
      const [table, column] = s.split(".") as [string, string];
      expect(isHiddenColumn(table, column), s).toBe(false);
    }
  });

  it("knows which settings are secret by their name", () => {
    expect(isSecretSettingKey("preview_access_code")).toBe(true);
    expect(isSecretSettingKey("maintenance_mode")).toBe(false);
    expect(isSecretSettingKey("file_access_rules")).toBe(false);
  });
});

const root = path.resolve(process.cwd());
const allFiles = (dir: string, out: string[] = []): string[] => {
  for (const f of readdirSync(path.join(root, dir))) {
    const rel = `${dir}/${f}`;
    if (statSync(path.join(root, rel)).isDirectory()) allFiles(rel, out);
    else out.push(rel);
  }
  return out;
};
const files = new Set(allFiles("src"));
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("the map of screens", () => {
  const site = parsePages(read("src/client/App.tsx"), "src/client/App.tsx", files);
  const admin = parsePages(read("src/client/admin/AdminApp.tsx"), "src/client/admin/AdminApp.tsx", files, "/admin");

  it("finds the website screens with their files and who may see them", () => {
    const by = Object.fromEntries(site.map((p) => [p.path, p]));
    expect(by["/"]).toMatchObject({ component: "Landing", file: "src/client/pages/Landing.tsx", access: "public" });
    expect(by["/app"]).toMatchObject({ component: "Dashboard", access: "signed-in" });
    expect(by["/points"]).toMatchObject({ component: "Points", file: "src/client/pages/Points.tsx", access: "account" });
    expect(by["/login"]).toMatchObject({ component: "Login", access: "logged-out" });
    expect(by["/zaak"]).toMatchObject({ component: "Venue", access: "public" });
    expect(by["/admin"]).toMatchObject({ component: "AdminApp", file: "src/client/admin/AdminApp.tsx" });
    expect(by["/join/:code"]).toMatchObject({ component: "InviteRoute", file: "src/client/App.tsx" });
  });

  it("finds the admin screens with their files and who may open them", () => {
    const by = Object.fromEntries(admin.map((p) => [p.path, p]));
    expect(by["/admin"]).toMatchObject({ component: "Home", access: "staff" });
    expect(by["/admin/database"]).toMatchObject({ component: "Database", file: "src/client/admin/pages/Database.tsx", access: "owner" });
    expect(by["/admin/files"]).toMatchObject({ component: "FileManager", file: "src/client/admin/pages/FileManager.tsx", access: "files.read" });
    expect(by["/admin/contracts/:id/edit"]).toMatchObject({ component: "ContractEdit", file: "src/client/admin/pages/ContractPages.tsx" });
  });

  it("finds a file for every screen", () => {
    expect([...site, ...admin].filter((p) => !p.file).map((p) => p.path)).toEqual([]);
    for (const p of [...site, ...admin]) expect(files.has(p.file!), `${p.path} -> ${p.file}`).toBe(true);
  });

  it("follows relative imports", () => {
    expect(resolveImport("src/client/admin/AdminApp.tsx", "./pages/Home")).toBe("src/client/admin/pages/Home");
    expect(resolveImport("src/client/admin/AdminApp.tsx", "../lib/x")).toBe("src/client/lib/x");
  });
});

describe("the map of API routes", () => {
  it("knows which file serves a route", async () => {
    await import("../index");
    const routes = listRoutes();
    const find = (method: string, p: string) => routes.find((r) => r.method === method && r.path === p);
    expect(routes.length).toBeGreaterThan(150);
    expect(find("GET", "/api/health")).toMatchObject({ file: "src/worker/index.ts", access: "public" });
    expect(find("GET", "/api/admin/cc/developer/database")).toMatchObject({ file: "src/worker/routes/admin-developer.ts", access: "admin", need: "owner" });
    expect(find("GET", "/api/points")).toMatchObject({ file: "src/worker/routes/points.ts", access: "signed-in" });
    // a handful may be new and not listed yet; more than that means the list in index.ts was forgotten
    expect(routes.filter((r) => !r.file && r.path.startsWith("/api")).map((r) => `${r.method} ${r.path}`).length).toBeLessThanOrEqual(5);
  });
});
