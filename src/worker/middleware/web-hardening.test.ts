import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { Env } from "../env";
import {
  allowedContentTypes,
  canonicalOrigin,
  maxBodyBytes,
  noStoreByDefault,
  requestLimits,
  sameOriginWrites,
  securityHeaders,
} from "./web-hardening";

type Ctx = { Bindings: Env };

function app(mw: unknown) {
  const a = new Hono<Ctx>();
  a.use("*", mw as never);
  a.all("*", (c) => c.text("reached"));
  return a;
}
const env = (over: Partial<Env> = {}) =>
  ({ APP_ENV: "production", APP_URL: "https://vibin.be", ...over }) as Env;

describe("canonicalOrigin", () => {
  const a = app(canonicalOrigin);
  it("sends plain http to https on the canonical host (permanent for GET)", async () => {
    const res = await a.request("http://vibin.be/groups/1?x=2", {}, env());
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://vibin.be/groups/1?x=2");
  });
  it("sends www and any other hostname to the canonical host", async () => {
    for (const host of ["https://www.vibin.be/", "https://vibin.example.workers.dev/"]) {
      const res = await a.request(host + "login", {}, env());
      expect(res.status).toBe(301);
      expect(res.headers.get("location")).toBe("https://vibin.be/login");
    }
  });
  it("uses 308 for non-GET so a POST keeps its method and body", async () => {
    const res = await a.request("https://www.vibin.be/api/x", { method: "POST" }, env());
    expect(res.status).toBe(308);
  });
  it("trusts Cloudflare's visitor-scheme header", async () => {
    const res = await a.request("https://vibin.be/", { headers: { "cf-visitor": '{"scheme":"http"}' } }, env());
    expect(res.status).toBe(301);
  });
  it("leaves the canonical https origin alone", async () => {
    const res = await a.request("https://vibin.be/api/health", {}, env());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("reached");
  });
  it("does nothing outside production (local dev, tests, staging)", async () => {
    for (const appEnv of ["development", "staging"] as const) {
      const res = await a.request("http://127.0.0.1:8787/x", {}, env({ APP_ENV: appEnv }));
      expect(res.status).toBe(200);
    }
  });
  it("never takes the site down over a broken APP_URL", async () => {
    const res = await a.request("http://vibin.be/", {}, env({ APP_URL: "not a url" }));
    expect(res.status).toBe(200);
  });
});

describe("requestLimits", () => {
  const a = app(requestLimits);
  const post = (path: string, init: RequestInit & { headers?: Record<string, string> }) =>
    a.request(`https://vibin.be${path}`, { method: "POST", ...init }, env());
  const json = (n = 5) => JSON.stringify({ v: "x".repeat(n) });

  it("accepts JSON (also with a charset)", async () => {
    for (const type of ["application/json", "application/json; charset=utf-8"]) {
      const res = await post("/api/auth/login", { headers: { "content-type": type }, body: json() });
      expect(res.status).toBe(200);
    }
  });
  it("refuses the body types a cross-site <form> can send (login CSRF)", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/html"]) {
      const res = await post("/api/auth/login", { headers: { "content-type": type }, body: "a=b" });
      expect(res.status, type).toBe(415);
    }
  });
  it("refuses a body that has no content type at all", async () => {
    const res = await post("/api/auth/login", { body: json() });
    expect(res.status).toBe(415);
  });
  it("lets bodiless requests through (logout, delete, ...)", async () => {
    expect((await post("/api/auth/logout", {})).status).toBe(200);
    const del = await a.request("https://vibin.be/api/groups/1", { method: "DELETE" }, env());
    expect(del.status).toBe(200);
  });
  it("treats content-length: 0 as no body at all", async () => {
    const res = await post("/api/auth/logout", { headers: { "content-length": "0" } });
    expect(res.status).toBe(200);
  });
  it("does not touch GET", async () => {
    const res = await a.request("https://vibin.be/api/groups", {}, env());
    expect(res.status).toBe(200);
  });
  it("refuses an oversized body (413) but still takes a normal one", async () => {
    const big = await post("/api/auth/login", {
      headers: { "content-type": "application/json", "content-length": String(maxBodyBytes("/api/auth/login") + 1) },
      body: json(maxBodyBytes("/api/auth/login") + 1),
    });
    expect(big.status).toBe(413);
    const ok = await post("/api/auth/login", { headers: { "content-type": "application/json" }, body: json(1000) });
    expect(ok.status).toBe(200);
  });
  it("allows the coming-soon form post on /api/access and the avatar upload only where they belong", async () => {
    const access = await post("/api/access", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "code=abc" });
    expect(access.status).toBe(200);
    const avatar = await post("/api/me/avatar", { headers: { "content-type": "multipart/form-data; boundary=x" }, body: "--x--" });
    expect(avatar.status).toBe(200);
    const wrong = await post("/api/me/password", { headers: { "content-type": "multipart/form-data; boundary=x" }, body: "--x--" });
    expect(wrong.status).toBe(415);
  });
});

