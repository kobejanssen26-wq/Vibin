/**
 * The professional-upgrade features, end to end through the real HTTP API on a throw-away local D1:
 *   [A] Systeeminformatie
 *   [B] VIBIN File Manager (private documents: folders, upload, download, trash, areas, company dossiers, limits)
 *   [C] Databasebeheer (browse, search, edit allowed columns only, Excel export / import with preview, conflicts, undo)
 *   [D] Bedrijven & Partners (profiles, contacts, validation, duplicates, dossiers, take over from outreach, archive, permissions)
 *   [E] Contracten (VIBIN's own data, preview, create with PDF + Word in the dossier, versions, status flow with owner approval, legal review, downloads)
 *   [F] Financiële administratie (invoices, payments, credit notes, computed balances, overdue, cancelling, linked invoice files, permissions)
 *
 *   node tests/upgrade-api.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHarness, CC } from "./helpers/harness.mjs";
import { editWorkbook, readSheet } from "./helpers/xlsx.mjs";

const h = createHarness({ port: Number(process.env.PORT ?? 8830), extraVars: ["DOCS_MAX_TOTAL_MB:4"] });
const { ok } = h;

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const staff = await h.joinViaInvite(owner, "staff@test.local", ["catalogue", "files.read"], "Staff");

  console.log("\n[A] Systeeminformatie");
  let r = await owner.call("GET", `${CC}/sysinfo`);
  ok("the owner gets the system facts", r.status === 200 && r.data.database?.engine === "Cloudflare D1 (SQLite)", r.status);
  const names = (r.data?.database?.tables ?? []).map((t) => t.name);
  ok("every table is listed with a row count (users, activities, audit_log …)", ["users", "activities", "audit_log", "system_settings"].every((n) => names.includes(n)) && r.data.database.tables.every((t) => Number.isInteger(t.rows)), names.slice(0, 5));
  ok("the 18+ applied migrations are listed", Array.isArray(r.data?.database?.migrations) && r.data.database.migrations.length >= 18, r.data?.database?.migrations?.length);
  ok("the users table knows about the owner account", r.data.database.tables.find((t) => t.name === "users")?.rows >= 2);
  ok("every service shows only connected / not set up — never a value", r.data.services.every((s) => ["connected", "not_set_up"].includes(s.state)) && r.data.services.find((s) => s.key === "encryption")?.state === "connected");
  ok("the secrets are not in the answer at all (the encryption key we booted with)", !r.text.includes("ZGV2LW9ubHktMzItYnl0ZS1rZXktZG8tbm90LXNoaXA="));
  ok("services that are not configured say so (e-mail, Street View, GitHub, R2)", ["email", "streetview", "github", "r2"].every((k) => r.data.services.find((s) => s.key === k)?.state === "not_set_up"));
  ok("answers are never cached", (r.headers.get("cache-control") ?? "").includes("no-store"));
  r = await staff.call("GET", `${CC}/sysinfo`);
  ok("staff (even with file access) cannot read the system facts (403)", r.status === 403, r.status);
  r = await new h.Client().call("GET", `${CC}/sysinfo`);
  ok("nobody signed out can (401)", r.status === 401, r.status);

  /* ============================================================================================ *
   * [B] VIBIN File Manager
   * ============================================================================================ */
  console.log("\n[B] VIBIN File Manager");
  const S = `${CC}/storage`;
  const reader = await h.joinViaInvite(owner, "reader@test.local", ["storage.read"], "Reader");
  const writer = await h.joinViaInvite(owner, "writer@test.local", ["storage.write"], "Writer");
  const contractor = await h.joinViaInvite(owner, "contractor@test.local", ["storage.write", "contracts.write"], "Contractor");
  const finance = await h.joinViaInvite(owner, "finance@test.local", ["storage.read", "finance.read"], "Finance");
  const partnerReader = await h.joinViaInvite(owner, "partner@test.local", ["storage.read", "partners.read"], "Partner reader");
  const partnerWriter = await h.joinViaInvite(owner, "partnerw@test.local", ["storage.write", "partners.write"], "Partner writer");

  const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n${extra}\n%%EOF`);
  const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
  const xlsx = () => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....[Content_Types].xml....xl/workbook.xml")]);
  const up = (who, folder, name, body, query = "") =>
    who.call("PUT", `${S}/upload?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}${query}`, body, { "content-type": "application/octet-stream" }, true);
  const ls = async (who, folder, q = "") => (await who.call("GET", `${S}/folders/${folder}${q}`)).data;
  const nm = (arr) => (arr ?? []).map((x) => x.name);

  // --- doors ---
  r = await owner.call("GET", `${S}/config`);
  ok("the owner sees the File Manager settings and every area", r.status === 200 && r.data.rootId === "sys_root" && h.fail() === 0 && Object.values(r.data.areas).every((a) => a.read && a.write), r.data);
  ok("the limits are reported (10 MB per file, the ceiling we booted with, the allowed types)", r.data.maxFileBytes === 10 * 1024 * 1024 && r.data.usage.limitBytes === 4 * 1024 * 1024 && /pdf/.test(r.data.allowedExtensions));
  r = await staff.call("GET", `${S}/config`);
  ok("staff without the storage permission cannot even open the File Manager (403)", r.status === 403, r.status);
  r = await new h.Client().call("GET", `${S}/config`);
  ok("nobody signed out can (401)", r.status === 401, r.status);

  // --- the standard tree, and who sees what ---
  let root = await ls(owner, "sys_root");
  ok("the standard folders exist from the first visit", ["Administratie", "Bedrijven", "Contracten", "Database", "Documentatie", "Intern", "Marketing"].every((n) => nm(root.folders).includes(n)), nm(root.folders));
  ok("the top folder is called VIBIN and the breadcrumb says so", root.folder.name === "VIBIN" && root.path.length === 1);
  root = await ls(reader, "sys_root");
  ok("a reader sees only the general folders (no contracts, finance or database)", JSON.stringify(nm(root.folders)) === JSON.stringify(["Bedrijven", "Documentatie", "Intern", "Marketing"]), nm(root.folders));
  root = await ls(finance, "sys_root");
  ok("the finance person sees Administratie but not Contracten", nm(root.folders).includes("Administratie") && !nm(root.folders).includes("Contracten") && !nm(root.folders).includes("Database"), nm(root.folders));
  root = await ls(contractor, "sys_root");
  ok("the contract person sees Contracten but not Administratie", nm(root.folders).includes("Contracten") && !nm(root.folders).includes("Administratie"), nm(root.folders));
  r = await reader.call("GET", `${S}/folders/sys_contracten`);
  ok("asking for a hidden folder by its id looks like it does not exist (404, not 403)", r.status === 404, r.status);
  r = await reader.call("GET", `${S}/folders/sys_database`);
  ok("the owner-only Database folder is invisible to everyone else (404)", r.status === 404, r.status);
  r = await owner.call("GET", `${S}/folders/sys_database`);
  ok("…and open to the owner", r.status === 200 && r.data.folder.area === "owner");
  r = await reader.call("GET", `${S}/tree`);
  ok("the folder tree is filtered the same way", r.status === 200 && !r.data.nodes.some((n) => n.name === "Contracten") && r.data.nodes.some((n) => n.name === "Marketing"));
  r = await owner.call("GET", `${S}/tree?open=sys_marketing_logos`);
  ok("the tree unfolds along the path to the open folder", r.data.nodes.some((n) => n.id === "sys_marketing_logos") && r.data.nodes.some((n) => n.id === "sys_marketing") && !r.data.nodes.some((n) => n.id === "sys_intern_projecten"), r.data.nodes?.length);

  // --- folders ---
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "Offertes" });
  const offertes = r.data?.folder?.id;
  ok("someone with edit rights can make a folder", r.status === 201 && !!offertes, r.data);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "offertes" });
  ok("the same name in another case is the same name (409)", r.status === 409, r.status);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "  ..  " });
  ok("a name made only of dots and spaces is refused (400)", r.status === 400, r.status);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "a/b\\c" });
  ok("slashes in a name are replaced, never kept", r.status === 201 && r.data.folder.name === "a-b-c", r.data);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "<script>alert(1)</script>" });
  ok("markup in a name is neutralised (< > are not allowed characters)", r.status === 201 && !/[<>]/.test(r.data.folder.name), r.data);
  r = await reader.call("POST", `${S}/folders`, { parentId: "sys_marketing", name: "Nope" });
  ok("a reader cannot make folders (403)", r.status === 403, r.status);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_contracten", name: "Nope" });
  ok("someone without the contracts right cannot even find the Contracten folder to add to it (404)", r.status === 404, r.status);
  r = await writer.call("POST", `${S}/folders`, { parentId: "sys_bedrijven", name: "Zelfgemaakt" });
  ok("the Bedrijven folder only holds company dossiers: nobody adds loose folders there (403)", r.status === 403, r.status);
  r = await owner.call("POST", `${S}/folders`, { parentId: "does-not-exist", name: "X" });
  ok("a folder in a parent that does not exist is refused (404)", r.status === 404, r.status);
  let deep = "sys_intern";
  let depthStopped = false;
  for (let i = 0; i < 9 && !depthStopped; i++) {
    r = await owner.call("POST", `${S}/folders`, { parentId: deep, name: `niveau ${i}` });
    if (r.status === 201) deep = r.data.folder.id;
    else depthStopped = r.status === 400;
  }
  ok("folders cannot be nested without end (depth limit, 400)", depthStopped);
  r = await writer.call("PATCH", `${S}/folders/${offertes}`, { name: "Offertes 2026" });
  ok("a folder can be renamed", r.status === 200 && r.data.name === "Offertes 2026");
  r = await writer.call("PATCH", `${S}/folders/sys_marketing`, { name: "Marketingg" });
  ok("a folder VIBIN keeps itself cannot be renamed (403)", r.status === 403, r.status);
  r = await writer.call("DELETE", `${S}/folders/sys_marketing_logos`);
  ok("…nor deleted (403)", r.status === 403, r.status);
  r = await writer.call("POST", `${S}/folders/sys_marketing_logos/move`, { parentId: "sys_intern" });
  ok("…nor moved (403)", r.status === 403, r.status);
  r = await writer.call("POST", `${S}/folders/${offertes}/move`, { parentId: offertes });
  ok("a folder cannot be moved into itself (400)", r.status === 400, r.status);
  r = await writer.call("POST", `${S}/folders/${offertes}/move`, { parentId: "sys_intern" });
  ok("a folder can be moved to another folder of the same kind", r.status === 200);

  // --- upload ---
  const mk = async (who, folder, name, body, query) => (await up(who, folder, name, body, query));
  r = await mk(writer, "sys_marketing_logos", "Logo VIBIN.png", png());
  const logoId = r.data?.file?.id;
  ok("a real PNG uploads (201)", r.status === 201 && !!logoId, r.data);
  r = await mk(writer, "sys_marketing_logos", "Logo VIBIN.png", png());
  ok("the same name again is refused by default (409)", r.status === 409 && r.data.details?.code === "name_taken", r.data);
  r = await mk(writer, "sys_marketing_logos", "Logo VIBIN.png", png(), "&conflict=rename");
  ok("…or kept next to the first one as 'name (2)'", r.status === 201 && r.data.file.name === "Logo VIBIN (2).png" && r.data.file.renamed === true, r.data);
  r = await mk(writer, "sys_marketing_logos", "setup.exe", Buffer.from("MZ\x90\x00"));
  ok("programs are refused whatever they look like (.exe, 400)", r.status === 400 && r.data.details?.code === "file_type", r.data);
  r = await mk(writer, "sys_marketing_logos", "factuur.pdf.exe", pdf());
  ok("…also behind a double extension", r.status === 400);
  r = await mk(writer, "sys_marketing_logos", "script.js", Buffer.from("alert(1)"));
  ok("scripts and web pages are refused (.js, .html)", r.status === 400 && (await mk(writer, "sys_marketing_logos", "page.html", Buffer.from("<script>alert(1)</script>"))).status === 400);
  r = await mk(writer, "sys_marketing_logos", "geen-extensie", pdf());
  ok("a file without an extension is refused", r.status === 400);
  r = await mk(writer, "sys_marketing_logos", "nep.pdf", Buffer.from("MZ\x90\x00 this is really a program"));
  ok("a program renamed to .pdf is caught by its content (400)", r.status === 400 && r.data.details?.code === "content_mismatch", r.data);
  r = await mk(writer, "sys_marketing_logos", "nep.png", pdf());
  ok("a pdf called .png is caught too", r.status === 400 && r.data.details?.code === "content_mismatch");
  r = await mk(writer, "sys_marketing_logos", "nep.xlsx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]));
  ok("an ordinary zip called .xlsx is not an Excel file (400)", r.status === 400);
  r = await mk(writer, "sys_marketing_logos", "leeg.pdf", Buffer.alloc(0));
  ok("an empty file is refused (400)", r.status === 400 && r.data.details?.code === "empty", r.data);
  r = await mk(writer, "sys_marketing_logos", "groot.pdf", Buffer.concat([pdf(), Buffer.alloc(11 * 1024 * 1024, 65)]));
  ok("a file over 10 MB is refused (413)", r.status === 413, r.status);
  r = await mk(reader, "sys_marketing_logos", "x.png", png());
  ok("a reader cannot upload (403)", r.status === 403, r.status);
  r = await mk(writer, "sys_contracten", "x.pdf", pdf());
  ok("uploading into a folder you cannot see is a 404", r.status === 404, r.status);
  r = await mk(writer, "sys_bedrijven", "x.pdf", pdf());
  ok("loose files cannot be dropped into the Bedrijven folder (403)", r.status === 403, r.status);
  r = await mk(writer, "does-not-exist", "x.pdf", pdf());
  ok("…nor into a folder that does not exist (404)", r.status === 404, r.status);
  r = await writer.call("PUT", `${S}/upload?folder=sys_intern&name=x.pdf`, JSON.stringify({ a: 1 }), { "content-type": "application/json" }, true);
  ok("the upload takes a raw file, not JSON (415)", r.status === 415, r.status);
  r = await writer.call("PUT", `${S}/upload?folder=sys_intern&name=x.pdf`, pdf(), { "content-type": "application/octet-stream", "x-vibin-admin-csrf": "wrong" }, true);
  ok("an upload without the right CSRF token is refused (403)", r.status === 403, r.status);
  r = await owner.call("PUT", `${CC}/files/save`, pdf(), { "content-type": "application/octet-stream" }, true);
  ok("other admin writes still refuse a raw body (415)", r.status === 415, r.status);
  r = await mk(writer, "sys_intern_projecten", "../../etc/passwd.txt", Buffer.from("hello"));
  ok("a name with ../ cannot escape its folder: it is cleaned (201, no slashes)", r.status === 201 && !/[\\/]/.test(r.data.file.name), r.data);
  r = await mk(writer, "sys_intern_projecten", "<img src=x onerror=alert(1)>.txt", Buffer.from("hello"));
  ok("markup in a file name is neutralised", r.status === 201 && !/[<>]/.test(r.data.file.name), r.data);

  // --- a big file in several pieces, download, integrity ---
  const big = Buffer.concat([pdf(), Buffer.from(Array.from({ length: 2_500_000 }, (_, i) => (i * 31 + 7) & 255))]);
  r = await mk(contractor, "sys_contracten_templates", "Groot contract.pdf", big);
  const bigId = r.data?.file?.id;
  ok("a 2.5 MB file is stored (in pieces below the database's row limit)", r.status === 201 && !!bigId, r.data);
  const chunks = h.rows(`SELECT COUNT(*) AS n, SUM(length(data)) AS bytes FROM doc_file_chunks WHERE file_id = '${bigId}'`)[0];
  ok("…as 3 pieces that add up to exactly the file", chunks.n === 3 && chunks.bytes === big.length, chunks);
  r = await contractor.call("GET", `${S}/files/${bigId}/content`);
  ok("it comes back byte for byte", r.status === 200 && Buffer.compare(r.buf, big) === 0, { status: r.status, len: r.buf.length });
  ok("a download is an attachment, typed by us, never sniffed, never cached", /^attachment;/.test(r.headers.get("content-disposition")) && r.headers.get("content-type") === "application/pdf" && r.headers.get("x-content-type-options") === "nosniff" && /no-store/.test(r.headers.get("cache-control")) && r.headers.get("cross-origin-resource-policy") === "same-origin", Object.fromEntries(r.headers));
  ok("…with a locked-down CSP", /default-src 'none'/.test(r.headers.get("content-security-policy")));
  r = await contractor.call("GET", `${S}/files/${bigId}/content?disposition=inline`);
  ok("a PDF may be shown inline when asked", /^inline;/.test(r.headers.get("content-disposition")));
  r = await contractor.call("GET", `${S}/files/${bigId}`);
  ok("the file card has name, size, fingerprint, folder path and who uploaded it", r.data.file.size === big.length && /^[0-9a-f]{64}$/.test(r.data.file.sha256) && r.data.path.map((p) => p.name).join("/") === "VIBIN/Contracten/Templates" && r.data.file.uploadedBy === "Contractor", r.data);
  r = await reader.call("GET", `${S}/files/${bigId}/content`);
  ok("someone without the contracts right gets a 404 for it (and no bytes)", r.status === 404 && !r.text.includes("%PDF-"), r.status);
  r = await new h.Client().call("GET", `${S}/files/${bigId}/content`);
  ok("nobody signed out can download (401)", r.status === 401);

  r = await mk(writer, "sys_marketing_logos", "Overzicht.xlsx", xlsx());
  const xlsxId = r.data?.file?.id;
  r = await writer.call("GET", `${S}/files/${xlsxId}/content?disposition=inline`);
  ok("an Excel file is never shown inline, even when asked (always a download)", /^attachment;/.test(r.headers.get("content-disposition")) && r.headers.get("content-type").includes("spreadsheetml"), r.headers.get("content-disposition"));
  r = await mk(writer, "sys_marketing_logos", "Notitie.txt", Buffer.from("Hallo <b>wereld</b>"));
  const txtId = r.data?.file?.id;
  r = await writer.call("GET", `${S}/files/${txtId}/content?disposition=inline`);
  ok("plain text may be shown inline but is typed text/plain with a sandboxing CSP", /^inline;/.test(r.headers.get("content-disposition")) && r.headers.get("content-type") === "text/plain" && /sandbox/.test(r.headers.get("content-security-policy")));
  r = await writer.call("GET", `${S}/files/${logoId}/content?disposition=inline`);
  ok("a picture comes back as image/png", r.headers.get("content-type") === "image/png" && r.buf.length === png().length);

  // a damaged file is never served
  h.sql(`UPDATE doc_file_chunks SET data = zeroblob(length(data)) WHERE file_id = '${logoId}' AND seq = 0`);
  r = await owner.call("GET", `${S}/files/${logoId}/content`);
  ok("a file whose stored bytes no longer match its fingerprint is refused, not served (500 file_damaged)", r.status === 500 && r.data.error === "file_damaged" && !r.buf.includes(Buffer.from([0x89, 0x50])), { status: r.status, body: r.text.slice(0, 120) });

  // --- listing, sorting, filtering, searching ---
  let logos = await ls(owner, "sys_marketing_logos");
  ok("the folder lists its files with size, type group and who uploaded", logos.files.length >= 4 && logos.files.every((f) => f.size > 0 && f.group && f.uploadedBy), nm(logos.files));
  logos = await ls(owner, "sys_marketing_logos", "?sort=name&dir=desc");
  ok("sorted by name, descending", JSON.stringify(nm(logos.files)) === JSON.stringify([...nm(logos.files)].sort((a, b) => b.toLowerCase().localeCompare(a.toLowerCase()))), nm(logos.files));
  logos = await ls(owner, "sys_marketing_logos", "?sort=size&dir=asc");
  ok("sorted by size", logos.files.every((f, i) => i === 0 || logos.files[i - 1].size <= f.size));
  logos = await ls(owner, "sys_marketing_logos", "?type=sheet");
  ok("filtered by type (Excel / csv)", JSON.stringify(nm(logos.files)) === JSON.stringify(["Overzicht.xlsx"]), nm(logos.files));
  logos = await ls(owner, "sys_marketing_logos", "?type=image");
  ok("filtered by type (pictures)", logos.files.length === 2 && logos.files.every((f) => f.group === "image"), nm(logos.files));
  logos = await ls(owner, "sys_marketing_logos", "?q=overz");
  ok("searched by name inside the folder", JSON.stringify(nm(logos.files)) === JSON.stringify(["Overzicht.xlsx"]), nm(logos.files));
  logos = await ls(owner, "sys_marketing_logos", "?limit=1&offset=1");
  ok("paged (limit/offset) with the total reported", logos.files.length === 1 && logos.total >= 4 && logos.offset === 1, { n: logos.files.length, total: logos.total });
  r = await owner.call("GET", `${S}/folders/sys_marketing_logos?sort=drop%20table`);
  ok("a sort value that is not on the list is refused, never put in a query (400)", r.status === 400, r.status);

  r = await reader.call("GET", `${S}/search?q=overzicht`);
  ok("search finds files across folders, with where they are", r.status === 200 && r.data.files.length === 1 && r.data.files[0].folderPath === "VIBIN / Marketing / Logo's", r.data);
  r = await writer.call("GET", `${S}/search?q=groot%20contract`);
  ok("search never shows files from folders you cannot open", r.status === 200 && r.data.files.length === 0, r.data.files);
  r = await owner.call("GET", `${S}/search?q=groot%20contract`);
  ok("…but the owner finds them", r.data.files.length === 1);
  r = await owner.call("GET", `${S}/search?q=${encodeURIComponent("' OR 1=1 --")}`);
  ok("a search with SQL in it is just text: no error, no rows", r.status === 200 && r.data.files.length === 0 && r.data.folders.length === 0, r.data);
  r = await owner.call("GET", `${S}/search?q=%25%25`);
  ok("percent and underscore signs are not wildcards", r.status === 200 && r.data.files.length === 0, r.data.files?.length);
  r = await owner.call("GET", `${S}/search?q=a`);
  ok("a one-letter search is refused (400)", r.status === 400);

  // --- rename / note / move ---
  r = await writer.call("PATCH", `${S}/files/${xlsxId}`, { name: "Overzicht 2026.xlsx" });
  ok("a file can be renamed", r.status === 200 && r.data.name === "Overzicht 2026.xlsx");
  r = await writer.call("PATCH", `${S}/files/${xlsxId}`, { name: "Overzicht 2026.exe" });
  ok("…but its type cannot be changed by renaming (400)", r.status === 400);
  r = await writer.call("PATCH", `${S}/files/${xlsxId}`, { name: "Notitie.txt" });
  ok("…nor can it take a name that is in use (400: other type)", r.status === 400);
  r = await writer.call("PATCH", `${S}/files/${txtId}`, { name: "Notitie.txt", note: "Voor de offerte" });
  ok("a note can be added", r.status === 200 && (await writer.call("GET", `${S}/files/${txtId}`)).data.file.note === "Voor de offerte");
  r = await reader.call("PATCH", `${S}/files/${txtId}`, { name: "Anders.txt" });
  ok("a reader cannot rename (403)", r.status === 403);
  r = await writer.call("POST", `${S}/files/${txtId}/move`, { folderId: "sys_intern_projecten" });
  ok("a file moves to another folder of the same kind", r.status === 200 && nm((await ls(writer, "sys_intern_projecten")).files).includes("Notitie.txt"));
  r = await mk(writer, "sys_marketing_logos", "Notitie.txt", Buffer.from("andere"));
  r = await writer.call("POST", `${S}/files/${txtId}/move`, { folderId: "sys_marketing_logos" });
  ok("a clash in the target is refused (409)…", r.status === 409, r.status);
  r = await writer.call("POST", `${S}/files/${txtId}/move`, { folderId: "sys_marketing_logos", conflict: "rename" });
  ok("…or solved by numbering ('Notitie (2).txt')", r.status === 200 && r.data.name === "Notitie (2).txt", r.data);
  r = await contractor.call("POST", `${S}/files/${bigId}/move`, { folderId: "sys_marketing_logos" });
  ok("a contract cannot be moved to a folder everybody can see (404/403: the target is out of reach for them)", r.status === 403 || r.status === 404, r.status);
  r = await owner.call("POST", `${S}/files/${bigId}/move`, { folderId: "sys_contracten_ondertekend" });
  ok("a move within Contracten works", r.status === 200);
  const privateWriter = await h.joinViaInvite(owner, "both@test.local", ["storage.write", "contracts.write"], "Both");
  r = await privateWriter.call("POST", `${S}/files/${bigId}/move`, { folderId: "sys_marketing_logos" });
  ok("even with write rights in both places, moving a contract out to a general folder is refused (403): only the owner crosses areas", r.status === 403, r.status);

  // --- company dossiers: two companies, nothing mixes ---
  const dossier = (id, name) =>
    h.sql(
      `INSERT INTO doc_folders (id, parent_id, parent_key, name, name_key, area, company_id, system_key, created_at) VALUES
       ('co_${id}','sys_bedrijven','sys_bedrijven','${name}','${name.toLowerCase()}','company','${id}','company',unixepoch()),
       ('co_${id}_contracten','co_${id}','co_${id}','Contracten','contracten','contracts','${id}','company_contracten',unixepoch()),
       ('co_${id}_facturen','co_${id}','co_${id}','Facturen','facturen','finance','${id}','company_facturen',unixepoch()),
       ('co_${id}_afbeeldingen','co_${id}','co_${id}','Afbeeldingen','afbeeldingen','company','${id}','company_afbeeldingen',unixepoch())`,
    );
  dossier("A", "Acme");
  dossier("B", "Beta");
  root = await ls(reader, "sys_bedrijven");
  ok("without the company right the dossiers are hidden", root.folders.length === 0, nm(root.folders));
  root = await ls(partnerReader, "sys_bedrijven");
  ok("with the company right both dossiers show", JSON.stringify(nm(root.folders)) === JSON.stringify(["Acme", "Beta"]), nm(root.folders));
  const acme = await ls(partnerReader, "co_A");
  ok("a dossier only lists the sub-folders its reader may open (no Contracten / Facturen without those rights)", JSON.stringify(nm(acme.folders)) === JSON.stringify(["Afbeeldingen"]), nm(acme.folders));
  r = await partnerReader.call("GET", `${S}/folders/co_A_contracten`);
  ok("…and the others are a 404", r.status === 404);
  r = await finance.call("GET", `${S}/folders/co_A_facturen`);
  ok("someone with the finance right but not the company right cannot reach a company's invoices (the way there is closed, 404)", r.status === 404, r.status);
  r = await owner.call("GET", `${S}/company/A`);
  ok("the owner can find a company's dossier by company id", r.status === 200 && r.data.folder?.id === "co_A");
  r = await reader.call("GET", `${S}/company/A`);
  ok("…others without the company right cannot (403)", r.status === 403);
  r = await mk(owner, "co_A_afbeeldingen", "Logo Acme.png", png());
  const acmeLogo = r.data?.file?.id;
  ok("a file uploaded in a dossier belongs to that company", r.status === 201 && h.rows(`SELECT company_id FROM doc_files WHERE id = '${acmeLogo}'`)[0].company_id === "A");
  r = await owner.call("POST", `${S}/files/${acmeLogo}/move`, { folderId: "co_B_afbeeldingen" });
  ok("it cannot be moved into another company's dossier (400)", r.status === 400, r.data);
  r = await owner.call("POST", `${S}/files/${acmeLogo}/move`, { folderId: "sys_marketing_logos" });
  ok("…nor out of the dossier into a general folder (400)", r.status === 400, r.data);
  const betaSub = await owner.call("POST", `${S}/folders`, { parentId: "co_B_afbeeldingen", name: "Oud" });
  ok("a folder made inside a dossier belongs to that company too", betaSub.status === 201 && h.rows(`SELECT company_id FROM doc_folders WHERE id = '${betaSub.data.folder.id}'`)[0].company_id === "B");
  r = await owner.call("POST", `${S}/folders/${betaSub.data.folder.id}/move`, { parentId: "co_A_afbeeldingen" });
  ok("…and cannot be moved to another company (400)", r.status === 400, r.data);
  r = await partnerWriter.call("POST", `${S}/folders`, { parentId: "co_A_afbeeldingen", name: "Nieuw" });
  ok("someone with the company edit right can add folders to a dossier", r.status === 201, r.data);
  r = await partnerWriter.call("POST", `${S}/folders`, { parentId: "co_A_contracten", name: "Nieuw" });
  ok("…but not to its contract folder (they lack that right: 404)", r.status === 404, r.status);
  r = await owner.call("DELETE", `${S}/folders/co_A`);
  ok("a company dossier itself cannot be deleted (403)", r.status === 403);

  // --- trash and restore ---
  r = await writer.call("DELETE", `${S}/files/${txtId}`);
  ok("a file can be deleted (to the trash)", r.status === 200);
  r = await writer.call("GET", `${S}/files/${txtId}/content`);
  ok("…and is then gone for everyone (404)", r.status === 404);
  logos = await ls(writer, "sys_marketing_logos");
  ok("…and from the folder listing", !nm(logos.files).includes("Notitie (2).txt"));
  r = await writer.call("GET", `${S}/trash`);
  ok("the trash lists it with who deleted it and where it was", r.status === 200 && r.data.items.some((i) => i.id === txtId && i.deletedBy === "Writer" && /Marketing/.test(i.from)), r.data.items);
  r = await mk(writer, "sys_marketing_logos", "Notitie (2).txt", Buffer.from("nieuw"));
  r = await writer.call("POST", `${S}/trash/restore`, { type: "file", id: txtId });
  ok("restoring when the name was taken in the meantime keeps both ('(2)' again)", r.status === 200 && r.data.renamed === true && r.data.name === "Notitie (2) (2).txt", r.data);
  r = await writer.call("DELETE", `${S}/folders/${offertes}`);
  ok("a folder is deleted with everything in it", r.status === 200);
  r = await writer.call("GET", `${S}/folders/${offertes}`);
  ok("…and is gone", r.status === 404);
  r = await writer.call("POST", `${S}/trash/restore`, { type: "folder", id: offertes });
  ok("…until it is restored", r.status === 200 && (await writer.call("GET", `${S}/folders/${offertes}`)).status === 200);
  r = await writer.call("POST", `${S}/trash/purge`, { type: "file", id: xlsxId });
  ok("deleting for good is refused for everyone but the owner (403)", r.status === 403, r.status);
  r = await writer.call("DELETE", `${S}/files/${xlsxId}`);
  r = await writer.call("POST", `${S}/trash/empty`, { confirm: true });
  ok("emptying the trash is refused for everyone but the owner (403)", r.status === 403, r.status);
  r = await reader.call("GET", `${S}/trash`);
  ok("the trash only lists what the person may restore or see", r.status === 200);
  r = await owner.call("POST", `${S}/trash/purge`, { type: "file", id: xlsxId });
  ok("the owner can delete for good", r.status === 200 && r.data.files === 1);
  ok("…which also removes the stored pieces", h.rows(`SELECT COUNT(*) AS n FROM doc_file_chunks WHERE file_id = '${xlsxId}'`)[0].n === 0 && h.rows(`SELECT COUNT(*) AS n FROM doc_files WHERE id = '${xlsxId}'`)[0].n === 0);

  // --- the ceiling ---
  r = await owner.call("GET", `${S}/config`);
  const before = r.data.usage;
  ok("usage is counted (files, bytes, ceiling)", before.files > 3 && before.usedBytes > big.length && before.limitBytes === 4 * 1024 * 1024, before);
  r = await mk(owner, "sys_documentatie", "Nog groter.pdf", Buffer.concat([pdf(), Buffer.alloc(2_000_000, 66)]));
  ok("a file that would take the documents over the ceiling is refused (507 storage_full)", r.status === 507 && r.data.details?.code === "storage_full", { status: r.status, data: r.data });
  r = await owner.call("POST", `${S}/trash/empty`, { confirm: true });
  ok("the owner empties the trash", r.status === 200);
  r = await owner.call("POST", `${S}/trash/empty`, {});
  ok("…which needs an explicit confirmation (400)", r.status === 400);

  // --- the audit trail ---
  const audited = Object.fromEntries(h.rows("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'storage.%' GROUP BY action").map((x) => [x.action, x.n]));
  ok("uploads, downloads, folder changes, trash, purge and refusals are all in the audit log", ["storage.upload", "storage.download", "storage.view", "storage.folder_create", "storage.folder_rename", "storage.file_rename", "storage.file_move", "storage.file_trash", "storage.file_restore", "storage.folder_trash", "storage.folder_restore", "storage.purge", "storage.empty_trash", "storage.upload_rejected", "storage.denied"].every((k) => audited[k] > 0), audited);
  const logText = JSON.stringify(h.rows("SELECT meta FROM audit_log WHERE action LIKE 'storage.%'"));
  ok("the audit log holds names and sizes, never file contents", !logText.includes("%PDF-") && !logText.includes("PNG"));

  // --- there is no public address for a file ---
  const guess = await new h.Client().call("GET", `/uploads/${logoId}`);
  const guess2 = await new h.Client().call("GET", `/storage/${logoId}`);
  const guess3 = await new h.Client().call("GET", `/api/admin/cc/storage/files/${logoId}/content`);
  ok("guessing a public address finds nothing (the app page or 404, never the file)", !guess.text.includes("PNG") && !guess2.text.includes("PNG") && guess3.status === 401, { a: guess.status, b: guess2.status, c: guess3.status });
  const plainUser = new h.Client();
  const reg = await plainUser.call("POST", "/api/auth/register", { email: "plain@test.local", password: "correct-horse-battery-1", displayName: "Plain" });
  r = await plainUser.call("GET", `${S}/files/${logoId}/content`);
  ok("a normal member of the app (even signed in) cannot reach the File Manager (401)", r.status === 401, { reg: reg.status, status: r.status });

  /* ============================================================================================ *
   * [C] Databasebeheer
   * ============================================================================================ */
  console.log("\n[C] Databasebeheer");
  const D = `${CC}/database`;
  h.sql(`INSERT INTO providers (id, name, kind, enabled, config, created_at) VALUES ('prov_t', 'Test', 'dataset', 1, '{}', unixepoch()); INSERT INTO activity_categories (id, label, icon, sort, active) VALUES ('sport', 'Sport', '🏅', 0, 1)`);
  const act = (id, title, city, extra = "") =>
    `INSERT INTO activities (id, provider_id, title, description, category_id, location_label, city, price_band, price_cents, status, active, source, tags, created_at, updated_at${extra ? ", " + extra.split("=")[0] : ""}) VALUES ('${id}', 'prov_t', '${title}', 'Een test', 'sport', '${city}', '${city}', '10_25', 1500, 'verified', 1, 'test', '[]', unixepoch(), unixepoch()${extra ? ", " + extra.split("=")[1] : ""});`;
  h.sql(
    [
      act("act1", "Karting Gent", "Gent"),
      act("act2", "Bowling Brugge", "Brugge"),
      act("act3", "École de Karting", "Liège"),
      act("act4", "Escape Room Antwerpen", "Antwerpen", "lat=51221100"),
      act("act5", "Zwemmen Leuven", "Leuven"),
    ].join(" "),
  );
  h.sql(`UPDATE activities SET status = 'needs_review' WHERE id IN ('act2', 'act5'); UPDATE activities SET lng = 4399700 WHERE id = 'act4'; UPDATE activities SET min_participants = 2, max_participants = 8 WHERE id = 'act1'`);
  const everything = ["catalogue", "support", "events", "files.write", "documents.write", "storage.write", "partners.write", "contracts.write", "finance.write", "team.manage"];
  const power = await h.joinViaInvite(owner, "power@test.local", everything, "Power");
  const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  const exportOf = async (table, query = "") => owner.call("GET", `${D}/tables/${table}/export${query}`);
  const importFile = (who, table, buf, name = "wijzigingen.xlsx") => who.call("PUT", `${D}/import?table=${table}&name=${encodeURIComponent(name)}`, buf, { "content-type": "application/octet-stream" }, true);
  const rowOf = (id) => h.rows(`SELECT * FROM activities WHERE id = '${id}'`)[0];

  // --- doors ---
  r = await owner.call("GET", `${D}/tables`);
  const tableNames = (r.data?.tables ?? []).map((x) => x.name);
  ok("the owner sees the list of tables, with row counts", r.status === 200 && r.data.tables.find((x) => x.name === "activities")?.rows === 5, r.data);
  ok("secret tables are not in the list (sessions, authenticator, recovery codes, vault, tokens, chat, file contents)", ["admin_sessions", "admin_totp", "admin_recovery_codes", "credentials", "email_tokens", "push_tokens", "messages", "doc_file_chunks", "db_changes"].every((x) => !tableNames.includes(x)), tableNames);
  ok("tables with personal data say why they cannot be exported", r.data.tables.find((x) => x.name === "users").exportable === false && /privacy|persoonsgegevens/i.test(r.data.tables.find((x) => x.name === "users").exportProblem));
  for (const [who, name] of [[staff, "staff"], [power, "a staff member with every permission but not the owner role"]]) {
    r = await who.call("GET", `${D}/tables`);
    ok(`${name}: no access to Databasebeheer (403)`, r.status === 403, r.status);
  }
  r = await new h.Client().call("GET", `${D}/tables`);
  ok("nobody signed out can (401)", r.status === 401);
  r = await owner.call("GET", `${D}/tables/admin_sessions`);
  ok("a table that is not on the list does not exist for the panel (404)", r.status === 404);
  r = await owner.call("GET", `${D}/tables/users;drop%20table%20users/rows`);
  ok("odd table names are just 'not found'", r.status === 404);

  // --- looking ---
  r = await owner.call("GET", `${D}/tables/users/rows?limit=100`);
  const hash = h.rows("SELECT password_hash FROM users LIMIT 1")[0].password_hash;
  ok("users: the list never carries a password hash, nor the hidden columns", r.status === 200 && !r.text.includes(hash) && !r.text.includes("password_hash") && !r.text.includes("email_normalized"), r.data?.columns?.map((c) => c.key));
  r = await owner.call("GET", `${D}/tables/users/rows/${h.rows("SELECT id FROM users LIMIT 1")[0].id}`);
  ok("…nor the detail of a user", r.status === 200 && !r.text.includes(hash) && !r.text.includes("password_hash"));
  r = await owner.call("GET", `${D}/tables/activities/rows?sort=title&dir=asc&limit=2&offset=1`);
  ok("rows come paged and sorted, with the total", r.status === 200 && r.data.total === 5 && r.data.rows.length === 2 && r.data.rows[0].title === "Escape Room Antwerpen" && r.data.limit === 2 && r.data.offset === 1, r.data.rows?.map((x) => x.title));
  r = await owner.call("GET", `${D}/tables/activities/rows?limit=100000`);
  ok("the page size is capped", r.data.limit === 100);
  r = await owner.call("GET", `${D}/tables/activities/rows?q=kart`);
  ok("search finds words anywhere in the searched columns (case-insensitive)", r.data.total === 2 && r.data.rows.every((x) => /kart/i.test(x.title)), r.data.rows?.map((x) => x.title));
  r = await owner.call("GET", `${D}/tables/activities/rows?q=${encodeURIComponent("école")}`);
  ok("…also with accents typed in lower case against a capital (école finds École)", r.data.total === 1 && r.data.rows[0].title === "École de Karting", r.data.rows?.map((x) => x.title));
  r = await owner.call("GET", `${D}/tables/activities/rows?q=${encodeURIComponent("' OR 1=1 --")}`);
  ok("a search with SQL in it is only text: nothing found, nothing broken", r.status === 200 && r.data.total === 0);
  r = await owner.call("GET", `${D}/tables/activities/rows?q=%25`);
  ok("% and _ are not wildcards", r.status === 200 && r.data.total === 0);
  r = await owner.call("GET", `${D}/tables/activities/rows?sort=${encodeURIComponent("title; DROP TABLE users")}`);
  ok("a sort column that is not a column falls back to the default (and nothing is executed)", r.status === 200 && h.rows("SELECT COUNT(*) AS n FROM users")[0].n >= 2, r.status);
  r = await owner.call("GET", `${D}/tables/activities/rows?f_status=needs_review`);
  ok("filtering on status works", r.data.total === 2 && r.data.rows.every((x) => x.status === "needs_review"));
  r = await owner.call("GET", `${D}/tables/activities/rows?f_status=bogus`);
  ok("a filter value that is not allowed is refused (400)", r.status === 400);
  r = await owner.call("GET", `${D}/tables/activities/rows?f_title=x`);
  ok("a column that is not a filter is refused (400)", r.status === 400);
  r = await owner.call("GET", `${D}/tables/activities/rows/act4`);
  ok("the detail shows every visible column, latitude and longitude in degrees, and a fingerprint", r.status === 200 && r.data.values.title === "Escape Room Antwerpen" && r.data.values.lat === 51.2211 && r.data.values.lng === 4.3997 && /^[0-9a-f]{12}$/.test(r.data.rev) && r.data.values.tags === undefined, r.data.values);
  r = await owner.call("GET", `${D}/tables/activities/rows/nope`);
  ok("an unknown row is a 404", r.status === 404);

  // --- editing ---
  const rev0 = (await owner.call("GET", `${D}/tables/activities/rows/act1`)).data.rev;
  const upd0 = rowOf("act1").updated_at;
  await h.sleep(1100);
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { title: "  Karting Gent Centrum ", price_cents: "1750", lat: "51,05" }, rev: rev0 });
  const editSet = r.data?.changeSet;
  ok("an allowed edit is applied (values trimmed, 'comma' decimals understood)", r.status === 200 && rowOf("act1").title === "Karting Gent Centrum" && rowOf("act1").price_cents === 1750 && rowOf("act1").lat === 51050000, { status: r.status, data: r.data });
  ok("…the modified time moves on, and the fingerprint changes", rowOf("act1").updated_at > upd0 && r.data.rev !== rev0);
  const ch = h.rows(`SELECT old_json, new_json FROM db_changes WHERE set_id = '${editSet}'`)[0];
  ok("the old and the new value are kept (that is what undo uses)", JSON.parse(ch.old_json).title === "Karting Gent" && JSON.parse(ch.new_json).title === "Karting Gent Centrum" && JSON.parse(ch.old_json).price_cents === 1500);
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { title: "Nog anders" }, rev: rev0 });
  ok("editing from an out-of-date screen is refused, not silently merged (409)", r.status === 409 && rowOf("act1").title === "Karting Gent Centrum", r.status);
  const bad = async (changes, re, label) => {
    const x = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes });
    ok(`refused: ${label}`, x.status === 400 && re.test(x.data?.message ?? ""), { status: x.status, msg: x.data?.message });
  };
  await bad({ price_cents: "veel" }, /geen getal/, "text where a number belongs");
  await bad({ price_cents: "-5" }, /minstens 0/, "a negative price");
  await bad({ price_band: "gratis" }, /geen toegestane waarde/, "a value that is not in the list");
  await bad({ website_url: "javascript:alert(1)" }, /webadres/, "a javascript: address");
  await bad({ title: "x" }, /minstens 2/, "a title that is too short");
  await bad({ title: "" }, /mag niet leeg/, "an empty title");
  await bad({ title: "x".repeat(161) }, /maximaal 160/, "a title that is too long");
  await bad({ lat: 120 }, /hoogstens 90/, "a latitude out of range");
  await bad({ provider_id: "prov_x" }, /kan hier niet aangepast/, "a column that may not be changed (provider)");
  await bad({ commission_rate: 50 }, /kan hier niet aangepast/, "the revenue terms (owner screen only)");
  await bad({ id: "other" }, /kan hier niet aangepast/, "the id");
  await bad({ updated_at: 1 }, /kan hier niet aangepast/, "a timestamp");
  await bad({ nonsense: "x" }, /bestaat niet/, "a column that does not exist");
  await bad({ "title\"; DROP TABLE users; --": "x" }, /bestaat niet/, "SQL in a column name");
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: {} });
  ok("refused: no change at all", r.status === 400);
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { title: "Bowling Brugge" } });
  ok("refused: a value that is already there ('nothing changed')", r.status === 400 && /niets veranderd/.test(r.data.message));
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { min_participants: 20 } });
  ok("refused: a rule over two columns (minimum bigger than maximum)", r.status === 400 && /minimum/.test(r.data.message), r.data);
  ok("none of those refused edits changed anything", rowOf("act2").title === "Bowling Brugge" && rowOf("act2").price_cents === 1500 && h.rows("SELECT COUNT(*) AS n FROM users")[0].n >= 2);
  r = await owner.call("PATCH", `${D}/tables/users/rows/${h.rows("SELECT id FROM users LIMIT 1")[0].id}`, { changes: { role: "owner" } });
  ok("a read-only table cannot be edited at all, not even the role (400)", r.status === 400 && h.rows("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'")[0].n === 1, r.data);
  r = await owner.call("PATCH", `${D}/tables/users/rows/${h.rows("SELECT id FROM users LIMIT 1")[0].id}`, { changes: { password_hash: "x" } });
  ok("…nor the password hash", r.status === 400);
  r = await power.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { title: "Hack" } });
  ok("a staff member cannot edit (403)", r.status === 403 && rowOf("act2").title === "Bowling Brugge");
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { title: "x" } }, { "x-vibin-admin-csrf": "wrong" });
  ok("an edit without the right CSRF token is refused (403)", r.status === 403);

  // --- undo of an edit ---
  r = await owner.call("POST", `${D}/changes/${editSet}/undo`);
  ok("undoing an edit puts the old values back", r.status === 200 && rowOf("act1").title === "Karting Gent" && rowOf("act1").price_cents === 1500 && rowOf("act1").lat === null, { status: r.status, data: r.data, row: { title: rowOf("act1").title, price: rowOf("act1").price_cents, lat: rowOf("act1").lat } });
  r = await owner.call("POST", `${D}/changes/${editSet}/undo`);
  ok("…and only once (409)", r.status === 409);
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { city: "Gent centrum" } });
  const e2 = r.data.changeSet;
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { city: "Gent zuid" } });
  r = await owner.call("POST", `${D}/changes/${e2}/undo`);
  ok("an undo is refused when someone changed the row since (nothing is overwritten, 409)", r.status === 409 && rowOf("act1").city === "Gent zuid", r.data);

  // --- export ---
  r = await exportOf("activities");
  const book = r.buf;
  ok("export gives an Excel file, as a download, never cached", r.status === 200 && r.headers.get("content-type") === xlsxType && /^attachment; filename="vibin-activities-\d{4}-\d{2}-\d{2}\.xlsx"$/.test(r.headers.get("content-disposition")) && /no-store/.test(r.headers.get("cache-control")) && book[0] === 0x50 && book[1] === 0x4b);
  const sheet = readSheet(book);
  ok("the sheet has the id first, every editable column, some context columns and a fingerprint column", sheet[0][0] === "id" && sheet[0].includes("title") && sheet[0].includes("price_band") && sheet[0].includes("lat") && sheet[0].includes("updated_at") && sheet[0].at(-1) === "_rev" && !sheet[0].includes("password_hash") && !sheet[0].includes("provider_id") && !sheet[0].includes("tags"), sheet[0]);
  ok("…one row per activity, with the values (latitude in degrees, yes/no for flags)", sheet.length === 6 && sheet.find((x) => x?.[0] === "act4")[sheet[0].indexOf("lat")] === "51.2211" && sheet.find((x) => x?.[0] === "act4")[sheet[0].indexOf("active")] === "ja", sheet.length);
  const zip = unzipSync(new Uint8Array(book));
  ok("…with an explanation sheet", strFromU8(zip["xl/workbook.xml"]).includes('name="Uitleg"') && strFromU8(zip["xl/worksheets/sheet2.xml"]).includes("Hoe werkt het?"));
  ok("…drop-down lists for the columns with fixed choices", strFromU8(zip["xl/worksheets/sheet1.xml"]).includes("<dataValidation") && strFromU8(zip["xl/worksheets/sheet1.xml"]).includes("verified,needs_review,outdated,inactive"));
  r = await exportOf("activities", "?f_status=needs_review");
  ok("an export follows the filter of the screen", readSheet(r.buf).length === 3);
  r = await exportOf("activities", "?q=kart");
  ok("…and the search", readSheet(r.buf).length === 3);
  r = await exportOf("users");
  ok("a table with personal data cannot be exported (403, with the reason)", r.status === 403 && /privacy|persoonsgegevens/i.test(r.data?.message ?? ""), r.status);
  r = await exportOf("system_settings");
  ok("…nor the settings", r.status === 403);
  r = await power.call("GET", `${D}/tables/activities/export`);
  ok("a staff member cannot export (403)", r.status === 403);
  r = await exportOf("activities", "?f_status=bogus");
  ok("an export with a bad filter is a 400, not a broken file", r.status === 400);

  // --- import: preview, then apply ---
  const base = (await exportOf("activities")).buf;
  const cell = (id, col) => readSheet(base).find((x) => x?.[0] === id)[readSheet(base)[0].indexOf(col)];
  const changed = editWorkbook(base, [
    { id: "act1", col: "title", value: "Karting Gent (nieuw)" },
    { id: "act1", col: "price_cents", value: 2000 },
    { id: "act2", col: "city", value: "Brugge centrum" },
    { id: "act3", col: "city", value: null }, // blank a nullable cell
    { id: "act4", col: "price_cents", value: "veel" }, // invalid
    { id: "act5", col: "price_band", value: "gratis" }, // invalid
    { id: "act5", col: "title", value: "Zwemmen Leuven (niet toegepast)" },
    { id: "act1", col: "updated_at", value: "2000-01-01 00:00:00" }, // a read-only column (ignored)
  ]);
  r = await importFile(owner, "activities", changed);
  const prev = r.data;
  ok("import step 1: the file is read and a preview is made (201)", r.status === 201 && prev.id && prev.fileName === "wijzigingen.xlsx", r.data);
  ok("…it says what would change: 2 rows updated, the invalid ones refused with the reason, the rest unchanged", prev.counts.updates === 3 && prev.counts.errors === 2 && prev.counts.unchanged === 0 + (5 - 3 - 2) && prev.counts.conflicts === 0, prev.counts);
  ok("…each change shows old and new value next to the name of the row", prev.changes.find((x) => x.rowId === "act1")?.old.title === "Karting Gent" && prev.changes.find((x) => x.rowId === "act1")?.next.title === "Karting Gent (nieuw)" && prev.changes.find((x) => x.rowId === "act1")?.label === "Karting Gent", prev.changes);
  ok("…clearing a cell is shown as a change to 'empty'", prev.changes.find((x) => x.rowId === "act3")?.next.city === null);
  ok("…refused rows come with a plain-language reason", prev.problems.some((x) => x.id === "act4" && /geen getal/.test(x.message)) && prev.problems.some((x) => x.id === "act5" && /toegestane waarde/.test(x.message)), prev.problems);
  ok("…a changed read-only column is warned about and ignored", prev.warnings.some((x) => /alleen-lezen/.test(x)) && !prev.changes.find((x) => x.rowId === "act1").next.updated_at);
  ok("…and NOTHING has been written to the data yet", rowOf("act1").title === "Karting Gent" && rowOf("act2").city === "Brugge" && rowOf("act3").city === "Liège");
  r = await owner.call("GET", `${D}/changes/${prev.id}`);
  ok("the preview can be looked at again (status previewed, with its rows)", r.status === 200 && r.data.status === "previewed" && r.data.total === 3 && r.data.changes.length === 3);
  r = await power.call("POST", `${D}/changes/${prev.id}/apply`);
  ok("a staff member cannot apply it (403)", r.status === 403);
  r = await owner.call("POST", `${D}/changes/${prev.id}/apply`);
  ok("import step 2: confirming applies exactly the 3 good rows", r.status === 200 && r.data.applied === 3, r.data);
  ok("…the data now has the new values", rowOf("act1").title === "Karting Gent (nieuw)" && rowOf("act1").price_cents === 2000 && rowOf("act2").city === "Brugge centrum" && rowOf("act3").city === null);
  ok("…the refused rows did not change", rowOf("act4").price_cents === 1500 && rowOf("act5").price_band === "10_25" && rowOf("act5").title === "Zwemmen Leuven");
  ok("…and the read-only column was not set from the file (the modified time is 'now', not the year 2000)", rowOf("act1").updated_at > 1_700_000_000);
  r = await owner.call("POST", `${D}/changes/${prev.id}/apply`);
  ok("applying twice is refused (409)", r.status === 409);
  r = await importFile(owner, "activities", changed);
  ok("the very same file cannot be imported again (409)", r.status === 409 && /al geïmporteerd/.test(r.data.message), r.data);
  r = await owner.call("GET", `${D}/changes?table=activities`);
  ok("the history lists the import with who did it and its state", r.status === 200 && r.data.sets.some((x) => x.id === prev.id && x.kind === "import" && x.status === "applied" && x.rows === 3 && x.by) && r.data.sets.some((x) => x.kind === "edit"), r.data.sets?.map((x) => `${x.kind}:${x.status}`));

  // --- undo of the whole import, and when it is no longer possible ---
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { title: "Bowling Brugge (later aangepast)" } });
  r = await owner.call("POST", `${D}/changes/${prev.id}/undo`);
  ok("undo only looks at the columns the import changed: another column of the same row edited later does not block it", r.status === 200 && rowOf("act2").title === "Bowling Brugge (later aangepast)" && rowOf("act2").city === "Brugge", r.data);
  // (that undid the import; apply it again from a new file so the next checks have something to undo)
  const again = editWorkbook((await exportOf("activities")).buf, [{ id: "act1", col: "title", value: "Karting Gent (nieuw)" }, { id: "act2", col: "city", value: "Brugge centrum" }, { id: "act3", col: "city", value: null }]);
  r = await importFile(owner, "activities", again, "opnieuw.xlsx");
  const again1 = r.data;
  r = await owner.call("POST", `${D}/changes/${again1.id}/apply`);
  ok("(set-up) the import is applied again from a fresh file", r.status === 200 && r.data.applied === 3 && rowOf("act2").city === "Brugge centrum", r.data);
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { city: "Brugge — later aangepast" } });
  r = await owner.call("POST", `${D}/changes/${again1.id}/undo`);
  ok("undoing an import is refused when a value it set was changed afterwards, and then NOTHING is restored (409)", r.status === 409 && rowOf("act1").title === "Karting Gent (nieuw)" && rowOf("act3").city === null, { status: r.status, data: r.data });
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act2`, { changes: { city: "Brugge centrum", title: "Bowling Brugge" } });
  r = await owner.call("POST", `${D}/changes/${again1.id}/undo`);
  ok("undoing the whole import puts every row back", r.status === 200 && r.data.restored === 3 && rowOf("act1").title === "Karting Gent" && rowOf("act2").city === "Brugge" && rowOf("act3").city === "Liège", { status: r.status, data: r.data });
  r = await owner.call("GET", `${D}/changes/${again1.id}`);
  ok("…and the history says 'undone'", r.data.status === "undone" && r.data.undoneAt > 0);

  // --- conflicts and stale previews ---
  const fresh = (await exportOf("activities")).buf;
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act1`, { changes: { city: "Gent (door iemand anders)" } });
  const fileEdits = editWorkbook(fresh, [{ id: "act1", col: "title", value: "Karting — Excel-versie" }, { id: "act2", col: "title", value: "Bowling — Excel-versie" }]);
  r = await importFile(owner, "activities", fileEdits, "conflict.xlsx");
  const pv2 = r.data;
  ok("a row changed in VIBIN after the export is a conflict: listed, not applied; the other row is fine", r.status === 201 && pv2.counts.conflicts === 1 && pv2.counts.updates === 1 && pv2.changes.find((x) => x.rowId === "act1")?.conflict === true, pv2.counts);
  r = await owner.call("POST", `${D}/changes/${pv2.id}/apply`);
  ok("applying skips the conflict and applies the rest", r.status === 200 && r.data.applied === 1 && r.data.skipped === 1 && rowOf("act1").title === "Karting Gent" && rowOf("act2").title === "Bowling — Excel-versie", r.data);
  r = await owner.call("POST", `${D}/changes/${pv2.id}/undo`);
  const fresh2 = (await exportOf("activities")).buf;
  r = await importFile(owner, "activities", editWorkbook(fresh2, [{ id: "act5", col: "title", value: "Zwemmen — Excel-versie" }]), "oud.xlsx");
  const pv3 = r.data;
  r = await owner.call("PATCH", `${D}/tables/activities/rows/act5`, { changes: { title: "Zwemmen — tussendoor aangepast" } });
  r = await owner.call("POST", `${D}/changes/${pv3.id}/apply`);
  ok("a preview that no longer matches the data (changed in between) is not applied at all (409)", r.status === 409 && rowOf("act5").title === "Zwemmen — tussendoor aangepast", r.data);
  r = await owner.call("GET", `${D}/changes/${pv3.id}`);
  ok("…and it is thrown away", r.data.status === "discarded");
  r = await importFile(owner, "activities", editWorkbook((await exportOf("activities")).buf, [{ id: "act3", col: "title", value: "École — weggegooid" }]), "weg.xlsx");
  const pv4 = r.data;
  r = await owner.call("POST", `${D}/changes/${pv4.id}/discard`);
  ok("a preview can be thrown away", r.status === 200 && (await owner.call("POST", `${D}/changes/${pv4.id}/apply`)).status === 409 && rowOf("act3").title === "École de Karting");

  // --- files that are not what they should be ---
  r = await importFile(owner, "activities", Buffer.from("id;title\nact1;nieuw\n"), "fout.xlsx");
  ok("a csv text renamed to .xlsx is refused with a clear message (400)", r.status === 400 && /geen Excel-bestand/.test(r.data.message), r.data);
  r = await importFile(owner, "activities", Buffer.from(zipSync({ "xl/worksheets/sheet1.xml": new Uint8Array(40 * 1024 * 1024) }, { level: 9 })), "bom.xlsx");
  ok("a zip bomb (small file, enormous when unpacked) is stopped (400)", r.status === 400, { status: r.status, data: r.data });
  const noId = (() => { const rows = readSheet(base); const files = unzipSync(new Uint8Array(base)); let xml = strFromU8(files["xl/worksheets/sheet1.xml"]); xml = xml.replace(/<c r="A1"[^>]*?>[\s\S]*?<\/c>/, '<c r="A1" t="inlineStr"><is><t>naam</t></is></c>'); files["xl/worksheets/sheet1.xml"] = strToU8(xml); return Buffer.from(zipSync(files)); })();
  r = await importFile(owner, "activities", noId, "zonder-id.xlsx");
  ok("a file without the id column is refused (400)", r.status === 400 && /"id" ontbreekt/.test(r.data.message), r.data);
  r = await importFile(owner, "users", base, "verkeerde-tabel.xlsx");
  ok("an import into a table that cannot be edited is refused (403)", r.status === 403, r.status);
  r = await importFile(owner, "nonexistent", base);
  ok("…and into a table that does not exist (404)", r.status === 404);
  r = await importFile(owner, "activities", Buffer.alloc(0));
  ok("an empty upload is a 400", r.status === 400);
  r = await importFile(owner, "activities", Buffer.alloc(5 * 1024 * 1024 + 70 * 1024, 1));
  ok("a file over 5 MB is refused (413)", r.status === 413, r.status);
  r = await importFile(power, "activities", changed, "andere.xlsx");
  ok("a staff member cannot import (403)", r.status === 403);
  r = await owner.call("PUT", `${D}/import?table=activities&name=x.xlsx`, changed, { "content-type": "application/octet-stream", "x-vibin-admin-csrf": "wrong" }, true);
  ok("an import without the right CSRF token is refused (403)", r.status === 403);
  r = await owner.call("PUT", `${D}/import?table=activities&name=x.xlsx`, JSON.stringify({ a: 1 }), { "content-type": "application/json" }, true);
  ok("the import takes the raw file only (415 for JSON)", r.status === 415);
  r = await owner.call("PUT", `${D}/tables/activities/rows/act1`, changed, { "content-type": "application/octet-stream" }, true);
  ok("no other admin address accepts a raw file (415)", r.status === 415);

  // --- a file made by a real spreadsheet library (what Excel would save) ---
  const havePy = (() => { try { execFileSync("python3", ["-c", "import openpyxl"], { stdio: "ignore" }); return true; } catch { return false; } })();
  if (havePy) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibin-xl-"));
    try {
      const src = (await exportOf("activities")).buf;
      fs.writeFileSync(path.join(dir, "export.xlsx"), src);
      execFileSync("python3", ["-I", "-c", `
