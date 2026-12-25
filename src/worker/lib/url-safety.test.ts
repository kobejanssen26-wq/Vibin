import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl, fetchPublicHttp, isPublicHttpUrl } from "./url-safety";

describe("isPublicHttpUrl", () => {
  it("accepts ordinary public web addresses", () => {
    for (const u of ["https://example.com/events.ics", "http://www.stad.be/agenda?x=1", "https://8.8.8.8/feed", "https://sub.domain.example.co.uk:443/a"]) {
      expect(isPublicHttpUrl(u), u).toBe(true);
    }
  });
  it("refuses other schemes", () => {
    for (const u of ["file:///etc/passwd", "ftp://example.com/a", "javascript:alert(1)", "data:text/plain,hi", "gopher://example.com"]) {
      expect(isPublicHttpUrl(u), u).toBe(false);
    }
  });
  it("refuses localhost, intranet names and private / metadata addresses (incl. disguised forms)", () => {
    for (const u of [
      "http://localhost/x", "http://app.localhost/x", "http://printer.local/", "http://db.internal/", "http://router.lan/", "http://intranet/",
      "http://127.0.0.1/", "http://127.1/", "http://2130706433/", "http://0x7f.0.0.1/", "http://0/", "http://10.0.0.5/", "http://172.16.0.1/", "http://172.31.255.255/",
      "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/", "http://100.64.0.1/", "http://224.0.0.1/", "http://[::1]/", "http://[fd00::1]/",
    ]) {
      expect(isPublicHttpUrl(u), u).toBe(false);
    }
    expect(isPublicHttpUrl("http://172.15.0.1/")).toBe(true); // just outside 172.16/12
    expect(isPublicHttpUrl("http://172.32.0.1/")).toBe(true);
  });
  it("refuses credentials in the URL, odd ports, junk and over-long input", () => {
    expect(isPublicHttpUrl("https://user:pw@example.com/")).toBe(false);
    expect(isPublicHttpUrl("https://example.com:8443/")).toBe(false);
    expect(isPublicHttpUrl("https://example.com:22/")).toBe(false);
    expect(isPublicHttpUrl("not a url")).toBe(false);
    expect(isPublicHttpUrl(42)).toBe(false);
    expect(isPublicHttpUrl("https://example.com/" + "a".repeat(2100))).toBe(false);
  });
  it("assertPublicHttpUrl throws with the field name", () => {
    expect(() => assertPublicHttpUrl("http://127.0.0.1/", "Feed URL")).toThrow(/Feed URL/);
    expect(() => assertPublicHttpUrl("https://example.com/", "Feed URL")).not.toThrow();
  });
});

describe("fetchPublicHttp", () => {
  const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } });
  const ok = () => new Response("fine", { status: 200 });
  const fakeFetch = (routes: Record<string, () => Response>) => {
    const seen: string[] = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seen.push(url);
      expect(init?.redirect).toBe("manual"); // the redirects are ours to follow
      const r = routes[url];
      if (!r) throw new Error(`unexpected request to ${url}`);
      return r();
    }) as typeof fetch;
    return { impl, seen };
  };

  it("returns an ordinary answer untouched", async () => {
    const { impl } = fakeFetch({ "https://example.com/a": ok });
    expect(await (await fetchPublicHttp(impl, "https://example.com/a")).text()).toBe("fine");
  });
  it("follows redirects between public addresses, including relative ones", async () => {
    const { impl, seen } = fakeFetch({ "https://example.com/a": () => redirect("/b"), "https://example.com/b": () => redirect("https://www.example.org/c", 301), "https://www.example.org/c": ok });
    expect(await (await fetchPublicHttp(impl, "https://example.com/a")).text()).toBe("fine");
    expect(seen).toEqual(["https://example.com/a", "https://example.com/b", "https://www.example.org/c"]);
  });
  it("refuses a redirect to an internal address and never requests it", async () => {
    for (const target of ["http://169.254.169.254/latest/meta-data/", "http://localhost:8787/api/admin", "http://10.0.0.1/", "http://intranet/", "file:///etc/passwd", "http://[::1]/"]) {
      const { impl, seen } = fakeFetch({ "https://example.com/a": () => redirect(target) });
      await expect(fetchPublicHttp(impl, "https://example.com/a"), target).rejects.toThrow(/public http\(s\) web address/);
      expect(seen, target).toEqual(["https://example.com/a"]);
    }
  });
  it("refuses a start address that is not public, without requesting anything", async () => {
    const { impl, seen } = fakeFetch({});
    await expect(fetchPublicHttp(impl, "http://127.0.0.1/")).rejects.toThrow();
    expect(seen).toEqual([]);
  });
  it("gives up on a redirect loop", async () => {
    const { impl } = fakeFetch({ "https://example.com/a": () => redirect("https://example.com/a") });
    await expect(fetchPublicHttp(impl, "https://example.com/a")).rejects.toThrow(/Too many redirects/);
  });
  it("hands back a redirect that has no Location, and a 304, as they are", async () => {
    const { impl } = fakeFetch({ "https://example.com/a": () => new Response(null, { status: 302 }), "https://example.com/b": () => new Response(null, { status: 304 }) });
    expect((await fetchPublicHttp(impl, "https://example.com/a")).status).toBe(302);
    expect((await fetchPublicHttp(impl, "https://example.com/b")).status).toBe(304);
  });
});
