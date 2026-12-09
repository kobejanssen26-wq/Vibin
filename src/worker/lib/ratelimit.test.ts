import { describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import { rateLimit } from "./ratelimit";

/** Minimal in-memory KV with switchable failures. */
function fakeEnv(opts: { failGet?: boolean; failPut?: boolean; appEnv?: string } = {}) {
  const store = new Map<string, string>();
  const KV = {
    get: vi.fn(async (k: string) => {
      if (opts.failGet) throw new Error("KV get failed");
      return store.get(k) ?? null;
    }),
    put: vi.fn(async (k: string, v: string) => {
      if (opts.failPut) throw new Error("KV put limit exceeded");
      store.set(k, v);
    }),
  };
  return { env: { APP_ENV: opts.appEnv ?? "production", KV } as unknown as Env, KV };
}

describe("rateLimit", () => {
  it("counts requests and blocks once the limit is reached", async () => {
    const { env } = fakeEnv();
    await rateLimit(env, "login", "1.2.3.4", 2, 60);
    await rateLimit(env, "login", "1.2.3.4", 2, 60);
    await expect(rateLimit(env, "login", "1.2.3.4", 2, 60)).rejects.toThrow();
  });
  it("keeps separate buckets per key", async () => {
    const { env } = fakeEnv();
    await rateLimit(env, "login", "a", 1, 60);
    await expect(rateLimit(env, "login", "b", 1, 60)).resolves.toBeUndefined();
  });
  it("is disabled in development", async () => {
    const { env, KV } = fakeEnv({ appEnv: "development" });
    await rateLimit(env, "login", "a", 1, 60);
    await rateLimit(env, "login", "a", 1, 60);
    expect(KV.get).not.toHaveBeenCalled();
  });
  it("lets the first requests through when KV reads fail (outage or exhausted quota)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { env } = fakeEnv({ failGet: true });
    await expect(rateLimit(env, "login", "kv-read-down", 1, 60)).resolves.toBeUndefined();
  });
  it("lets the first requests through when KV writes fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { env } = fakeEnv({ failPut: true });
    await expect(rateLimit(env, "login", "kv-write-down", 1, 60)).resolves.toBeUndefined();
  });
  it("still limits (in memory) while KV reads are down — an outage is not a free pass for brute force", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { env } = fakeEnv({ failGet: true });
    await rateLimit(env, "admin-login-email", "victim@example.com", 3, 600);
    await rateLimit(env, "admin-login-email", "victim@example.com", 3, 600);
    await rateLimit(env, "admin-login-email", "victim@example.com", 3, 600);
    await expect(rateLimit(env, "admin-login-email", "victim@example.com", 3, 600)).rejects.toThrow();
    // …but another key is unaffected
    await expect(rateLimit(env, "admin-login-email", "someone-else@example.com", 3, 600)).resolves.toBeUndefined();
  });
  it("still limits (in memory) while KV writes are down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { env } = fakeEnv({ failPut: true });
    await rateLimit(env, "invite", "mem-write-key", 2, 600);
    await rateLimit(env, "invite", "mem-write-key", 2, 600);
    await expect(rateLimit(env, "invite", "mem-write-key", 2, 600)).rejects.toThrow();
  });
});
