import { Hono } from "hono";
import { z } from "zod";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { reports } from "../db/schema";
import { parseBody } from "../lib/validate";
import { newId } from "../lib/id";
import { rateLimit } from "../lib/ratelimit";
import { notifyUsers } from "../lib/notify";
import { sendEmail } from "../lib/email";
import { reportReceivedNotice } from "../lib/moderation";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const uid = (c: { get: (k: "userId") => string | null }) => c.get("userId")!;

app.post("/", async (c) => {
  await rateLimit(c.env, "report", uid(c), 20, 3600);
  const body = await parseBody(
    c,
    z.object({
      targetType: z.enum(["activity", "group", "member", "message", "review"]),
      targetId: z.string().min(1).max(64),
      reason: z.enum(["inappropriate", "harassment", "spam", "incorrect_info", "other"]),
      detail: z.string().trim().max(1000).default(""),
    }),
  );
  const db = createDb(c.env);
  const id = newId();
  await db.insert(reports).values({
    id,
    reporterId: uid(c),
    targetType: body.targetType,
    targetId: body.targetId,
    reason: body.reason,
    detail: body.detail,
    status: "open",
    createdAt: Math.floor(Date.now() / 1000),
  });
  // A receipt for the person who reports, and a heads-up so the team acts in time. Neither may fail the report itself.
  try {
    await notifyUsers(db, [uid(c)], reportReceivedNotice());
    await sendEmail(c.env, {
      to: c.env.SUPPORT_EMAIL || c.env.EMAIL_FROM || "hello@vibin.be",
      subject: `[VIBIN report] ${body.reason} (${body.targetType})`,
      text: `Somebody reported a ${body.targetType} for "${body.reason}".\n\nOpen it in the Command Center: ${c.env.APP_URL ?? ""}/admin/reports/${id}`,
    });
  } catch (err) {
    console.error("report follow-up failed", err instanceof Error ? err.message : String(err));
  }
  return c.json({ ok: true, message: "Thanks, our team will take a look." }, 201);
});

export default app;
