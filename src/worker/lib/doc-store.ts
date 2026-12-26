/**
 * The VIBIN document store ("File Manager"): private files — contracts, invoices, logos, Excel and Word documents — kept in
 * the same D1 database as everything else, per area and per company, behind the same admin login and audit log.
 *
 * Why D1 and not a public folder / GitHub / R2 for now: the files are confidential, so they must never have a public URL
 * (a file is only ever served by an authorised, audited request); a Git repository keeps every version for ever and is
 * broadly readable; R2 needs an extra account step before the site can even be deployed. D1 needs nothing extra, is covered
 * by the same Time Travel back-ups and keeps a file, its folder and its audit trail consistent. The limits that follow from
 * it (a row may hold 2 MB, the database 500 MB / 10 GB) are handled here: files are cut into 900 KB pieces, one file may be
 * 10 MB, and the total is capped so documents can never fill the database the whole app lives in.
 *
 * This file holds the rules. Pure helpers come first (names, file types, "is this file what its name says", who may open which
 * area) so they can be unit-tested; the database functions after that.
 */
import type { Env } from "../env";

/* ------------------------------------------------------------------------------------------ *
 * Areas: who may open a folder
 * ------------------------------------------------------------------------------------------ */

export const AREAS = ["general", "company", "contracts", "finance", "owner"] as const;
export type Area = (typeof AREAS)[number];

/** The permission area that must be held *in addition to* the document-storage permission. */
const AREA_PERMISSION: Record<Exclude<Area, "owner">, string | null> = {
  general: null,
  company: "partners",
  contracts: "contracts",
  finance: "finance",
};

export interface Who {
  role: string | null | undefined;
  perms: readonly string[];
}

/** May this person open (`read`) or change (`write`) things in a folder of `area`? The owner always may, except `owner` areas are the owner's alone. */
export function canUseArea(who: Who, area: Area, mode: "read" | "write"): boolean {
  if (who.role === "owner") return true;
  if (area === "owner") return false;
  if (!who.perms.includes(`storage.${mode}`)) return false;
  const extra = AREA_PERMISSION[area];
  return extra === null || who.perms.includes(`${extra}.${mode}`);
}

/* ------------------------------------------------------------------------------------------ *
 * Names
 * ------------------------------------------------------------------------------------------ */

export const MAX_NAME_LENGTH = 120;

// Characters that can hide what a name really says (right-to-left overrides turn "invoice‮fdp.exe" into "invoiceexe.pdf"),
// plus control characters. Removed, never kept.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const SEPARATORS = /[\\/:*?"<>|]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/**
 * A safe, tidy file or folder name, or null if nothing usable is left. Path separators and the characters Windows forbids
 * become "-", invisible and direction-changing characters are dropped, whitespace is squeezed, leading/trailing dots and
 * spaces go (Windows trims them silently), over-long names are shortened (a file keeps its extension).
 */
export function cleanName(input: unknown, opts: { keepExtension?: boolean } = {}): string | null {
  if (typeof input !== "string") return null;
  let name = input.normalize("NFC").replace(INVISIBLE, "").replace(SEPARATORS, "-").replace(/\s+/g, " ").trim();
  name = name.replace(/^[. ]+|[. ]+$/g, "");
  if (!name || name === "." || name === "..") return null;
  if (RESERVED.test(name)) name = `_${name}`;
  const chars = [...name];
  if (chars.length > MAX_NAME_LENGTH) {
    const ext = opts.keepExtension ? extensionOf(name) : "";
    const keep = MAX_NAME_LENGTH - (ext ? ext.length + 1 : 0);
    name = chars.slice(0, Math.max(1, keep)).join("").replace(/[. ]+$/g, "") + (ext ? `.${ext}` : "");
  }
  return name;
}

/** Names are unique per folder ignoring upper/lower case. */
export const nameKey = (name: string): string => name.normalize("NFC").toLowerCase();

/** Lower-case extension without the dot ("" when there is none). */
export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i <= 0 || i === name.length - 1 ? "" : name.slice(i + 1).toLowerCase();
}