describe("limits per route", () => {
  it("keeps public and user calls small, admin calls bigger, imports biggest", () => {
    expect(maxBodyBytes("/api/auth/login")).toBe(64 * 1024);
    expect(maxBodyBytes("/api/groups/abc/messages")).toBe(64 * 1024);
    expect(maxBodyBytes("/api/admin/cc/files/write")).toBe(2 * 1024 * 1024);
    expect(maxBodyBytes("/api/admin/cc/import/preview")).toBeGreaterThan(30 * 1024 * 1024);
    expect(maxBodyBytes("/api/admin/cc/outreach/contacts/import-csv")).toBe(3 * 1024 * 1024);
    expect(maxBodyBytes("/api/me/avatar")).toBe(6 * 1024 * 1024);
  });
  it("only the access and avatar routes may use another content type", () => {
    expect(allowedContentTypes("/api/access").test("application/x-www-form-urlencoded")).toBe(true);
    // the landing page's sign-up takes JSON from its script and a plain form post without it, nothing else
    expect(allowedContentTypes("/api/waitlist").test("application/x-www-form-urlencoded")).toBe(true);
    expect(allowedContentTypes("/api/waitlist").test("application/json; charset=utf-8")).toBe(true);
    expect(allowedContentTypes("/api/waitlist").test("multipart/form-data; boundary=x")).toBe(false);
    expect(allowedContentTypes("/api/waitlist").test("text/plain")).toBe(false);
    expect(allowedContentTypes("/api/waitlist/answers").test("application/x-www-form-urlencoded")).toBe(true);
    expect(allowedContentTypes("/api/waitlist/answers").test("application/json")).toBe(true);
    expect(allowedContentTypes("/api/waitlist/answers").test("multipart/form-data; boundary=x")).toBe(false);
    expect(allowedContentTypes("/api/auth/login").test("application/x-www-form-urlencoded")).toBe(false);
    expect(allowedContentTypes("/api/me/avatar").test("multipart/form-data; boundary=zz")).toBe(true);
    expect(allowedContentTypes("/api/me/avatar").test("application/json")).toBe(false);
  });
});

