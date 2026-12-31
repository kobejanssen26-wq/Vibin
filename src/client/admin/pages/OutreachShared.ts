
import { t } from "../i18n";export const VERIFY_LABEL: Record<string, string> = {
  checked: t("Checked"),
  uncertain: t("Uncertain"),
  unverified: t("Unverified"),
};
export const VERIFY_TONE: Record<string, string> = { checked: "green", uncertain: "amber", unverified: "slate" };
export const MSG_LABEL: Record<string, string> = {
  draft: t("Ready for check"),
  approved: t("Approved"),
  queued: t("Queued"),
  sending: t("Being sent"),
  sent: t("Sent out"),
  failed: t("Error"),
  cancelled: t("Cancelled"),
};
export const MSG_TONE: Record<string, string> = {
  draft: "blue",
  approved: "lime",
  queued: "lime",
  sending: "amber",
  sent: "green",
  failed: "red",
  cancelled: "slate",
};