/** "report.pdf" -> "report (2).pdf": a free name when the wanted one is taken. */
export function numberedName(name: string, n: number): string {
  const ext = extensionOf(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  return `${base} (${n})${ext ? `.${ext}` : ""}`;
}

/* ------------------------------------------------------------------------------------------ *
 * File types
 * ------------------------------------------------------------------------------------------ */

type Sniff = "pdf" | "png" | "jpg" | "gif" | "webp" | "mp4" | "webm" | "ooxml" | "odf" | "zip" | "ole" | "rtf" | "text" | "svg";

export interface FileKind {
  mime: string;
  /** May the browser show it directly (a preview)? Only formats that cannot run script. Everything else is download-only. */
  inline: boolean;
  sniff: Sniff;
  /** Group for the type filter. */
  group: "pdf" | "image" | "video" | "document" | "sheet" | "presentation" | "text" | "archive";
}

const OOXML = (m: string): string => `application/vnd.openxmlformats-officedocument.${m}`;
const ODF = (m: string): string => `application/vnd.oasis.opendocument.${m}`;

export const ALLOWED_TYPES: Record<string, FileKind> = {
  pdf: { mime: "application/pdf", inline: true, sniff: "pdf", group: "pdf" },
  png: { mime: "image/png", inline: true, sniff: "png", group: "image" },
  jpg: { mime: "image/jpeg", inline: true, sniff: "jpg", group: "image" },
  jpeg: { mime: "image/jpeg", inline: true, sniff: "jpg", group: "image" },
  gif: { mime: "image/gif", inline: true, sniff: "gif", group: "image" },
  webp: { mime: "image/webp", inline: true, sniff: "webp", group: "image" },
  svg: { mime: "image/svg+xml", inline: false, sniff: "svg", group: "image" },
  // video (e.g. the social-media clips in Marketing): download only — never played or shown inside the admin page
  mp4: { mime: "video/mp4", inline: false, sniff: "mp4", group: "video" },
  mov: { mime: "video/quicktime", inline: false, sniff: "mp4", group: "video" },
  webm: { mime: "video/webm", inline: false, sniff: "webm", group: "video" },
  doc: { mime: "application/msword", inline: false, sniff: "ole", group: "document" },
  docx: { mime: OOXML("wordprocessingml.document"), inline: false, sniff: "ooxml", group: "document" },
  odt: { mime: ODF("text"), inline: false, sniff: "odf", group: "document" },
  rtf: { mime: "application/rtf", inline: false, sniff: "rtf", group: "document" },
  xls: { mime: "application/vnd.ms-excel", inline: false, sniff: "ole", group: "sheet" },
  xlsx: { mime: OOXML("spreadsheetml.sheet"), inline: false, sniff: "ooxml", group: "sheet" },
  ods: { mime: ODF("spreadsheet"), inline: false, sniff: "odf", group: "sheet" },
  csv: { mime: "text/csv", inline: false, sniff: "text", group: "sheet" },
  ppt: { mime: "application/vnd.ms-powerpoint", inline: false, sniff: "ole", group: "presentation" },
  pptx: { mime: OOXML("presentationml.presentation"), inline: false, sniff: "ooxml", group: "presentation" },
  odp: { mime: ODF("presentation"), inline: false, sniff: "odf", group: "presentation" },
  txt: { mime: "text/plain", inline: true, sniff: "text", group: "text" },
  md: { mime: "text/markdown", inline: false, sniff: "text", group: "text" },
  json: { mime: "application/json", inline: false, sniff: "text", group: "text" },
  zip: { mime: "application/zip", inline: false, sniff: "zip", group: "archive" },
};

/** Programs, scripts and installers: refused whatever the file says it is. Also catches the double extension "invoice.pdf.exe". */
const BLOCKED_EXTENSIONS = new Set(
  "exe dll bat cmd com scr msi msp vbs vbe js jse wsf wsh ps1 psm1 sh bash zsh jar apk app dmg iso lnk reg cpl hta jnlp pif php py pl rb mjs cjs ts tsx".split(" "),
);

export type TypeVerdict = { ok: true; ext: string; kind: FileKind } | { ok: false; reason: "blocked" | "unknown" | "none"; ext: string };

export function classify(fileName: string): TypeVerdict {
  const parts = fileName.toLowerCase().split(".");
  const ext = parts.length > 1 ? parts[parts.length - 1]! : "";
  if (!ext) return { ok: false, reason: "none", ext };
  // any dot-separated piece that is a program extension is a red flag ("invoice.exe.pdf" is fine to a browser but not to a person)
  if (parts.slice(1).some((p) => BLOCKED_EXTENSIONS.has(p))) return { ok: false, reason: "blocked", ext };
  const kind = ALLOWED_TYPES[ext];
  return kind ? { ok: true, ext, kind } : { ok: false, reason: "unknown", ext };
}

export const ALLOWED_EXTENSIONS_TEXT = Object.keys(ALLOWED_TYPES).sort().join(", ");

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));

