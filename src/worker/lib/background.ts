import type { Context } from "hono";

/** Run a job after the answer has been sent (or simply let it run where there is no execution context, such as a test). Never throws and never fails the request. */
export function afterResponse(c: Context, job: Promise<unknown>): void {
  const safe = job.catch((e) => console.error("background job failed", e instanceof Error ? e.message : String(e)));
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    void safe;
  }
}
