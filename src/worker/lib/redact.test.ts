import { describe, expect, it } from "vitest";
import { redactRoute } from "./redact";

const TOKEN = "AbCdEf0123456789-_AbCdEf0123456789-_AbCdEf0123456789-_AbCdEf0123456789-_";

describe("redactRoute", () => {
  it("hides invitation tokens (API and SPA links)", () => {
    expect(redactRoute(`/api/admin/auth/invite/${TOKEN}`)).toBe("/api/admin/auth/invite/:token");
    expect(redactRoute(`/admin/invite/${TOKEN}`)).toBe("/admin/invite/:token");
  });
  it("hides other long opaque segments", () => {
    expect(redactRoute(`/api/something/${TOKEN}/more`)).toBe("/api/something/:token/more");
  });
  it("leaves normal routes alone", () => {
    expect(redactRoute("/api/admin/cc/activities/abc123")).toBe("/api/admin/cc/activities/abc123");
    expect(redactRoute("/api/groups/g1/messages")).toBe("/api/groups/g1/messages");
  });
  it("caps the stored length", () => {
    expect(redactRoute("/" + "a/".repeat(100)).length).toBeLessThanOrEqual(120);
  });
});
