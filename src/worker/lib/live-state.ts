/**
 * Admin → Developer → What is live: is the newest version of the site the one that is running?
 *
 *   current      the newest change is live
 *   rolling_out  it is on its way (tests and roll-out take about 12 minutes)
 *   failed       its roll-out did not succeed, so the previous version is still live
 *   behind       it is not live and nothing is busy
 *   unknown      the live version can't be told (a roll-out from before this was recorded, or no access to GitHub)
 */
export type LiveState = "current" | "rolling_out" | "failed" | "behind" | "unknown";

/** A roll-out of about 12 minutes, with room to spare. */
const ROLLOUT_SECONDS = 20 * 60;

export function liveState(input: {
  liveSha: string | null;
  head: { sha: string; at: number } | null;
  /** The roll-out runs, newest first; null when they can't be read. */
  runs: { sha: string; status: string; conclusion: string | null }[] | null;
  now: number;
}): LiveState {
  const { liveSha, head, runs, now } = input;
  if (!liveSha || !head) return "unknown";
  if (liveSha === head.sha) return "current";
  const run = runs?.find((r) => r.sha === head.sha);
  if (run && run.status !== "completed") return "rolling_out";
  if (run && run.conclusion && run.conclusion !== "success" && run.conclusion !== "skipped") return "failed";
  // just pushed, or the run went well and the new version is still spreading
  return now - head.at < ROLLOUT_SECONDS ? "rolling_out" : "behind";
}
