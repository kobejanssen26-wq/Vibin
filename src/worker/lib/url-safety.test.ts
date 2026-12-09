import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl, isPublicHttpUrl } from "./url-safety";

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
