/**
 * Two-step verification for ordinary accounts, end to end against its own `wrangler dev`: switching it on and off, every
 * way of signing in (password, mailed code, Google), reserve codes, and the owner's help button. Mail and Google are small
 * local stand-ins. That a code works only once is proven in tests/web-security.mjs (staging mode).
 *
 *   node tests/two-step.mjs
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { CC, createHarness, PW, totp } from "./helpers/harness.mjs";

const PORT = Number(process.env.PORT ?? 8991);
const MOCK = PORT + 1;
const M = `http://127.0.0.1:${MOCK}`;

/* ------------------------------------------------------------------ stand-ins */
const mails = [];
const googleCodes = new Map();
const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (d) => chunks.push(d));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.url === "/mail") {
      mails.push(JSON.parse(body));
      return send(200, { id: `m${mails.length}` });
    }
    if (req.url === "/google") {
      const p = Object.fromEntries(new URLSearchParams(body));
      const claims = googleCodes.get(p.code);
      if (!claims) return send(400, { error: "invalid_grant" });
      const b64 = (v) => Buffer.from(v).toString("base64url");
      return send(200, { id_token: `${b64('{"alg":"RS256"}')}.${b64(JSON.stringify(claims))}.sig` });
    }
    send(404, {});
  });
});
await new Promise((r) => mock.listen(MOCK, "127.0.0.1", r));

const h = createHarness({
  port: PORT,
  extraVars: ["GOOGLE_CLIENT_ID:test-client.apps.googleusercontent.com", "GOOGLE_CLIENT_SECRET:test-google-secret", `GOOGLE_TOKEN_URL:${M}/google`, "EMAIL_API_KEY:test-mail-key", `EMAIL_API_URL:${M}/mail`],
});
const { BASE, ok } = h;