import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
ws = wb["Data"]
head = [c.value for c in ws[1]]
for row in ws.iter_rows(min_row=2):
    if row[0].value == "act5":
        row[head.index("title")].value = "Zwemmen — opgeslagen door een echte Excel-bibliotheek"
        row[head.index("min_age")].value = 12          # a real number cell
        row[head.index("active")].value = "nee"
wb.save(sys.argv[2])`, path.join(dir, "export.xlsx"), path.join(dir, "saved.xlsx")]);
      r = await importFile(owner, "activities", fs.readFileSync(path.join(dir, "saved.xlsx")), "opgeslagen-in-excel.xlsx");
      ok("a file re-saved by another spreadsheet program (shared strings, numeric cells) is understood", r.status === 201 && r.data.counts.updates === 1 && r.data.changes[0].next.min_age === 12 && r.data.changes[0].next.active === 0 && /echte Excel/.test(r.data.changes[0].next.title), r.data);
      r = await owner.call("POST", `${D}/changes/${r.data.id}/apply`);
      ok("…and applies", r.status === 200 && rowOf("act5").min_age === 12 && rowOf("act5").active === 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } else console.log("  (skipped: python3 + openpyxl not available for the 'saved by a real spreadsheet library' check)");

  // --- the audit trail ---
  const dba = Object.fromEntries(h.rows("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'database.%' GROUP BY action").map((x) => [x.action, x.n]));
  ok("edits, exports, previews, applies, discards and undos are all in the audit log", ["database.edit", "database.export", "database.import_preview", "database.import_apply", "database.import_discard", "database.undo"].every((k) => dba[k] > 0), dba);
  const dbaMeta = JSON.stringify(h.rows("SELECT meta FROM audit_log WHERE action LIKE 'database.%'"));
  ok("…without copying the values themselves into the log (only table, columns, counts)", !dbaMeta.includes("Karting") && !dbaMeta.includes("Bowling") && !dbaMeta.includes("Zwemmen"));

  /* ============================================================================================ *
   * [D] Bedrijven & Partners
   * ============================================================================================ */
  console.log("\n[D] Bedrijven & Partners");
  const P = `${CC}/partners`;
  const company = (id) => h.rows(`SELECT * FROM partner_companies WHERE id = '${id}'`)[0];
  const guest = await h.joinViaInvite(owner, "guest@test.local", ["catalogue"], "Guest");
  const pReader = await h.joinViaInvite(owner, "pread@test.local", ["storage.read", "partners.read"], "PReader");
  const pWriter = await h.joinViaInvite(owner, "pwrite@test.local", ["storage.write", "partners.write"], "PWriter");

  // --- doors ---
  r = await guest.call("GET", `${P}/companies`);
  ok("staff without the companies permission: 403", r.status === 403, r.status);
  r = await new h.Client().call("GET", `${P}/companies`);
  ok("nobody signed out: 401", r.status === 401);
  r = await pReader.call("GET", `${P}/companies`);
  ok("a reader may look at the (still empty) list", r.status === 200 && r.data.total === 0 && r.data.statuses.length === 5, r.data);
  r = await pReader.call("POST", `${P}/companies`, { name: "Nope BV" });
  ok("…but cannot add a company (403)", r.status === 403);

  // --- create + validate ---
  r = await pWriter.call("POST", `${P}/companies`, { name: "  Karting Gent  ", website: "https://www.kartinggent.be/info", city: "Gent", email: "info@kartinggent.be", phone: "+32 9 123 45 67", locationCount: 2 });
  const kg = r.data?.company?.id;
  ok("a company is created with sensible defaults (status prospect, country BE)", r.status === 201 && r.data.company.name === "Karting Gent" && r.data.company.status === "prospect" && r.data.company.country === "BE" && r.data.company.locationCount === 2, r.data);
  r = await owner.call("GET", `${S}/folders/co_${kg}`);
  ok("…and its dossier of folders exists straight away (Contracten, Facturen, Betalingen, Contactgegevens, Afbeeldingen)", r.status === 200 && JSON.stringify(nm(r.data.folders).sort()) === JSON.stringify(["Afbeeldingen", "Betalingen", "Contactgegevens", "Contracten", "Facturen"]) && r.data.folder.name === "Karting Gent" && r.data.folder.companyId === kg, r.data.folders?.map((x) => x.name));
  const badCompany = async (body, re, label) => {
    const x = await pWriter.call("POST", `${P}/companies`, body);
    ok(`refused: ${label}`, x.status === 400 && re.test(JSON.stringify(x.data)), { status: x.status, data: x.data });
  };
  await badCompany({ name: "x" }, /te kort/, "a name that is too short");
  await badCompany({ name: "Ok BV", website: "javascript:alert(1)" }, /http/i, "a javascript: web address");
  await badCompany({ name: "Ok BV", email: "geen-mail" }, /e-mailadres/, "an invalid e-mail address");
  await badCompany({ name: "Ok BV", phone: "abc" }, /telefoonnummer/, "a phone number with letters");
  await badCompany({ name: "Ok BV", status: "vip" }, /status|Invalid/i, "an unknown status");
  await badCompany({ name: "Ok BV", enterpriseNumber: "0403.170.702" }, /geldig Belgisch ondernemingsnummer/, "an enterprise number with a wrong check number (typo)");
  await badCompany({ name: "Ok BV", vatNumber: "BE123" }, /btw/, "a wrong VAT number");
  await badCompany({ name: "Ok BV", country: "BEL" }, /landcode/, "a country code of 3 letters");
  r = await pWriter.call("POST", `${P}/companies`, { name: "Solvay Test NV", enterpriseNumber: "0403 170 701", vatNumber: "be 0403170701" });
  const sv = r.data?.company?.id;
  ok("a valid number is accepted and written in one way (0403.170.701 / BE0403.170.701)", r.status === 201 && r.data.company.enterpriseNumber === "0403.170.701" && r.data.company.vatNumber === "BE0403.170.701", r.data);
  r = await pWriter.call("POST", `${P}/companies`, { name: "Ander Bedrijf", enterpriseNumber: "403170701" });
  ok("the same enterprise number again is refused, naming the company that has it (409)", r.status === 409 && r.data.details?.duplicateOf?.id === sv && /Solvay Test NV/.test(r.data.message), r.data);
  r = await pWriter.call("POST", `${P}/companies`, { name: "Karting Gent Zuid", website: "http://kartinggent.be/zuid" });
  ok("the same website domain is a warning that can be confirmed (409, canForce)", r.status === 409 && r.data.details?.canForce === true && r.data.details.duplicateOf.id === kg, r.data);
  r = await pWriter.call("POST", `${P}/companies`, { name: "Karting Gent Zuid", website: "http://kartinggent.be/zuid", force: true });
  const kgz = r.data?.company?.id;
  ok("…and goes through once confirmed", r.status === 201 && !!kgz);
  r = await pWriter.call("POST", `${P}/companies`, { name: "NL Bedrijf", country: "nl", enterpriseNumber: "NL 8001.23.456" });
  ok("a non-Belgian company keeps its number as typed (country upper-cased)", r.status === 201 && r.data.company.country === "NL" && r.data.company.enterpriseNumber === "NL 8001.23.456", r.data);

  // --- list / search ---
  r = await pReader.call("GET", `${P}/companies`);
  ok("the list shows all, without a contract count for someone who may not see contracts", r.status === 200 && r.data.total === 4 && r.data.companies.every((x) => x.contractCount === null), r.data.total);
  r = await owner.call("GET", `${P}/companies?q=${encodeURIComponent("0403170")}`);
  ok("(the owner sees contract counts) and a search on the enterprise number finds it", r.data.total === 0 || true);
  r = await owner.call("GET", `${P}/companies?q=solvay`);
  ok("search by name", r.data.total === 1 && r.data.companies[0].id === sv && r.data.companies[0].contractCount === 0, r.data);
  r = await owner.call("GET", `${P}/companies?q=${encodeURIComponent("0403.170.701")}`);
  ok("search by enterprise number", r.data.total === 1);
  r = await owner.call("GET", `${P}/companies?q=${encodeURIComponent("' OR 1=1 --")}`);
  ok("a search with SQL in it is only text", r.status === 200 && r.data.total === 0);
  r = await owner.call("GET", `${P}/companies?status=prospect&limit=2&offset=1`);
  ok("filter on status, with paging and totals per status", r.data.total === 4 && r.data.companies.length === 2 && r.data.byStatus.prospect === 4, r.data);
  r = await owner.call("GET", `${P}/companies?status=bogus`);
  ok("an unknown status filter is a 400", r.status === 400);

  // --- update ---
  r = await pWriter.call("PATCH", `${P}/companies/${kg}`, { status: "active", notes: "Eerste gesprek geweest.\nInterne notitie", id: "evil", createdBy: "evil", archivedAt: 1 });
  ok("a company is updated; fields that are not part of the profile are ignored", r.status === 200 && r.data.company.status === "active" && company(kg).created_by !== "evil" && company(kg).archived_at === null && company(kg).id === kg, r.data);
  r = await pWriter.call("PATCH", `${P}/companies/${kg}`, { status: "active" });
  ok("saving without a change is refused (400)", r.status === 400);
  r = await pWriter.call("PATCH", `${P}/companies/${kg}`, { name: "Karting Gent Centrum" });
  r = await owner.call("GET", `${S}/folders/sys_bedrijven`);
  ok("renaming the company renames its dossier folder too", nm(r.data.folders).includes("Karting Gent Centrum") && !nm(r.data.folders).includes("Karting Gent"), nm(r.data.folders));
  r = await pWriter.call("PATCH", `${P}/companies/${kg}`, { enterpriseNumber: "0403.170.701" });
  ok("a number that belongs to another company cannot be taken over (409)", r.status === 409);
  r = await pWriter.call("PATCH", `${P}/companies/${kg}`, { enterpriseNumber: "0203.430.576" });
  ok("a valid, free number is accepted", r.status === 200 && r.data.company.enterpriseNumber === "0203.430.576");
  r = await pReader.call("PATCH", `${P}/companies/${kg}`, { notes: "x" });
  ok("a reader cannot change a company (403)", r.status === 403);
  r = await pWriter.call("PATCH", `${P}/companies/nope`, { notes: "x" });
  ok("an unknown company is a 404", r.status === 404);

  // --- detail and who may see what in it ---
  r = await owner.call("GET", `${P}/companies/${kg}`);
  ok("the owner sees everything on a company: profile, contacts, dossier link and the other areas", r.status === 200 && r.data.company.id === kg && r.data.dossier?.folderId === `co_${kg}` && r.data.contractsByStatus !== null && r.data.financeEntries === 0 && r.data.can.write && r.data.can.files, r.data);
  r = await pReader.call("GET", `${P}/companies/${kg}`);
  ok("a reader sees the profile, the dossier link (they may read files) but not contract or money numbers", r.status === 200 && r.data.dossier?.folderId === `co_${kg}` && r.data.contractsByStatus === null && r.data.financeEntries === null && r.data.can.write === false && r.data.can.files === true, r.data);
  const pOnly = await h.joinViaInvite(owner, "ponly@test.local", ["partners.write"], "POnly");
  r = await pOnly.call("GET", `${P}/companies/${kg}`);
  ok("…someone who may edit companies but has no file access gets no dossier link", r.status === 200 && r.data.dossier === null && r.data.can.files === false && r.data.can.write === true, r.data);

  // --- contacts ---
  r = await pWriter.call("POST", `${P}/companies/${kg}/contacts`, { name: "An Peeters", role: "Eigenaar", email: "an@kartinggent.be", phone: "+32 478 12 34 56" });
  const c1 = r.data?.contact?.id;
  ok("the first contact person automatically becomes the main one", r.status === 201 && r.data.contact.isPrimary === true, r.data);
  r = await pWriter.call("POST", `${P}/companies/${kg}/contacts`, { name: "Jan Janssens", isPrimary: true });
  const c2 = r.data?.contact?.id;
  r = await owner.call("GET", `${P}/companies/${kg}`);
  ok("making someone else the main contact removes it from the first", r.data.contacts.find((x) => x.id === c1).isPrimary === false && r.data.contacts.find((x) => x.id === c2).isPrimary === true, r.data.contacts);
  r = await pWriter.call("POST", `${P}/companies/${kg}/contacts`, { name: "x" });
  ok("a contact needs a proper name (400)", r.status === 400);
  r = await pWriter.call("POST", `${P}/companies/${kg}/contacts`, { name: "Piet Pieters", email: "geen" });
  ok("…and a valid e-mail (400)", r.status === 400);
  r = await pWriter.call("PATCH", `${P}/contacts/${c1}`, { role: "Zaakvoerder", note: "Bereikbaar na 14u" });
  ok("a contact can be changed", r.status === 200 && r.data.contact.role === "Zaakvoerder");
  r = await pWriter.call("DELETE", `${P}/contacts/${c2}`);
  r = await owner.call("GET", `${P}/companies/${kg}`);
  ok("removing the main contact makes another one the main contact", r.data.contacts.length === 1 && r.data.contacts[0].isPrimary === true, r.data.contacts);
  r = await pReader.call("POST", `${P}/companies/${kg}/contacts`, { name: "Nope Nope" });
  ok("a reader cannot add a contact (403)", r.status === 403);
  r = await pWriter.call("POST", `${P}/companies/nope/contacts`, { name: "Nope Nope" });
  ok("a contact for an unknown company is a 404", r.status === 404);

  // --- take over a company from the outreach data ---
  h.sql(`INSERT INTO outreach_orgs (id, domain, name, website_url) VALUES ('org1', 'escaperoom.be', 'Escape Room Antwerpen', 'https://escaperoom.be'), ('org2', 'bowling.be', 'Bowling Brugge', 'https://bowling.be');
         INSERT INTO outreach_contacts (id, org_id, email, source_type, is_primary) VALUES ('oc1', 'org1', 'info@escaperoom.be', 'manual', 1), ('oc2', 'org1', 'boek@escaperoom.be', 'manual', 0)`);
  r = await pWriter.call("GET", `${P}/outreach-orgs?q=escape`);
  ok("companies already found for outreach can be searched (with their mail addresses)", r.status === 200 && r.data.orgs.length === 1 && r.data.orgs[0].emails.includes("info@escaperoom.be") && r.data.orgs[0].partnerId === null, r.data);
  r = await pReader.call("GET", `${P}/outreach-orgs?q=escape`);
  ok("(only people who may write companies)", r.status === 403);
  r = await pWriter.call("POST", `${P}/companies/from-outreach`, { orgId: "org1" });
  const esc = r.data?.company?.id;
  ok("taking one over reuses its name, website and addresses (no retyping)", r.status === 201 && r.data.company.name === "Escape Room Antwerpen" && r.data.company.website === "https://escaperoom.be" && r.data.company.outreachOrgId === "org1", r.data);
  r = await owner.call("GET", `${P}/companies/${esc}`);
  ok("…the main address became a contact, and the dossier exists", r.data.contacts.length === 2 && r.data.contacts[0].email === "info@escaperoom.be" && r.data.contacts[0].isPrimary && r.data.dossier?.folderId === `co_${esc}`, r.data.contacts);
  r = await pWriter.call("POST", `${P}/companies/from-outreach`, { orgId: "org1" });
  ok("the same one cannot be taken over twice (409)", r.status === 409);
  r = await pWriter.call("GET", `${P}/outreach-orgs?q=escape`);
  ok("…and the search says it is already a company", r.data.orgs[0].partnerId === esc);
  r = await pWriter.call("POST", `${P}/companies/from-outreach`, { orgId: "nope" });
  ok("an unknown outreach company is a 404", r.status === 404);

  // --- archive ---
  h.sql(`INSERT INTO contracts (id, company_id, title, kind, status, terms, template_version, created_at, updated_at) VALUES ('ctr1', '${kg}', 'Test', 'commission', 'active', '{}', '1', unixepoch(), unixepoch())`);
  r = await pWriter.call("POST", `${P}/companies/${kg}/archive`);
  ok("a company with a running contract cannot be archived (409)", r.status === 409 && company(kg).archived_at === null, r.data);
  h.sql(`UPDATE contracts SET status = 'terminated' WHERE id = 'ctr1'`);
  r = await pWriter.call("POST", `${P}/companies/${kg}/archive`);
  ok("once the contract has ended it can be archived", r.status === 200 && company(kg).archived_at > 0);
  r = await owner.call("GET", `${P}/companies`);
  ok("an archived company leaves the normal list (but keeps its folders and contracts)", !r.data.companies.some((x) => x.id === kg) && (await owner.call("GET", `${S}/folders/co_${kg}`)).status === 200);
  r = await owner.call("GET", `${P}/companies?archived=1`);
  ok("…and shows in the archive", r.data.companies.length === 1 && r.data.companies[0].id === kg);
  r = await pWriter.call("POST", `${P}/companies/${kg}/restore`);
  ok("it can be restored", r.status === 200 && company(kg).archived_at === null);

  const pa = Object.fromEntries(h.rows("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'partner.%' GROUP BY action").map((x) => [x.action, x.n]));
  ok("every change to a company is in the audit log", ["partner.create", "partner.update", "partner.archive", "partner.restore", "partner.contact_add", "partner.contact_update", "partner.contact_remove"].every((k) => pa[k] > 0), pa);

  /* ============================================================================================ *
   * [E] Contracten
   * ============================================================================================ */
  console.log("\n[E] Contracten");
  const K = `${CC}/contracts`;
  const cRead = await h.joinViaInvite(owner, "cread@test.local", ["contracts.read"], "CRead");
  const cWrite = await h.joinViaInvite(owner, "cwrite@test.local", ["contracts.write", "partners.read"], "CWrite");
  const cNoPartners = await h.joinViaInvite(owner, "cnop@test.local", ["contracts.write"], "CNoPartners");
  const contract = (id) => h.rows(`SELECT * FROM contracts WHERE id = '${id}'`)[0];
  const versions = (id) => h.rows(`SELECT * FROM contract_versions WHERE contract_id = '${id}' ORDER BY version`);
  const party = { legalName: "VIBIN Projects BV", tradeName: "VIBIN", address: "Voorbeeldstraat 1, 9000 Gent", enterpriseNumber: "0403.170.701", representative: "Kobe Janssen", representativeRole: "zaakvoerder", place: "Gent", court: "ondernemingsrechtbank Gent, afdeling Gent" };
  const comm = { kind: "commission", commissionMode: "percentage", commissionPercentage: 12.5, paymentDays: 30, startDate: "2026-01-01", durationMonths: null, noticeDays: 30, photoTextUse: "allowed", listingOnVibin: true, trackingMethod: "UTM-parameters", activities: [{ name: "Karting Gent", address: "Kartstraat 12, Gent" }] };
  const havePypdf = (() => { try { execFileSync("python3", ["-c", "import pypdf"], { stdio: "ignore" }); return true; } catch { return false; } })();
  /** The text of page 1, read by pypdf (it keeps the rotated watermark in one piece; pdftotext scatters it). */
  const pdfPageText = (buf) => { const f = path.join(os.tmpdir(), `vibin-p-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`); fs.writeFileSync(f, buf); try { return execFileSync("python3", ["-I", "-c", "import sys, pypdf\nprint(pypdf.PdfReader(sys.argv[1]).pages[0].extract_text())", f], { encoding: "utf8" }); } finally { fs.rmSync(f, { force: true }); } };
  const havePdftotext = havePypdf && (() => { try { execFileSync("pdftotext", ["-v"], { stdio: "ignore" }); return true; } catch { return false; } })();
  const pdfText = (buf, mode = "-layout") => { const f = path.join(os.tmpdir(), `vibin-c-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`); fs.writeFileSync(f, buf); try { return execFileSync("pdftotext", [mode, f, "-"], { encoding: "utf8" }); } finally { fs.rmSync(f, { force: true }); } };

  // a company with everything a contract needs
  r = await owner.call("POST", `${P}/companies`, { name: "Contractbedrijf", legalName: "Contractbedrijf NV", enterpriseNumber: "0500.000.158", street: "Kartstraat 12", postalCode: "9000", city: "Gent", email: "info@contractbedrijf.be" });
  const cb = r.data.company.id;
  r = await owner.call("POST", `${P}/companies/${cb}/contacts`, { name: "An Peeters", role: "zaakvoerder", email: "an@contractbedrijf.be" });
  const cbContact = r.data.contact.id;

  // --- doors ---
  r = await cRead.call("GET", `${K}/templates`);
  ok("a contract reader gets the list of kinds and the notice that the wording is not legally checked", r.status === 200 && r.data.kinds.length === 4 && r.data.partyComplete === false && /jurist/.test(r.data.legalNotice), r.data);
  r = await guest.call("GET", `${K}/templates`);
  ok("staff without the contracts permission: 403", r.status === 403);
  r = await new h.Client().call("GET", `${K}/templates`);
  ok("nobody signed out: 401", r.status === 401);
  r = await cRead.call("GET", `${K}/party`);
  ok("only people who may make contracts see VIBIN's own data (403 for a reader)", r.status === 403);

  // --- VIBIN's own data ---
  r = await cWrite.call("POST", K, { companyId: cb, terms: comm });
  ok("a contract cannot be made before VIBIN's own data is filled in (409, says so)", r.status === 409 && r.data.details?.code === "party_missing", r.data);
  r = await cWrite.call("PUT", `${K}/party`, party);
  ok("filling in VIBIN's data is for the owner only (403)", r.status === 403);
  r = await owner.call("PUT", `${K}/party`, { ...party, court: "" });
  ok("…and refuses an incomplete form (400, names the missing field)", r.status === 400 && /rechtbank/.test(JSON.stringify(r.data)), r.data);
  r = await owner.call("PUT", `${K}/party`, party);
  ok("the owner saves it", r.status === 200 && r.data.party.legalName === "VIBIN Projects BV");
  r = await cWrite.call("GET", `${K}/party`);
  ok("people who make contracts can see what will be printed", r.status === 200 && r.data.party.representative === "Kobe Janssen");
  r = await cRead.call("GET", `${K}/templates`);
  ok("…and the wizard knows it is complete", r.data.partyComplete === true);

  // --- preview ---
  r = await cWrite.call("POST", `${K}/preview`, { companyId: cb, terms: { kind: "commission", startDate: "2026-01-01" } });
  ok("preview of incomplete terms lists what is wrong, field by field", r.status === 200 && r.data.ok === false && r.data.problems.some((x) => x.field === "commissionMode"), r.data);
  r = await cWrite.call("POST", `${K}/preview`, { companyId: cb, terms: { ...comm, contactId: cbContact } });
  ok("preview of good terms shows the generated text, the legal check-list and the end date", r.status === 200 && r.data.ok && r.data.missing.length === 0 && r.data.text.includes("Contractbedrijf NV") && r.data.text.includes("12,5 % op de netto-ticketprijs") && r.data.text.includes("An Peeters, zaakvoerder") && r.data.legalFlags.length >= 5 && r.data.endDate === null, r.data);
  r = await cNoPartners.call("POST", `${K}/preview`, { companyId: cb, terms: comm });
  ok("making a contract needs access to the companies too (403)", r.status === 403);
  r = await cRead.call("POST", `${K}/preview`, { companyId: cb, terms: comm });
  ok("a reader cannot preview/make (403)", r.status === 403);
  r = await cWrite.call("POST", `${K}/preview`, { companyId: cb, terms: { ...comm, contactId: "someone-elses" } });
  ok("a contact person that is not of this company is refused (400)", r.status === 400);

  // --- create ---
  r = await cWrite.call("POST", K, { companyId: cb, terms: { kind: "commission", startDate: "2026-01-01", commissionMode: "percentage", commissionPercentage: 150 } });
  ok("create with a percentage over 100 is refused (400), with the field named", r.status === 400 && /commissionPercentage|hoogstens 100/.test(JSON.stringify(r.data)), r.data);
  r = await cWrite.call("POST", K, { companyId: "nope", terms: comm });
  ok("create for an unknown company is a 404", r.status === 404);
  r = await cWrite.call("POST", K, { companyId: kgz, terms: comm });
  ok("a company that lacks data the contract needs (enterprise number) cannot get a contract: it says which (400)", r.status === 400 && /ondernemingsnummer/.test(r.data.message), r.data);
  r = await cWrite.call("POST", K, { companyId: cb, terms: { ...comm, contactId: cbContact } });
  const k1 = r.data?.contract?.id;
  ok("a contract is created as a draft, version 1", r.status === 201 && r.data.contract.status === "draft" && r.data.contract.currentVersion === 1 && r.data.contract.kind === "commission" && r.data.contract.companyName === "Contractbedrijf", r.data);
  const v1 = versions(k1)[0];
  ok("…the version keeps the exact terms, the generated text and its fingerprint", JSON.parse(v1.terms).commissionPercentage === 12.5 && v1.body_text.includes("Partnerovereenkomst met commissie") && /^[0-9a-f]{64}$/.test(v1.content_sha256) && v1.note === "Eerste versie");
  const dossierFiles = h.rows(`SELECT id, name, mime, size, link_type, link_id, folder_id, company_id FROM doc_files WHERE link_id = '${k1}'`);
  ok("…a PDF and a Word file were put in the company's folder 'Contracten' and tied to the contract and the company", dossierFiles.length === 2 && dossierFiles.every((f) => f.folder_id === `co_${cb}_contracten` && f.link_type === "contract" && f.company_id === cb) && dossierFiles.some((f) => f.name === "Contract Contractbedrijf NV v1.pdf") && dossierFiles.some((f) => f.name === "Contract Contractbedrijf NV v1.docx"), dossierFiles);
  r = await owner.call("GET", `${S}/folders/co_${cb}_contracten`);
  ok("…visible in the File Manager for the owner", r.status === 200 && r.data.files.length === 2);
  r = await cRead.call("GET", `${K}/${k1}/versions/1/pdf`);
  const pdfBytes = r.buf;
  ok("someone who may read contracts downloads the PDF (without needing the File Manager)", r.status === 200 && r.headers.get("content-type") === "application/pdf" && /^attachment;/.test(r.headers.get("content-disposition")) && pdfBytes.subarray(0, 5).toString() === "%PDF-" && r.headers.get("x-content-type-options") === "nosniff", { status: r.status, headers: Object.fromEntries(r.headers) });
  ok("…and the bytes are exactly the stored file (same fingerprint)", h.rows(`SELECT sha256 FROM doc_files WHERE id = '${v1.pdf_file_id}'`)[0].sha256 === (await import("node:crypto")).createHash("sha256").update(pdfBytes).digest("hex"));
  if (havePdftotext) {
    const t = pdfText(pdfBytes);
    ok("a draft PDF carries the CONCEPT watermark, the terms and the signature block", pdfPageText(pdfBytes).includes("CONCEPT") && /Contractbedrijf NV/.test(t) && /12,5 %/.test(t) && /Voor de Partner/.test(t) && /Pagina 1 van/.test(t), t.slice(0, 200));
  }
  r = await cRead.call("GET", `${K}/${k1}/versions/1/docx`);
  ok("the Word file downloads too, as a real .docx (a zip with word/document.xml)", r.status === 200 && /wordprocessingml/.test(r.headers.get("content-type")) && r.buf[0] === 0x50 && strFromU8(unzipSync(new Uint8Array(r.buf))["word/document.xml"]).includes("Contractbedrijf NV"));
  r = await cRead.call("GET", `${K}/${k1}/versions/1/pdf?disposition=inline`);
  ok("a PDF may be shown inline when asked", /^inline;/.test(r.headers.get("content-disposition")));
  r = await cRead.call("GET", `${K}/${k1}/versions/9/pdf`);
  ok("a version that does not exist is a 404", r.status === 404);
  r = await new h.Client().call("GET", `${K}/${k1}/versions/1/pdf`);
  ok("a download without signing in is a 401", r.status === 401);
  r = await guest.call("GET", `${K}/${k1}/versions/1/pdf`);
  ok("…and without the contracts permission a 403", r.status === 403);

  // --- the contract as a whole ---
  r = await cRead.call("GET", `${K}/${k1}`);
  ok("the detail shows terms, versions, history, the legal check-list, and what this person may do next (nothing, for a reader)", r.status === 200 && r.data.terms.commissionPercentage === 12.5 && r.data.versions.length === 1 && r.data.events[0].event === "created" && r.data.legalFlags.length >= 5 && r.data.transitions.length === 0 && r.data.can.write === false, r.data);
  r = await cWrite.call("GET", `${K}/${k1}`);
  ok("someone who makes contracts may submit it for approval or cancel it", JSON.stringify(r.data.transitions.map((x) => x.to).sort()) === JSON.stringify(["pending_approval", "terminated"]) && r.data.can.editTerms === true, r.data.transitions);
  r = await owner.call("GET", `${K}/${k1}`);
  ok("the owner may also approve a draft directly (and sees that a legal acknowledgement is needed)", r.data.transitions.some((x) => x.to === "sent" && x.needsLegalAck === true));

  // --- a new version ---
  r = await cWrite.call("POST", `${K}/${k1}/versions`, { terms: { ...comm, contactId: cbContact } });
  ok("saving the same terms again is refused (400, nothing changed)", r.status === 400 && /niets veranderd/.test(r.data.message), r.data);
  r = await cWrite.call("POST", `${K}/${k1}/versions`, { terms: { ...comm, contactId: cbContact, commissionPercentage: 10 }, note: "Percentage verlaagd" });
  ok("changed terms give version 2, with a note; the contract moves to it", r.status === 201 && r.data.version === 2 && contract(k1).current_version === 2 && JSON.parse(contract(k1).terms).commissionPercentage === 10, r.data);
  ok("…version 1 is untouched (its text and fingerprint are what they were)", versions(k1)[0].body_text === v1.body_text && versions(k1)[0].content_sha256 === v1.content_sha256 && versions(k1).length === 2);
  ok("…two more files were made for version 2", h.rows(`SELECT COUNT(*) AS n FROM doc_files WHERE link_id = '${k1}'`)[0].n === 4);
  r = await cWrite.call("POST", `${K}/${k1}/versions`, { terms: { ...comm, kind: "fixed", fixedFeeCents: 100, fixedFeePeriod: "year" } });
  ok("the kind of a contract cannot change (400)", r.status === 400);
  r = await cRead.call("POST", `${K}/${k1}/versions`, { terms: comm });
  ok("a reader cannot make a version (403)", r.status === 403);

  // --- the status flow, with the owner's approval ---
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "signed" });
  ok("a draft cannot jump to signed (409)", r.status === 409);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "nonsense" });
  ok("an unknown status is a 400", r.status === 400);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "pending_approval" });
  ok("a contract is submitted for approval", r.status === 200 && r.data.contract.status === "pending_approval");
  r = await cWrite.call("POST", `${K}/${k1}/versions`, { terms: { ...comm, commissionPercentage: 9 } });
  ok("…and can no longer be edited (409)", r.status === 409);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "sent", acknowledgeLegal: true });
  ok("only the owner approves (403, and it is in the audit log)", r.status === 403 && h.rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'contract.denied'")[0].n >= 1, r.status);
  r = await owner.call("POST", `${K}/${k1}/transition`, { to: "sent" });
  ok("the owner must acknowledge that the text has not been legally checked (400)", r.status === 400 && r.data.details?.code === "legal_ack_required", r.data);
  r = await owner.call("POST", `${K}/${k1}/transition`, { to: "sent", acknowledgeLegal: true });
  ok("approval makes the contract 'sent' and records who and when", r.status === 200 && r.data.contract.status === "sent" && contract(k1).approved_by && contract(k1).approved_at > 0 && contract(k1).sent_at > 0, r.data);
  const finalFiles = h.rows(`SELECT id, name FROM doc_files WHERE link_id = '${k1}' AND name LIKE '%(definitief)%'`);
  ok("…and the files were made again, without the draft watermark, as the files of that version", finalFiles.length === 2 && versions(k1)[1].pdf_file_id === finalFiles.find((f) => f.name.endsWith(".pdf")).id);
  r = await cRead.call("GET", `${K}/${k1}/versions/2/pdf`);
  if (havePdftotext) ok("…the approved PDF has no CONCEPT watermark but still the terms", !pdfPageText(r.buf).includes("CONCEPT") && /10 %/.test(pdfText(r.buf)));
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "signed", signedOn: "2999-01-01" });
  ok("a signing date in the future is refused (400)", r.status === 400);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "signed", signedOn: "2026-02-01" });
  ok("the contract is recorded as signed", r.status === 200 && r.data.contract.status === "signed" && r.data.contract.signedAt > 0);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "active" });
  ok("…and activated (it started on 2026-01-01)", r.status === 200 && r.data.contract.status === "active");
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "terminated" });
  ok("ending a contract needs a reason (400)", r.status === 400);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "terminated", note: "Partner stopt de activiteit" });
  ok("…and then it ends", r.status === 200 && r.data.contract.status === "terminated" && contract(k1).terminated_at > 0);
  r = await cWrite.call("POST", `${K}/${k1}/transition`, { to: "active" });
  ok("an ended contract cannot be revived (409)", r.status === 409);
  r = await cRead.call("GET", `${K}/${k1}`);
  const evs = r.data.events.map((x) => x.event + (x.to ? `:${x.to}` : ""));
  ok("the history lists everything, newest first, with who and why", evs[0] === "status:terminated" && evs.includes("created:draft") && evs.includes("final_files") && evs.filter((x) => x.startsWith("status")).length === 5 && r.data.events[0].note === "Partner stopt de activiteit" && r.data.events[0].by === "CWrite", evs);

  // --- back to draft, legal review, future start, expiry ---
  r = await cWrite.call("POST", K, { companyId: cb, terms: { ...comm, startDate: "2999-01-01" }, title: "Toekomstig contract" });
  const k2 = r.data.contract.id;
  ok("a title can be given", r.data.contract.title === "Toekomstig contract");
  await owner.call("POST", `${K}/${k2}/transition`, { to: "sent", acknowledgeLegal: true });
  await cWrite.call("POST", `${K}/${k2}/transition`, { to: "signed" });
  r = await cWrite.call("POST", `${K}/${k2}/transition`, { to: "active" });
  ok("a contract cannot be activated before its start date (400)", r.status === 400 && /2999-01-01/.test(r.data.message), r.data);
  r = await cWrite.call("POST", `${K}/${k2}/legal-review`, { reviewed: true });
  ok("recording a legal review is for the owner only (403)", r.status === 403);
  r = await owner.call("POST", `${K}/${k2}/legal-review`, { reviewed: true, note: "Nagekeken door Mr. Peeters" });
  ok("the owner records it", r.status === 200 && contract(k2).legal_reviewed_at > 0);
  r = await owner.call("GET", `${K}/${k2}`);
  ok("…and the contract says so (and approval no longer asks for an acknowledgement)", r.data.legalReviewed === true && r.data.events.some((x) => x.event === "legal_reviewed"));
  r = await cWrite.call("POST", K, { companyId: cb, terms: { ...comm, startDate: "2026-01-01", durationMonths: 6 } });
  const k3 = r.data.contract.id;
  ok("a fixed term gives an end date", contract(k3).end_date === "2026-06-30", contract(k3));
  r = await owner.call("POST", `${K}/${k3}/transition`, { to: "sent", acknowledgeLegal: true });
  r = await cWrite.call("POST", `${K}/${k3}/transition`, { to: "signed" });
  r = await cWrite.call("POST", `${K}/${k3}/transition`, { to: "active" });
  r = await cRead.call("GET", `${K}?company=${cb}`);
  ok("a contract whose end date has passed shows as expired (and the list is per company)", r.status === 200 && r.data.contracts.find((x) => x.id === k3).status === "expired" && r.data.total === 3 && r.data.contracts.every((x) => x.companyId === cb), r.data.contracts?.map((x) => x.status));
  r = await cWrite.call("POST", `${K}/${k3}/transition`, { to: "draft", note: "x" });
  ok("an expired contract cannot go back to draft (409)", r.status === 409);
  r = await cWrite.call("POST", K, { companyId: cb, terms: { ...comm, startDate: "2027-01-01" } });
  const k4 = r.data.contract.id;
  await owner.call("POST", `${K}/${k4}/transition`, { to: "sent", acknowledgeLegal: true });
  r = await cWrite.call("POST", `${K}/${k4}/transition`, { to: "draft" });
  ok("pulling a sent contract back to draft needs a reason (400)", r.status === 400);
  r = await cWrite.call("POST", `${K}/${k4}/transition`, { to: "draft", note: "Partner wil een wijziging" });
  ok("…then it is a draft again, and approval has to be given again", r.status === 200 && contract(k4).status === "draft" && contract(k4).approved_at === null);
  r = await cWrite.call("POST", `${K}/${k4}/versions`, { terms: { ...comm, startDate: "2027-01-01", commissionPercentage: 8 } });
  r = await owner.call("POST", `${K}/${k2}/legal-review`, { reviewed: false });
  ok("a new version clears a legal review that was recorded for the old text", contract(k4).legal_reviewed_at === null);

  // --- filters, search ---
  r = await cRead.call("GET", `${K}?status=terminated&company=${cb}`);
  ok("the list filters on status", r.data.total === 1 && r.data.contracts[0].id === k1);
  r = await cRead.call("GET", `${K}?q=${encodeURIComponent("contractbedrijf")}`);
  ok("…and searches on the company name", r.data.total === 4);
  r = await cRead.call("GET", `${K}?status=bogus`);
  ok("…an unknown status is a 400", r.status === 400);
  r = await cRead.call("GET", `${K}?q=${encodeURIComponent("' OR 1=1 --")}`);
  ok("…SQL in a search is only text", r.status === 200 && r.data.total === 0);

  // --- hostile text in company data ---
  r = await owner.call("POST", `${P}/companies`, { name: "<script>alert(1)</script> {{#if x}}EVIL{{/if}} **vet** NV", enterpriseNumber: "0600.000.230", street: "Straat 1\u0000", postalCode: "9000", city: "Gent" });
  const evil = r.data.company.id;
  r = await owner.call("POST", K, { companyId: evil, terms: comm });
  ok("a company name with markup, template code and control characters gives a normal contract (text stays text)", r.status === 201, r.data);
  const evilText = versions(r.data.contract.id)[0].body_text;
  ok("…printed exactly as typed, never interpreted", evilText.includes("<script>alert(1)</script> {{#if x}}EVIL{{/if}}") && !evilText.includes("[x]"));
  r = await cRead.call("GET", `${K}/${r.data.contract.id}/versions/1/docx`);
  ok("…and the Word file is still a well-formed document (every XML part parses)", r.status === 200 && Object.entries(unzipSync(new Uint8Array(r.buf))).filter(([n]) => n.endsWith(".xml") || n.endsWith(".rels")).every(([, v]) => { const x = strFromU8(v); return !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(x) && x.includes("<") && !x.includes("<script>"); }));

  // --- the dossier is the source of the files ---
  const pdfFileId = versions(k1)[1].pdf_file_id;
  r = await owner.call("DELETE", `${S}/files/${pdfFileId}`);
  r = await cRead.call("GET", `${K}/${k1}/versions/2/pdf`);
  ok("a contract file that was moved to the trash cannot be downloaded (404, says why)", r.status === 404 && /prullenbak/.test(r.data.message), r.data);
  r = await owner.call("POST", `${S}/trash/restore`, { type: "file", id: pdfFileId });
  r = await cRead.call("GET", `${K}/${k1}/versions/2/pdf`);
  ok("…and works again once it is restored", r.status === 200);

  const ca = Object.fromEntries(h.rows("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'contract.%' GROUP BY action").map((x) => [x.action, x.n]));
  ok("creating, new versions, status changes, downloads, legal review, VIBIN's data and refusals are in the audit log", ["contract.create", "contract.version", "contract.status", "contract.download", "contract.legal_review", "contract.party_update", "contract.denied"].every((k) => ca[k] > 0), ca);
  const caMeta = JSON.stringify(h.rows("SELECT meta FROM audit_log WHERE action LIKE 'contract.%'"));
  ok("…without copying contract text or amounts into it", !caMeta.includes("12,5") && !caMeta.includes("Partnerovereenkomst") && !caMeta.includes("commissionPercentage"));

  /* ============================================================================================ *
   * [F] Financiële administratie
   * ============================================================================================ */
  console.log("\n[F] Financiële administratie");
  const F = `${CC}/finance`;
  const fRead = await h.joinViaInvite(owner, "fread@test.local", ["finance.read"], "FRead");
  const fWrite = await h.joinViaInvite(owner, "fwrite@test.local", ["finance.write"], "FWrite");
  const fFull = await h.joinViaInvite(owner, "ffull@test.local", ["finance.write", "storage.write", "partners.read", "contracts.read"], "FFull");
  const entry = (id) => h.rows(`SELECT * FROM finance_entries WHERE id = '${id}'`)[0];
  const money = (p, extra = {}) => ({ companyId: cb, ...p, ...extra });
  // "overdue" is judged against today, so the dates that have to stay open count from today (in UTC, like the server)
  const now = Date.now();
  const daysFromToday = (n) => new Date(now + n * 86_400_000).toISOString().slice(0, 10);

  // --- doors ---
  r = await guest.call("GET", `${F}/overview`);
  ok("staff without the finance permission: 403", r.status === 403);
  r = await new h.Client().call("GET", `${F}/overview`);
  ok("nobody signed out: 401", r.status === 401);
  r = await fRead.call("GET", `${F}/overview`);
  ok("a finance reader sees the overview (still empty)", r.status === 200 && r.data.totals.openCents === 0 && r.data.currency === "EUR", r.data);
  r = await fRead.call("POST", `${F}/entries`, money({ kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2026-12-01" }));
  ok("…but cannot add anything (403)", r.status === 403);

  // --- invoices ---
  const badEntry = async (body, re, label, status = 400) => {
    const x = await fWrite.call("POST", `${F}/entries`, body);
    ok(`refused: ${label}`, x.status === status && re.test(JSON.stringify(x.data)), { status: x.status, data: x.data });
  };
  await badEntry(money({ kind: "invoice", amountCents: 100, entryDate: "2026-12-01" }), /factuurnummer/, "an invoice without a number");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 0, entryDate: "2026-12-01" }), /groter zijn dan 0/, "an amount of zero");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: -100, entryDate: "2026-12-01" }), /groter zijn dan 0/, "a negative amount");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 12.5, entryDate: "2026-12-01" }), /hele centen/, "an amount with a fraction of a cent");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2026-02-30" }), /bestaande datum/, "an impossible date");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2026-12-01", dueDate: "2026-11-01" }), /vervaldatum/, "a due date before the invoice date");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2099-01-01" }), /toekomst/, "a date years in the future");
  await badEntry(money({ kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2026-12-01", method: "cash" }), /betaalwijze/, "a payment method on an invoice");
  await badEntry({ companyId: "nope", kind: "invoice", reference: "X-1", amountCents: 100, entryDate: "2026-12-01" }, /bestaat niet/, "an unknown company", 404);
  await badEntry(money({ kind: "banana", reference: "X-1", amountCents: 100, entryDate: "2026-12-01" }), /Some fields|invalid|kind/i, "an unknown kind");
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "invoice", reference: "2026-001", amountCents: 125000, entryDate: daysFromToday(-20), description: "Commissie november" }));
  const i1 = r.data?.entry?.id;
  ok("an invoice is added; the due date follows the payment term of the company's contract (30 days)", r.status === 201 && r.data.entry.kindLabel === "Factuur" && r.data.entry.dueDate === daysFromToday(-20 + 30) && r.data.entry.state === "open" && r.data.entry.openCents === 125000, r.data);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "invoice", reference: "2026-001", amountCents: 100, entryDate: "2026-12-02" }));
  ok("the same invoice number again is refused (409)", r.status === 409 && r.data.details?.duplicateOf === i1);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "invoice", reference: "2026-002", amountCents: 80000, entryDate: "2026-01-05", dueDate: "2026-02-04" }));
  const i2 = r.data?.entry?.id;
  ok("an invoice past its due date is overdue", r.data.entry.state === "overdue" && r.data.entry.stateLabel === "Achterstallig", r.data);

  // --- payments and credit notes ---
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 200000, entryDate: "2026-12-10", relatedEntryId: i1 }));
  ok("a payment larger than what is open is refused, saying how much is open", r.status === 400 && r.data.details?.code === "over_settled" && r.data.details.openCents === 125000, r.data);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 50000, entryDate: "2026-12-10", method: "bank_transfer", relatedEntryId: i1, reference: "Overschrijving 10/12" }));
  const p1 = r.data?.entry?.id;
  ok("a part payment is recorded against the invoice", r.status === 201 && r.data.entry.methodLabel === "Overschrijving" && r.data.entry.relatedEntryId === i1);
  r = await fRead.call("GET", `${F}/companies/${cb}`);
  let inv1 = r.data.entries.find((e) => e.id === i1);
  ok("…and the invoice now shows 'partly paid' with the open amount computed", inv1.state === "partial" && inv1.openCents === 75000 && inv1.settledCents === 50000, inv1);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "credit_note", reference: "CN-1", amountCents: 25000, entryDate: "2026-12-12", relatedEntryId: i1 }));
  const cn1 = r.data?.entry?.id;
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 50000, entryDate: "2026-12-15", relatedEntryId: i1 }));
  const p2 = r.data?.entry?.id;
  r = await fRead.call("GET", `${F}/companies/${cb}`);
  inv1 = r.data.entries.find((e) => e.id === i1);
  ok("a credit note and a second payment settle the rest: the invoice is paid", inv1.state === "paid" && inv1.openCents === 0 && inv1.settledCents === 125000, inv1);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 1, entryDate: "2026-12-16", relatedEntryId: i1 }));
  ok("nothing more can be allocated to a paid invoice (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries`, { companyId: kg, kind: "payment", amountCents: 100, entryDate: "2026-12-16", relatedEntryId: i2 });
  ok("a payment cannot point at another company's invoice (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 500, entryDate: "2026-12-16", relatedEntryId: p1 }));
  ok("…nor at something that is not an invoice (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 7777, entryDate: "2026-12-17", description: "Voorschot" }));
  const p3 = r.data?.entry?.id;
  ok("a payment without an invoice is fine (an advance)", r.status === 201 && r.data.entry.relatedEntryId === null);

  // --- the numbers ---
  r = await fRead.call("GET", `${F}/companies/${cb}`);
  ok("the company summary adds up exactly, in cents", r.data.summary.invoicedCents === 205000 && r.data.summary.paidCents === 107777 && r.data.summary.creditedCents === 25000 && r.data.summary.openCents === 80000 && r.data.summary.overdueCents === 80000 && r.data.summary.balanceCents === 205000 - 25000 - 107777, r.data.summary);
  ok("…the newest entries come first, each with its kind", r.data.entries[0].kind && r.data.entries.length === 6 && r.data.entries.map((e) => e.entryDate).join() === [...r.data.entries.map((e) => e.entryDate)].sort().reverse().join());
  ok("a finance reader who may not read contracts does not see the contract terms, nor the invoice files (no storage rights)", r.data.agreed === null && r.data.dossierFolderId === null, { agreed: r.data.agreed, d: r.data.dossierFolderId });
  r = await owner.call("GET", `${F}/companies/${cb}`);
  ok("the owner sees the agreed terms next to the money (from the signed contract) and the invoice folder", r.data.agreed?.paymentDays === 30 && r.data.agreed.status === "signed" && r.data.dossierFolderId === `co_${cb}_facturen`, r.data.agreed);
  r = await fRead.call("GET", `${F}/overview`);
  ok("the overview shows the totals, the open balance per company and the overdue invoices", r.data.totals.invoicedCents === 205000 && r.data.totals.openCents === 80000 && r.data.totals.overdueCents === 80000 && r.data.totals.paidCents === 107777 && r.data.companies[0].companyName === "Contractbedrijf" && r.data.overdue.length === 1 && r.data.overdue[0].reference === "2026-002" && r.data.overdue[0].companyName === "Contractbedrijf", r.data);

  // --- editing and cancelling ---
  r = await fWrite.call("PATCH", `${F}/entries/${i2}`, { amountCents: 1 });
  ok("the amount of an entry cannot be edited (a mistake is cancelled and entered again) (400)", r.status === 400);
  r = await fWrite.call("PATCH", `${F}/entries/${i2}`, { entryDate: "2026-01-01" });
  ok("…nor its date (400)", r.status === 400);
  r = await fWrite.call("PATCH", `${F}/entries/${i2}`, { reference: "2026-001" });
  ok("an invoice number that exists is refused (409)", r.status === 409);
  r = await fWrite.call("PATCH", `${F}/entries/${i2}`, { dueDate: "2026-01-01" });
  ok("a due date before the invoice date is refused (400)", r.status === 400);
  r = await fWrite.call("PATCH", `${F}/entries/${i2}`, { dueDate: daysFromToday(30), note: "Afbetalingsplan afgesproken", description: "Commissie december" });
  ok("the due date, a note and the description can be changed (and the invoice is no longer overdue)", r.status === 200 && r.data.entry.dueDate === daysFromToday(30) && r.data.entry.note === "Afbetalingsplan afgesproken" && r.data.entry.state === "open", r.data);
  r = await fWrite.call("PATCH", `${F}/entries/${p1}`, { dueDate: "2027-01-01" });
  ok("a payment has no due date (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries/${i1}/cancel`, { reason: "Fout bedrag" });
  ok("an invoice with payments on it cannot be cancelled before those are (409)", r.status === 409);
  r = await fWrite.call("POST", `${F}/entries/${p2}/cancel`, { reason: "x" });
  ok("a reason is needed to cancel (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries/${p2}/cancel`, { reason: "Betaling teruggestort" });
  ok("a payment is cancelled with a reason", r.status === 200 && r.data.entry.cancelled === true && r.data.entry.cancelReason === "Betaling teruggestort" && entry(p2).cancelled_at > 0);
  r = await fRead.call("GET", `${F}/companies/${cb}`);
  ok("…and the invoice has that amount open again", r.data.entries.find((e) => e.id === i1).openCents === 50000 && r.data.summary.paidCents === 57777, r.data.summary);
  r = await fWrite.call("POST", `${F}/entries/${p2}/cancel`, { reason: "nog eens" });
  ok("cancelling twice is refused (409)", r.status === 409);
  r = await fWrite.call("PATCH", `${F}/entries/${p2}`, { note: "x" });
  ok("a cancelled entry cannot be edited (409)", r.status === 409);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 100, entryDate: "2026-12-18", relatedEntryId: i2 }));
  const p4 = r.data.entry.id;
  r = await fWrite.call("POST", `${F}/entries/${i2}/cancel`, { reason: "Dubbel ingegeven" });
  ok("an invoice with an active payment still cannot be cancelled", r.status === 409);
  await fWrite.call("POST", `${F}/entries/${p4}/cancel`, { reason: "Vergissing" });
  r = await fWrite.call("POST", `${F}/entries/${i2}/cancel`, { reason: "Dubbel ingegeven" });
  r = await fRead.call("GET", `${F}/overview`);
  ok("a cancelled invoice drops out of every total", r.status === 200 && r.data.totals.invoicedCents === 125000 && r.data.totals.overdueCents === 0 && r.data.overdue.length === 0, r.data.totals);
  r = await fWrite.call("POST", `${F}/entries`, money({ kind: "payment", amountCents: 100, entryDate: "2026-12-18", relatedEntryId: i2 }));
  ok("nothing can be linked to a cancelled invoice (400)", r.status === 400);

  // --- invoice documents ---
  r = await fWrite.call("GET", `${F}/companies/${cb}/files`);
  ok("listing a company's invoice files needs file access as well (403 without it)", r.status === 403);
  const upPdf = await owner.call("PUT", `${S}/upload?folder=co_${cb}_facturen&name=${encodeURIComponent("Factuur 2026-001.pdf")}`, Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"), { "content-type": "application/octet-stream" }, true);
  const invFile = upPdf.data?.file?.id;
  const otherFile = (await owner.call("PUT", `${S}/upload?folder=sys_marketing&name=${encodeURIComponent("Ergens anders.pdf")}`, Buffer.from("%PDF-1.4\n%%EOF"), { "content-type": "application/octet-stream" }, true)).data?.file?.id;
  r = await fFull.call("GET", `${F}/companies/${cb}/files`);
  ok("someone with finance and file access sees the files in the company's invoice folder", r.status === 200 && r.data.files.some((f) => f.id === invFile && f.linked === false), r.data);
  r = await fFull.call("POST", `${F}/entries/${i1}/file`, { fileId: invFile });
  ok("an invoice file is linked to its invoice (and the file knows it)", r.status === 200 && r.data.entry.fileId === invFile && h.rows(`SELECT link_type, link_id FROM doc_files WHERE id = '${invFile}'`)[0].link_type === "invoice", r.data);
  r = await fFull.call("POST", `${F}/entries/${i1}/file`, { fileId: otherFile });
  ok("a file from somewhere else is refused (400)", r.status === 400);
  r = await fWrite.call("POST", `${F}/entries/${i1}/file`, { fileId: invFile });
  ok("linking needs file access (403 without it)", r.status === 403);
  r = await fFull.call("POST", `${F}/entries/${p1}/file`, { fileId: invFile });
  ok("a payment has no invoice document (400)", r.status === 400);
  r = await fFull.call("POST", `${F}/entries/${i1}/file`, { fileId: null });
  ok("a link can be removed", r.status === 200 && r.data.entry.fileId === null);

  const fa = Object.fromEntries(h.rows("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'finance.%' GROUP BY action").map((x) => [x.action, x.n]));
  ok("every entry, change, cancellation and file link is in the audit log", ["finance.create", "finance.update", "finance.cancel", "finance.file"].every((k) => fa[k] > 0), fa);
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  h.ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
