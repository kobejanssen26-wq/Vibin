/**
 * Splitting costs in a group: who paid what for whom, what was paid back and who still owes whom. The bank account somebody
 * wants to be paid on is kept encrypted and only handed to members who owe them; the browser turns it into a payment QR.
 * VIBIN moves no money.
 */
import { Hono } from "hono";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb, type DB } from "../db/client";
import { groupExpenseShares, groupExpenses, groupMembers, groupPayments, payoutAccounts, profiles } from "../db/schema";
import { requireGroupMember, type GroupAccess } from "../lib/access";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { newId } from "../lib/id";
import { censor } from "../lib/profanity";
import { chunk, rowsPerInsert } from "../lib/chunk";
import { rateLimit } from "../lib/ratelimit";
import { systemMessage } from "../lib/notify";
import { track } from "../lib/analytics";
import { avatarUrl } from "../lib/dto";
import { readPayout } from "../lib/payout";
import { MAX_EXPENSE_CENTS, netBalances, settleUp, splitEqually, type Share } from "@shared/money";
import type { CostPersonDTO, CostsDTO, PayoutDTO } from "@shared/types";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();
const uid = (c: { get: (k: "userId") => string | undefined }) => c.get("userId")!;

/** A group outing needs a handful; this only stops a runaway script. */
const MAX_ENTRIES = 500;

const id = z.string().min(1).max(40);

/** Everything in a group's ledger, as one member sees it. */
async function costsFor(db: DB, env: Env, access: GroupAccess, viewerId: string): Promise<CostsDTO> {
  const groupId = access.group.id;
  const [expenses, shares, payments, members] = await Promise.all([
    db.select().from(groupExpenses).where(eq(groupExpenses.groupId, groupId)).orderBy(desc(groupExpenses.createdAt), desc(groupExpenses.id)),
    db
      .select({ expenseId: groupExpenseShares.expenseId, userId: groupExpenseShares.userId, shareCents: groupExpenseShares.shareCents })
      .from(groupExpenseShares)
      .innerJoin(groupExpenses, eq(groupExpenses.id, groupExpenseShares.expenseId))
      .where(eq(groupExpenses.groupId, groupId)),
    db.select().from(groupPayments).where(eq(groupPayments.groupId, groupId)).orderBy(desc(groupPayments.createdAt), desc(groupPayments.id)),
    db.select({ userId: groupMembers.userId, status: groupMembers.status }).from(groupMembers).where(eq(groupMembers.groupId, groupId)),
  ]);
  const sharesOf = new Map<string, Share[]>();
  for (const s of shares) sharesOf.set(s.expenseId, [...(sharesOf.get(s.expenseId) ?? []), { userId: s.userId, shareCents: s.shareCents }]);

  const current = new Set(members.filter((m) => m.status === "active" || m.status === "inactive").map((m) => m.userId));
  const ids = [
    ...new Set([
      ...current,
      ...expenses.map((e) => e.paidBy),
      ...shares.map((s) => s.userId),
      ...payments.flatMap((p) => [p.fromUser, p.toUser]),
    ]),
  ];
  const names = new Map<string, { displayName: string; avatarKey: string | null }>();
  const withAccount = new Set<string>();
  for (const part of chunk(ids, 80)) {
    const [rows, accounts] = await Promise.all([
      db.select({ userId: profiles.userId, displayName: profiles.displayName, avatarKey: profiles.avatarKey }).from(profiles).where(inArray(profiles.userId, part)),
      db.select({ userId: payoutAccounts.userId }).from(payoutAccounts).where(inArray(payoutAccounts.userId, part)),
    ]);
    for (const r of rows) names.set(r.userId, r);
    for (const a of accounts) withAccount.add(a.userId);
  }

  const net = netBalances(
    expenses.map((e) => ({ paidBy: e.paidBy, amountCents: e.amountCents, shares: sharesOf.get(e.id) ?? [] })),
    payments.map((p) => ({ from: p.fromUser, to: p.toUser, amountCents: p.amountCents })),
  );
  const transfers = settleUp(net);

  // bank details: for the people you owe (so you can pay them) and your own (so you can show your QR)
  const payees: Record<string, PayoutDTO> = {};
  for (const who of new Set([viewerId, ...transfers.filter((t) => t.from === viewerId).map((t) => t.to)])) {
    const account = withAccount.has(who) ? await readPayout(db, env, who) : null;
    if (account) payees[who] = account;
  }

  const people: CostPersonDTO[] = ids.map((who) => {
    const p = names.get(who);
    return {
      id: who,
      name: p?.displayName ?? null,
      avatarUrl: avatarUrl(p?.avatarKey ?? null),
      netCents: net.get(who) ?? 0,
      hasPayout: withAccount.has(who),
      isYou: who === viewerId,
      current: current.has(who),
    };
  });
  people.sort((a, b) => Number(b.isYou) - Number(a.isYou) || (a.name ?? "~").localeCompare(b.name ?? "~"));

  return {
    groupName: access.group.name,
    totalCents: expenses.reduce((n, e) => n + e.amountCents, 0),
    expenses: expenses.map((e) => {
      const parts = sharesOf.get(e.id) ?? [];
      return {
        id: e.id,
        title: e.title,
        amountCents: e.amountCents,
        paidBy: e.paidBy,
        sharedWith: parts.map((s) => s.userId),
        yourShareCents: parts.find((s) => s.userId === viewerId)?.shareCents ?? 0,
        createdAt: e.createdAt,
        canDelete: access.isCreator || e.createdBy === viewerId || e.paidBy === viewerId,
      };
    }),
    payments: payments.map((p) => ({
      id: p.id,
      from: p.fromUser,
      to: p.toUser,
      amountCents: p.amountCents,
      createdAt: p.createdAt,
      canDelete: access.isCreator || p.createdBy === viewerId || p.fromUser === viewerId || p.toUser === viewerId,
    })),
    people,
    transfers,
    payees,
    isCreator: access.isCreator,
  };
}