/* ------------------------------------------------------------------ helpers */
function person() {
  const c = new h.Client();
  const call = (method, path, body) => {
    const csrf = c.jar.get("vibin_csrf");
    return c.call(method, `/api${path}`, body, method !== "GET" && csrf ? { "x-vibin-csrf": csrf } : {});
  };
  call.client = c;
  return call;
}
const uniq = () => randomBytes(5).toString("hex");
const mailTo = (to) => mails.filter((m) => m.to === to);
const lastMail = (to) => mailTo(to).at(-1);
const me = async (p) => (await p("GET", "/auth/session")).data.user;
const q = (s) => s.replace(/'/g, "''");

async function account(name = "Anna", { confirmed = true } = {}) {
  const p = person();
  p.email = `${name.toLowerCase()}-${uniq()}@gmail.com`;
  const r = await p("POST", "/auth/signup", { email: p.email, password: PW, displayName: name, acceptedTerms: true });
  if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${r.text}`);
  p.id = r.data.user.id;
  if (confirmed) {
    const token = lastMail(p.email).text.match(/verify-email\?token=([\w-]+)/)[1];
    await p("POST", "/auth/verify-email", { token });
  }
  return p;
}
/** Switch it on for a signed-in person; returns the secret and reserve codes. */
async function enable(p) {
  const setup = await p("POST", "/me/two-step/setup", { password: PW });
  const r = await p("POST", "/me/two-step/enable", { code: totp(setup.data.secret) });
  if (r.status !== 200) throw new Error(`enable failed: ${r.status} ${r.text}`);
  return { secret: setup.data.secret, codes: r.data.codes };
}
const passwordLogin = async (email, password = PW) => {
  const p = person();
  return { p, r: await p("POST", "/auth/login", { email, password }) };
};
/** A Google sign-in round trip; returns where it redirected to. */
async function google(p, email, sub, from = "/groups") {
  const jar = p.client.jar;
  const cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const keep = (res) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      if (!value || attrs.some((a) => a.trim().toLowerCase() === "max-age=0")) jar.delete(name);
      else jar.set(name, value);
    }
  };
  const start = await fetch(`${BASE}/api/auth/google?from=${encodeURIComponent(from)}`, { redirect: "manual" });
  keep(start);
  const url = new URL(start.headers.get("location"));
  const code = `code-${uniq()}`;
  googleCodes.set(code, { iss: "https://accounts.google.com", aud: "test-client.apps.googleusercontent.com", exp: Math.floor(Date.now() / 1000) + 300, nonce: url.searchParams.get("nonce"), email, email_verified: true, sub, given_name: "Gina" });
  const res = await fetch(`${BASE}/api/auth/google/callback?${new URLSearchParams({ state: url.searchParams.get("state"), code })}`, { redirect: "manual", headers: { cookie: cookies() } });
  keep(res);
  return res.headers.get("location");
}
const links = (userId) => h.rows(`SELECT COUNT(*) AS n FROM user_identities WHERE user_id = '${q(userId)}'`)[0].n;

/* ------------------------------------------------------------------ the tests */
try {
  await h.start();

  console.log("\nswitching it on");
  const anna = await account("Anna", { confirmed: false });
  let r = await anna("GET", "/me/two-step");
  ok("it is off by default, and the e-mail still has to be confirmed", r.data.on === false && r.data.emailConfirmed === false, r.data);
  r = await anna("POST", "/me/two-step/setup", { password: PW });
  ok("not before the e-mail address is confirmed (nobody locks a stranger's address)", r.status === 403 && r.data.error === "email_unconfirmed", r.data);
  await anna("POST", "/me/verify-email", {});
  const token = lastMail(anna.email).text.match(/verify-email\?token=([\w-]+)/)[1];
  await anna("POST", "/auth/verify-email", { token });

  r = await anna("POST", "/me/two-step/setup", { password: "wrong-password-1" });
  ok("setting up asks for the right password", r.status === 400, r.data);
  r = await anna("POST", "/me/two-step/setup", { password: PW });
  const secret = r.data.secret;
  ok("setting up hands out a secret and an authenticator link", /^[A-Z2-7]{32}$/.test(secret) && r.data.uri.startsWith("otpauth://totp/VIBIN"), r.data);
  r = await anna("POST", "/me/two-step/enable", { code: totp(secret) === "000000" ? "111111" : "000000" });
  ok("a wrong first code does not switch it on", r.status === 400 && (await anna("GET", "/me/two-step")).data.on === false, r.data);
  let login = await passwordLogin(anna.email);
  ok("while it is only half set up, signing in works as before", login.r.status === 200 && !!login.r.data.user, login.r.data);
  const otherDevice = login.p;

  r = await anna("POST", "/me/two-step/enable", { code: totp(secret) });
  const reserve = r.data.codes;
  ok("the right code switches it on and shows 10 reserve codes", r.status === 200 && r.data.on === true && reserve.length === 10 && new Set(reserve).size === 10, r.data);
  ok("this browser stays signed in, other devices are signed out", !!(await me(anna)) && (await me(otherDevice)) === null);
  ok("the account holder gets a mail", /two-step verification is on/i.test(lastMail(anna.email).subject), lastMail(anna.email));
  const stored = h.rows(`SELECT secret_enc FROM two_step WHERE user_id = '${q(anna.id)}'`)[0];
  const hashes = h.rows(`SELECT code_hash FROM two_step_codes WHERE user_id = '${q(anna.id)}'`);
  ok("the secret is stored encrypted and the reserve codes unreadably", !stored.secret_enc.includes(secret) && hashes.length === 10 && hashes.every((x) => /^[0-9a-f]{64}$/.test(x.code_hash) && !reserve.includes(x.code_hash)));
  r = await anna("POST", "/me/two-step/setup", { password: PW });
  ok("while it is on, a new secret can't be slipped in", r.status === 409, r.data);

  console.log("\nsigning in with it");
  login = await passwordLogin(anna.email);
  ok("the password alone signs nobody in", login.r.status === 200 && login.r.data.twoStep === true && !login.r.data.user && (await me(login.p)) === null, login.r.data);
  let ticket = login.r.data.ticket;
  r = await login.p("POST", "/auth/two-step", { ticket, code: totp(secret) === "000000" ? "111111" : "000000" });
  ok("a wrong code is refused and may be tried again", r.status === 400 && /not right/.test(r.data.message), r.data);
  r = await login.p("POST", "/auth/two-step", { ticket, code: totp(secret) });
  ok("the right code signs in", r.status === 200 && r.data.user?.id === anna.id && (await me(login.p))?.id === anna.id, r.data);
  r = await person()("POST", "/auth/two-step", { ticket, code: totp(secret) });
  ok("a ticket works only once", r.status === 400 && r.data.error === "two_step_expired", r.data);
  r = await person()("POST", "/auth/two-step", { code: totp(secret) });
  ok("without a first step there is no second one", r.status === 400 && r.data.error === "two_step_expired", r.data);

  login = await passwordLogin(anna.email);
  ticket = login.r.data.ticket;
  for (let i = 0; i < 5; i++) await login.p("POST", "/auth/two-step", { ticket, code: "abcd-abcd-abcd" });
  r = await login.p("POST", "/auth/two-step", { ticket, code: totp(secret) });
  ok("after five wrong tries that ticket is dead, even with the right code", r.status === 400 && r.data.error === "two_step_expired", r.data);

  login = await passwordLogin(anna.email);
  r = await login.p("POST", "/auth/two-step", { ticket: login.r.data.ticket, code: reserve[0].toUpperCase().replace(/-/g, " ") });
  ok("a reserve code works too, however it is typed", r.status === 200 && r.data.user?.id === anna.id, r.data);
  ok("using one is reported by mail, with how many are left", /reserve code/i.test(lastMail(anna.email).subject) && lastMail(anna.email).text.includes("left: 9"), lastMail(anna.email));
  login = await passwordLogin(anna.email);
  r = await login.p("POST", "/auth/two-step", { ticket: login.r.data.ticket, code: reserve[0] });
  ok("each reserve code works only once", r.status === 400, r.data);

  const byCode = person();
  await byCode("POST", "/auth/code/request", { email: anna.email });
  r = await byCode("POST", "/auth/code/verify", { email: anna.email, code: lastMail(anna.email).subject.match(/^(\d{6})/)[1] });
  ok("a mailed code asks for the second step as well", r.data.twoStep === true && (await me(byCode)) === null, r.data);
  r = await byCode("POST", "/auth/two-step", { ticket: r.data.ticket, code: totp(secret) });
  ok("…and then signs in", r.status === 200 && (await me(byCode))?.id === anna.id, r.data);

  const viaGoogle = person();
  let to = await google(viaGoogle, anna.email, "google-anna");
  ok("Google asks for the second step as well", to === "/login?step=2" && viaGoogle.client.jar.has("vibin_2fa") && (await me(viaGoogle)) === null, to);
  ok("…and does not link the Google account before it passed", links(anna.id) === 0);
  r = await viaGoogle("POST", "/auth/two-step", { code: totp(secret) });
  ok("…then signs in, links Google and says where to go", r.status === 200 && r.data.from === "/groups" && (await me(viaGoogle))?.id === anna.id && links(anna.id) === 1 && !viaGoogle.client.jar.get("vibin_2fa"), r.data);
  const again = person();
  to = await google(again, anna.email, "google-anna");
  ok("a linked Google account still needs the second step", to === "/login?step=2" && (await me(again)) === null, to);

  console.log("\na password reset does not switch it off");
  await person()("POST", "/auth/request-reset", { email: anna.email });
  const reset = lastMail(anna.email).text.match(/reset-password\?token=([\w-]+)/)[1];
  await person()("POST", "/auth/reset", { token: reset, password: `${PW}-new` });
  login = await passwordLogin(anna.email, `${PW}-new`);
  ok("the new password still needs the second step", login.r.data.twoStep === true, login.r.data);
  await login.p("POST", "/auth/two-step", { ticket: login.r.data.ticket, code: totp(secret) });
  const signedIn = login.p;

  console.log("\nreserve codes and switching off");
  r = await signedIn("POST", "/me/two-step/codes", { code: "000000" === totp(secret) ? "111111" : "000000" });
  ok("new reserve codes ask for a right code", r.status === 400, r.data);
  r = await signedIn("POST", "/me/two-step/codes", { code: totp(secret) });
  const fresh = r.data.codes;
  ok("new reserve codes replace the old ones", r.status === 200 && fresh.length === 10 && r.data.codesLeft === 10 && !fresh.includes(reserve[1]), r.data);
  r = await signedIn("POST", "/me/two-step/disable", { code: reserve[1] });
  ok("an old reserve code no longer counts", r.status === 400, r.data);
  r = await signedIn("GET", "/me/export");
  ok("the data download says it is on, without the secret or codes", r.data.twoStepVerificationSince > 0 && !r.text.includes(secret) && !fresh.some((c) => r.text.includes(c)) && !r.text.includes("secret_enc"));
  r = await signedIn("POST", "/me/two-step/disable", { code: fresh[0] });
  ok("a reserve code can switch it off", r.status === 200 && r.data.on === false, r.data);
  ok("…with a mail about it", /two-step verification is off/i.test(lastMail(anna.email).subject));
  ok("…and nothing of it is kept", h.rows(`SELECT COUNT(*) AS n FROM two_step WHERE user_id = '${q(anna.id)}'`)[0].n === 0 && h.rows(`SELECT COUNT(*) AS n FROM two_step_codes WHERE user_id = '${q(anna.id)}'`)[0].n === 0);
  login = await passwordLogin(anna.email, `${PW}-new`);
  ok("signing in is one step again", login.r.status === 200 && !!login.r.data.user, login.r.data);

  console.log("\nwho can't");
  const host = await account("Host");
  const g = (await host("POST", "/groups", { name: "Ploeg" })).data.group;
  const invite = (await host("GET", `/groups/${g.id}`)).data.group.inviteCode;
  const guest = person();
  await guest("POST", `/public/invites/${invite}/join`, { name: "Gast" });
  r = await guest("GET", "/me/two-step");
  ok("a guest has no account to protect", (await me(guest))?.isGuest === true && r.status === 403, r.data);
  ok("signed out, nothing is shown", (await person()("GET", "/me/two-step")).status === 401);

  console.log("\nthe owner can help someone who lost their phone");
  const owner = await h.ownerSetup();
  const bert = await account("Bert");
  await enable(bert);
  r = await owner.call("GET", `${CC}/users/${bert.id}`);
  ok("the admin sees that it is on", r.data.twoStepSince > 0, r.data);
  const helper = await h.joinViaInvite(owner, "helper@test.local", ["users"], "Helper");
  r = await helper.call("POST", `${CC}/users/${bert.id}/two-step-off`, { password: PW });
  ok("only the owner can switch it off", r.status === 403, r.data);
  r = await owner.call("POST", `${CC}/users/${bert.id}/two-step-off`, { password: "wrong-password-1" });
  ok("…and only with their password", r.status === 403, r.data);
  r = await owner.call("POST", `${CC}/users/${bert.id}/two-step-off`, { password: PW });
  login = await passwordLogin(bert.email);
  ok("then the person signs in with the password alone", r.status === 200 && !!login.r.data.user, login.r.data);
  ok("…and hears about it by mail", /switched off two-step/i.test(lastMail(bert.email).subject), lastMail(bert.email));
  ok("…and it is in the audit log", h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'user.two_step_off'")[0].n === 1);

  console.log("\ndeleting the account");
  const cleo = await account("Cleo");
  await enable(cleo);
  r = await cleo("POST", "/me/delete", { password: PW });
  ok("removes the two-step data with it", r.status === 200 && h.rows(`SELECT COUNT(*) AS n FROM two_step WHERE user_id = '${q(cleo.id)}'`)[0].n === 0 && h.rows(`SELECT COUNT(*) AS n FROM two_step_codes WHERE user_id = '${q(cleo.id)}'`)[0].n === 0, r.data);
} catch (e) {
  ok("the suite ran to the end", false, String(e?.stack ?? e));
} finally {
  mock.close();
  h.finish();
}
