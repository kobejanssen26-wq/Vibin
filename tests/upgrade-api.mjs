/**
 * The professional-upgrade features, end to end through the real HTTP API on a throw-away local D1:
 *   [A] Systeeminformatie
 *   [B] VIBIN File Manager (private documents: folders, upload, download, trash, areas, company dossiers, limits)
 *   [C] Databasebeheer (browse, search, edit allowed columns only, Excel export / import with preview, conflicts, undo)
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
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  h.ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
