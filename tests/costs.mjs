/**
 * Splitting costs, black box: what each member owes, paying back, who may see a bank account or remove something, guests,
 * and what stays when somebody leaves or deletes their account. Boots its own `wrangler dev` on :8981.
 */
import { createHarness } from "./helpers/harness.mjs";

const PORT = 8981;
const BASE = `http://127.0.0.1:${PORT}`;
const h = createHarness({ port: PORT });
const ok = h.ok;

/** A visitor of the website with its own cookies. */
function person() {
  const jar = new Map();
  const call = async (method, path, body) => {
    const head = { "content-type": "application/json", connection: "close" };
    if (jar.size) head.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET") head["x-vibin-csrf"] = jar.get("vibin_csrf") ?? "";
    const res = await fetch(`${BASE}/api${path}`, { method, headers: head, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, data, text };
  };
  return call;
}

async function account(name) {
  const api = person();
  const email = `${name.toLowerCase()}@test.local`;
  const r = await api("POST", "/auth/signup", { email, password: "supersecret123", displayName: name });
  if (r.status !== 201) throw new Error("signup failed " + r.text);
  api.id = r.data.user.id;
  api.email = email;
  return api;
}

const IBAN_KIM = "BE68 5390 0754 7034";
const IBAN_KIM_CLEAN = "BE68539007547034";

const costs = async (who, groupId) => (await who("GET", `/groups/${groupId}/expenses`)).data.costs;
/** transfers as "from>to:cents", by name */
const transfers = (c) => {
  const name = (id) => c.people.find((p) => p.id === id)?.name ?? "?";
  return c.transfers.map((t) => `${name(t.from)}>${name(t.to)}:${t.amountCents}`).sort().join(",");
};
const net = (c, who) => c.people.find((p) => p.id === who.id)?.netCents;

async function main() {
  await h.start();
  const sam = await account("Sam");
  const kim = await account("Kim");
  const eve = await account("Eve");
  const lou = await account("Lou");
  const tom = await account("Tom");
  const g = (await sam("POST", "/groups", { name: "Weekend" })).data.group;
  for (const m of [kim, eve, lou]) await m("POST", `/invites/${g.inviteCode}/join`, {});

  console.log("\n[1] Adding a cost");
  let r = await kim("POST", `/groups/${g.id}/expenses`, { title: "Pizza", amountCents: 3000, paidBy: kim.id, sharedWith: [sam.id, kim.id, eve.id] });
  ok("a member adds what they paid", r.status === 201 && r.data.costs.totalCents === 3000, r.data);
  let c = await costs(sam, g.id);
  ok("the balances are right to the cent", net(c, kim) === 2000 && net(c, sam) === -1000 && net(c, eve) === -1000 && net(c, lou) === 0, c.people);
  ok("two payments settle it", transfers(c) === "Eve>Kim:1000,Sam>Kim:1000", transfers(c));
  ok("your own share is shown", c.expenses[0].yourShareCents === 1000 && c.expenses[0].paidBy === kim.id && c.expenses[0].sharedWith.length === 3, c.expenses);
  ok("the group chat says so", (await sam("GET", `/groups/${g.id}/messages`)).data.messages.some((m) => m.body === "Kim added a cost: Pizza."));
  r = await sam("POST", `/groups/${g.id}/expenses`, { title: "Drankjes", amountCents: 100, paidBy: sam.id, sharedWith: [sam.id, kim.id, eve.id] });
  ok("an uneven amount still adds up", (await costs(sam, g.id)).people.reduce((n, p) => n + p.netCents, 0) === 0, r.data.costs.people);
  const drinks = r.data.costs.expenses.find((e) => e.title === "Drankjes").id;
  ok("and it can be removed by who added it", (await sam("DELETE", `/groups/${g.id}/expenses/${drinks}`)).status === 200);

  console.log("\n[2] Wrong input and outsiders");
  ok("an outsider sees nothing", (await tom("GET", `/groups/${g.id}/expenses`)).status === 403);
  ok("…and adds nothing", (await tom("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 1, paidBy: tom.id, sharedWith: [tom.id] })).status === 403);
  ok("someone outside the group cannot be charged", (await sam("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 100, paidBy: sam.id, sharedWith: [sam.id, tom.id] })).status === 400);
  ok("zero is not a cost", (await sam("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 0, paidBy: sam.id, sharedWith: [sam.id] })).status === 400);
  ok("neither is a fraction of a cent", (await sam("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 1.5, paidBy: sam.id, sharedWith: [sam.id] })).status === 400);
  ok("nor an absurd amount", (await sam("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 99_999_999, paidBy: sam.id, sharedWith: [sam.id] })).status === 400);
  ok("a cost needs a name", (await sam("POST", `/groups/${g.id}/expenses`, { title: "  ", amountCents: 100, paidBy: sam.id, sharedWith: [sam.id] })).status === 400);

  console.log("\n[3] Bank accounts");
  r = await kim("PUT", "/me/payout", { holderName: "Kim Peeters", iban: "BE68 5390 0754 7035" });
  ok("a wrong IBAN is refused", r.status === 400 && /IBAN/.test(r.data.message), r.data);
  r = await kim("PUT", "/me/payout", { holderName: "Kim Peeters", iban: IBAN_KIM });
  ok("a right one is saved", r.status === 200 && r.data.payout.iban === IBAN_KIM_CLEAN, r.data);
  const stored = h.rows(`SELECT iban_enc, holder_name FROM payout_accounts WHERE user_id = '${kim.id}'`)[0];
  ok("…encrypted in the database", stored && !stored.iban_enc.includes("BE68") && stored.holder_name === "Kim Peeters", stored);
  ok("…and shown back to yourself", (await kim("GET", "/me/payout")).data.payout.iban === IBAN_KIM_CLEAN);
  c = await costs(sam, g.id);
  ok("who owes you sees your account", c.payees[kim.id]?.iban === IBAN_KIM_CLEAN && c.payees[kim.id].holderName === "Kim Peeters", c.payees);
  ok("…the list says who has one", c.people.find((p) => p.id === kim.id).hasPayout === true && c.people.find((p) => p.id === eve.id).hasPayout === false);
  c = await costs(lou, g.id);
  ok("who owes you nothing does not", c.payees[kim.id] === undefined, c.payees);
  ok("you always see your own", (await costs(kim, g.id)).payees[kim.id]?.iban === IBAN_KIM_CLEAN);

  console.log("\n[4] Paying back");
  r = await eve("POST", `/groups/${g.id}/payments`, { from: sam.id, to: kim.id, amountCents: 1000 });
  ok("a third person cannot note your payment", r.status === 403, r.data);
  r = await sam("POST", `/groups/${g.id}/payments`, { from: sam.id, to: kim.id, amountCents: 1001 });
  ok("not more than is open", r.status === 400, r.data);
  r = await sam("POST", `/groups/${g.id}/payments`, { from: lou.id, to: sam.id, amountCents: 100 });
  ok("not a payment nobody owes", r.status === 400, r.data);
  r = await sam("POST", `/groups/${g.id}/payments`, { from: sam.id, to: kim.id, amountCents: 1000 });
  ok("the payer notes it", r.status === 201 && transfers(r.data.costs) === "Eve>Kim:1000", r.data);
  ok("…and no longer sees the account", r.data.costs.payees[kim.id] === undefined, r.data.costs.payees);
  ok("…it is in the list", r.data.costs.payments.length === 1 && r.data.costs.payments[0].canDelete === true);
  r = await kim("POST", `/groups/${g.id}/payments`, { from: eve.id, to: kim.id, amountCents: 400 });
  ok("the receiver notes part of it", r.status === 201 && transfers(r.data.costs) === "Eve>Kim:600", r.data);
  const part = r.data.costs.payments.find((p) => p.amountCents === 400).id;
  ok("…and can take it back", (await kim("DELETE", `/groups/${g.id}/payments/${part}`)).status === 200 && transfers(await costs(kim, g.id)) === "Eve>Kim:1000");

  console.log("\n[5] Who may remove a cost");
  const pizza = (await costs(eve, g.id)).expenses.find((e) => e.title === "Pizza").id;
  ok("someone else cannot", (await eve("DELETE", `/groups/${g.id}/expenses/${pizza}`)).status === 403);
  ok("…nor from another group", (await tom("DELETE", `/groups/${g.id}/expenses/${pizza}`)).status === 403);
  ok("the organiser may", (await costs(sam, g.id)).expenses.find((e) => e.id === pizza).canDelete === true);

  console.log("\n[6] A guest takes part");
  const guest = person();
  r = await guest("POST", `/public/invites/${g.inviteCode}/join`, { name: "Joke", acceptedTerms: true });
  ok("the guest joins", r.status === 201, r.data);
  const joke = (await guest("GET", "/auth/session")).data.user.id;
  r = await guest("POST", `/groups/${g.id}/expenses`, { title: "IJsjes", amountCents: 900, paidBy: joke, sharedWith: [joke, sam.id, eve.id] });
  ok("the guest adds a cost", r.status === 201, r.data);
  ok("…and fills in an account", (await guest("PUT", "/me/payout", { holderName: "Joke Maes", iban: "NL91ABNA0417164300" })).status === 200);
  ok("…who owes the guest sees it", (await costs(sam, g.id)).payees[joke]?.iban === "NL91ABNA0417164300");

  console.log("\n[7] Leaving and deleting");
  ok("Kim leaves", (await kim("POST", `/groups/${g.id}/leave`, {})).status === 200);
  c = await costs(sam, g.id);
  ok("what Kim is still owed stays", net(c, kim) === 1000 && c.people.find((p) => p.id === kim.id).current === false, c.people);
  ok("…but nobody can charge Kim again", (await sam("POST", `/groups/${g.id}/expenses`, { title: "X", amountCents: 100, paidBy: sam.id, sharedWith: [kim.id] })).status === 400);
  const del = await kim("POST", "/me/delete", { password: "supersecret123" });
  ok("Kim deletes the account", del.status === 200, del.data);
  ok("the bank account is gone", h.rows(`SELECT COUNT(*) AS n FROM payout_accounts WHERE user_id = '${kim.id}'`)[0].n === 0);
  c = await costs(sam, g.id);
  ok("the ledger stays whole, without a name", c.expenses.some((e) => e.title === "Pizza") && c.people.find((p) => p.id === kim.id)?.name === null && c.people.reduce((n, p) => n + p.netCents, 0) === 0, c.people);
  ok("…and no account is shown", c.payees[kim.id] === undefined);

  console.log("\n[8] A guest signs in to their account");
  const g2 = (await sam("POST", "/groups", { name: "Daguitstap" })).data.group;
  const guest2 = person();
  await guest2("POST", `/public/invites/${g2.inviteCode}/join`, { name: "Tom", acceptedTerms: true });
  const guestId = (await guest2("GET", "/auth/session")).data.user.id;
  await guest2("POST", `/groups/${g2.id}/expenses`, { title: "Treinkaartjes", amountCents: 2000, paidBy: guestId, sharedWith: [guestId, sam.id] });
  await guest2("PUT", "/me/payout", { holderName: "Tom Janssens", iban: IBAN_KIM });
  r = await guest2("POST", "/auth/login", { email: tom.email, password: "supersecret123" });
  ok("signed in", r.status === 200 && r.data.user.id === tom.id, r.data);
  c = await costs(tom, g2.id);
  ok("the cost and the account move along", c.expenses[0].paidBy === tom.id && net(c, tom) === 1000 && c.payees[tom.id]?.holderName === "Tom Janssens", c);

  console.log("\n[9] Your data");
  const data = (await tom("GET", "/me/export")).data;
  ok("the download has your account and costs", data.bankAccount?.iban === IBAN_KIM_CLEAN && data.costs?.some((x) => x.title === "Treinkaartjes"), data.costs);
  ok("removing the account", (await tom("DELETE", "/me/payout")).status === 200 && (await tom("GET", "/me/payout")).data.payout === null);
}

main()
  .catch((e) => {
    console.error(e);
    ok("the test ran to the end", false, String(e?.stack ?? e));
  })
  .finally(() => h.finish());
