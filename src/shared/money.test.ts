import { describe, expect, it } from "vitest";
import { cleanIban, epcPayload, formatIban, MAX_EXPENSE_CENTS, netBalances, parseAmount, settleUp, splitEqually } from "./money";

describe("splitting a bill", () => {
  it("adds up to the total, to the cent", () => {
    const parts = splitEqually(1000, ["c", "a", "b"]);
    expect(parts).toEqual([
      { userId: "a", shareCents: 334 },
      { userId: "b", shareCents: 333 },
      { userId: "c", shareCents: 333 },
    ]);
    expect(splitEqually(2, ["x", "y", "z"]).map((s) => s.shareCents)).toEqual([1, 1, 0]);
    expect(splitEqually(500, ["a", "a"])).toEqual([{ userId: "a", shareCents: 500 }]);
    expect(splitEqually(500, [])).toEqual([]);
  });

  it("settles who owes whom", () => {
    // Jan paid 30 for three, Piet paid 12 for two (himself and Jan)
    const net = netBalances(
      [
        { paidBy: "jan", amountCents: 3000, shares: splitEqually(3000, ["jan", "piet", "mia"]) },
        { paidBy: "piet", amountCents: 1200, shares: splitEqually(1200, ["piet", "jan"]) },
      ],
      [],
    );
    expect([...net.entries()].sort()).toEqual([["jan", 1400], ["mia", -1000], ["piet", -400]]);
    expect(settleUp(net)).toEqual([
      { from: "mia", to: "jan", amountCents: 1000 },
      { from: "piet", to: "jan", amountCents: 400 },
    ]);
  });

  it("counts what was paid back", () => {
    const expense = { paidBy: "jan", amountCents: 900, shares: splitEqually(900, ["jan", "piet", "mia"]) };
    const net = netBalances([expense], [{ from: "mia", to: "jan", amountCents: 300 }]);
    expect(settleUp(net)).toEqual([{ from: "piet", to: "jan", amountCents: 300 }]);
    expect(settleUp(netBalances([expense], [{ from: "mia", to: "jan", amountCents: 300 }, { from: "piet", to: "jan", amountCents: 300 }]))).toEqual([]);
  });

  it("never leaves cents over, also with many people", () => {
    const people = Array.from({ length: 23 }, (_, i) => `p${i}`);
    const expenses = people.slice(0, 7).map((p, i) => ({ paidBy: p, amountCents: 1000 + i * 37, shares: splitEqually(1000 + i * 37, people.slice(i)) }));
    const net = netBalances(expenses, []);
    expect([...net.values()].reduce((a, b) => a + b, 0)).toBe(0);
    const after = netBalances(expenses, settleUp(net));
    expect([...after.values()].every((v) => v === 0)).toBe(true);
    expect(settleUp(net).length).toBeLessThan(people.length);
  });
});

describe("amounts as people type them", () => {
  it("reads Belgian and plain numbers", () => {
    expect(parseAmount("12,50")).toBe(1250);
    expect(parseAmount("12.5")).toBe(1250);
    expect(parseAmount("€ 40")).toBe(4000);
    expect(parseAmount("1.234,50")).toBe(123450);
    expect(parseAmount("1.000")).toBe(100000);
    expect(parseAmount("0,01")).toBe(1);
  });
  it("refuses what isn't an amount", () => {
    for (const bad of ["", "0", "-5", "12,505", "1,2,3", "abc", "1e3", String(MAX_EXPENSE_CENTS / 100 + 1)]) expect(parseAmount(bad), bad).toBeNull();
  });
});

describe("IBAN", () => {
  it("accepts real ones, spaced or not", () => {
    expect(cleanIban("be68 5390 0754 7034")).toBe("BE68539007547034");
    expect(cleanIban("NL91ABNA0417164300")).toBe("NL91ABNA0417164300");
    expect(cleanIban("FR14 2004 1010 0505 0001 3M02 606")).toBe("FR1420041010050500013M02606");
    expect(formatIban("BE68539007547034")).toBe("BE68 5390 0754 7034");
  });
  it("refuses wrong check digits, length or shape", () => {
    for (const bad of ["BE68 5390 0754 7035", "BE68 5390 0754 703", "BE685390075470340", "123", "", "XX00 1234"]) expect(cleanIban(bad), bad).toBeNull();
  });
});

describe("the payment QR", () => {
  it("is a SEPA transfer a banking app can read", () => {
    expect(epcPayload({ name: "Jan Peeters", iban: "BE68539007547034", amountCents: 1250, text: "Vibin - Vrijdag\navond" })).toBe(
      "BCD\n002\n1\nSCT\n\nJan Peeters\nBE68539007547034\nEUR12.50\n\n\nVibin - Vrijdag avond",
    );
  });
  it("keeps the fields within the limits", () => {
    const lines = epcPayload({ name: "x".repeat(100), iban: "BE68539007547034", amountCents: 5, text: "y".repeat(200) }).split("\n");
    expect(lines[5]).toHaveLength(70);
    expect(lines[10]).toHaveLength(140);
    expect(lines[7]).toBe("EUR0.05");
  });
});
