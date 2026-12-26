import { describe, expect, it } from "vitest";
import { companyCreate, companyPatch, contactCreate, domainOf, normalizeBelgianNumber, normalizeEnterpriseNumber, normalizeVat } from "./partners";

describe("Belgian enterprise numbers", () => {
  it("accepts a valid number in every common spelling and writes it one way", () => {
    for (const x of ["0403.170.701", "0403170701", "BE 0403.170.701", "BE0403170701", " 0403 170 701 ", "403170701"]) expect(normalizeBelgianNumber(x), x).toBe("0403.170.701");
    expect(normalizeBelgianNumber("0203.430.576")).toBe("0203.430.576");
  });
  it("refuses a wrong check number, wrong length, letters, and an empty value", () => {
    for (const x of ["0403.170.702", "0403.170.70", "04031707011", "040317070A", "", "BE", "0000.000.000", "1234.567.890"]) expect(normalizeBelgianNumber(x), x).toBeNull();
  });
  it("is checked for Belgian companies only; other countries are kept as typed", () => {
    expect(normalizeEnterpriseNumber("0403 170 701", "BE")).toEqual({ ok: true, value: "0403.170.701" });
    expect(normalizeEnterpriseNumber("12345", "BE")).toMatchObject({ ok: false });
    expect(normalizeEnterpriseNumber("NL 8001.23.456", "NL")).toEqual({ ok: true, value: "NL 8001.23.456" });
    expect(normalizeEnterpriseNumber("x".repeat(31), "NL")).toMatchObject({ ok: false });
    expect(normalizeEnterpriseNumber("  ", "BE")).toEqual({ ok: true, value: null });
    expect(normalizeEnterpriseNumber(null, "BE")).toEqual({ ok: true, value: null });
  });
  it("VAT numbers: BE + the same ten digits", () => {
    expect(normalizeVat("be 0403 170 701", "BE")).toEqual({ ok: true, value: "BE0403.170.701" });
    expect(normalizeVat("0403170701", "BE")).toEqual({ ok: true, value: "BE0403.170.701" });
    expect(normalizeVat("BE0403170702", "BE")).toMatchObject({ ok: false });
    expect(normalizeVat("NL123456789B01", "NL")).toEqual({ ok: true, value: "NL123456789B01" });
    expect(normalizeVat("<script>", "NL")).toMatchObject({ ok: false });
  });
});

describe("company input", () => {
  it("fills in the defaults and turns empty text into null", () => {
    const c = companyCreate.parse({ name: "  Karting Gent  ", website: "", email: "", phone: "", city: " Gent " });
    expect(c).toMatchObject({ name: "Karting Gent", country: "BE", status: "prospect", notes: "", website: null, email: null, phone: null, city: "Gent" });
  });
  it("refuses bad names, web addresses, e-mail addresses, phone numbers, countries and statuses", () => {
    for (const bad of [{ name: "x" }, { name: "ok", website: "javascript:alert(1)" }, { name: "ok", website: "ftp://x.be" }, { name: "ok", email: "not-an-email" }, { name: "ok", phone: "abc" }, { name: "ok", country: "BEL" }, { name: "ok", status: "vip" }, { name: "ok", locationCount: -1 }, { name: "ok", locationCount: 1.5 }, { name: "ok", notes: "x".repeat(4001) }]) {
      expect(companyCreate.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("removes control characters from text", () => {
    expect(companyCreate.parse({ name: "Ka\u0000rt\u0007ing" }).name).toBe("Karting");
  });
  it("a patch may carry any subset, and nothing else sneaks in", () => {
    expect(companyPatch.parse({ status: "active" })).toEqual({ status: "active" });
    expect(companyPatch.parse({ name: "Nieuw", extra: "x", id: "evil", createdBy: "me" })).toEqual({ name: "Nieuw" });
  });
});

describe("contact input", () => {
  it("needs a name and checks e-mail and phone", () => {
    expect(contactCreate.parse({ name: "An Peeters", email: "an@example.be", phone: "+32 9 123 45 67" })).toMatchObject({ isPrimary: false, email: "an@example.be" });
    expect(contactCreate.safeParse({ name: "A" }).success).toBe(false);
    expect(contactCreate.safeParse({ name: "An Peeters", email: "x" }).success).toBe(false);
  });
});

describe("domainOf", () => {
  it("finds the domain of a web address without www", () => {
    expect(domainOf("https://www.Example.be/a/b?x=1")).toBe("example.be");
    expect(domainOf("http://sub.example.be")).toBe("sub.example.be");
    expect(domainOf("not a url")).toBeNull();
    expect(domainOf(null)).toBeNull();
  });
});