/** Does the content look like what the extension claims? (A renamed .exe or a text file called .pdf is refused.) */
export function contentMatches(sniff: Sniff, bytes: Uint8Array): boolean {
  if (bytes.length === 0) return sniff === "text";
  switch (sniff) {
    case "pdf":
      return ascii(bytes, 0, Math.min(bytes.length, 1024)).includes("%PDF-");
    case "png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "jpg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case "gif":
      return ascii(bytes, 0, 4) === "GIF8";
    case "webp":
      return ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP";
    case "mp4": // every MP4 / MOV (ISO base media) file starts with a box whose type, at byte 4, is "ftyp"
      return bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp";
    case "webm": // Matroska / WebM: the EBML header
      return startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
    case "zip":
    case "odf":
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]);
    case "ooxml": {
      if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return false;
      // every Office Open XML package carries a "[Content_Types].xml" entry; its name is stored in plain in the zip headers
      const head = new TextDecoder("latin1").decode(bytes.slice(0, Math.min(bytes.length, 65536)));
      const tail = new TextDecoder("latin1").decode(bytes.slice(Math.max(0, bytes.length - 65536)));
      return head.includes("[Content_Types].xml") || tail.includes("[Content_Types].xml");
    }
    case "ole":
      return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "rtf":
      return ascii(bytes, 0, 5) === "{\\rtf";
    case "svg":
      return !hasNul(bytes) && new TextDecoder("utf-8").decode(bytes.slice(0, 4096)).toLowerCase().includes("<svg");
    case "text":
      return !hasNul(bytes);
  }
}
const hasNul = (b: Uint8Array) => b.slice(0, 8192).includes(0);

/**
 * An SVG is a picture, but also a small web page: it can carry a <script>, event handlers (onload=…), links that run script, embedded HTML
 * (<foreignObject>) and references to outside addresses (trackers). A logo needs none of that, so a file that has it is refused.
 * Returns what was found (in Dutch, for the message), or null for a clean file. (The download is always a locked-down attachment as well;
 * this keeps the file itself harmless if somebody opens it in a browser later.)
 */
