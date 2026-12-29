/**
 * The public landing page and its sign-ups — end to end through the real HTTP API on a throw-away local copy.
 *
 *   node tests/landing-api.mjs
 *
 * Covers: what a visitor gets while the site is in "binnenkort" mode (status, headers, script, share picture, legal pages), the sign-up
 * route for a person and for a company (JSON and plain form), what happens with hostile input, robots, repeat sign-ups, the owner's overview
 * (statistics, search, export, status, removal) and that nobody else can reach it.
 */
import { createHarness, CC } from "./helpers/harness.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8890) });
const { ok, BASE } = h;
/** The landing page marks itself; the app (index.html) never does. */
const isLandingHtml = (text) => text.includes('data-page="landing"');
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

/** A plain request that does NOT follow redirects (a form post answers with one). */
async function raw(method, path, { headers = {}, body } = {}) {
  const res = await fetch(BASE + path, { method, headers: { connection: "close", "user-agent": PHONE_UA, ...headers }, body, redirect: "manual" });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString("utf8");
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, text, data, headers: res.headers, location: res.headers.get("location") ?? "", buf };
}
const post = (body, headers = {}) => raw("POST", "/api/waitlist", { headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const form = (fields) => raw("POST", "/api/waitlist", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
const signups = () => h.rows("SELECT * FROM signups ORDER BY created_at, rowid");

async function main() {
  await h.start();
  // someone who also has the app open (a returning user, or the owner testing it): a normal app session, with its own CSRF token
  const appUser = new h.Client();
  const r0 = await appUser.call("POST", "/api/auth/signup", { displayName: "App User", email: "appuser@test.local", password: "correct-horse-battery-1" });
  if (r0.status !== 201) throw new Error("could not create the app user: " + r0.text);
  const appCookie = [...appUser.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const owner = await h.ownerSetup();
  const staff = await h.joinViaInvite(owner, "staff@test.local", ["storage.read"], "Staff");

  /* The Worker keeps the maintenance switch in memory for up to 15 s: wait until the new page shows. */
  await owner.call("PUT", `${CC}/settings`, { key: "maintenance_mode", value: "1" });
  let home = await raw("GET", "/");
  for (let i = 0; i < 25 && !isLandingHtml(home.text); i++) {
    await h.sleep(1000);
    home = await raw("GET", "/");
  }

  console.log("\n[1] What a visitor gets while the site is in binnenkort mode");
  ok("the home page answers 200 (so an advertisement or a shared link lands on a working page)", home.status === 200, home.status);
  ok("…a small page that says where things stand and nothing more about the product", Buffer.byteLength(home.text) < 24000 && home.text.includes("VIBIN is still in the making.") && !/swipe|match|catalogue/i.test(home.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")));
  ok("…as an HTML page, never stored by a cache", /text\/html/.test(home.headers.get("content-type") ?? "") && /no-store/.test(home.headers.get("cache-control") ?? ""));
  ok("…with the sign-up form, the company form and the privacy link", home.text.includes('action="/api/waitlist"') && home.text.includes('data-signup="business"') && home.text.includes('href="/privacy"'));
  ok("…and the page policy: scripts only from our own site, no framing, no sniffing", /script-src 'self'/.test(home.headers.get("content-security-policy") ?? "") && /frame-ancestors 'none'/.test(home.headers.get("content-security-policy") ?? "") && home.headers.get("x-content-type-options") === "nosniff");
  ok("…it may be indexed, and it names its own canonical address", /index,follow/.test(home.text) && home.text.includes(`rel="canonical" href="${BASE}/"`));
  const jsPath = home.text.match(/<script src="(\/landing-[0-9a-f]{8}\.js)" defer>/)?.[1];
  ok("the page loads exactly one script, from its own fingerprinted address", !!jsPath && (home.text.match(/<script\b/g) ?? []).length === 1, jsPath);
  let r = await raw("GET", jsPath);
  ok("that script is served as JavaScript, cached for good (the address changes with the content)", r.status === 200 && /^text\/javascript/.test(r.headers.get("content-type")) && /immutable/.test(r.headers.get("cache-control")) && r.headers.get("x-content-type-options") === "nosniff" && r.text.includes('fetch("/api/waitlist"'));
  r = await raw("GET", "/landing-00000000.js");
  ok("an older fingerprint still gets today's script, without being cached for good", r.status === 200 && /no-cache/.test(r.headers.get("cache-control")) && r.text.includes("/api/waitlist"));
  r = await raw("HEAD", "/");
  ok("a HEAD request (what a link checker sends) answers 200 too", r.status === 200, r.status);
  r = await raw("GET", "/groups/abc");
  ok("any other address shows the page with status 503, 'try later' and noindex", r.status === 503 && r.headers.get("retry-after") === "3600" && /noindex,nofollow/.test(r.text) && isLandingHtml(r.text), r.status);
  r = await raw("GET", "/privacy");
  ok("the privacy statement opens (the app itself, not the landing page)", r.status === 200 && r.text.includes('id="root"') && !isLandingHtml(r.text), r.status);
  r = await raw("GET", "/terms");
  ok("…and so do the terms", r.status === 200 && r.text.includes('id="root"'), r.status);
  r = await raw("GET", "/og.png");
  ok("the share picture is reachable (a link to the site gets a preview)", r.status === 200 && /image\/png/.test(r.headers.get("content-type") ?? "") && r.buf.subarray(1, 4).toString() === "PNG", r.status);
  r = await raw("GET", "/favicon.svg");
  ok("…and so are the icons", r.status === 200 && /svg/.test(r.headers.get("content-type") ?? ""));
  r = await raw("GET", "/starter-files/brand/vibin-mark.svg");
  ok("what must stay private still does (the start files)", r.status === 404 || (r.status === 503 && isLandingHtml(r.text)), r.status);
  r = await raw("GET", "/api/categories");
  ok("the normal API is still switched off for visitors (503)", r.status === 503, r.status);
  r = await raw("GET", "/api/status");
  ok("the status route says so", r.data?.maintenance === true, r.data);

  console.log("\n[2] The advertisement travels with the visit, and nothing typed is trusted");
  r = await raw("GET", "/?utm_source=Instagram&utm_medium=advertentie&utm_campaign=Lancering");
  ok("utm tags are cleaned and carried into the form as hidden fields", r.text.includes('name="utm_source" value="instagram"') && r.text.includes('name="utm_campaign" value="lancering"'));
  r = await raw("GET", "/?utm_source=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E&utm_campaign=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E");
  ok("a hostile tag cannot break out of the page", !r.text.includes("<script>alert") && !/<img src=x/i.test(r.text) && (r.text.match(/<script\b/g) ?? []).length === 1);
  r = await raw("GET", "/?aangemeld=ZZMARK1&soort=ZZMARK2&veld=ZZMARK3&toegang=ZZMARK4");
  ok("the messages in the address bar are read against a whitelist (nothing is echoed back)", r.status === 200 && !/ZZMARK/.test(r.text));
  r = await raw("GET", "/?toegang=constructor&aangemeld=fout&veld=__proto__");
  ok("object keys are not messages (no 'function Object', no 'undefined')", !r.text.includes("native code") && !r.text.includes("function Object") && !r.text.includes("undefined"));
  r = await raw("GET", "/", { headers: { referer: "https://l.instagram.com/?u=https%3A%2F%2Fvibin.be" } });
  ok("the site the visitor came from is carried along as a host name only", r.text.includes('name="ref" value="l.instagram.com"') && !r.text.includes("?u=https"));

  console.log("\n[3] A person signs up (JSON, as the page's script does)");
  r = await post({ kind: "user", email: "  Jan.Peeters@Gmail.COM ", utm_source: "instagram", utm_medium: "advertentie", utm_campaign: "lancering", ref: "l.instagram.com", nickname: "" });
  ok("a valid address is accepted", r.status === 200 && r.data?.ok === true, r.text);
  let all = await signups();
  ok("it is stored once, lower-cased, with the advertisement, the host it came from and the notice version", all.length === 1 && all[0].email === "jan.peeters@gmail.com" && all[0].kind === "user" && all[0].utm_source === "instagram" && all[0].utm_campaign === "lancering" && all[0].referrer === "l.instagram.com" && /^landing-/.test(all[0].consent_version), all[0]);
  ok("no IP address or user agent is kept (the table has no column for them)", !Object.keys(all[0]).some((k) => /ip|agent/i.test(k)), Object.keys(all[0]));
  const first = r.text;
  r = await post({ kind: "user", email: "JAN.PEETERS@gmail.com" });
  ok("signing up again looks exactly the same (nobody can use this to find out who is on the list)…", r.status === 200 && r.text === first, r.text);
  ok("…and changes nothing", (await signups()).length === 1);
  for (const bad of ["nope", "a@b", "jan@x", "", "   ", "jan@x.be\nbcc:evil@x.be", "<script>@x.be", `${"a".repeat(300)}@x.be`, "jan@@x.be"]) {
    r = await post({ kind: "user", email: bad });
    ok(`a wrong address is refused with a clear message: ${JSON.stringify(bad).slice(0, 30)}`, r.status === 400 && r.data?.field === "email" && /email address/i.test(r.data?.message ?? ""), [r.status, r.text.slice(0, 80)]);
  }
  ok("none of them was stored", (await signups()).length === 1);
  r = await post({ kind: "user", email: "robot@example.com", nickname: "I am a robot" });
  ok("a robot (it filled the hidden field) is thanked and nothing is kept", r.status === 200 && r.data?.ok === true && (await signups()).every((s) => s.email !== "robot@example.com"));
  r = await post({ kind: "user", email: "o'brien+vibin@example.com", utm_source: "<img src=x onerror=alert(1)>" });
  all = await signups();
  const ob = all.find((s) => s.email === "o'brien+vibin@example.com");
  ok("an apostrophe is a legal part of an address and is stored as typed (queries are parameterised)", r.status === 200 && !!ob);
  ok("a hostile advertisement tag is cleaned before it is stored", ob?.utm_source === "img srcx onerroralert1", ob?.utm_source);
  r = await post({ kind: "user", email: "x'; DROP TABLE signups;--@example.com" });
  ok("an injection attempt is just a wrong address (400)…", r.status === 400, r.status);
  ok("…and the table is still there", (await signups()).length === 2);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "application/json" }, body: "{this is not json" });
  ok("a broken body is a wrong address, not a server error", r.status === 400, r.status);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "application/json" }, body: "[1,2,3]" });
  ok("a JSON array is refused cleanly", r.status === 400, r.status);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "application/json" }, body: "null" });
  ok("JSON null is refused cleanly", r.status === 400, r.status);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "text/plain" }, body: "email=a@b.be" });
  ok("a plain-text body (what a cross-site form can send) is refused (415)", r.status === 415, r.status);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "multipart/form-data; boundary=x" }, body: '--x\r\nContent-Disposition: form-data; name="email"\r\n\r\na@b.be\r\n--x--\r\n' });
  ok("a multipart body is refused (415)", r.status === 415, r.status);
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "big@example.com", pad: "x".repeat(70_000) }) });
  ok("an oversized body is refused (413)", r.status === 413, r.status);
  r = await post({ kind: "user", email: "cross@example.com" }, { origin: "https://evil.example" });
  ok("a sign-up caused by another website is refused (403)", r.status === 403, r.status);
  r = await post({ kind: "user", email: "cross2@example.com" }, { "sec-fetch-site": "cross-site" });
  ok("…also by the browser's own cross-site marker", r.status === 403, r.status);
  r = await post({ kind: "user", email: "same@example.com" }, { origin: BASE, "sec-fetch-site": "same-origin" });
  ok("a sign-up from the page itself is fine", r.status === 200, r.status);
  r = await raw("GET", "/api/waitlist");
  ok("there is nothing to read at the sign-up address (the list is not public)", [401, 404, 405].includes(r.status) && !r.text.includes("@"), r.status);
  ok("no address that was refused is in the table", (await signups()).every((s) => !/cross|big@|nope|robot/.test(s.email)));

  console.log("\n[3b] A visitor who is also signed in to the app (a session cookie, but no CSRF token) can still sign up");
  r = await post({ kind: "user", email: "with.session@example.com" }, { cookie: appCookie });
  ok("a JSON sign-up with an app session cookie works (this used to answer: Invalid or missing CSRF token)", r.status === 200 && r.data?.ok === true, r.text);
  ok("…and was stored", (await signups()).some((s) => s.email === "with.session@example.com"));
  r = await raw("POST", "/api/waitlist", { headers: { "content-type": "application/x-www-form-urlencoded", cookie: appCookie }, body: new URLSearchParams({ kind: "user", email: "with.session.form@example.com" }).toString() });
  ok("a plain form post with an app session cookie works too (redirect, not 403)", r.status === 303 && /aangemeld=ok/.test(r.location), [r.status, r.location]);
  r = await post({ kind: "business", email: "biz.session@example.com", company: "Session BV" }, { cookie: appCookie });
  ok("so does a company's message", r.status === 200 && r.data?.ok === true, r.text);
  r = await raw("POST", "/api/access", { headers: { "content-type": "application/json", cookie: appCookie }, body: JSON.stringify({ code: "wrong-code" }) });
  ok("and the access-code form (a wrong code is a clean 401 with an English message, not a CSRF refusal)", r.status === 401 && r.data?.error === "invalid_code" && /isn't right/.test(r.data?.message ?? ""), [r.status, r.text.slice(0, 80)]);
  r = await raw("POST", "/api/groups", { headers: { "content-type": "application/json", cookie: appCookie }, body: JSON.stringify({ name: "x" }) });
  ok("while the rest of the API keeps its CSRF check (the site is still switched off, so 503 here, never a write)", r.status === 503 || r.status === 403, r.status);

  console.log("\n[4] The same without JavaScript (a plain form post)");
  r = await form({ kind: "user", email: "form.user@example.com", utm_source: "tiktok", nickname: "" });
  ok("it is answered with a redirect back to the page", r.status === 303 && r.location === "/?aangemeld=ok&soort=gebruiker#aanmelden", [r.status, r.location]);
  ok("…and the person is on the list", (await signups()).some((s) => s.email === "form.user@example.com" && s.utm_source === "tiktok"));
  r = await form({ kind: "user", email: "wrong" });
  ok("a wrong address comes back to the form with a message", r.status === 303 && r.location === "/?aangemeld=fout&soort=gebruiker&veld=email#aanmelden", r.location);
  r = await raw("GET", "/?aangemeld=ok&soort=gebruiker");
  ok("after success the page shows a plain thank-you instead of the form", r.text.includes("We'll let you know when there's something to see.") && !r.text.includes('id="email"'));
  r = await raw("GET", "/?aangemeld=fout&soort=gebruiker&veld=email");
  ok("after a mistake the page says what to fix", r.text.includes("That email address doesn&#39;t look right"));
  r = await form({ kind: "business", email: "info@escaperoom.be", company: "Escape Room Gent", name: "An Peeters", website: "escaperoom.be", message: "Wij hebben 3 kamers voor 2 tot 8 personen." });
  ok("a company's plain form post goes back to the company section", r.status === 303 && r.location === "/?aangemeld=ok&soort=bedrijf#zakelijk", r.location);

  console.log("\n[5] A company writes in");
  const biz = (await signups()).find((s) => s.kind === "business" && s.email === "info@escaperoom.be");
  ok("it is stored with company, contact person, a normal https address and the message", biz?.company === "Escape Room Gent" && biz.name === "An Peeters" && biz.website === "https://escaperoom.be/" && /3 kamers/.test(biz.message) && biz.status === "new", biz);
  r = await post({ kind: "business", email: "a@b.be", company: "x" });
  ok("a company needs a name (400, says which field)", r.status === 400 && r.data?.field === "company", r.text);
  r = await post({ kind: "business", email: "a@b.be", company: "Escape BV", website: "javascript:alert(1)" });
  ok("a web address that is not a web address is refused", r.status === 400 && r.data?.field === "website", r.text);
  r = await post({ kind: "business", email: "NOPE", company: "Escape BV" });
  ok("a wrong e-mail address is refused", r.status === 400 && r.data?.field === "email");
  await owner.call("PATCH", `${CC}/signups/${biz.id}`, { status: "handled" });
  r = await post({ kind: "business", email: "info@escaperoom.be", company: "Escape Room Gent", message: "Ik heb er nog iets aan toe te voegen: ook zaterdag open." });
  const again = (await signups()).filter((s) => s.kind === "business" && s.email === "info@escaperoom.be");
  ok("writing again adds the new message to the old one and shows the request as new again (nothing is lost, nothing doubled)", r.status === 200 && again.length === 1 && /3 kamers/.test(again[0].message) && /zaterdag open/.test(again[0].message) && again[0].status === "new" && again[0].handled_at === null, again[0]);
  r = await post({ kind: "business", email: "formula@example.com", company: '=HYPERLINK("http://evil.example","klik")', message: "+1+1" });
  ok("a company with a spreadsheet formula as its name is accepted as plain text", r.status === 200);

  console.log("\n[6] The count on the page");
  r = await raw("GET", "/");
  ok("a small list is not announced (a small number does not persuade)", !/already on the list/.test(r.text));
  for (let i = 0; i < 25; i++) await post({ kind: "user", email: `bulk${i}@example.com`, utm_source: "facebook", utm_campaign: "zomer" });
  r = await raw("GET", "/");
  const peopleNow = (await signups()).filter((x) => x.kind === "user").length;
  ok("once there are enough people it says how many", r.text.includes(`${peopleNow} people are already on the list.`), r.text.match(/\d+ people are[^<]*/)?.[0]);
  ok("the page never contains anybody's address", !r.text.includes("bulk0@") && !r.text.includes("jan.peeters"));

  console.log("\n[7] Visits are counted per advertisement — people only");
  await h.sleep(800);
  const before = await h.rows("SELECT coalesce(sum(views),0) AS v FROM landing_daily");
  await raw("GET", "/?utm_source=Facebook&utm_campaign=Zomer");
  await raw("GET", "/?utm_source=Facebook&utm_campaign=Zomer");
  await raw("GET", "/?utm_source=Facebook&utm_campaign=Zomer", { headers: { "user-agent": "facebookexternalhit/1.1" } });
  await raw("GET", "/?utm_source=Facebook&utm_campaign=Zomer", { headers: { "user-agent": "Googlebot/2.1" } });
  await raw("HEAD", "/?utm_source=Facebook&utm_campaign=Zomer");
  await raw("GET", "/groups/abc?utm_source=Facebook&utm_campaign=Zomer");
  await h.sleep(1200);
  const fb = await h.rows("SELECT source, campaign, views FROM landing_daily WHERE source = 'facebook' AND campaign = 'zomer'");
  ok("two visits by people count; link previews, robots, HEAD requests and other addresses do not", fb.length === 1 && Number(fb[0].views) === 2, fb);
  ok("the table keeps counters only", (await h.rows("SELECT * FROM landing_daily"))[0] && Object.keys((await h.rows("SELECT * FROM landing_daily"))[0]).join() === "day,source,campaign,views");
  void before;

  console.log("\n[8] The owner's overview");
  r = await new h.Client().call("GET", `${CC}/signups/stats`);
  ok("signed out: no access (401)", r.status === 401, r.status);
  for (const [method, p, body] of [["GET", "/signups/stats"], ["GET", "/signups"], ["GET", "/signups/export?kind=user"], ["PATCH", `/signups/${biz.id}`, { status: "handled" }], ["DELETE", `/signups/${biz.id}`]]) {
    r = await staff.call(method, CC + p, body);
    ok(`a staff member with other rights cannot use ${method} ${p.split("?")[0].replace(biz.id, ":id")} (403)`, r.status === 403, r.status);
  }
  r = await owner.call("GET", `${CC}/signups/stats`);
  const st = r.data;
  ok("statistics: people, companies, today and this week", r.status === 200 && st.tableReady === true && st.users.total >= 28 && st.users.today === st.users.total && st.businesses.total === 3 && st.businesses.open === 3, st);
  ok("statistics: per day for the last 30 days", st.perDay.length === 1 && st.perDay[0].users === st.users.total);
  const ig = st.sources.find((s) => s.source === "instagram" && s.campaign === "lancering");
  const fbs = st.sources.find((s) => s.source === "facebook" && s.campaign === "zomer");
  ok("statistics: per advertisement — visits, people and companies side by side", !!ig && ig.users === 1 && !!fbs && fbs.users === 25 && fbs.views === 2, { ig, fbs });
  ok("statistics: counts of visits in total", st.views.total >= 2);
  r = await owner.call("GET", `${CC}/signups?kind=user&limit=10`);
  ok("the list pages through the people, newest first", r.status === 200 && r.data.rows.length === 10 && r.data.total === st.users.total && r.data.rows[0].createdAt >= r.data.rows[9].createdAt, r.data.total);
  r = await owner.call("GET", `${CC}/signups?kind=user&q=bulk1`);
  ok("search finds an address", r.data.rows.length > 0 && r.data.rows.every((x) => x.email.includes("bulk1")), r.data.total);
  r = await owner.call("GET", `${CC}/signups?kind=user&q=${encodeURIComponent("%")}`);
  ok("a % in the search is just a character (not 'everything')", r.status === 200 && r.data.total === 0, r.data.total);
  r = await owner.call("GET", `${CC}/signups?kind=user&q=${encodeURIComponent("x".repeat(300))}`);
  ok("an absurdly long search is cut, not a server error", r.status === 200, r.status);
  r = await owner.call("GET", `${CC}/signups?kind=user&limit=99999&offset=-5`);
  ok("silly paging numbers are put back in range", r.status === 200 && r.data.rows.length <= 100, r.data.rows?.length);
  r = await owner.call("GET", `${CC}/signups?kind=whatever`);
  ok("an unknown kind is the list of people", r.status === 200 && r.data.rows.every((x) => x.kind === "user"));
  r = await owner.call("GET", `${CC}/signups?kind=business&status=new`);
  ok("companies can be filtered by status", r.data.total === 3 && r.data.rows.every((x) => x.status === "new") && r.data.rows.some((x) => x.company === "Escape Room Gent"));
  r = await owner.call("GET", `${CC}/signups?kind=business&q=gent`);
  ok("…and searched by name", r.data.rows.length === 1 && r.data.rows[0].website === "https://escaperoom.be/");

  console.log("\n[9] Export");
  r = await owner.call("GET", `${CC}/signups/export?kind=user`);
  ok("the list of people downloads as a CSV file for Excel (with the byte-order mark)", r.status === 200 && /^text\/csv/.test(r.headers.get("content-type")) && /attachment; filename="vibin-wachtlijst-\d{4}-\d{2}-\d{2}\.csv"/.test(r.headers.get("content-disposition")) && r.buf[0] === 0xef && r.buf[1] === 0xbb && r.buf[2] === 0xbf, r.headers.get("content-disposition"));
  ok("…with a header row and one line per person", r.text.split("\r\n").filter(Boolean).length === st.users.total + 1 && r.text.includes("E-mailadres") && r.text.includes("jan.peeters@gmail.com"));
  r = await owner.call("GET", `${CC}/signups/export?kind=business`);
  ok("companies download too", r.status === 200 && /vibin-bedrijven-/.test(r.headers.get("content-disposition")) && r.text.includes("Escape Room Gent"));
  ok("a spreadsheet formula in a cell is made harmless (a leading apostrophe)", r.text.includes(`"'=HYPERLINK(`) && !/(^|,|\r\n)=HYPERLINK/.test(r.text) && r.text.includes("'+1+1"), r.text.split("\r\n").find((l) => /HYPERLINK/.test(l)));
  ok("the download is in the logbook", (await h.rows("SELECT action FROM audit_log WHERE action = 'signups.export'")).length === 2);

  console.log("\n[10] Marking and removing");
  r = await owner.call("PATCH", `${CC}/signups/${biz.id}`, { status: "handled" });
  const handled = (await signups()).find((s) => s.id === biz.id);
  ok("a company's request can be marked as dealt with (with the time)", r.status === 200 && handled.status === "handled" && Number(handled.handled_at) > 0, handled);
  r = await owner.call("PATCH", `${CC}/signups/${biz.id}`, { status: "new" });
  ok("…and put back", r.status === 200 && (await signups()).find((s) => s.id === biz.id).status === "new");
  r = await owner.call("PATCH", `${CC}/signups/${biz.id}`, { status: "weird" });
  ok("an unknown status is refused (400)", r.status === 400, r.status);
  const person = (await signups()).find((s) => s.email === "form.user@example.com");
  r = await owner.call("PATCH", `${CC}/signups/${person.id}`, { status: "handled" });
  ok("a person on the list has no status to change (400)", r.status === 400, r.status);
  r = await owner.call("PATCH", `${CC}/signups/does-not-exist-123456`, { status: "handled" });
  ok("an unknown id is 404", r.status === 404, r.status);
  r = await owner.call("PATCH", `${CC}/signups/${biz.id}`, { status: "handled" }, { "x-vibin-admin-csrf": "wrong" });
  ok("a change without the right security token is refused (403)", r.status === 403, r.status);
  r = await owner.call("DELETE", `${CC}/signups/${person.id}`);
  ok("a person can be removed from the list (they asked, or it was a mistake)", r.status === 200 && !(await signups()).some((s) => s.id === person.id));
  r = await owner.call("DELETE", `${CC}/signups/${person.id}`);
  ok("removing twice is a 404", r.status === 404, r.status);
  const logged = await h.rows("SELECT action, meta FROM audit_log WHERE action LIKE 'signups.%'");
  ok("every change is in the logbook, and the logbook never holds the e-mail address", logged.some((l) => l.action === "signups.delete") && logged.some((l) => l.action === "signups.status") && logged.every((l) => !l.meta.includes("@")), logged);

  console.log("\n[10b] Invented advertisement tags cannot make the counter table grow without end");
  for (let i = 0; i < 215; i++) await raw("GET", `/?utm_source=bron${i}&utm_campaign=c${i}`);
  await h.sleep(2500);
  const combos = await h.rows("SELECT source, views FROM landing_daily");
  const other = combos.find((c) => c.source === "(overig)");
  ok("at most 200 different advertisements a day are kept (plus one 'overig' row)", combos.length <= 202 && combos.length >= 150, combos.length);
  ok("the rest is counted together as '(overig)', nothing is lost", !!other && Number(other.views) >= 5, other);

  console.log("\n[10c] Wiping a whole list");
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "business" });
  ok("it needs the word WISSEN (400)", r.status === 400, r.status);
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "business", confirm: "wissen" });
  ok("…exactly (400)", r.status === 400, r.status);
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "everything", confirm: "WISSEN" });
  ok("…and a known kind (400)", r.status === 400, r.status);
  r = await staff.call("POST", `${CC}/signups/purge`, { kind: "business", confirm: "WISSEN" });
  ok("a staff member with other rights cannot (403)", r.status === 403, r.status);
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "business", confirm: "WISSEN" }, { "x-vibin-admin-csrf": "wrong" });
  ok("not without the right security token either (403)", r.status === 403, r.status);
  const peopleBefore = (await signups()).filter((s) => s.kind === "user").length;
  const bizBefore = (await signups()).filter((s) => s.kind === "business").length;
  r = await owner.call("POST", `${CC}/signups/purge`, { kind: "business", confirm: "WISSEN" });
  const left = await signups();
  ok("wiping the companies removes only the companies", r.status === 200 && r.data.deleted === bizBefore && left.every((s) => s.kind === "user") && left.length === peopleBefore, r.data);
  const purged = await h.rows("SELECT meta FROM audit_log WHERE action = 'signups.purge'");
  ok("it is in the logbook with a count and no addresses", purged.length === 1 && /"deleted":\d+/.test(purged[0].meta) && !purged[0].meta.includes("@"), purged);

  console.log("\n[11] When the site is open again");
  await owner.call("PUT", `${CC}/settings`, { key: "maintenance_mode", value: "0" });
  let open = await raw("GET", "/");
  for (let i = 0; i < 25 && isLandingHtml(open.text); i++) {
    await h.sleep(1000);
    open = await raw("GET", "/");
  }
  ok("the landing page makes way for the app", open.status === 200 && open.text.includes('id="root"') && !isLandingHtml(open.text), open.status);
  r = await post({ kind: "user", email: "later@example.com" });
  ok("the sign-up route keeps working (200)", r.status === 200, r.status);
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