/** The ids that are in the group now. */
async function currentMembers(db: DB, groupId: string): Promise<Set<string>> {
  const rows = await db
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), inArray(groupMembers.status, ["active", "inactive"])));
  return new Set(rows.map((r) => r.userId));
}

const entries = async (db: DB, groupId: string) => {
  const [e, p] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(groupExpenses).where(eq(groupExpenses.groupId, groupId)),
    db.select({ n: sql<number>`count(*)` }).from(groupPayments).where(eq(groupPayments.groupId, groupId)),
  ]);
  return (e[0]?.n ?? 0) + (p[0]?.n ?? 0);
};

app.get("/:id/expenses", async (c) => {
  const db = createDb(c.env);
  const access = await requireGroupMember(db, c.req.param("id"), uid(c));
  return c.json({ costs: await costsFor(db, c.env, access, uid(c)) });
});

app.post("/:id/expenses", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const userId = uid(c);
  const access = await requireGroupMember(db, groupId, userId);
  const body = await parseBody(
    c,
    z.object({
      title: z.string().trim().min(1).max(80),
      amountCents: z.number().int().min(1).max(MAX_EXPENSE_CENTS),
      paidBy: id,
      sharedWith: z.array(id).min(1).max(100),
    }),
  );
  const members = await currentMembers(db, groupId);
  if (!members.has(body.paidBy) || !body.sharedWith.every((who) => members.has(who))) throw badRequest("Pick people who are in the group.");
  await rateLimit(c.env, "expense", userId, 60, 10 * 60);
  if ((await entries(db, groupId)) >= MAX_ENTRIES) throw badRequest("This group has a lot of costs already. Remove some first.");

  const expenseId = newId();
  const title = censor(body.title).clean;
  const shareRows = splitEqually(body.amountCents, body.sharedWith).map((s) => ({ expenseId, userId: s.userId, shareCents: s.shareCents }));
  await db.batch([
    db.insert(groupExpenses).values({ id: expenseId, groupId, createdBy: userId, paidBy: body.paidBy, title, amountCents: body.amountCents }),
    ...chunk(shareRows, rowsPerInsert(3)).map((rows) => db.insert(groupExpenseShares).values(rows)),
  ]);
  const me = await db.query.profiles.findFirst({ where: eq(profiles.userId, userId), columns: { displayName: true } });
  await systemMessage(db, groupId, `${me?.displayName ?? "Someone"} added a cost: ${title}.`);
  track(c, "expense_added", { groupId });
  return c.json({ costs: await costsFor(db, c.env, access, userId) }, 201);
});

app.delete("/:id/expenses/:expenseId", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const userId = uid(c);
  const access = await requireGroupMember(db, groupId, userId);
  const row = await db.query.groupExpenses.findFirst({ where: and(eq(groupExpenses.id, c.req.param("expenseId")), eq(groupExpenses.groupId, groupId)) });
  if (!row) throw notFound("That cost no longer exists.");
  if (!access.isCreator && row.createdBy !== userId && row.paidBy !== userId) throw forbidden("Only who added or paid it, or the organiser, can remove this.");
  await db.batch([db.delete(groupExpenseShares).where(eq(groupExpenseShares.expenseId, row.id)), db.delete(groupExpenses).where(eq(groupExpenses.id, row.id))]);
  return c.json({ costs: await costsFor(db, c.env, access, userId) });
});

/** "I paid this back" (or "I got it"): noted by hand, the money itself goes from bank to bank. */
app.post("/:id/payments", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const userId = uid(c);
  const access = await requireGroupMember(db, groupId, userId);
  const body = await parseBody(c, z.object({ from: id, to: id, amountCents: z.number().int().min(1).max(MAX_EXPENSE_CENTS) }));
  if (body.from === body.to) throw badRequest("Pick two different people.");
  if (body.from !== userId && body.to !== userId && !access.isCreator) throw forbidden("Only the two people or the organiser can note this payment.");
  // only a payment that is still open: nobody can put money on someone who owes nothing
  const before = await costsFor(db, c.env, access, userId);
  const open = before.transfers.find((t) => t.from === body.from && t.to === body.to);
  if (!open || body.amountCents > open.amountCents) throw badRequest("That payment isn't open any more. Refresh the page.");
  if ((await entries(db, groupId)) >= MAX_ENTRIES) throw badRequest("This group has a lot of costs already. Remove some first.");

  await db.insert(groupPayments).values({ id: newId(), groupId, fromUser: body.from, toUser: body.to, amountCents: body.amountCents, createdBy: userId });
  track(c, "payment_marked", { groupId });
  return c.json({ costs: await costsFor(db, c.env, access, userId) }, 201);
});

app.delete("/:id/payments/:paymentId", async (c) => {
  const db = createDb(c.env);
  const groupId = c.req.param("id");
  const userId = uid(c);
  const access = await requireGroupMember(db, groupId, userId);
  const row = await db.query.groupPayments.findFirst({ where: and(eq(groupPayments.id, c.req.param("paymentId")), eq(groupPayments.groupId, groupId)) });
  if (!row) throw notFound("That cost no longer exists.");
  if (!access.isCreator && row.createdBy !== userId && row.fromUser !== userId && row.toUser !== userId) {
    throw forbidden("Only who added or paid it, or the organiser, can remove this.");
  }
  await db.delete(groupPayments).where(eq(groupPayments.id, row.id));
  return c.json({ costs: await costsFor(db, c.env, access, userId) });
});

export default app;
