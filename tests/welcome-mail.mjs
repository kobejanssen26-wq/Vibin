/**
 * The welcome mail for sign-ups, end to end through the real HTTP API on a throw-away local copy (no mail ever leaves: outside production the provider is a mock).
 *
 *   node tests/welcome-mail.mjs
 *
 * Covers: a new person gets exactly one mail right away (also while the site is in "binnenkort" mode), a repeat sign-up sends nothing, companies get none,
 * reserved test addresses are skipped, everyone who signed up before the mail existed gets it from the 30-minute cron (once), a provider error is kept and
 * retried up to five times, the owner's switch / test copy / "send now", the remove-me link (asks for a click, one-click POST, forged links, never brings
 * anybody back), the export, and that nobody but the owner can reach any of it.
 */
import { createHmac } from "node:crypto";
import { createHarness, CC } from "./helpers/harness.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8895) });
const { ok, BASE, sleep } = h;
const KEY = "ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="; // the harness's ENCRYPTION_KEY
const sign = (id) => createHmac("sha256", `vibin-outreach-optout:${KEY}`).update(id).digest("hex").slice(0, 32);
/** What a link in a mail carries: the sign-up's id, domain-separated, signed. (Written out here on purpose: an independent check of the format.) */
const token = (signupId) => `su-${signupId}.${sign(`su-${signupId}`)}`;
const ALL = ["catalogue", "support", "events", "files.read", "files.write", "documents.read", "documents.write", "storage.read", "storage.write", "partners.read", "partners.write", "contracts.read", "contracts.write", "finance.read", "finance.write", "team.manage"];

