import { describe, expect, it } from "vitest";
import { liveState } from "./live-state";

const NOW = 1_800_000_000;
const head = (ago: number) => ({ sha: "new", at: NOW - ago });
const run = (status: string, conclusion: string | null) => [{ sha: "new", status, conclusion }];

describe("is the newest version live?", () => {
  it("says so when the live commit is the newest", () => {
    expect(liveState({ liveSha: "new", head: head(5000), runs: null, now: NOW })).toBe("current");
  });
  it("cannot tell without a live version or without the history", () => {
    expect(liveState({ liveSha: null, head: head(5), runs: [], now: NOW })).toBe("unknown");
    expect(liveState({ liveSha: "old", head: null, runs: [], now: NOW })).toBe("unknown");
  });
  it("is on its way while its run is busy, however long it takes", () => {
    expect(liveState({ liveSha: "old", head: head(3600), runs: run("in_progress", null), now: NOW })).toBe("rolling_out");
    expect(liveState({ liveSha: "old", head: head(10), runs: run("queued", null), now: NOW })).toBe("rolling_out");
  });
  it("failed when its run did not succeed", () => {
    for (const c of ["failure", "cancelled", "timed_out"]) expect(liveState({ liveSha: "old", head: head(60), runs: run("completed", c), now: NOW })).toBe("failed");
  });
  it("without a run: on its way just after the change, behind later", () => {
    expect(liveState({ liveSha: "old", head: head(60), runs: null, now: NOW })).toBe("rolling_out");
    expect(liveState({ liveSha: "old", head: head(3600), runs: [], now: NOW })).toBe("behind");
    expect(liveState({ liveSha: "old", head: head(3600), runs: run("completed", "success"), now: NOW })).toBe("behind");
  });
});
