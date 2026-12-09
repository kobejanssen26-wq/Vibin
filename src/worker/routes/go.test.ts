import { describe, expect, it } from "vitest";
import { pickKind } from "./go";

const act = (o: Partial<{ websiteUrl: string | null; bookingUrl: string | null; ticketUrl: string | null }>) => ({
  websiteUrl: null,
  bookingUrl: null,
  ticketUrl: null,
  ...o,
});

describe("outbound click redirect target", () => {
  it("only ever redirects to http(s) addresses", () => {
    expect(pickKind("website", act({ websiteUrl: "https://example.com/a" }))).toEqual({ kind: "website", url: "https://example.com/a" });
    expect(pickKind("website", act({ websiteUrl: "http://example.com" }))?.url).toBe("http://example.com");
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd", "//evil.example/x", "ftp://example.com", "vbscript:x", " https://example.com"]) {
      expect(pickKind("website", act({ websiteUrl: bad })), bad).toBeNull();
    }
  });
  it("treats a non-web link as 'no link' and falls back to the next real one", () => {
    // no preference given: ticket > booking > website, skipping anything that isn't a web address
    expect(pickKind(undefined, act({ ticketUrl: "javascript:alert(1)", bookingUrl: "https://book.example/x", websiteUrl: "https://example.com" }))).toEqual({
      kind: "booking",
      url: "https://book.example/x",
    });
    expect(pickKind(undefined, act({ ticketUrl: "data:x", bookingUrl: "javascript:y", websiteUrl: "https://example.com" }))?.kind).toBe("website");
    expect(pickKind(undefined, act({ ticketUrl: "data:x", bookingUrl: "javascript:y", websiteUrl: "file:///z" }))).toBeNull();
  });
  it("an explicitly requested kind that has no web link is a 404, not a fallback", () => {
    expect(pickKind("ticket", act({ ticketUrl: "javascript:x", websiteUrl: "https://example.com" }))).toBeNull();
    expect(pickKind("bogus", act({ websiteUrl: "https://example.com" }))?.kind).toBe("website"); // unknown kind = no preference
  });
});
