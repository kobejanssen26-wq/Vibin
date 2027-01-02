/**
 * Splitting costs, exact in euro cents. The server uses it for the ledger, the browser for the forms and the payment QR.
 */

/** €20 000: far above a group outing, low enough that a typo shows. */
export const MAX_EXPENSE_CENTS = 2_000_000;

export interface Share {
  userId: string;
  shareCents: number;
}

/** Equal parts; the cents that don't divide go to the first ones, so the parts always add up to the total. */
export function splitEqually(amountCents: number, userIds: string[]): Share[] {
  const ids = [...new Set(userIds)].sort();
  if (ids.length === 0) return [];
  const base = Math.floor(amountCents / ids.length);
  let rest = amountCents - base * ids.length;
  return ids.map((userId) => ({ userId, shareCents: base + (rest-- > 0 ? 1 : 0) }));
}

export interface Transfer {
  from: string;
  to: string;
  amountCents: number;
}

/** What each person still gets back (+) or owes (−). Paying somebody back counts for the one who paid. */
export function netBalances(expenses: { paidBy: string; amountCents: number; shares: Share[] }[], payments: Transfer[]): Map<string, number> {
  const net = new Map<string, number>();
  const add = (id: string, cents: number) => net.set(id, (net.get(id) ?? 0) + cents);
  for (const e of expenses) {
    add(e.paidBy, e.amountCents);
    for (const s of e.shares) add(s.userId, -s.shareCents);
  }
  for (const p of payments) {
    add(p.from, p.amountCents);
    add(p.to, -p.amountCents);
  }
  return net;
}

/** Few payments that settle everybody: the one who owes most pays the one who is owed most, and so on. */
export function settleUp(net: Map<string, number>): Transfer[] {
  const byAmount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const owed = [...net].filter(([, c]) => c > 0).sort(byAmount);
  const owes = [...net].filter(([, c]) => c < 0).map(([id, c]) => [id, -c] as [string, number]).sort(byAmount);
  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < owes.length && j < owed.length) {
    const amountCents = Math.min(owes[i]![1], owed[j]![1]);
    out.push({ from: owes[i]![0], to: owed[j]![0], amountCents });
    owes[i]![1] -= amountCents;
    owed[j]![1] -= amountCents;
    if (owes[i]![1] === 0) i++;
    if (owed[j]![1] === 0) j++;
  }
  return out;
}

/** "12,50", "12.5", "€ 1.234,50" → cents; null when it isn't an amount above zero. */
export function parseAmount(input: string): number | null {
  let s = input.replace(/\s|€|eur/gi, "");
  // Belgian thousands: "1.234" or "1.234,50"
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+([.,]\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s.replace(",", ".")) * 100);
  return cents > 0 && cents <= MAX_EXPENSE_CENTS ? cents : null;
}

/** The IBAN in capitals without spaces, or null when it isn't one (ISO 13616: right length and check digits). */
export function cleanIban(input: string): string | null {
  const s = input.replace(/[\s.-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return null;
  if (s.startsWith("BE") && s.length !== 16) return null;
  let rest = 0;
  for (const ch of s.slice(4) + s.slice(0, 4)) {
    const v = parseInt(ch, 36);
    rest = (rest * (v > 9 ? 100 : 10) + v) % 97;
  }
  return rest === 1 ? s : null;
}

/** "BE68 5390 0754 7034": in groups of four, as people write it. */
export const formatIban = (iban: string): string => iban.replace(/(.{4})(?=.)/g, "$1 ");

/** One line of text for the QR: no line breaks, not longer than the standard allows. */
const oneLine = (s: string, max: number) => s.replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

/**
 * The text of a SEPA payment QR (EPC069-12, "GiroCode"). A banking app that reads it fills in the whole transfer:
 * name, IBAN, amount and message.
 */
export function epcPayload(p: { name: string; iban: string; amountCents: number; text: string }): string {
  return ["BCD", "002", "1", "SCT", "", oneLine(p.name, 70), p.iban, `EUR${(p.amountCents / 100).toFixed(2)}`, "", "", oneLine(p.text, 140)].join("\n");
}
