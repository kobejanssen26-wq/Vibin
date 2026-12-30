import { eq } from "drizzle-orm";
import type { Env } from "../env";
import { createDb } from "../db/client";
import { systemSettings } from "../db/schema";

export const SETTINGS = {
  ownerSetupCompletedAt: "owner_setup_completed_at",
  maintenanceMode: "maintenance_mode",
  maintenanceMessage: "maintenance_message",
  /** Salted hash of the "binnenkort" preview access code (see lib/preview-access.ts). Never the code itself. */
  previewAccessCode: "preview_access_code",
  /** The owner's own file-access rules, as JSON (see lib/file-access.ts). Absent = the strict defaults only. */
  fileAccessRules: "file_access_rules",
  /** "0" switches the sign-up welcome mail off (anything else, or absent = on). See lib/signup-mail.ts. */
  signupWelcomeMail: "signup_welcome_mail",
  /** The owner's milestone lists per metric, as JSON (see lib/milestones.ts). Absent = the defaults. */
  milestoneRules: "milestone_rules",
  /** How many points each thing earns, as JSON (see lib/points.ts). Absent = the defaults in shared/rewards.ts. */
  pointsRules: "points_rules",
  /** "0" stops every notification mail (match, deadline, plan …). Sign-in mails are not affected. */
  notificationMails: "notification_mails",
  /** The site's Web Push key pair, sealed (see lib/webpush.ts). */
  vapidKeys: "web_push_keys",
} as const;

export async function getSetting(
  env: Env,
  key: string,
): Promise<string | null> {
  const db = createDb(env);
  const row = await db.query.systemSettings.findFirst({
    where: eq(systemSettings.key, key),
  });
  return row?.value ?? null;
}

export async function setSetting(
  env: Env,
  key: string,
  value: string,
  updatedBy: string | null,
): Promise<void> {
  const db = createDb(env);
  const nowS = Math.floor(Date.now() / 1000);
  await db
    .insert(systemSettings)
    .values({ key, value, updatedAt: nowS, updatedBy })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, updatedAt: nowS, updatedBy },
    });
}

export async function isOwnerSetupComplete(env: Env): Promise<boolean> {
  return (await getSetting(env, SETTINGS.ownerSetupCompletedAt)) != null;
}

export async function isMaintenanceMode(env: Env): Promise<boolean> {
  return (await getSetting(env, SETTINGS.maintenanceMode)) === "1";
}
