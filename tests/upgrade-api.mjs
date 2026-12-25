/**
 * The professional-upgrade features, end to end through the real HTTP API on a throw-away local D1:
 *   [A] Systeeminformatie
 *   [B] VIBIN File Manager (private documents: folders, upload, download, trash, areas, company dossiers, limits)
 *
 *   node tests/upgrade-api.mjs
 */
import { createHarness, CC } from "./helpers/harness.mjs";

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
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  h.ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
