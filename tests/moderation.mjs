/**
 * Reporting and moderation (EU Digital Services Act, art. 16 and 17), on a throw-away local copy (never production):
 *
 *   node tests/moderation.mjs
 *
 * [1] a report: the reporter gets a receipt, only the right staff can act
 * [2] removing a reported chat message: gone from the chat and from notifications, the author gets the reason and how to disagree
 * [3] the reporter hears the decision (also a "nothing wrong" one)
 * [4] a suspended account is locked out, and the team log has it
 */
import { createHarness, CC, PW } from "./helpers/harness.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8906) });
const { ok } = h;

/** A normal app user: cookies plus the app's own anti-forgery header. */
async function appUser(email, displayName) {
  const c = new h.Client();
  const call = (method, p, body) => c.call(method, p, body, method === "GET" ? {} : { "x-vibin-csrf": c.jar.get("vibin_csrf") ?? "" });
  const r = await call("POST", "/api/auth/signup", { email, password: PW, displayName });
  if (r.status !== 201) throw new Error(`signup ${email}: ${r.text}`);
  return { call, id: r.data.user.id };
}

const notes = async (u) => (await u.call("GET", "/api/me/notifications")).data?.notifications ?? [];
const chat = async (u, groupId) => (await u.call("GET", `/api/groups/${groupId}/messages`)).data?.messages ?? [];

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const helper = await h.joinViaInvite(owner, "helper@test.local", ["catalogue"], "Helper");

  const anna = await appUser("anna@test.local", "Anna");
  const ben = await appUser("ben@test.local", "Ben");
  const group = (await anna.call("POST", "/api/groups", { name: "Friday" })).data.group;
  const invite = (await anna.call("GET", `/api/groups/${group.id}`)).data.group.inviteCode;
  await ben.call("POST", `/api/invites/${invite}/join`, {});
  const text = "Nobody likes you, just leave this group";
  await ben.call("POST", `/api/groups/${group.id}/messages`, { body: text });
  const message = (await chat(anna, group.id)).find((m) => m.body === text);

  console.log("\n[1] A report");
  let r = await anna.call("POST", "/api/reports", { targetType: "message", targetId: message.id, reason: "harassment", detail: "again" });
  ok("a member reports another member's chat message", r.status === 201, r.text.slice(0, 160));
  ok("…and gets a receipt", (await notes(anna)).some((n) => n.title === "We received your report"), await notes(anna));
  const reportId = (await owner.call("GET", `${CC}/reports`)).data.reports?.[0]?.id ?? h.rows("SELECT id FROM reports")[0].id;
  r = await helper.call("POST", `${CC}/reports/${reportId}/remove-message`);
  ok("a team member without the support right cannot remove it", r.status === 403, [r.status, r.text.slice(0, 120)]);

  console.log("\n[2] Removing the message");
  r = await owner.call("POST", `${CC}/reports/${reportId}/remove-message`);
  ok("the owner removes it", r.status === 200, r.text.slice(0, 160));
  const after = (await chat(anna, group.id)).find((m) => m.id === message.id);
  ok("the chat shows that it was removed, not the text", after.body === "Message removed by VIBIN" && after.meta.removed === true, after);
  ok("…and the old notifications no longer carry the text", !(await notes(anna)).some((n) => n.body.includes("Nobody likes you")), await notes(anna));
  const told = (await notes(ben)).find((n) => n.title === "We removed one of your chat messages");
  ok("the author gets the reason, which message, the ground, that a person decided and how to disagree", !!told && /harassment or bullying/.test(told.body) && /Nobody likes you/.test(told.body) && /vibin\.be\/terms/.test(told.body) && /person/.test(told.body) && /6 months/.test(told.body) && /court/.test(told.body), told);
  ok("the reporter hears the decision, with how to disagree", (await notes(anna)).some((n) => n.title === "Your report has been handled" && /took the steps/.test(n.body) && /6 months/.test(n.body)), await notes(anna));
  r = await owner.call("GET", `${CC}/reports/${reportId}`);
  ok("the report is resolved", r.data.report.status === "resolved", r.data.report);
  ok("the team log has the removal with the original text", h.rows("SELECT meta FROM audit_log WHERE action = 'message.removed'")[0]?.meta.includes("Nobody likes you"));
  r = await owner.call("POST", `${CC}/reports/${reportId}/remove-message`);
  ok("it cannot be removed twice", r.status === 400, [r.status, r.text.slice(0, 120)]);

  console.log("\n[3] A dismissed report");
  await anna.call("POST", "/api/reports", { targetType: "group", targetId: group.id, reason: "other", detail: "" });
  const second = h.rows(`SELECT id FROM reports WHERE target_type = 'group'`)[0].id;
  r = await owner.call("POST", `${CC}/reports/${second}/remove-message`);
  ok("only a reported message can be removed that way", r.status === 400, [r.status, r.text.slice(0, 120)]);
  const before = (await notes(anna)).filter((n) => n.title === "Your report has been handled").length;
  await owner.call("PATCH", `${CC}/reports/${second}`, { status: "reviewing" });
  ok("looking into it does not send anything yet", (await notes(anna)).filter((n) => n.title === "Your report has been handled").length === before);
  await owner.call("PATCH", `${CC}/reports/${second}`, { status: "dismissed" });
  ok("a dismissal is told too", (await notes(anna)).some((n) => /doesn't break our rules/.test(n.body)), await notes(anna));
  await owner.call("PATCH", `${CC}/reports/${second}`, { status: "dismissed" });
  ok("…only once", (await notes(anna)).filter((n) => n.title === "Your report has been handled").length === before + 1);
  r = await owner.call("PATCH", `${CC}/reports/nope`, { status: "resolved" });
  ok("an unknown report is a 404", r.status === 404, r.status);

  console.log("\n[4] Suspending an account");
  r = await owner.call("POST", `${CC}/users/${ben.id}/status`, { status: "suspended" });
  ok("a reason is required", r.status === 400, r.status);
  r = await owner.call("POST", `${CC}/users/${ben.id}/status`, { status: "suspended", reason: "Repeated harassment in a group chat." });
  ok("the owner suspends the account", r.status === 200, r.text.slice(0, 160));
  ok("…which is signed out at once", (await ben.call("GET", "/api/me")).status === 401);
  ok("…and in the log", h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'user.suspended'")[0].n === 1);
  r = await owner.call("POST", `${CC}/users/${ben.id}/status`, { status: "active" });
  ok("it can be switched back on", r.status === 200 && h.rows(`SELECT status FROM users WHERE id = '${ben.id}'`)[0].status === "active", r.text.slice(0, 120));
}

main()
  .catch((e) => {
    console.error(e);
    ok("the suite ran to the end", false, String(e));
  })
  .finally(() => h.finish());
