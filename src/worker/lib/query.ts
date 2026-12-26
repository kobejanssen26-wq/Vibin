/**
 * Numbers that arrive in a query string (?page=, ?offset=). A person (or a script) can send anything: "abc", "1e309",
 * "99999999999999999999". Turned into an offset that is no longer a number SQL can take, and the list answered with a
 * server error. These helpers keep every value inside sane bounds instead, so the worst a hostile value does is show
 * an empty page.
 */
export const MAX_PAGE = 100_000;
export const MAX_OFFSET = 10_000_000;

/** A whole number in [min, max]. Not a finite number (empty, "abc", NaN, Infinity) gives `fallback`; out of range is clamped. */
export function intParam(raw: string | null | undefined, min: number, max: number, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** ?page= (1 is the first page). */
export const pageParam = (raw: string | null | undefined): number => intParam(raw, 1, MAX_PAGE, 1);
/** ?offset= (0 is the first row). */
export const offsetParam = (raw: string | null | undefined): number => intParam(raw, 0, MAX_OFFSET, 0);

/** D1 refuses a LIKE pattern longer than 50 bytes ("LIKE or GLOB pattern too complex") and then the whole request fails. */
export const LIKE_MAX_BYTES = 50;
const encoder = new TextEncoder();

/**
 * `%text%` for a LIKE, never longer than D1 allows: the text is cut, by whole characters (a multi-byte letter or an emoji is never split),
 * so that the pattern fits. With `escape` the wildcards % _ \ in the text are escaped with a backslash — the query then needs `ESCAPE '\'`.
 * Searching on more than ~45 characters is not a real use, so cutting is the right answer to a longer text (it used to be a server error).
 */
export function likeContains(text: string, escape = false): string {
  let out = "";
  let bytes = 2; // the two % signs
  for (const ch of text) {
    const piece = escape && (ch === "%" || ch === "_" || ch === "\\") ? `\\${ch}` : ch;
    const n = encoder.encode(piece).length;
    if (bytes + n > LIKE_MAX_BYTES) break;
    out += piece;
    bytes += n;
  }
  return `%${out}%`;
}
