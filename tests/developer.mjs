/**
 * Admin → Developer (database overview + frontend & backend): only the owner, secrets never leave the server.
 *
 *   node tests/developer.mjs
 *
 * Boots a throw-away local D1, a mock GitHub and its own `wrangler dev`.
 */
import { createHarness, CC } from "./helpers/harness.mjs";
import { createMockGitHub } from "./helpers/mock-github.mjs";

const PORT = Number(process.env.PORT ?? 8961);
const { mock, repo } = createMockGitHub();
repo.set("src/client/App.tsx", { content: Buffer.from('import { Landing } from "./pages/Landing";\n<Route path="/" element={<Landing />} />\n'), sha: "a1" });
repo.set("src/client/pages/Landing.tsx", { content: Buffer.from("export const Landing = () => null;\n"), sha: "a2" });
const h = createHarness({ port: PORT, extraVars: ["GITHUB_TOKEN:test-token", "GITHUB_REPO:acme/vibin", "GITHUB_BRANCH:admin-edits", `GITHUB_API_BASE:http://127.0.0.1:${PORT + 1}`] });
const { ok } = h;

/** Values that must never show up in anything these pages send. */
const SECRETS = ["HASH-DO-NOT-SHOW", "INVITE-DO-NOT-SHOW", "CHAT-DO-NOT-SHOW", "ACCESS-DO-NOT-SHOW"];
const leaks = (text) => SECRETS.filter((s) => text.includes(s));

async function main() {
  await new Promise((r) => mock.listen(PORT + 1, "127.0.0.1", r));
  await h.start();
  const owner = await h.ownerSetup();
  const member = await h.joinViaInvite(owner, "dev@test.local", ["catalogue", "support", "events", "files.read", "files.write"], "Dev");
  h.sql(`INSERT INTO users (id,email,email_normalized,password_hash,role,status,created_at,updated_at) VALUES ('u_x','kim@test.local','kim@test.local','HASH-DO-NOT-SHOW','user','active',unixepoch(),unixepoch());
    INSERT INTO groups (id,name,creator_id,status,created_at,updated_at) VALUES ('g_x','Vrijdag','u_x','swiping',unixepoch(),unixepoch());
    INSERT INTO group_invites (id,group_id,code,created_by,uses,created_at) VALUES ('gi_x','g_x','INVITE-DO-NOT-SHOW','u_x',0,unixepoch());
    INSERT INTO messages (id,group_id,user_id,kind,body,created_at) VALUES ('m_x','g_x','u_x','text','CHAT-DO-NOT-SHOW',unixepoch());
    INSERT INTO notifications (id,user_id,kind,title,body,data,created_at) VALUES ('n_x','u_x','content_removed','We removed one of your chat messages','It said: CHAT-DO-NOT-SHOW','{}',unixepoch());
    INSERT INTO system_settings (key,value,updated_at) VALUES ('preview_access_code','ACCESS-DO-NOT-SHOW',unixepoch()) ON CONFLICT(key) DO UPDATE SET value=excluded.value;`);

  console.log("\n[1] The database overview");
  let r = await owner.call("GET", `${CC}/developer/database`);
  ok("the owner gets the whole database", r.status === 200 && r.data.tables.length > 60, r.status);
  const users = r.data.tables.find((t) => t.name === "users");
  ok("…with columns, relations, SQL and row counts", !!users && users.columns.some((c) => c.name === "password_hash" && c.hidden) && users.rows >= 2 && users.sql.includes("CREATE TABLE"));
  ok("…and no secret in it", leaks(r.text).length === 0, leaks(r.text));

  r = await owner.call("GET", `${CC}/developer/database/users`);
  ok("rows can be looked at", r.status === 200 && r.data.total >= 2 && r.text.includes("kim@test.local"), r.data);
  ok("the password is masked", leaks(r.text).length === 0 && r.data.rows.every((row) => row[r.data.columns.indexOf("password_hash")].hidden === true));
  for (const t of ["group_invites", "messages", "notifications", "system_settings", "admin_totp", "guest_tokens", "admin_recovery_codes"]) {
    const x = await owner.call("GET", `${CC}/developer/database/${t}`);
    ok(`no secret in ${t}`, x.status === 200 && leaks(x.text).length === 0, { status: x.status, leaks: leaks(x.text) });
  }
  r = await owner.call("GET", `${CC}/developer/database/users?q=HASH-DO-NOT`);
  ok("searching does not look inside hidden columns", r.status === 200 && r.data.total === 0, r.data);
  r = await owner.call("GET", `${CC}/developer/database/users?column=password_hash&value=HASH-DO-NOT-SHOW`);
  ok("filtering on a hidden column is refused", r.status === 400, r.status);
  r = await owner.call("GET", `${CC}/developer/database/system_settings?column=value&value=ACCESS-DO-NOT-SHOW`);
  ok("…and the value of a secret setting cannot be guessed by filtering", r.status === 400 || (r.status === 200 && r.data.total === 0), r.data);
  r = await owner.call("GET", `${CC}/developer/database/system_settings?q=ACCESS-DO`);
  ok("…nor by searching", r.status === 200 && r.data.total === 0, r.data);
  r = await owner.call("GET", `${CC}/developer/database/users?column=role&value=owner`);
  ok("filtering on an ordinary column works", r.status === 200 && r.data.total === 1, r.data?.total);
  r = await owner.call("GET", `${CC}/developer/database/nope`);
  ok("a table that does not exist is a 404", r.status === 404, r.status);
  r = await owner.call("GET", `${CC}/developer/database/${encodeURIComponent('users"; DROP TABLE users; --')}`);
  ok("a hostile name is a 404", r.status === 404, r.status);
  r = await owner.call("GET", `${CC}/developer/database/users?offset=-5&limit=100000&q=%27%22%25_`);
  ok("odd numbers and characters are harmless", r.status === 200, r.status);
  r = await owner.call("POST", `${CC}/developer/database/users`, { q: "x" });
  ok("nothing can be written here", r.status >= 400 && r.status < 500, r.status);

  console.log("\n[2] Frontend & backend");
  r = await owner.call("GET", `${CC}/developer/code`);
  ok("the files, screens and API routes come together", r.status === 200 && r.data.configured && r.data.files.length > 10 && r.data.routes.length > 150, { status: r.status, problem: r.data?.problem });
  ok("…the screens are read from the website's router", r.data.sitePages.some((p) => p.path === "/" && p.file === "src/client/pages/Landing.tsx"), r.data.sitePages);
  ok("…and secret files are not listed", !r.data.files.some((f) => /(^|\/)(\.env|\.dev\.vars)|\.(pem|p8)$/.test(f.path)), r.data.files.map((f) => f.path));
  r = await owner.call("GET", `${CC}/files/read?path=public/logo.png`);
  ok("a picture comes with a preview", r.status === 200 && r.data.kind === "binary" && r.data.image?.mime === "image/png", r.data);
  r = await owner.call("GET", `${CC}/files/read?path=.dev.vars`);
  ok("…and a secret file is still refused", r.status >= 400, r.status);

  console.log("\n[3] Only the owner");
  for (const path of ["database", "database/users", "code"]) {
    const x = await member.call("GET", `${CC}/developer/${path}`);
    ok(`a team member is refused: ${path}`, x.status === 403, x.status);
    const y = await new h.Client().call("GET", `${CC}/developer/${path}`);
    ok(`someone signed out is refused: ${path}`, y.status === 401, y.status);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    mock.close();
    h.finish();
  });
