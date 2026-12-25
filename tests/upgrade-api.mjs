/**
 * The professional-upgrade features, end to end through the real HTTP API on a throw-away local D1:
 *   [A] Systeeminformatie · (later sections are added per feature)
 *
 *   node tests/upgrade-api.mjs
 */
import { createHarness, CC } from "./helpers/harness.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8830) });
const { ok } = h;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const staff = await h.joinViaInvite(owner, "staff@test.local", ["catalogue", "files.read"], "Staff");

  console.log("\n[A] Systeeminformatie");
  let r = await owner.call("GET", `${CC}/sysinfo`);
  ok("the owner gets the system facts", r.status === 200 && r.data.database?.engine === "Cloudflare D1 (SQLite)", r.status);
  const names = (r.data?.database?.tables ?? []).map((t) => t.name);
  ok("every table is listed with a row count (users, activities, audit_log …)", ["users", "activities", "audit_log", "system_settings"].every((n) => names.includes(n)) && r.data.database.tables.every((t) => Number.isInteger(t.rows)), names.slice(0, 5));
  ok("the 18+ applied migrations are listed", Array.isArray(r.data?.database?.migrations) && r.data.database.migrations.length >= 18, r.data?.database?.migrations?.length);
  ok("the users table knows about the owner account", r.data.database.tables.find((t) => t.name === "users")?.rows >= 2);
  ok("every service shows only connected / not set up — never a value", r.data.services.every((s) => ["connected", "not_set_up"].includes(s.state)) && r.data.services.find((s) => s.key === "encryption")?.state === "connected");
  ok("the secrets are not in the answer at all (the encryption key we booted with)", !r.text.includes("ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="));
  ok("services that are not configured say so (e-mail, Street View, GitHub, R2)", ["email", "streetview", "github", "r2"].every((k) => r.data.services.find((s) => s.key === k)?.state === "not_set_up"));
  ok("answers are never cached", (r.headers.get("cache-control") ?? "").includes("no-store"));
  r = await staff.call("GET", `${CC}/sysinfo`);
  ok("staff (even with file access) cannot read the system facts (403)", r.status === 403, r.status);
  r = await new h.Client().call("GET", `${CC}/sysinfo`);
  ok("nobody signed out can (401)", r.status === 401, r.status);
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  h.ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
