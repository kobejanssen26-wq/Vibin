/**
 * Signing in the new ways, end to end against its own `wrangler dev`: the robot check, codes by mail, Google and passkeys.
 * Mail, Turnstile and Google are small local stand-ins (development-only overrides), so nothing leaves the machine; passkeys are made
 * by a software authenticator in this file (an EC key pair and the bytes a real device sends).
 *
 *   node tests/login-options.mjs
 */
import http from "node:http";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createHarness, PW } from "./helpers/harness.mjs";

const PORT = Number(process.env.PORT ?? 8951);
const MOCK = PORT + 1;
const M = `http://127.0.0.1:${MOCK}`;

/* ------------------------------------------------------------------ stand-ins */
const mails = [];
const captchaSeen = [];
const googleCodes = new Map(); // code -> { claims, challenge }
const b64u = (buf) => Buffer.from(buf).toString("base64url");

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
    if (req.url === "/turnstile") {
      const p = Object.fromEntries(new URLSearchParams(body));
      captchaSeen.push(p);
      const token = p.response;
      if (token === "boom") return send(500, { nope: true });
      if (token === "ok") return send(200, { success: true });
      if (token.startsWith("ok:")) return send(200, { success: true, action: token.slice(3) });
      if (token === "bad-secret") return send(200, { success: false, "error-codes": ["invalid-input-secret"] });
      return send(200, { success: false, "error-codes": ["invalid-input-response"] });
    }
    if (req.url === "/google") {
      const p = Object.fromEntries(new URLSearchParams(body));
      const known = googleCodes.get(p.code);
      googleCodes.delete(p.code);
      const challenge = createHash("sha256").update(p.code_verifier ?? "").digest("base64url");
      if (!known || challenge !== known.challenge || p.client_secret !== "test-google-secret") return send(400, { error: "invalid_grant" });
      return send(200, { id_token: `${b64u('{"alg":"RS256"}')}.${b64u(JSON.stringify(known.claims))}.sig`, access_token: "unused" });
    }
    send(404, {});
  });
});
await new Promise((r) => mock.listen(MOCK, "127.0.0.1", r));

const h = createHarness({
  port: PORT,
  extraVars: [
    "TURNSTILE_SITE_KEY:1x00000000000000000000AA",
    "TURNSTILE_SECRET_KEY:test-turnstile-secret",
    `TURNSTILE_VERIFY_URL:${M}/turnstile`,
    "GOOGLE_CLIENT_ID:test-client.apps.googleusercontent.com",
    "GOOGLE_CLIENT_SECRET:test-google-secret",
    `GOOGLE_TOKEN_URL:${M}/google`,
    "EMAIL_API_KEY:test-mail-key",
    `EMAIL_API_URL:${M}/mail`,
  ],
});
const { BASE, ok } = h;
/* passkeys belong to a domain name, never to an IP address: in development a localhost origin is accepted */
const ORIGIN = `http://localhost:${PORT}`;

/* ------------------------------------------------------------------ helpers */
function person(extra = {}) {
  const c = new h.Client();
  const call = async (method, path, body, headers = {}) => {
    const csrf = c.jar.get("vibin_csrf");
    const r = await c.call(method, `/api${path}`, body, { ...extra, ...(method !== "GET" && csrf ? { "x-vibin-csrf": csrf } : {}), ...headers });
    return r;
  };
  call.client = c;
  return call;
}
const captcha = (action = "x") => ({ "x-vibin-captcha": `ok:${action}` });
const uniq = () => randomBytes(5).toString("hex");
const mailTo = (to) => mails.filter((m) => m.to === to);
const codeFor = (to) => mailTo(to).at(-1)?.subject.match(/^(\d{6})/)?.[1];
const me = async (p) => (await p("GET", "/auth/session")).data.user;

