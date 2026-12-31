/** Types + helpers shared by the companies, contracts and finance screens. They mirror routes/admin-partners|contracts|finance.ts. */
import type { Scalar } from "../database/types";
import { adminLocale } from "../i18n";

export type PartnerStatus = "prospect" | "in_talks" | "active" | "paused" | "ended";
export interface Company {
  id: string;
  name: string;
  legalName: string | null;
  enterpriseNumber: string | null;
  vatNumber: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string;
  website: string | null;
  email: string | null;
  phone: string | null;
  locationCount: number | null;
  status: PartnerStatus;
  statusLabel: string;
  notes: string;
  outreachOrgId: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
}
export interface CompanyListItem extends Company {
  contactCount: number;
  contractCount: number | null;
}
export interface Contact {
  id: string;
  companyId: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  note: string | null;
}
export interface CompanyDetail {
  company: Company;
  contacts: Contact[];
  dossier: { folderId: string } | null;
  contractsByStatus: Record<string, number> | null;
  financeEntries: number | null;
  can: { write: boolean; contracts: boolean; contractsWrite: boolean; finance: boolean; financeWrite: boolean; files: boolean };
}
export type ContractKind = "commission" | "fixed" | "affiliate" | "other";
export type ContractStatus = "draft" | "pending_approval" | "sent" | "signed" | "active" | "expired" | "terminated";
export interface ContractItem {
  id: string;
  companyId: string;
  companyName: string | null;
  title: string;
  kind: ContractKind;
  kindLabel: string;
  status: ContractStatus;
  statusLabel: string;
  currentVersion: number;
  startDate: string | null;
  endDate: string | null;
  legalReviewedAt: number | null;
  approvedAt: number | null;
  sentAt: number | null;
  signedAt: number | null;
  terminatedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export const STATUS_TONE: Record<PartnerStatus, "slate" | "blue" | "green" | "amber" | "red"> = { prospect: "slate", in_talks: "blue", active: "green", paused: "amber", ended: "red" };
export const CONTRACT_TONE: Record<ContractStatus, "slate" | "blue" | "green" | "amber" | "red" | "violet"> = { draft: "slate", pending_approval: "amber", sent: "blue", signed: "violet", active: "green", expired: "red", terminated: "red" };

/** € 1.250,00 */
export function eur(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "—";
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "−" : ""}€ ${euros},${String(abs % 100).padStart(2, "0")}`;
}

/** "1.250,50" / "1250.5" / "€ 12,5" -> cents; null when it is not an amount. */
export function parseEuro(text: string): number | null {
  let s = text.replace(/[€\s]/g, "");
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? "," : ".";
    s = dec === "," ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) s = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const parsePercent = (text: string): number | null => {
  const s = text.replace(/[%\s]/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

export function day(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d)).toLocaleDateString(adminLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
export const todayIso = () => new Date().toISOString().slice(0, 10);
export const isEmpty = (v: Scalar | undefined) => v === null || v === undefined || v === "";
