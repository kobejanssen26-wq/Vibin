import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";

// destroyAllSessions also revokes the user's admin-panel sessions in D1; the KV logic is what is under test here.
const revoked: unknown[] = [];
vi.mock("../db/client", () => ({
  createDb: () => ({
    update: () => ({
      set: (v: unknown) => ({
        where: async () => {
          revoked.push(v);
        },
      }),
    }),
  }),
}));

import { createSession, destroyAllSessions, destroySession, getSession, touchSession, trackUserSession } from "./session";

/** In-memory KV with list(prefix) and a tiny page size, so pagination is exercised too. */
function fakeEnv() {
  const store = new Map<string, string>();
  const KV = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
    list: async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
      const all = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = cursor ? Number(cursor) : 0;
      const page = all.slice(from, from + 2);
      const done = from + 2 >= all.length;
      return { keys: page.map((name) => ({ name })), list_complete: done, cursor: done ? undefined : String(from + 2) };
    },
  };
  return { env: { KV, SESSION_INACTIVITY_DAYS: "14" } as unknown as Env, store };
}

async function login(env: Env, userId: string) {
  const { sessionId } = await createSession(env, userId, "test");
  await trackUserSession(env, userId, sessionId);
  return sessionId;
}

describe("session index", () => {
  beforeEach(() => {
    revoked.length = 0;
  });

  it("destroyAllSessions ends every session of that user — and only that user's", async () => {
    const { env } = fakeEnv();
    const mine = [await login(env, "u1"), await login(env, "u1"), await login(env, "u1"), await login(env, "u1"), await login(env, "u1")];
    const other = await login(env, "u2");
    await destroyAllSessions(env, "u1");
    for (const sid of mine) expect(await getSession(env, sid), sid).toBeNull();
    expect(await getSession(env, other)).not.toBeNull();
    expect(revoked.length).toBe(1); // the admin sessions of u1 were revoked too
  });

  it("keeps the session that is making the request when asked to", async () => {
    const { env } = fakeEnv();
    const keep = await login(env, "u1");
    const gone = await login(env, "u1");
    await destroyAllSessions(env, "u1", keep);
    expect(await getSession(env, keep)).not.toBeNull();
    expect(await getSession(env, gone)).toBeNull();
    // …and the kept one is still listed, so a LATER "sign out everywhere" still reaches it
    await destroyAllSessions(env, "u1");
    expect(await getSession(env, keep)).toBeNull();
  });

  it("is not limited to the last 20 sessions (the old JSON list was)", async () => {
    const { env } = fakeEnv();
    const sessions: string[] = [];
    for (let i = 0; i < 30; i++) sessions.push(await login(env, "u1"));
    await destroyAllSessions(env, "u1");
    for (const sid of sessions) expect(await getSession(env, sid)).toBeNull();
  });

  it("a long-lived (sliding) session stays reachable: touching it refreshes its index entry", async () => {
    const { env, store } = fakeEnv();
    const sid = await login(env, "u1");
    // simulate the index entry having expired (it only lives as long as the inactivity window)…
    store.delete(`usess:u1:${sid}`);
    // …while the session itself kept sliding because the user kept using the app
    const record = (await getSession(env, sid))!;
    await touchSession(env, sid, record);
    expect(store.has(`usess:u1:${sid}`)).toBe(true);
    await destroyAllSessions(env, "u1");
    expect(await getSession(env, sid)).toBeNull();
  });

  it("still ends sessions that were only listed in the old JSON index", async () => {
    const { env, store } = fakeEnv();
    const { sessionId } = await createSession(env, "u1", "old"); // created before the new index existed: no usess key
    store.set("user_sessions:u1", JSON.stringify([sessionId]));
    await destroyAllSessions(env, "u1");
    expect(await getSession(env, sessionId)).toBeNull();
    expect(store.has("user_sessions:u1")).toBe(false);
  });

  it("a corrupt old index is ignored, not fatal", async () => {
    const { env, store } = fakeEnv();
    const sid = await login(env, "u1");
    store.set("user_sessions:u1", "{not json");
    await expect(destroyAllSessions(env, "u1")).resolves.toBeUndefined();
    expect(await getSession(env, sid)).toBeNull();
  });

  it("destroySession removes the session and its index entry", async () => {
    const { env, store } = fakeEnv();
    const sid = await login(env, "u1");
    await destroySession(env, sid);
    expect(await getSession(env, sid)).toBeNull();
    expect(store.has(`usess:u1:${sid}`)).toBe(false);
  });
});
