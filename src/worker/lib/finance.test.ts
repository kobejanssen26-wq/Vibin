import { describe, expect, it } from "vitest";
import { addDays, entryCreate, entryPatch, invoiceState } from "./finance";

const inv = { companyId: "c1", kind: "invoice", reference: "2027-001", amountCents: 12500, entryDate: "2027-01-31" };

describe("entry input", () => {
  it("accepts a normal invoice, payment and credit note", () => {
    expect(entryCreate.safeParse(inv).success).toBe(true);
    expect(entryCreate.safeParse({ companyId: "c1", kind: "payment", amountCents: 100, entryDate: "2027-02-10", method: "bank_transfer", relatedEntryId: "i1" }).success).toBe(true);
    expect(entryCreate.safeParse({ companyId: "c1", kind: "credit_note", reference: "CN-1", amountCents: 100, entryDate: "2027-02-10" }).success).toBe(true);
  });
  it("refuses wrong amounts: zero, negative, decimals, huge, text", () => {
    for (const amountCents of [0, -5, 12.5, 2_000_000_000, "12" as unknown as number, Number.NaN]) expect(entryCreate.safeParse({ ...inv, amountCents }).success, String(amountCents)).toBe(false);
  });
  it("refuses impossible dates", () => {
    for (const entryDate of ["2027-02-30", "31/01/2027", "2027-13-01", "", "morgen"]) expect(entryCreate.safeParse({ ...inv, entryDate }).success, entryDate).toBe(false);
  });
  it("an invoice and a credit note need a number; a payment does not", () => {
    expect(entryCreate.safeParse({ ...inv, reference: undefined }).success).toBe(false);
    expect(entryCreate.safeParse({ ...inv, reference: "   " }).success).toBe(false);
    expect(entryCreate.safeParse({ companyId: "c1", kind: "credit_note", amountCents: 100, entryDate: "2027-02-10" }).success).toBe(false);
    expect(entryCreate.safeParse({ companyId: "c1", kind: "payment", amountCents: 100, entryDate: "2027-02-10" }).success).toBe(true);
  });
  it("things that belong to one kind only are refused on the others", () => {
    expect(entryCreate.safeParse({ ...inv, dueDate: "2027-01-01" }).success).toBe(false); // due before invoice date
    expect(entryCreate.safeParse({ ...inv, dueDate: "2027-03-02" }).success).toBe(true);
    expect(entryCreate.safeParse({ companyId: "c1", kind: "payment", amountCents: 1, entryDate: "2027-02-10", dueDate: "2027-03-01" }).success).toBe(false);
    expect(entryCreate.safeParse({ ...inv, method: "cash" }).success).toBe(false);
    expect(entryCreate.safeParse({ ...inv, relatedEntryId: "i1" }).success).toBe(false);
    expect(entryCreate.safeParse({ ...inv, kind: "banana" }).success).toBe(false);
  });
  it("text is trimmed, control characters removed and length limited", () => {
    const p = entryCreate.parse({ ...inv, reference: "  2027-001\u0000 ", description: "Commissie januari" });
    expect(p.reference).toBe("2027-001");
    expect(entryCreate.safeParse({ ...inv, description: "x".repeat(301) }).success).toBe(false);
  });
  it("a patch can only touch the harmless fields, and refuses everything else", () => {
    expect(entryPatch.safeParse({ note: "ok", reference: "A-1" }).success).toBe(true);
    for (const bad of [{ amountCents: 1 }, { entryDate: "2027-01-01" }, { kind: "payment" }, { companyId: "x" }, { relatedEntryId: "x" }, { cancelledAt: 1 }]) expect(entryPatch.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("what is open on an invoice", () => {
  const base = { amountCents: 10000, settledCents: 0, dueDate: "2027-03-01", cancelled: false };
  it("is computed from what was settled", () => {
    expect(invoiceState(base, "2027-02-01")).toEqual({ state: "open", openCents: 10000 });
    expect(invoiceState({ ...base, settledCents: 4000 }, "2027-02-01")).toEqual({ state: "partial", openCents: 6000 });
    expect(invoiceState({ ...base, settledCents: 10000 }, "2027-02-01")).toEqual({ state: "paid", openCents: 0 });
    expect(invoiceState({ ...base, settledCents: 12000 }, "2027-02-01")).toEqual({ state: "paid", openCents: 0 }); // never negative
  });
  it("is overdue the day after the due date, only while something is still open", () => {
    expect(invoiceState(base, "2027-03-01").state).toBe("open");
    expect(invoiceState(base, "2027-03-02").state).toBe("overdue");
    expect(invoiceState({ ...base, settledCents: 3000 }, "2027-03-02")).toEqual({ state: "overdue", openCents: 7000 });
    expect(invoiceState({ ...base, settledCents: 10000 }, "2027-03-02").state).toBe("paid");
    expect(invoiceState({ ...base, dueDate: null }, "2099-01-01").state).toBe("open");
  });
  it("a cancelled invoice is nothing", () => {
    expect(invoiceState({ ...base, cancelled: true }, "2099-01-01")).toEqual({ state: "cancelled", openCents: 0 });
  });
});

describe("dates", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2027-01-31", 30)).toBe("2027-03-02");
    expect(addDays("2026-12-25", 10)).toBe("2027-01-04");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});
