/**
 * Shared scaffolding for the black-box API suites: a throw-away local D1, a `wrangler dev` of its own, a cookie-jar client,
 * the authenticator maths, and "owner" / "invited staff member" set-up helpers. Used by tests/upgrade-api.mjs.
 *
 *   const h = createHarness({ port: 8830 });
 *   await h.start();                       // migrate + boot
 *   const owner = await h.ownerSetup();    // first-run owner with an authenticator
 *   const dev = await h.joinViaInvite(owner, "dev@test.local", ["catalogue"], "Dev");
 *   ...
 *   h.finish();                            // stops the server, prints the tally, exits with 1 on failures
 *
 * For browser suites: `h.cookiesFor(owner)` gives the cookies that sign a Playwright context in as that person.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const PW = "correct-horse-battery-1";
export const CC = "/api/admin/cc";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function totp(secret) {
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, "0");
}

export function createHarness({ port, extraVars = [] }) {
  const BASE = `http://127.0.0.1:${port}`;
  const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-api-"));
  const IS_WIN = process.platform === "win32";
  let pass = 0;
  let fail = 0;
  let server;

  const ok = (name, cond, extra) => {
    if (cond) {
      pass++;
      console.log("  ✓", name);
    } else {
      fail++;
      console.error("  ✗", name, extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 700)}` : "");
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const wrangler = (args) => execFileSync(IS_WIN ? "npx.cmd" : "npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: IS_WIN });
  const sql = (command) => wrangler(["d1", "execute", "vibin-db", "--local", "--persist-to", STATE, "--json", "--command", command]);
  // `wrangler d1 execute --json` prints SQL NULL as the text "null" (a quirk of the tool); turn it back into a real null.
  // (A genuine text value "null" would be turned into null as well — none of our test data has one.)
  const rows = (command) => {
    const out = sql(command);
    const results = JSON.parse(out.slice(out.indexOf("[")))[0].results;
    return results.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === "null" ? null : v])));
  };

  class Client {
    constructor() {
      this.jar = new Map();
    }
    /** JSON request. `extra` = extra headers; `raw` = send `body` as it is (string / Buffer) instead of JSON. */
    async call(method, p, body, extra = {}, raw = false) {
      const headers = { connection: "close", ...(raw ? {} : { "content-type": "application/json" }), ...extra };
      if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
      // the right token is added for every write, unless the test deliberately sends its own (a wrong one, to prove it is refused)
      if (method !== "GET" && this.jar.get("vibin_admin_csrf") && !("x-vibin-admin-csrf" in headers)) headers["x-vibin-admin-csrf"] = this.jar.get("vibin_admin_csrf");
      const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
      for (const line of res.headers.getSetCookie?.() ?? []) {
        const seg = line.split(";")[0];
        const i = seg.indexOf("=");
        this.jar.set(seg.slice(0, i), seg.slice(i + 1));
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.toString("utf8");
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        /* not json */
      }
      return { status: res.status, data, text, buf, headers: res.headers };
    }
  }

  async function start() {
    console.log("• migrating throw-away local D1 …");
    wrangler(["d1", "migrations", "apply", "vibin-db", "--local", "--persist-to", STATE]);
    console.log("• starting wrangler dev on", BASE);
    const vars = ["APP_ENV:development", `APP_URL:${BASE}`, "ENCRYPTION_KEY:ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA=", ...extraVars].flatMap((v) => ["--var", v]);
    server = spawn(IS_WIN ? "npx.cmd" : "npx", ["wrangler", "dev", "--port", String(port), "--persist-to", STATE, "--test-scheduled", ...vars], {
      stdio: "ignore",
      shell: IS_WIN,
      detached: !IS_WIN,
    });
    const t0 = Date.now();
    for (;;) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) break;
      } catch {
        /* not up yet */
      }
      if (Date.now() - t0 > 120_000) throw new Error("wrangler dev did not start");
      await sleep(700);
    }
  }

  function stop() {
    if (!server) return;
    try {
      if (IS_WIN) execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-server.pid, "SIGKILL");
    } catch {
      /* gone */
    }
    server = undefined;
  }

  async function ownerSetup(email = "owner@test.local", password = PW) {
    const owner = new Client();
    let r = await owner.call("POST", "/api/admin/auth/setup/begin", { email, password });
    const secret = r.data.secret;
    r = await owner.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(secret) });
    if (r.status !== 200) throw new Error("owner setup failed " + r.text);
    owner.totpSecret = secret; // so a test can sign this person in again later
    return owner;
  }

  /** Accept an invitation as a brand-new staff member and finish authenticator enrolment. */
  async function joinViaInvite(owner, email, permissions, displayName) {
    const inv = await owner.call("POST", `${CC}/team/invite`, permissions ? { email, permissions } : { email });
    const token = inv.data?.link?.split("#").pop();
    const dev = new Client();
    await dev.call("POST", "/api/admin/auth/invite/accept", { token, password: PW, displayName });
    const enr = await dev.call("POST", "/api/admin/auth/mfa/enroll");
    await dev.call("POST", "/api/admin/auth/mfa/enroll/confirm", { code: totp(enr.data.secret) });
    return dev;
  }

  function finish() {
    stop();
    fs.rmSync(STATE, { recursive: true, force: true });
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }

  /** Cookies of an API client, in the shape Playwright wants, to sign a browser in as the same person. */
  const cookiesFor = (client) => [...client.jar].map(([name, value]) => ({ name, value, url: BASE }));

  return { BASE, STATE, ok, sleep, sql, rows, Client, start, stop, ownerSetup, joinViaInvite, finish, wrangler, cookiesFor, fail: () => fail };
}