async function passwordAccount(name = "Anna") {
  const p = person();
  const email = `${name.toLowerCase()}-${uniq()}@test.local`;
  const r = await p("POST", "/auth/signup", { email, password: PW, displayName: name, acceptedTerms: true }, captcha("signup"));
  if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${r.text}`);
  p.email = email;
  p.id = r.data.user.id;
  return p;
}
async function codeLogin(p, email, { name = "Nieuw" } = {}) {
  let r = await p("POST", "/auth/code/request", { email }, captcha("code"));
  if (r.status !== 200) throw new Error(`code request failed: ${r.status} ${r.text}`);
  r = await p("POST", "/auth/code/verify", { email, code: codeFor(email) });
  if (r.data?.needsName) r = await p("POST", "/auth/code/complete", { ticket: r.data.ticket, displayName: name, acceptedTerms: true });
  return r;
}
async function group(owner) {
  const g = (await owner("POST", "/groups", { name: `Ploeg ${uniq()}` })).data.group;
  return (await owner("GET", `/groups/${g.id}`)).data.group;
}

/* ------------------------------------------------------------------ software authenticator */
const cbor = (v) => {
  const head = (major, n) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const entries = v instanceof Map ? [...v] : Object.entries(v);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, val]) => [cbor(k), cbor(val)])]);
};
function authenticator() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]);
  const id = randomBytes(20);
  let counter = 0;
  const authData = (rpId, flags, attested) => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(++counter);
    return Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags]), count, ...(attested ? [attested] : [])]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64u(id),
    register({ options, origin = ORIGIN, flags = 0x45 }) {
      const len = Buffer.alloc(2);
      len.writeUInt16BE(id.length);
      const data = authData(options.rp.id, flags, Buffer.concat([Buffer.alloc(16), len, id, cbor(cose)]));
      return {
        id: b64u(id),
        rawId: b64u(id),
        type: "public-key",
        clientExtensionResults: {},
        response: { clientDataJSON: b64u(clientData("webauthn.create", options.challenge, origin)), attestationObject: b64u(cbor({ fmt: "none", attStmt: {}, authData: data })), transports: ["internal"] },
      };
    },
    login({ options, origin = ORIGIN, flags = 0x05, tamper = false }) {
      const data = authData(options.rpId, flags);
      const client = clientData("webauthn.get", options.challenge, origin);
      const signature = sign("sha256", Buffer.concat([data, createHash("sha256").update(client).digest()]), privateKey);
      if (tamper) signature[signature.length - 1] ^= 1;
      return { id: b64u(id), rawId: b64u(id), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64u(client), authenticatorData: b64u(data), signature: b64u(signature) } };
    },
  };
}

/* ------------------------------------------------------------------ Google */
async function toGoogle(p, query = "?from=/groups") {
  const cookie = [...p.client.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(`${BASE}/api/auth/google${query}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    p.client.jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  }
  const url = new URL(res.headers.get("location") ?? "http://none");
  return { res, url };
}
async function fromGoogle(p, { state, code, error } = {}) {
  const q = new URLSearchParams(error ? { error, state: state ?? "" } : { state, code });
  const cookie = [...p.client.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(`${BASE}/api/auth/google/callback?${q}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(";");
    const name = pair.slice(0, pair.indexOf("="));
    const value = pair.slice(pair.indexOf("=") + 1);
    if (!value || attrs.some((a) => a.trim().toLowerCase() === "max-age=0")) p.client.jar.delete(name);
    else p.client.jar.set(name, value);
  }
  return { status: res.status, location: res.headers.get("location") };
}
/** The whole round trip for one person; `claims` overrides what Google says. */
async function google(p, claims, { query, tweak } = {}) {
  const { url } = await toGoogle(p, query);
  const code = `code-${uniq()}`;
  googleCodes.set(code, {
    challenge: url.searchParams.get("code_challenge"),
    claims: { iss: "https://accounts.google.com", aud: "test-client.apps.googleusercontent.com", exp: Math.floor(Date.now() / 1000) + 300, nonce: url.searchParams.get("nonce"), email_verified: true, ...claims },
  });
  const state = url.searchParams.get("state");
  tweak?.({ code, state });
  return fromGoogle(p, { state, code });
}

/* ------------------------------------------------------------------ the tests */
try {
  await h.start();

  console.log("\nwhat is switched on");
  const anon = person();
  let r = await anon("GET", "/auth/options");
  ok("options say: robot check, Google and e-mail codes are on", r.data?.captcha === "1x00000000000000000000AA" && r.data.google === true && r.data.emailCode === true, r.data);
  ok("and give away nothing secret", !r.text.includes("test-turnstile-secret") && !r.text.includes("test-google-secret"));

  console.log("\nrobot check");
  const email = `robot-${uniq()}@test.local`;
  const signupBody = { email, password: PW, displayName: "Robot", acceptedTerms: true };
  r = await person()("POST", "/auth/signup", signupBody);
  ok("signing up without an answer is refused", r.status === 400 && r.data?.error === "captcha", r.data);
  r = await person()("POST", "/auth/signup", signupBody, { "x-vibin-captcha": "made-up" });
  ok("and with a wrong one", r.status === 400 && r.data?.error === "captcha", r.data);
  r = await person()("POST", "/auth/signup", signupBody, captcha("login"));
  ok("an answer made for another form does not count", r.status === 400, r.data);
  const before = captchaSeen.length;
  r = await person()("POST", "/auth/signup", signupBody, captcha("signup"));
  ok("with the right one it works", r.status === 201, r.data);
  const seen = captchaSeen.at(-1);
  ok("Cloudflare is asked with our secret and the visitor's answer", captchaSeen.length === before + 1 && seen.secret === "test-turnstile-secret" && seen.response === "ok:signup", seen);
  ok("logging in asks for it", (await person()("POST", "/auth/login", { email, password: PW })).status === 400);
  ok("and works with it", (await person()("POST", "/auth/login", { email, password: PW }, captcha("login"))).status === 200);
  ok("asking for a reset link asks for it", (await person()("POST", "/auth/request-reset", { email })).status === 400);
  ok("and works with it", (await person()("POST", "/auth/request-reset", { email }, captcha("reset"))).status === 200);
  ok("asking for a code asks for it", (await person()("POST", "/auth/code/request", { email })).status === 400);
  const contact = { name: "Vraag", email: "vraag@test.local", reason: "question", message: "Is dit een echte vraag?" };
  ok("the contact form asks for it", (await person()("POST", "/contact", contact)).status === 400);
  ok("and works with it", (await person()("POST", "/contact", contact, captcha("contact"))).status < 300);
  ok("if Cloudflare is down the visitor is not locked out", (await person()("POST", "/auth/login", { email, password: PW }, { "x-vibin-captcha": "boom" })).status === 200);
  ok("nor when our own secret is wrong", (await person()("POST", "/auth/login", { email, password: PW }, { "x-vibin-captcha": "bad-secret" })).status === 200);

  const wl = () => `wachtlijst-${uniq()}@test.local`;
  r = await person()("POST", "/waitlist", { kind: "user", email: wl(), lang: "nl" });
  ok("the waiting page refuses without an answer, in the visitor's language", r.status === 400 && /robotcontrole/.test(r.data?.message ?? ""), r.data);
  r = await person()("POST", "/waitlist", { kind: "user", email: wl(), "cf-turnstile-response": "ok:waitlist" });
  ok("and takes the answer from the form field", r.status === 200 && r.data?.ok === true, r.data);
  const form = (extra) => fetch(`${BASE}/api/waitlist`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE }, body: new URLSearchParams({ kind: "user", email: wl(), ...extra }) });
  let res = await form({});
  ok("a plain form post without it goes back with its own message", res.status === 303 && res.headers.get("location").includes("aangemeld=robot"), res.headers.get("location"));
  res = await form({ "cf-turnstile-response": "ok:waitlist" });
  ok("and with it, it signs up", res.headers.get("location")?.includes("aangemeld=ok"), res.headers.get("location"));
  h.sql("INSERT INTO system_settings (key, value) VALUES ('maintenance_mode','1') ON CONFLICT(key) DO UPDATE SET value='1'");
  await h.sleep(16_000); // the maintenance setting is remembered for 15 seconds
  const page = await (await fetch(`${BASE}/`, { headers: { accept: "text/html" } })).text();
  ok("the waiting page carries the check in both forms, with only the public key", page.match(/data-captcha="1x00000000000000000000AA"/g)?.length === 2 && !page.includes("test-turnstile-secret"), page.slice(0, 200));
  h.sql("UPDATE system_settings SET value='0' WHERE key='maintenance_mode'");
  await h.sleep(16_000);

  console.log("\ncodes by mail");
  const fresh = `code-${uniq()}@test.local`;
  const p1 = person();
  r = await p1("POST", "/auth/code/request", { email: fresh }, captcha("code"));
  const code = codeFor(fresh);
  ok("a code is mailed, with the code in the subject", r.status === 200 && /^\d{6}$/.test(code ?? ""), mailTo(fresh).at(-1)?.subject);
  ok("the answer is the same for an address that has no account", JSON.stringify(r.data) === '{"ok":true}', r.data);
  r = await p1("POST", "/auth/code/verify", { email: fresh, code: code === "000000" ? "111111" : "000000" });
  ok("a wrong code is refused", r.status === 400 && /not right/.test(r.data?.message), r.data);
  r = await p1("POST", "/auth/code/verify", { email: fresh, code });
  ok("the right code for a new address asks for a name", r.status === 200 && r.data?.needsName === true && r.data.ticket?.length > 20, r.data);
  const ticket = r.data.ticket;
  ok("and no account or session exists yet", (await me(p1)) === null && h.rows(`SELECT COUNT(*) AS n FROM users WHERE email_normalized='${fresh}'`)[0].n === 0);
  r = await p1("POST", "/auth/code/verify", { email: fresh, code });
  ok("a used code cannot be used again", r.status === 400 && /expired/.test(r.data?.message), r.data);
  r = await p1("POST", "/auth/code/complete", { ticket, displayName: "Lotte" });
  ok("without accepting the terms no account is made", r.status === 400, r.data);
  r = await p1("POST", "/auth/code/complete", { ticket, displayName: "Lotte", acceptedTerms: true });
  ok("with them the account is made and signed in", r.status === 201 && r.data?.user?.displayName === "Lotte" && r.data.user.emailVerified === true && r.data.user.hasPassword === false, r.data);
  ok("the session works", (await me(p1))?.email === fresh);
  const row = h.rows(`SELECT password_hash, terms_accepted_at, email_verified_at FROM users WHERE email_normalized='${fresh}'`)[0];
  ok("stored without a password, with the terms and a verified address", row.password_hash === "!" && row.terms_accepted_at && row.email_verified_at, row);
  ok("the ticket is single use", (await person()("POST", "/auth/code/complete", { ticket, displayName: "Nog", acceptedTerms: true })).status === 400);
  ok("no password works for that account", (await person()("POST", "/auth/login", { email: fresh, password: "!" }, captcha("login"))).status === 401);
  r = await codeLogin(person(), fresh);
  ok("next time the code signs straight in", r.status === 200 && r.data?.user?.email === fresh, r.data);

  const locked = `brute-${uniq()}@test.local`;
  const p2 = person();
  await p2("POST", "/auth/code/request", { email: locked }, captcha("code"));
  const real = codeFor(locked);
  const guesses = [];
  for (let i = 0; i < 6; i++) guesses.push((await p2("POST", "/auth/code/verify", { email: locked, code: real === "123456" ? "654321" : "123456" })).data?.message);
  ok("after five wrong guesses the code is dead", /expired/.test(guesses.at(-1)), guesses);
  ok("even the right code", (await p2("POST", "/auth/code/verify", { email: locked, code: real })).status === 400);
  ok("only a hash of the code is stored", !JSON.stringify(h.rows("SELECT * FROM auth_challenges")).includes(real));
  ok("a .invalid address gets nothing", (await person()("POST", "/auth/code/request", { email: "x@gast.invalid" }, captcha("code"))).status === 400);

  // an account whose address was never confirmed: someone else may have made it with this address
  const squat = await passwordAccount("Squatter");
  const victim = person();
  r = await codeLogin(victim, squat.email);
  ok("the owner of the address gets into the account", r.status === 200 && r.data?.user?.email === squat.email, r.data);
  ok("the old password no longer works", (await person()("POST", "/auth/login", { email: squat.email, password: PW }, captcha("login"))).status === 401);
  ok("and the other session is signed out", (await me(squat)) === null);
  ok("and the owner is told", mailTo(squat.email).some((m) => /password is switched off/.test(m.subject)), mailTo(squat.email).map((m) => m.subject));

  const verified = await passwordAccount("Vera");
  h.sql(`UPDATE users SET email_verified_at = unixepoch() WHERE email_normalized='${verified.email}'`);
  await codeLogin(person(), verified.email);
  ok("a confirmed account keeps its password", (await person()("POST", "/auth/login", { email: verified.email, password: PW }, captcha("login"))).status === 200);
  ok("and its session", (await me(verified))?.email === verified.email);

  const banned = await passwordAccount("Bas");
  h.sql(`UPDATE users SET status='suspended' WHERE email_normalized='${banned.email}'`);
  await person()("POST", "/auth/code/request", { email: banned.email }, captcha("code"));
  r = await person()("POST", "/auth/code/verify", { email: banned.email, code: codeFor(banned.email) });
  ok("a suspended account stays out", r.status === 403, r.data);

  console.log("\nguests");
  const owner = await passwordAccount("Olga");
  const g = await group(owner);
  const guest = person();
  r = await guest("POST", `/public/invites/${g.inviteCode}/join`, { name: "Gust", acceptedTerms: true });
  ok("joining as a new guest asks for the check", r.status === 400 && r.data?.error === "captcha", r.data);
  r = await guest("POST", `/public/invites/${g.inviteCode}/join`, { name: "Gust", acceptedTerms: true }, captcha("guest-join"));
  ok("and works with it", r.status === 201, r.data);
  const guestId = (await me(guest)).id;
  const gmail = `gust-${uniq()}@test.local`;
  r = await codeLogin(guest, gmail, { name: "Gust" });
  ok("a guest who signs in with a code keeps being the same person", r.status === 201 && r.data?.user?.id === guestId && r.data.user.isGuest === false, r.data);
  ok("and stays in the group", h.rows(`SELECT COUNT(*) AS n FROM group_members WHERE user_id='${guestId}' AND status='active'`)[0].n === 1);

  console.log("\naccounts without a password");
  r = await p1("POST", "/me/delete", { password: "whatever" });
  ok("a password does not delete such an account", r.status === 400, r.data);
  ok("a password account cannot ask for a confirmation code", (await verified("POST", "/me/confirm-code", {})).status === 400);
  r = await p1("POST", "/me/confirm-code", {});
  ok("it asks for a code by mail", r.status === 200 && /confirmation code/.test(mailTo(fresh).at(-1)?.subject), r.data);
  r = await p1("PATCH", "/me/password", { newPassword: "een-nieuw-wachtwoord-1", code: codeFor(fresh) });
  ok("with that code you can set a password", r.status === 200, r.data);
  ok("which then works", (await person()("POST", "/auth/login", { email: fresh, password: "een-nieuw-wachtwoord-1" }, captcha("login"))).status === 200);
  ok("and the account says it has one now", (await me(p1))?.hasPassword === true);
  r = await person()("POST", "/auth/code/request", { email: fresh }, captcha("code"));
  ok("a code to sign in still works after that", r.status === 200);

  const noPw = `weg-${uniq()}@test.local`;
  const p3 = person();
  await codeLogin(p3, noPw, { name: "Weg" });
  await p3("POST", "/me/confirm-code", {});
  const delCode = codeFor(noPw);
  ok("a wrong confirmation code does not delete", (await p3("POST", "/me/delete", { code: delCode === "000000" ? "111111" : "000000" })).status === 400);
  r = await p3("POST", "/me/delete", { code: delCode });
  ok("the right one does", r.status === 200, r.data);
  ok("and the account is gone", h.rows(`SELECT COUNT(*) AS n FROM users WHERE email_normalized='${noPw}'`)[0].n === 0);

  console.log("\nGoogle");
  const { res: start, url } = await toGoogle(person(), "?from=/groups&lang=nl");
  ok("the button leads to Google with our client, our address and PKCE", start.status === 302 && url.host === "accounts.google.com" && url.searchParams.get("redirect_uri") === `${BASE}/api/auth/google/callback` && url.searchParams.get("code_challenge_method") === "S256" && url.searchParams.get("scope") === "openid email profile", url.toString());
  ok("and ties it to this browser with an HttpOnly cookie", /vibin_oauth=[^;]+;.*HttpOnly/i.test(start.headers.get("set-cookie") ?? ""), start.headers.get("set-cookie"));

  const gEmail = `google-${uniq()}@test.local`;
  const p4 = person();
  let back = await google(p4, { sub: "g-1", email: gEmail, given_name: "Gina" }, { query: "?from=/groups" });
  ok("a new Google account is made and sent where it wanted to go", back.status === 302 && back.location === "/groups", back);
  const u4 = await me(p4);
  ok("signed in, verified, no password", u4?.email === gEmail && u4.emailVerified === true && u4.hasPassword === false && u4.displayName === "Gina", u4);
  back = await google(person(), { sub: "g-1", email: `ander-${uniq()}@test.local` });
  ok("the same Google account finds the same VIBIN account, also with another address", back.location === "/groups" && h.rows(`SELECT COUNT(*) AS n FROM users WHERE email_normalized='${gEmail}'`)[0].n === 1, back);

  const linked = await passwordAccount("Lina");
  h.sql(`UPDATE users SET email_verified_at = unixepoch() WHERE email_normalized='${linked.email}'`);
  const p5 = person();
  await google(p5, { sub: "g-2", email: linked.email, hd: "test.local" });
  ok("Google with the address of an account opens that account", (await me(p5))?.id === linked.id);
  ok("its password keeps working", (await person()("POST", "/auth/login", { email: linked.email, password: PW }, captcha("login"))).status === 200);
  ok("and the link is stored", h.rows(`SELECT COUNT(*) AS n FROM user_identities WHERE user_id='${linked.id}'`)[0].n === 1);

  const squatG = await passwordAccount("Sjef");
  await google(person(), { sub: "g-3", email: squatG.email, hd: "test.local" });
  ok("for an unconfirmed account the old password is switched off", (await person()("POST", "/auth/login", { email: squatG.email, password: PW }, captcha("login"))).status === 401);

  const elsewhere = await passwordAccount("Els");
  const p8 = person();
  back = await google(p8, { sub: "g-9", email: elsewhere.email });
  ok("an address Google does not host cannot open an existing account through Google", back.location === "/login?google=other" && (await me(p8)) === null && h.rows(`SELECT COUNT(*) AS n FROM user_identities WHERE user_id='${elsewhere.id}'`)[0].n === 0, back);
  ok("and that account is left as it was", (await person()("POST", "/auth/login", { email: elsewhere.email, password: PW }, captcha("login"))).status === 200);
  const gm = await passwordAccount("Gert");
  const gmailAddress = `gert-${uniq()}@gmail.com`;
  h.sql(`UPDATE users SET email='${gmailAddress}', email_normalized='${gmailAddress}', email_verified_at = unixepoch() WHERE id='${gm.id}'`);
  const p9 = person();
  await google(p9, { sub: "g-10", email: gmailAddress });
  ok("a Gmail address opens its account", (await me(p9))?.id === gm.id);

  back = await google(person(), { sub: "g-4", email: `x-${uniq()}@test.local`, email_verified: false });
  ok("an unconfirmed Google address is refused", back.location === "/login?google=unverified", back);
  back = await google(person(), { sub: "g-5", email: `x-${uniq()}@test.local`, nonce: "not-ours" });
  ok("an answer with another nonce is refused", back.location === "/login?google=failed", back);
  back = await google(person(), { sub: "g-6", email: `x-${uniq()}@test.local`, aud: "someone-else" });
  ok("an answer meant for another app is refused", back.location === "/login?google=failed", back);
  back = await google(person(), { sub: "g-7", email: `x-${uniq()}@test.local` }, { tweak: () => {} , query: "?from=//evil.example" });
  ok("never sends anyone to another website", back.location === "/app", back);
  back = await google(person(), { sub: "g-8", email: `x-${uniq()}@test.local` }, { query: "?from=https://evil.example/x" });
  ok("also not with a full address", back.location === "/app", back);

  const p6 = person();
  const first = await toGoogle(p6);
  const thief = person();
  back = await fromGoogle(thief, { state: first.url.searchParams.get("state"), code: "stolen" });
  ok("a link from another browser signs nobody in", back.location === "/login?google=expired" && (await me(thief)) === null, back);
  back = await fromGoogle(p6, { state: first.url.searchParams.get("state"), code: "unknown-code" });
  ok("a code Google does not know is refused", back.location === "/login?google=failed", back);
  back = await fromGoogle(p6, { state: first.url.searchParams.get("state"), code: "again" });
  ok("the same attempt cannot be used twice", back.location === "/login?google=expired", back);
  const p7 = person();
  const other = await toGoogle(p7);
  back = await fromGoogle(p7, { state: other.url.searchParams.get("state"), error: "access_denied" });
  ok("cancelling says so", back.location === "/login?google=cancelled", back);

  console.log("\nFace ID / fingerprint (passkeys)");
  const pk = await passwordAccount("Paula");
  const device = authenticator();
  r = await pk("POST", "/me/passkeys/options", {}, { origin: ORIGIN });
  ok("adding one asks for the password first", r.status === 400, r.data);
  r = await pk("POST", "/me/passkeys/options", { password: PW }, { origin: ORIGIN });
  ok("with it, the device gets its question", r.status === 200 && r.data?.options?.rp?.id === "localhost" && r.data.options.authenticatorSelection.userVerification === "required", r.data);
  r = await pk("POST", "/me/passkeys", { ticket: r.data.ticket, response: device.register({ options: r.data.options }) }, { origin: ORIGIN });
  ok("the device is registered", r.status === 201 && r.data?.passkeys?.length === 1 && r.data.passkeys[0].id === device.id, r.data);
  ok("and the person is told by mail", mailTo(pk.email).some((m) => /Face ID or fingerprint/.test(m.subject)));

  const login = async ({ origin = ORIGIN, dev = device, tamper = false, challengeFrom, flags } = {}) => {
    const p = person();
    const o = await p("POST", "/auth/passkey/options", {}, { origin: ORIGIN });
    const options = challengeFrom ?? o.data.options;
    const response = dev.login({ options, origin, tamper, ...(flags ? { flags } : {}) });
    const res = await p("POST", "/auth/passkey", { ticket: o.data.ticket, response }, { origin: ORIGIN });
    return { p, res, ticket: o.data.ticket, options: o.data.options, response };
  };
  const done = await login();
  ok("signing in with it works, without e-mail or password", done.res.status === 200 && done.res.data?.user?.id === pk.id, done.res.data);
  ok("and gives a session", (await me(done.p))?.id === pk.id);
  r = await person()("POST", "/auth/passkey", { ticket: done.ticket, response: done.response }, { origin: ORIGIN });
  ok("the same answer cannot be replayed", r.status === 400, r.data);
  ok("an answer signed for another website is refused", (await login({ origin: "https://evil.example" })).res.status === 401);
  ok("a changed signature is refused", (await login({ tamper: true })).res.status === 401);
  ok("without a face or finger check it is refused", (await login({ flags: 0x01 })).res.status === 401);
  ok("an unknown device is refused", (await login({ dev: authenticator() })).res.status === 401);
  h.sql(`UPDATE users SET status='suspended' WHERE id='${pk.id}'`);
  ok("a suspended account cannot get in with it", (await login()).res.status === 401);
  h.sql(`UPDATE users SET status='active' WHERE id='${pk.id}'`);

  r = await pk("GET", "/me/export");
  ok("the data download names the device, not the key", r.text.includes('"passkeys"') && !r.text.includes(device.id) && !r.text.includes("publicKey"), r.text.slice(0, 200));
  r = await p5("GET", "/me/export");
  ok("and the Google link without its number", r.text.includes('"google"') && !r.text.includes("g-2"), r.data?.signInMethods);
  r = await pk("DELETE", `/me/passkeys/${device.id}`);
  ok("it can be removed", r.status === 200 && r.data?.passkeys?.length === 0, r.data);
  ok("and then no longer signs in", (await login()).res.status === 401);

  const again = authenticator();
  r = await pk("POST", "/me/passkeys/options", { password: PW }, { origin: ORIGIN });
  await pk("POST", "/me/passkeys", { ticket: r.data.ticket, response: again.register({ options: r.data.options }) }, { origin: ORIGIN });
  await person()("POST", "/auth/request-reset", { email: pk.email }, captcha("reset"));
  const token = mailTo(pk.email).at(-1)?.text.match(/token=([\w-]+)/)?.[1];
  r = await person()("POST", "/auth/reset", { token, password: "heel-ander-wachtwoord-1" });
  ok("resetting the password also removes passkeys", r.status === 200 && h.rows(`SELECT COUNT(*) AS n FROM passkeys WHERE user_id='${pk.id}'`)[0].n === 0, r.data);

  const intruder = await passwordAccount("Ivo");
  const theirs = authenticator();
  r = await intruder("POST", "/me/passkeys/options", { password: PW }, { origin: ORIGIN });
  await intruder("POST", "/me/passkeys", { ticket: r.data.ticket, response: theirs.register({ options: r.data.options }) }, { origin: ORIGIN });
  await codeLogin(person(), intruder.email);
  ok("proving the address also removes what an unconfirmed account had set up", (await login({ dev: theirs })).res.status === 401);

  console.log("\ntidying up");
  h.sql("INSERT INTO auth_challenges (id, expires_at) VALUES ('code:old', 1000), ('code:new', unixepoch() + 600)");
  await fetch(`${BASE}/__scheduled?cron=${encodeURIComponent("*/30 * * * *")}`);
  await h.sleep(2000);
  const left = h.rows("SELECT id FROM auth_challenges WHERE id IN ('code:old','code:new')").map((x) => x.id);
  ok("the half-hourly job removes expired codes and keeps live ones", left.length === 1 && left[0] === "code:new", left);
} catch (e) {
  ok("the suite ran to the end", false, String(e?.stack ?? e));
} finally {
  mock.close();
  h.finish();
}