export function svgActiveContent(bytes: Uint8Array): string | null {
  const text = new TextDecoder("utf-8").decode(bytes);
  const checks: Array<[RegExp, string]> = [
    [/<\s*script\b/i, "een script"],
    // deliberately simple: "on…=" anywhere after a space, quote or slash. A cleverer "only inside a tag" pattern can be fooled with a ">" inside an attribute value.
    [/[\s"'/]on[a-z]+\s*=/i, "een gebeurtenis-handler (zoals onload)"],
    [/javascript\s*:/i, "een javascript:-verwijzing"],
    [/data\s*:\s*(text\/html|application\/xhtml|image\/svg)/i, "ingebedde pagina's of afbeeldingen (data:-adres)"],
    [/<\s*foreignObject\b/i, "ingebedde HTML (foreignObject)"],
    [/<\s*(iframe|embed|object|applet|form|input|meta|base|link)\b/i, "een ingebed onderdeel dat er niet in thuishoort"],
    // an entity that points at a file or an address (XXE) or that smuggles in markup; the plain "name -> text" entities old Illustrator files carry are fine
    [/<!ENTITY\s+\S+\s+(SYSTEM|PUBLIC)\b/i, "een externe XML-verwijzing"],
    [/<!ENTITY\s+\S+\s+["'][^"']*</i, "een XML-entiteit met markup"],
    [/(?:xlink:)?href\s*=\s*["']\s*(?:https?:)?\/\//i, "een verwijzing naar een extern adres"],
    [/url\(\s*["']?\s*(?:https?:)?\/\//i, "een verwijzing naar een extern adres in de opmaak"],
    [/@import\b/i, "een @import in de opmaak"],
  ];
  for (const [re, what] of checks) if (re.test(text)) return what;
  return null;
}

export function typeGroupOf(ext: string): FileKind["group"] | "other" {
  return ALLOWED_TYPES[ext]?.group ?? "other";
}

/* ------------------------------------------------------------------------------------------ *
 * Limits
 * ------------------------------------------------------------------------------------------ */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** One D1 row may hold 2 MB; pieces of 900 KB leave room for the key columns. */
export const CHUNK_BYTES = 900_000;
export const MAX_FOLDER_DEPTH = 8;
/** Default ceiling for all documents together: the database also holds the whole app (free plan: 500 MB in total). */
export const DEFAULT_MAX_TOTAL_MB = 300;
export const maxTotalBytes = (env: Pick<Env, "DOCS_MAX_TOTAL_MB">): number => {
  const mb = Number(env.DOCS_MAX_TOTAL_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_TOTAL_MB) * 1024 * 1024;
};

/* ------------------------------------------------------------------------------------------ *
 * The standard folder tree
 * ------------------------------------------------------------------------------------------ */

export interface TreeSpec {
  key: string;
  name: string;
  parent: string | null;
  area: Area;
}

/**
 * The folders VIBIN keeps itself. Ids are derived from the key (`sys_<key>`), so creating them is repeatable and never
 * duplicates. Company dossiers hang under "Bedrijven" (see COMPANY_SUBFOLDERS).
 */
export const STANDARD_TREE: readonly TreeSpec[] = [
  { key: "root", name: "VIBIN", parent: null, area: "general" },
  { key: "bedrijven", name: "Bedrijven", parent: "root", area: "general" },
  { key: "administratie", name: "Administratie", parent: "root", area: "finance" },
  { key: "administratie_boekhouding", name: "Boekhouding", parent: "administratie", area: "finance" },
  { key: "administratie_facturen", name: "Facturen", parent: "administratie", area: "finance" },
  { key: "administratie_belastingen", name: "Belastingen", parent: "administratie", area: "finance" },
  { key: "contracten", name: "Contracten", parent: "root", area: "contracts" },
  { key: "contracten_templates", name: "Templates", parent: "contracten", area: "contracts" },
  { key: "contracten_ondertekend", name: "Ondertekende contracten", parent: "contracten", area: "contracts" },
  { key: "marketing", name: "Marketing", parent: "root", area: "general" },
  { key: "marketing_logos", name: "Logo's", parent: "marketing", area: "general" },
  { key: "marketing_social", name: "Social media", parent: "marketing", area: "general" },
  { key: "marketing_campagnes", name: "Campagnes", parent: "marketing", area: "general" },
  { key: "documentatie", name: "Documentatie", parent: "root", area: "general" },
  { key: "documentatie_technisch", name: "Technisch", parent: "documentatie", area: "general" },
  { key: "documentatie_handleidingen", name: "Handleidingen", parent: "documentatie", area: "general" },
  { key: "documentatie_beleid", name: "Beleid", parent: "documentatie", area: "general" },
  { key: "documentatie_brieven", name: "Brieven", parent: "documentatie", area: "general" },
  { key: "database", name: "Database", parent: "root", area: "owner" },
  { key: "database_exports", name: "Exports", parent: "database", area: "owner" },
  { key: "database_backups", name: "Backups", parent: "database", area: "owner" },
  { key: "intern", name: "Intern", parent: "root", area: "general" },
  { key: "intern_projecten", name: "Projectdocumenten", parent: "intern", area: "general" },
  { key: "intern_vergaderingen", name: "Vergaderingen", parent: "intern", area: "general" },
];

export const sysFolderId = (key: string): string => `sys_${key}`;
export const ROOT_FOLDER_ID = sysFolderId("root");

/** What every company dossier contains. `area` decides who may open it. */
export const COMPANY_SUBFOLDERS: readonly { key: string; name: string; area: Area }[] = [
  { key: "contracten", name: "Contracten", area: "contracts" },
  { key: "facturen", name: "Facturen", area: "finance" },
  { key: "betalingen", name: "Betalingen", area: "finance" },
  { key: "contactgegevens", name: "Contactgegevens", area: "company" },
  { key: "afbeeldingen", name: "Afbeeldingen", area: "company" },
];

export const companyFolderId = (companyId: string, key?: string): string => `co_${companyId}${key ? `_${key}` : ""}`;

/* ------------------------------------------------------------------------------------------ *
 * Bytes <-> database chunks
 * ------------------------------------------------------------------------------------------ */

const toArrayBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** Write the pieces of a file. A few at a time, so one request never carries more than ~3 MB of bytes. */
export async function writeChunks(db: D1Database, fileId: string, bytes: Uint8Array): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  for (let seq = 0, at = 0; at < bytes.length; seq++, at += CHUNK_BYTES) {
    const piece = bytes.subarray(at, Math.min(bytes.length, at + CHUNK_BYTES));
    stmts.push(db.prepare("INSERT INTO doc_file_chunks (file_id, seq, data) VALUES (?, ?, ?)").bind(fileId, seq, toArrayBuffer(piece)));
  }
  for (let i = 0; i < stmts.length; i += 3) await db.batch(stmts.slice(i, i + 3));
}

/** Read a file back. Throws if the pieces do not add up to the recorded size (a damaged file is never served as if it were fine). */
export async function readChunks(db: D1Database, fileId: string, expectedSize: number): Promise<Uint8Array> {
  const rows = await db.prepare("SELECT data FROM doc_file_chunks WHERE file_id = ? ORDER BY seq").bind(fileId).all<{ data: ArrayBuffer | number[] | null }>();
  const out = new Uint8Array(expectedSize);
  let at = 0;
  for (const r of rows.results) {
    const piece = Array.isArray(r.data) ? Uint8Array.from(r.data) : new Uint8Array(r.data ?? new ArrayBuffer(0));
    if (at + piece.length > expectedSize) throw new Error("stored file is larger than recorded");
    out.set(piece, at);
    at += piece.length;
  }
  if (at !== expectedSize) throw new Error("stored file is incomplete");
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ------------------------------------------------------------------------------------------ *
 * Serving a file
 * ------------------------------------------------------------------------------------------ */

/** RFC 5987/6266 header value: an ASCII fallback plus the real name in UTF-8. The name has already been cleaned, but is encoded anyway. */
export function contentDisposition(disposition: "attachment" | "inline", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/* ------------------------------------------------------------------------------------------ *
 * Where a file may be moved
 * ------------------------------------------------------------------------------------------ */

/**
 * Moving a file (or folder) to another area would change who can open it: out of `contracts` into `general`
 * would show it to everyone with document access. So moves stay inside one area; only the owner may cross.
 */
export const mayCrossAreas = (who: Who): boolean => who.role === "owner";

/** Group name -> the extensions it covers (for the "type" filter). */
export function extensionsOfGroup(group: string): string[] {
  return Object.entries(ALLOWED_TYPES)
    .filter(([, k]) => k.group === group)
    .map(([ext]) => ext);
}

export const TYPE_GROUPS: readonly { id: FileKind["group"]; label: string }[] = [
  { id: "pdf", label: "PDF" },
  { id: "document", label: "Word / tekst" },
  { id: "sheet", label: "Excel / csv" },
  { id: "presentation", label: "Presentaties" },
  { id: "image", label: "Afbeeldingen" },
  { id: "video", label: "Video's" },
  { id: "text", label: "Tekstbestanden" },
  { id: "archive", label: "Zip" },
];