describe("securityHeaders", () => {
  const a = app(securityHeaders);
  const get = async (over: Partial<Env>) => (await a.request("https://vibin.be/", {}, env(over))).headers;

  it("sends a strict page policy: own scripts only, nobody may frame us, no plugins", async () => {
    const csp = (await get({})).get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    // our own scripts plus Cloudflare's robot check, nothing else: no 'unsafe-inline' / 'unsafe-eval'
    expect(csp).toMatch(/script-src 'self' https:\/\/challenges\.cloudflare\.com(;|$)/);
    expect(csp).toMatch(/frame-src 'self' https:\/\/challenges\.cloudflare\.com(;|$)/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self'");
  });
  it("pins https for a year in production only, and upgrades insecure requests", async () => {
    const prod = await get({});
    expect(prod.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
    expect(prod.get("content-security-policy")).toContain("upgrade-insecure-requests");
    const dev = await get({ APP_ENV: "development" });
    expect(dev.get("strict-transport-security")).toBeNull();
    expect(dev.get("content-security-policy")).not.toContain("upgrade-insecure-requests");
  });
  it("adds the rest of the hardening set", async () => {
    const h = await get({});
    expect(h.get("x-frame-options")).toBe("DENY");
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(h.get("cross-origin-opener-policy")).toBe("same-origin");
    const pp = h.get("permissions-policy") ?? "";
    expect(pp).toContain("camera=()");
    expect(pp).toContain("microphone=()");
    expect(pp).toContain("geolocation=(self)");
  });
  it("keeps a header a route chose for itself (the opt-out page's stricter no-referrer) and fills in the rest", async () => {
    const b = new Hono<Ctx>();
    b.use("*", securityHeaders as never);
    b.get("*", (c) => {
      c.header("referrer-policy", "no-referrer");
      return c.text("x");
    });
    const h = (await b.request("https://vibin.be/", {}, env())).headers;
    expect(h.get("referrer-policy")).toBe("no-referrer");
    expect(h.get("x-frame-options")).toBe("DENY");
    expect(h.get("content-security-policy")).toContain("script-src 'self'");
  });
});

describe("noStoreByDefault", () => {
  it("makes API answers no-store unless a route chose its own caching", async () => {
    const a = new Hono<Ctx>();
    a.use("*", noStoreByDefault as never);
    a.get("/me", (c) => c.json({ ok: true }));
    a.get("/geo", (c) => {
      c.header("cache-control", "public, max-age=86400");
      return c.json({ ok: true });
    });
    expect((await a.request("https://vibin.be/me", {}, env())).headers.get("cache-control")).toBe("no-store");
    expect((await a.request("https://vibin.be/geo", {}, env())).headers.get("cache-control")).toBe("public, max-age=86400");
  });
});

describe("the File Manager upload and the Excel import are the only admin writes that are not JSON", () => {
  it("take a raw file body on exactly their own path, each with its own size limit", async () => {
    const { DATABASE_IMPORT_PATH, STORAGE_UPLOAD_PATH, allowedContentTypes, maxBodyBytes } = await import("./web-hardening");
    expect(allowedContentTypes(DATABASE_IMPORT_PATH).test("application/octet-stream")).toBe(true);
    expect(allowedContentTypes(DATABASE_IMPORT_PATH).test("application/json")).toBe(false);
    expect(maxBodyBytes(DATABASE_IMPORT_PATH)).toBeGreaterThan(5 * 1024 * 1024);
    expect(maxBodyBytes(DATABASE_IMPORT_PATH)).toBeLessThan(6 * 1024 * 1024);
    expect(allowedContentTypes("/api/admin/cc/database/tables/activities/rows/x").test("application/octet-stream")).toBe(false);
    expect(allowedContentTypes(STORAGE_UPLOAD_PATH).test("application/octet-stream")).toBe(true);
    expect(allowedContentTypes(STORAGE_UPLOAD_PATH).test("application/json")).toBe(false);
    expect(allowedContentTypes(STORAGE_UPLOAD_PATH).test("multipart/form-data; boundary=x")).toBe(false);
    expect(maxBodyBytes(STORAGE_UPLOAD_PATH)).toBeGreaterThan(10 * 1024 * 1024);
    // everything else under /api/admin stays JSON-only and small
    expect(allowedContentTypes("/api/admin/cc/storage/folders").test("application/octet-stream")).toBe(false);
    expect(allowedContentTypes("/api/admin/cc/files/save").test("application/octet-stream")).toBe(false);
    expect(maxBodyBytes("/api/admin/cc/storage/folders")).toBe(2 * 1024 * 1024);
  });
});

describe("sameOriginWrites", () => {
  const a = app(sameOriginWrites);
  const send = (method: string, headers: Record<string, string> = {}, over: Partial<Env> = {}) =>
    a.request("https://vibin.be/api/anything", { method, headers: { "content-type": "application/json", ...headers }, body: method === "GET" ? undefined : "{}" }, env(over));

  it("never looks at reads", async () => {
    const headers: Record<string, string>[] = [{}, { "sec-fetch-site": "cross-site" }, { origin: "https://evil.example" }];
    for (const h of headers) expect((await send("GET", h)).status).toBe(200);
  });
  it("lets writes through that carry no browser headers (the mobile app, scripts, curl)", async () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect((await send(m)).status, m).toBe(200);
  });
  it("lets a normal same-origin browser write through", async () => {
    expect((await send("POST", { "sec-fetch-site": "same-origin", origin: "https://vibin.be" })).status).toBe(200);
    expect((await send("POST", { origin: "https://vibin.be:443" })).status).toBe(200); // the default port is the same origin
    expect((await send("POST", { "sec-fetch-site": "none" })).status).toBe(200);
  });
  it("refuses a write that another website, or another subdomain, caused", async () => {
    for (const site of ["cross-site", "same-site"]) {
      const res = await send("POST", { "sec-fetch-site": site });
      expect(res.status, site).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe("forbidden");
    }
  });
  it("refuses a foreign, look-alike, downgraded or null Origin", async () => {
    for (const origin of ["https://evil.example", "https://vibin.be.evil.example", "https://evil.example/https://vibin.be", "http://vibin.be", "https://www.vibin.be", "https://vibin.be:8443", "null", "not a url", ""]) {
      expect((await send("POST", { origin })).status, JSON.stringify(origin)).toBe(403);
    }
  });
  it("lets local addresses through only in development", async () => {
    expect((await send("POST", { origin: "http://localhost:5173" })).status).toBe(403);
    expect((await send("POST", { origin: "http://127.0.0.1:5173" })).status).toBe(403);
    expect((await send("POST", { origin: "http://localhost:5173" }, { APP_ENV: "development", APP_URL: "http://127.0.0.1:8787" })).status).toBe(200);
    expect((await send("POST", { origin: "http://evil.localhost.evil.example" }, { APP_ENV: "development", APP_URL: "http://127.0.0.1:8787" })).status).toBe(403);
  });
  it("a misconfigured APP_URL never takes the site down (writes without an Origin still work)", async () => {
    expect((await send("POST", {}, { APP_URL: "not a url" })).status).toBe(200);
  });
});