async function raw(method, path, { headers = {}, body } = {}) {
  const res = await fetch(BASE + path, { method, headers: { connection: "close", ...headers }, body, redirect: "manual" });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, text, data, headers: res.headers };
}
const post = (body) => raw("POST", "/api/waitlist", { headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const signUp = (email) => post({ kind: "user", email });

let owner;
const person = async (email) => (await owner.call("GET", `${CC}/signups?kind=user&limit=5&q=${encodeURIComponent(email)}`)).data?.rows?.find((r) => r.email === email.toLowerCase());
const until = async (fn, tries = 16) => {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (v) return v;
    await sleep(700);
  }
  return null;
};
const cron = async () => {
  await fetch(`${BASE}/__scheduled?cron=*%2F30+*+*+*+*`);
  await sleep(2500);
};
const status = async () => (await owner.call("GET", `${CC}/signups/mail`)).data;

async function main() {
  await h.start();
  owner = await h.ownerSetup();

  // the site as it is live right now: the "binnenkort" page; the sign-up and the mail work all the same
  await owner.call("PUT", `${CC}/settings`, { key: "maintenance_mode", value: "1" });
  for (let i = 0; i < 25; i++) {
    if ((await raw("GET", "/")).text.includes('data-page="landing"')) break;
    await sleep(1000);
  }

  console.log("\n[1] A new person gets the mail, once");
  let r = await signUp("Anna@Welcome-Tests.dev");
  ok("the sign-up is answered as before", r.status === 200 && r.data?.ok === true, r.text);
  const anna = await until(async () => {
    const p = await person("anna@welcome-tests.dev");
    return p?.welcomeSentAt ? p : null;
  });
  ok("the welcome mail went out right after the sign-up (one try, no error)", !!anna && anna.welcomeAttempts === 1 && anna.welcomeError === null, anna);
  r = await signUp("anna@welcome-tests.dev");
  await sleep(2500);
  const again = await person("anna@welcome-tests.dev");
  ok("a repeat sign-up looks the same to the visitor…", r.status === 200 && r.data?.ok === true);
  ok("…and sends nothing more (still one try, same send time)", again.welcomeAttempts === 1 && again.welcomeSentAt === anna.welcomeSentAt, again);

  console.log("\n[2] Who does not get it");
  r = await post({ kind: "business", email: "info@bedrijf-tests.dev", company: "Escape BV", name: "Jan" });
  await sleep(2500);
  const biz = (await owner.call("GET", `${CC}/signups?kind=business&limit=5`)).data.rows.find((x) => x.email === "info@bedrijf-tests.dev");
  ok("a company's message gets no welcome mail", !!biz && biz.welcomeSentAt === null && biz.welcomeAttempts === 0, biz);
  await signUp("someone@example.com");
  const ex = await until(async () => {
    const p = await person("someone@example.com");
    return p && p.welcomeAttempts >= 5 ? p : null;
  });
  ok("a reserved test address is skipped, not mailed (and not counted as a fault)", !!ex && ex.welcomeSentAt === null && /^Skipped/.test(ex.welcomeError ?? ""), ex);

  console.log("\n[3] The owner's overview, switch and test copy");
  let st = await status();
  ok("the overview says how many were sent and shows the text", st.enabled === true && st.blocker === null && st.sent >= 1 && st.skipped === 1 && st.failed === 0 && st.preview?.subject === "You're on the VIBIN list" && /Early bird bonus: you get in a week before everyone else\./.test(st.preview?.text ?? ""), st);
  ok("the sample text carries a remove-me link, the share link and the link to the two questions", /\/optout\/s\//.test(st.preview.text) && /\/answers\//.test(st.preview.text) && /utm_source=share/.test(st.preview.text));
  ok("the owner can read the mail in all four languages", st.previews?.en?.subject === "You're on the VIBIN list" && st.previews?.nl?.subject === "Je staat op de VIBIN-lijst" && st.previews?.fr?.subject === "Vous êtes sur la liste VIBIN" && st.previews?.de?.subject === "Du stehst auf der VIBIN-Liste", Object.keys(st.previews ?? {}));
  r = await owner.call("POST", `${CC}/signups/mail/test`, {});
  ok("a test copy goes to the owner's own address (a mock here)", r.status === 200 && r.data?.ok === true && r.data?.mock === true, r.text);
  r = await owner.call("POST", `${CC}/signups/mail/test`, { lang: "nl" });
  ok("…also in another language", r.status === 200 && r.data?.ok === true, r.text);
  r = await owner.call("POST", `${CC}/signups/mail/test`, { lang: "klingon" });
  ok("…but only in a language we have", r.status === 400, r.status);
  r = await owner.call("PUT", `${CC}/signups/mail`, { enabled: false });
  ok("the owner can switch the mail off", r.status === 200 && r.data?.enabled === false && r.data?.blocker === "off", r.text);

  console.log("\n[4] People who signed up before the mail existed (and while it is off) get it from the cron, once");
  for (const e of ["b1@welcome-tests.dev", "b2@welcome-tests.dev", "b3@welcome-tests.dev"]) await signUp(e);
  h.sql("INSERT INTO signups (id, kind, email, consent_version, created_at) VALUES ('oldrowaaaaaa1','user','old1@welcome-tests.dev','landing-2026-12-v1', unixepoch()-864000), ('oldrowaaaaaa2','user','old2@welcome-tests.dev','landing-2026-12-v1', unixepoch()-777600)");
  await sleep(2500);
  const waiting = ["b1", "b2", "b3", "old1", "old2"].map((n) => `${n}@welcome-tests.dev`);
  let ps = await Promise.all(waiting.map(person));
  ok("while the mail is off nothing is sent (nobody has even been tried)", ps.every((p) => p && p.welcomeSentAt === null && p.welcomeAttempts === 0), ps.map((p) => p?.welcomeAttempts));
  st = await status();
  ok("they all show as waiting", st.waiting === 5, st);
  r = await owner.call("POST", `${CC}/signups/mail/send-pending`, {});
  ok("\"send now\" does nothing while the mail is off, and says why", r.status === 200 && r.data?.blocked === "off" && r.data?.sent === 0, r.text);
  await owner.call("PUT", `${CC}/signups/mail`, { enabled: true });
  await cron();
  ps = await Promise.all(waiting.map(person));
  ok("after the cron everybody who was waiting has had the mail, at the first try", ps.every((p) => p?.welcomeSentAt && p.welcomeAttempts === 1), ps.map((p) => [p?.welcomeSentAt, p?.welcomeAttempts]));
  await cron();
  const ps2 = await Promise.all(waiting.map(person));
  ok("a second cron run mails nobody again", ps2.every((p, i) => p.welcomeAttempts === 1 && p.welcomeSentAt === ps[i].welcomeSentAt));
  st = await status();
  ok("the overview now shows no one waiting", st.waiting === 0 && st.sent >= 6, st);

  console.log("\n[5] A mail program that says no: kept, retried, given up, retried by the owner");
  await signUp("providerfail@welcome-tests.dev");
  let pf = await until(async () => {
    const p = await person("providerfail@welcome-tests.dev");
    return p?.welcomeAttempts >= 1 ? p : null;
  });
  ok("the error is written down and the person keeps waiting", !!pf && pf.welcomeSentAt === null && pf.welcomeAttempts === 1 && /simulated/.test(pf.welcomeError ?? ""), pf);
  for (let i = 0; i < 4; i++) await cron();
  pf = await person("providerfail@welcome-tests.dev");
  ok("the cron tries up to five times…", pf.welcomeAttempts === 5 && pf.welcomeSentAt === null, pf);
  await cron();
  pf = await person("providerfail@welcome-tests.dev");
  ok("…and then stops", pf.welcomeAttempts === 5, pf.welcomeAttempts);
  st = await status();
  ok("the overview shows one that failed", st.failed === 1 && st.waiting === 0, st);
  r = await owner.call("POST", `${CC}/signups/mail/send-pending`, {});
  pf = await person("providerfail@welcome-tests.dev");
  ok("\"send now\" gives it one more go (and it still fails, so it is back at one try)", r.status === 200 && r.data?.failed === 1 && r.data?.sent === 0 && pf.welcomeAttempts === 1 && /simulated/.test(pf.welcomeError ?? ""), [r.text, pf]);

  console.log("\n[6] The remove-me link");
  const annaId = anna.id;
  const g = await raw("GET", `/optout/s/${token(annaId)}`);
  ok("the link opens a page that asks for a click and changes nothing", g.status === 200 && /Yes, remove me/.test(g.text) && /<form method="post"/.test(g.text) && (await person("anna@welcome-tests.dev")).unsubscribedAt === null, g.text.slice(0, 80));
  ok("the page is not indexed and not cached", /noindex/.test(g.text) && g.headers.get("cache-control") === "no-store");
  const flip = (t) => t.slice(0, -1) + (t.endsWith("0") ? "1" : "0");
  const outreachStyle = `${annaId}.${sign(annaId)}`; // a correctly signed id, but without the sign-up marker
  for (const [name, bad] of [["a changed signature", flip(token(annaId))], ["rubbish", "garbage"], ["a very long link", "x".repeat(300)], ["an empty signature", `su-${annaId}.`], ["a link for another kind of message", outreachStyle], ["another person's id", `su-oldrowaaaaaa1.${sign(`su-${annaId}`)}`]]) {
    const a = await raw("GET", `/optout/s/${encodeURIComponent(bad)}`);
    const b = await raw("POST", `/optout/s/${encodeURIComponent(bad)}`, { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
    ok(`${name} is refused (and nothing changes)`, a.status === 400 && b.status === 400, [a.status, b.status]);
  }
  ok("…nobody was removed by those", (await person("anna@welcome-tests.dev")).unsubscribedAt === null && (await person("old1@welcome-tests.dev")).unsubscribedAt === null);
  // the one-click POST a mail program sends (no browser, no origin)
  let p = await raw("POST", `/optout/s/${token(annaId)}`, { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  ok("the one-click POST removes the person", p.status === 200 && /off the list/i.test(p.text), p.text.slice(0, 60));
  const gone = await person("anna@welcome-tests.dev");
  ok("…the row stays as a do-not-mail note", !!gone?.unsubscribedAt, gone);
  p = await raw("POST", `/optout/s/${token(annaId)}`, { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" });
  ok("a second click gives the same answer and keeps the first time", p.status === 200 && (await person("anna@welcome-tests.dev")).unsubscribedAt === gone.unsubscribedAt);
  ok("nobody else was touched", (await person("b1@welcome-tests.dev")).unsubscribedAt === null);

  console.log("\n[7] Someone who removed themselves stays removed");
  r = await signUp("anna@welcome-tests.dev");
  await sleep(2500);
  const back = await person("anna@welcome-tests.dev");
  ok("signing up again is answered as usual…", r.status === 200 && r.data?.ok === true);
  ok("…but sends no mail and does not bring them back", back.unsubscribedAt === gone.unsubscribedAt && back.welcomeAttempts === 1, back);
  const csv = await owner.call("GET", `${CC}/signups/export?kind=user`);
  ok("the export has the mail column and leaves out the removed", csv.status === 200 && /Welkomstmail verstuurd/.test(csv.text) && !csv.text.includes("anna@welcome-tests.dev") && csv.text.includes("b1@welcome-tests.dev"), csv.text.split("\n")[0]);
  const lst = await owner.call("GET", `${CC}/signups?kind=user&mail=unsubscribed`);
  ok("the list can be filtered on the removed", lst.data?.total === 1 && lst.data.rows[0].email === "anna@welcome-tests.dev", lst.text.slice(0, 120));
  // a person who removes themselves before the mail went out is never mailed
  await owner.call("PUT", `${CC}/signups/mail`, { enabled: false });
  await signUp("c1@welcome-tests.dev");
  await signUp("c2@welcome-tests.dev");
  await sleep(2000);
  p = await raw("POST", `/optout/s/${token((await person("c1@welcome-tests.dev")).id)}`, { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" });
  await owner.call("PUT", `${CC}/signups/mail`, { enabled: true });
  r = await owner.call("POST", `${CC}/signups/mail/send-pending`, {});
  const c1 = await person("c1@welcome-tests.dev");
  const c2 = await person("c2@welcome-tests.dev");
  ok("\"send now\" mails the one still on the list and not the one who left", c1.welcomeSentAt === null && c1.welcomeAttempts === 0 && c2.welcomeSentAt !== null, [c1, c2]);

  console.log("\n[8] Only the owner");
  const staff = await h.joinViaInvite(owner, "staff@test.local", ALL, "Staff");
  const hits = [
    ["GET", "/signups/mail"],
    ["PUT", "/signups/mail", { enabled: false }],
    ["POST", "/signups/mail/send-pending", {}],
    ["POST", "/signups/mail/test", {}],
    ["GET", "/signups?kind=user"],
    ["GET", "/signups/export?kind=user"],
  ];
  for (const [m, pth, body] of hits) {
    const a = await staff.call(m, CC + pth, body);
    const n = await fetch(BASE + CC + pth, { method: m, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    ok(`${m} ${pth}: a team member with every permission gets 403, nobody signed in gets 401`, a.status === 403 && n.status === 401, [a.status, n.status]);
  }
  ok("…and the switch was not changed by the refused attempt", (await status()).enabled === true);
  const audit = h.rows("SELECT action FROM audit_log WHERE action LIKE 'signups.welcome%'").map((x) => x.action);
  ok("the owner's actions are in the audit log", ["signups.welcome_toggle", "signups.welcome_send", "signups.welcome_test"].every((a) => audit.includes(a)), audit);

  h.finish();
}

main().catch((e) => {
  console.error("CRASHED", e);
  h.stop();
  process.exit(1);
});
