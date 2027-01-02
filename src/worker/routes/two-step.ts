/**
 * Your own two-step verification (/api/me/two-step): switch it on or off and get new reserve codes. Signing in with it is
 * POST /api/auth/two-step. The rules are in lib/two-step.ts.
 */
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb, type DB } from "../db/client";
import { users } from "../db/schema";
import { confirmOwner, requestMailLang } from "../lib/accounts";
import { hasEncryptionKey } from "../lib/crypto-box";
import { sendEmail, twoStepMail } from "../lib/email";
import { AppError, badRequest, conflict, notFound } from "../lib/errors";
import { rateLimit } from "../lib/ratelimit";
import { destroyAllSessions } from "../lib/session";
import { checkTwoStepCode, enableTwoStep, newReserveCodes, removeTwoStep, reserveCodesLeft, startTwoStep, twoStepSince } from "../lib/two-step";
import { parseBody } from "../lib/validate";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const codeBody = z.object({ code: z.string().trim().min(6).max(30) });

const userOf = async (db: DB, userId: string) => {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw notFound();
  return user;
};

const status = async (db: DB, userId: string) => {
  const since = await twoStepSince(db, userId);
  return { on: since != null, since, codesLeft: since == null ? 0 : await reserveCodesLeft(db, userId) };
};

app.get("/", async (c) => {
  const db = createDb(c.env);
  const userId = c.get("userId")!;
  const user = await userOf(db, userId);
  return c.json({ ...(await status(db, userId)), emailConfirmed: user.emailVerifiedAt != null });
});

/** Step 1: a secret for the authenticator app. Asks for the password (or a mailed code) first: switching it on can lock someone out. */
app.post("/setup", async (c) => {
  const userId = c.get("userId")!;
  await rateLimit(c.env, "two-step-setup", userId, 10, 3600);
  const body = await parseBody(c, z.object({ password: z.string().max(200).optional(), code: z.string().max(10).optional() }));
  if (!hasEncryptionKey(c.env)) throw new AppError(503, "unavailable", "Two-step verification is not available right now.");
  const db = createDb(c.env);
  const user = await userOf(db, userId);
  // otherwise somebody could sign up with a stranger's address and lock them out of it for good
  if (user.emailVerifiedAt == null) throw new AppError(403, "email_unconfirmed", "Confirm your e-mail address first.");
  if (await twoStepSince(db, userId)) throw conflict("Two-step verification is already on.");
  await confirmOwner(c, db, user, body);
  return c.json(await startTwoStep(c.env, db, userId, user.email));
});

/** Step 2: the first code from the app switches it on. Other devices are signed out. */
app.post("/enable", async (c) => {
  const userId = c.get("userId")!;
  await rateLimit(c.env, "two-step-enable", userId, 10, 10 * 60);
  const { code } = await parseBody(c, codeBody);
  const db = createDb(c.env);
  const codes = await enableTwoStep(c.env, db, userId, code);
  if (!codes) throw badRequest("That code is not right.");
  await destroyAllSessions(c.env, userId, c.get("sessionId") ?? undefined);
  const user = await userOf(db, userId);
  await sendEmail(c.env, { to: user.email, ...twoStepMail("on", requestMailLang(c, user.lang)) });
  return c.json({ codes, ...(await status(db, userId)) });
});

/** A code from the app (or a reserve code): what switching it off and new reserve codes ask for. */
async function requireSecondStep(env: Env, db: DB, userId: string, code: string): Promise<void> {
  await rateLimit(env, "two-step-try", userId, 10, 15 * 60);
  if (!(await checkTwoStepCode(env, db, userId, code))) throw badRequest("That code is not right.");
}

app.post("/codes", async (c) => {
  const userId = c.get("userId")!;
  const { code } = await parseBody(c, codeBody);
  const db = createDb(c.env);
  await requireSecondStep(c.env, db, userId, code);
  const codes = await newReserveCodes(db, userId);
  return c.json({ codes, ...(await status(db, userId)) });
});

app.post("/disable", async (c) => {
  const userId = c.get("userId")!;
  const { code } = await parseBody(c, codeBody);
  const db = createDb(c.env);
  await requireSecondStep(c.env, db, userId, code);
  await removeTwoStep(db, userId);
  const user = await userOf(db, userId);
  await sendEmail(c.env, { to: user.email, ...twoStepMail("off", requestMailLang(c, user.lang)) });
  return c.json(await status(db, userId));
});

export default app;
