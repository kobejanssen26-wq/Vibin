/**
 * Startbestanden — the files VIBIN already has (logos, share picture, partner overview, templates, policies, letters, guides) put into the
 * folders of "Bestanden" with one click, through the real HTTP API on a throw-away local copy. Needs `npm run build` first (the files travel inside the build).
 *
 *   node tests/starter-files-api.mjs
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createHarness, CC } from "./helpers/harness.mjs";

const IS_WIN = process.platform === "win32";
const h = createHarness({ port: Number(process.env.PORT ?? 8870) });
const { ok } = h;
const S = `${CC}/storage`;
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const manifest = JSON.parse(
  execFileSync(IS_WIN ? "npx.cmd" : "npx", ["tsx", "--tsconfig", "tsconfig.worker.json", "tests/helpers/dump-starter.ts"], { encoding: "utf8", shell: IS_WIN }),
);
if (!fs.existsSync("dist/starter-files/brand/vibin-mark.svg")) {
  console.error("dist/starter-files is missing: run `npm run build` first.");
  process.exit(2);
}

async function main() {
  await h.start();
  const owner = await h.ownerSetup();
  const reader = await h.joinViaInvite(owner, "reader@test.local", ["storage.read", "storage.write"], "Reader");
  const contracts = await h.joinViaInvite(owner, "contracts@test.local", ["storage.read", "contracts.read"], "Contracts");
  const total = manifest.length;

  console.log("\n[1] Who may");
  let r = await new h.Client().call("GET", `${S}/starter-files`);
  ok("nobody signed out (401)", r.status === 401, r.status);
  r = await reader.call("GET", `${S}/starter-files`);
  ok("staff with full file rights (but not the owner) cannot see or use it (403)", r.status === 403, r.status);
  r = await reader.call("POST", `${S}/starter-files`, {});
  ok("…nor start the import (403)", r.status === 403, r.status);
  r = await owner.call("GET", `${S}/starter-files`);
  ok(`the owner sees ${total} files waiting, none in place yet, and that this build contains them`, r.status === 200 && r.data.total === total && r.data.pending === total && r.data.present === 0 && r.data.available === true && total >= 50, r.data);

  console.log("\n[2] The files are never public");
  const probe = async (p, headers = {}) => {
    const res = await fetch(h.BASE + p, { headers: { connection: "close", ...headers }, redirect: "manual" });
    const body = Buffer.from(await res.arrayBuffer());
    return { status: res.status, body, type: res.headers.get("content-type") ?? "" };
  };
  const paths = ["/starter-files/brand/vibin-mark.svg", "/starter-files/brand/vibin-partner-overview.pdf", "/starter-files/documents/contracts/partner-agreement.md", "/starter-files/", "/starter-files", "//starter-files/brand/vibin-mark.svg", "/%73tarter-files/brand/vibin-mark.svg", "/STARTER-FILES/brand/vibin-mark.svg", "/Starter-Files/documents/company-details.md", "/starter-files%2Fbrand/vibin-mark.svg", "/a/../starter-files/brand/vibin-mark.svg", "/starter-files/../starter-files/brand/vibin-mark.svg", "/x/%2e%2e/starter-files/brand/vibin-mark.svg"];
  const leaks = [];
  for (const p of paths) {
    const a = await probe(p);
    const b = await probe(p, { cookie: [...owner.jar].map(([k, v]) => `${k}=${v}`).join("; ") });
    for (const x of [a, b]) if (x.status === 200 && !/text\/html/.test(x.type)) leaks.push(p);
    for (const x of [a, b]) if (x.body.length > 0 && /<svg|%PDF|Partner|agreement/i.test(x.body.toString("latin1").slice(0, 400)) && !/text\/html/.test(x.type)) leaks.push(`${p} (content)`);
  }
  ok("the starter files cannot be fetched from the web in any spelling — not signed out, not even as the owner", leaks.length === 0, leaks);
  const fav = await probe("/favicon.svg");
  const home = await probe("/");
  ok("normal static files and the site itself still work", fav.status === 200 && /svg/.test(fav.type) && home.status === 200 && /text\/html/.test(home.type), [fav.status, home.status]);

  console.log("\n[3] A file that is already there is never touched");
  const mine = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="red"/></svg>');
  r = await owner.call("PUT", `${S}/upload?folder=sys_marketing_logos&name=${encodeURIComponent("VIBIN merkteken.svg")}`, mine, { "content-type": "application/octet-stream" }, true);
  ok("(setup) the owner already has their own 'VIBIN merkteken.svg' in Logo's", r.status === 201, r.text.slice(0, 120));
  r = await owner.call("GET", `${S}/starter-files`);
  ok("it counts as present (one fewer waiting)", r.data.pending === total - 1 && r.data.present === 1, r.data);

  console.log("\n[4] Adding them (in small batches)");
  const batches = [];
  let guard = 0;
  for (;;) {
    r = await owner.call("POST", `${S}/starter-files`, {});
    batches.push(r.data);
    if (r.status !== 200 || r.data.remaining === 0 || r.data.added.length === 0 || ++guard > 20) break;
  }
  const added = batches.flatMap((b) => b.added ?? []);
  const failed = batches.flatMap((b) => b.failed ?? []);
  ok(`the first batch is small (10), so one request never does too much; ${batches.length} batches in all`, batches[0].added.length === 10 && batches[0].remaining > 0 && batches.length >= 5, batches.map((b) => [b.added?.length, b.remaining]));
  ok(`all ${total - 1} files are added, nothing failed`, added.length === total - 1 && failed.length === 0 && batches.at(-1).remaining === 0, { added: added.length, failed });
  r = await owner.call("GET", `${S}/starter-files`);
  ok("afterwards nothing is waiting", r.data.pending === 0 && r.data.present === total, r.data);
  r = await owner.call("POST", `${S}/starter-files`, {});
  ok("doing it again adds nothing", r.status === 200 && r.data.added.length === 0 && r.data.failed.length === 0 && r.data.remaining === 0, r.data);

  console.log("\n[5] The right file in the right folder, byte for byte");
  const byFolder = new Map();
  for (const f of manifest) byFolder.set(f.folder, [...(byFolder.get(f.folder) ?? []), f]);
  const bad = [];
  let checked = 0;
  for (const [folder, items] of byFolder) {
    r = await owner.call("GET", `${S}/folders/sys_${folder}?limit=300`);
    for (const f of items) {
      const file = r.data.files.find((x) => x.name === f.name);
      checked++;
      if (!file) bad.push(`${f.name} missing in ${folder}`);
      else if (f.name === "VIBIN merkteken.svg") {
        if (file.sha256 !== sha(mine)) bad.push("the owner's own file was overwritten");
      } else if (file.sha256 !== sha(fs.readFileSync(f.from))) bad.push(`${f.name}: different content`);
      else if (file.note !== f.note) bad.push(`${f.name}: note`);
    }
  }
  ok(`all ${checked} files are in their folder with the exact bytes of the original (and the owner's own copy was kept)`, bad.length === 0, bad.slice(0, 5));
  r = await owner.call("GET", `${S}/folders/sys_marketing_logos`);
  ok("Marketing → Logo's holds every logo and icon", r.data.files.length >= 22 && r.data.files.some((x) => x.name === "VIBIN woordmerk.svg") && r.data.files.some((x) => x.name === "VIBIN app-icoon 1024.png"), r.data.files.length);
  r = await owner.call("GET", `${S}/folders/sys_documentatie`);
  ok("Documentatie now has Beleid and Brieven next to Handleidingen and Technisch", ["Beleid", "Brieven", "Handleidingen", "Technisch"].every((n) => r.data.folders.some((x) => x.name === n)), r.data.folders.map((x) => x.name));
  r = await owner.call("GET", `${S}/folders/sys_marketing_campagnes`);
  const po = r.data.files.find((x) => x.name.startsWith("Partneroverzicht"));
  r = await owner.call("GET", `${S}/files/${po.id}/content`);
  ok("the partner overview downloads as a real PDF, as an attachment", r.status === 200 && r.buf.subarray(0, 5).toString() === "%PDF-" && /attachment/.test(r.headers.get("content-disposition")) && r.headers.get("x-content-type-options") === "nosniff", r.headers.get("content-disposition"));

  console.log("\n[6] Who can see what");
  r = await reader.call("GET", `${S}/folders/sys_marketing_logos`);
  ok("someone with ordinary file rights sees the logos", r.status === 200 && r.data.files.length >= 22, r.status);
  r = await reader.call("GET", `${S}/folders/sys_contracten_templates`);
  ok("…but not the contract templates (the folder is hidden from them: 403/404)", r.status === 403 || r.status === 404, r.status);
  r = await contracts.call("GET", `${S}/folders/sys_contracten_templates`);
  ok("someone who may see contracts does see the templates", r.status === 200 && r.data.files.length === 6, r.data?.files?.length);
  r = await reader.call("GET", `${S}/search?q=Partnerovereenkomst`);
  ok("…and a search does not reveal them either", r.status === 200 && !/Partnerovereenkomst/.test(r.text), r.text.slice(0, 120));

  console.log("\n[6b] A video in Marketing → Social media");
  const clip = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(12), Buffer.from([0, 0, 0, 8]), Buffer.from("free"), Buffer.alloc(40000, 7)]);
  r = await owner.call("PUT", `${S}/upload?folder=sys_marketing_social&name=${encodeURIComponent("Social clip.mp4")}`, clip, { "content-type": "application/octet-stream" }, true);
  ok("a video (mp4) can be added to Social media", r.status === 201, r.text.slice(0, 160));
  const clipId = r.data?.file?.id;
  r = await owner.call("GET", `${S}/files/${clipId}/content`);
  ok("it comes back byte for byte, as a download (never played inside the page)", r.status === 200 && Buffer.compare(r.buf, clip) === 0 && /^video\/mp4/.test(r.headers.get("content-type")) && /attachment/.test(r.headers.get("content-disposition")) && r.headers.get("x-content-type-options") === "nosniff", r.headers.get("content-type"));
  r = await owner.call("GET", `${S}/files/${clipId}/content?disposition=inline`);
  ok("…even when 'inline' is asked for", /attachment/.test(r.headers.get("content-disposition")), r.headers.get("content-disposition"));
  r = await owner.call("PUT", `${S}/upload?folder=sys_marketing_social&name=${encodeURIComponent("nep.mp4")}`, Buffer.from("<html><script>alert(1)</script></html>"), { "content-type": "application/octet-stream" }, true);
  ok("something that is not a video but is called .mp4 is refused", r.status === 400 && r.data?.details?.code === "content_mismatch", r.text.slice(0, 160));
  r = await owner.call("GET", `${S}/config`);
  ok("the type filter now has 'Video's'", r.data.typeGroups.some((g) => g.id === "video"), r.data.typeGroups);

  console.log("\n[7] Logbook");
  const rows = h.rows("SELECT action, meta FROM audit_log WHERE action = 'storage.starter_files'");
  ok("every batch is in the audit log, with counts only", rows.length === batches.length + 1 && rows.every((x) => /"added":\d+/.test(x.meta) && !/@|VIBIN/.test(x.meta)), rows.length);
}

try {
  await main();
} catch (e) {
  console.error("\nTEST CRASHED:", e);
  ok("the suite ran to the end", false, String(e.message ?? e));
} finally {
  h.finish();
}
