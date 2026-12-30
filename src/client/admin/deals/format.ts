/** Small helpers for the Deals & punten screens: money, dates in form fields and the state of a deal. */
import type { AdminDeal, AdminReward, CodeStatus } from "@shared/rewards";

export const euro = (cents: number | null | undefined): string =>
  cents == null ? "—" : new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR" }).format(cents / 100);

/** "1,50" or "1.5" → 150; empty → null; anything else → NaN. */
export function parseEuro(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Epoch seconds → the value of a datetime-local field (in this computer's time). */
export function toLocalInput(sec: number | null): string {
  if (!sec) return "";
  const d = new Date(sec * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (value: string): number | null => (value ? Math.floor(new Date(value).getTime() / 1000) : null);

export type State = { label: string; tone: "green" | "blue" | "slate" | "amber" | "red" };

export function dealState(d: Pick<AdminDeal, "active" | "startsAt" | "endsAt">, now = Date.now() / 1000): State {
  if (!d.active) return { label: "Uit", tone: "slate" };
  if (d.startsAt && d.startsAt > now) return { label: "Gepland", tone: "blue" };
  if (d.endsAt && d.endsAt <= now) return { label: "Afgelopen", tone: "slate" };
  return { label: "Loopt", tone: "green" };
}

export function rewardState(r: Pick<AdminReward, "active" | "startsAt" | "endsAt" | "stock" | "taken">, now = Date.now() / 1000): State {
  const state = dealState(r, now);
  if (state.label === "Loopt" && r.stock != null && r.taken >= r.stock) return { label: "Op", tone: "amber" };
  return state;
}

export const CODE_STATE: Record<CodeStatus, State> = {
  open: { label: "Open", tone: "blue" },
  confirmed: { label: "Bevestigd", tone: "green" },
  cancelled: { label: "Geannuleerd", tone: "slate" },
  expired: { label: "Verlopen", tone: "amber" },
};

export const KIND_LABEL: Record<string, string> = {
  visit: "Uitstap bevestigd",
  deal: "Deal gebruikt",
  review: "Beoordeling (komt later)",
  vote_on_time: "Op tijd klaar met swipen",
};
