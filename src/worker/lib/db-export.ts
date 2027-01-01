/**
 * Turning rows of the developer overview into a download (CSV or Excel). What is hidden on screen stays hidden here too (see db-explore.ts).
 * Times (`*_at` columns) are written as readable Belgian time, as the screen shows them.
 */
import type { Cell as DbCell } from "./db-explore";
import { escapeCsvCell } from "./csv";

/** Excel keeps at most this many characters in one cell. */
const EXCEL_CELL_MAX = 32_767;
export const HIDDEN_MARK = "(hidden)";

// sv-SE writes dates as 2027-01-31 18:05:09, which Excel reads as a date
const BRUSSELS = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** One value as it goes into the file: a number stays a number, a time becomes a readable date, hidden stays hidden. */
export function exportValue(column: string, cell: DbCell): string | number | null {
  if (cell.hidden) return HIDDEN_MARK;
  if (cell.v === null) return null;
  if (typeof cell.v === "number" && /_at$/.test(column) && cell.v > 1e8) {
    return BRUSSELS.format(new Date(cell.v > 1e11 ? cell.v : cell.v * 1000));
  }
  return cell.v;
}

/** A number is never a formula, so it is written as it is (a minus sign must not get the safety apostrophe). */
export const csvRow = (values: (string | number | null)[]): string => values.map((v) => (typeof v === "number" ? String(v) : escapeCsvCell(v))).join(",");

export const excelValue = (v: string | number | null): string | number | null =>
  typeof v === "string" && v.length > EXCEL_CELL_MAX ? `${v.slice(0, EXCEL_CELL_MAX - 1)}…` : v;
