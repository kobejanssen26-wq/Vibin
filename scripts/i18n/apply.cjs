/**
 * Rewrites an admin source file so that its texts go through t(), from the list scripts/i18n/extract.cjs made and a translation file:
 *   node scripts/i18n/apply.cjs <list.json> <translations.txt>
 * translations.txt: one line per text, "id=English text" ("-" or no line = leave this text alone). The English goes into the code as t("English"),
 * the original (Dutch) text goes into src/client/admin/i18n-nl/<FileName>.ts as "English": "Dutch" so Dutch keeps working. {placeholders} must match.
 */
const ts = require("typescript");
const fs = require("fs");
const path = require("path");

const [listFile, transFile] = process.argv.slice(2);
const list = JSON.parse(fs.readFileSync(listFile, "utf8"));
const file = list.file;
const ROOT = "/home/user/Vibin/src/client/admin";
let src = fs.readFileSync(file, "utf8");

const trans = new Map();
for (const line of fs.readFileSync(transFile, "utf8").split("\n")) {
  const m = line.match(/^(\d+)=(.*)$/);
  if (m) trans.set(Number(m[1]), m[2]);
}
const phs = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const problems = [];
const edits = [];
const dict = {};

const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
// a local variable or parameter called t would shadow the import
const shadows = (pos) => {
  let found = false;
  const visit = (n) => {
    if (n.getStart() > pos || n.getEnd() < pos) return;
    if ((ts.isParameter(n) || ts.isVariableDeclaration(n)) && ts.isIdentifier(n.name) && n.name.text === "t") found = true;
    ts.forEachChild(n, visit);
  };
  // only scopes that contain the position
  const walk = (n) => {
    if (n.getStart() > pos || n.getEnd() < pos) return;
    if (ts.isFunctionLike(n)) for (const p of n.parameters) if (ts.isIdentifier(p.name) && p.name.text === "t") found = true;
    if (ts.isBlock(n) || ts.isSourceFile(n)) for (const st of n.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === "t") found = true;
    if (ts.isCatchClause(n) && n.variableDeclaration && n.variableDeclaration.name.getText() === "t") found = true;
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return found;
};

// EN_SOURCE=1: the file is already English; the translation file then holds the DUTCH for each text, the code keeps its English as the key
const REVERSE = process.env.EN_SOURCE === "1";
for (const s of list.sites) {
  const given = trans.get(s.id);
  if (given === undefined || given === "-" || given === "") continue;
  const en = REVERSE ? s.nl : given;
  const nlText = REVERSE ? given : s.nl;
  if (!REVERSE && en === s.nl) continue;
  if (phs(en) !== phs(nlText)) { problems.push(`#${s.id}: placeholders differ: "${en}" -> "${nlText}"`); continue; }
  if (shadows(s.start)) { problems.push(`#${s.id}: a local variable called t hides the translation function here: "${en}"`); continue; }
  if (dict[en] !== undefined && dict[en] !== nlText) { problems.push(`#${s.id}: the English text "${en}" is already used for another Dutch text ("${dict[en]}" vs "${nlText}"): make it different`); continue; }
  dict[en] = nlText;
  const call = s.vars && s.vars.length ? `t(${JSON.stringify(en)}, { ${s.vars.map((v) => (v.name === v.expr ? v.name : `${v.name}: ${v.expr}`)).join(", ")} })` : `t(${JSON.stringify(en)})`;
  const repl = s.kind === "T" || s.kind === "A" ? `{${call}}` : call;
  edits.push({ start: s.start, end: s.end, repl });
}
if (problems.length) { console.error("PROBLEMS (nothing written):\n" + problems.join("\n")); process.exit(1); }

edits.sort((a, b) => b.start - a.start);
for (const e of edits) src = src.slice(0, e.start) + e.repl + src.slice(e.end);

// the import
if (edits.length && !/import\s*\{[^}]*\bt\b[^}]*\}\s*from\s*["'][./]*\/i18n["']/.test(src)) {
  let rel = path.relative(path.dirname(file), path.join(ROOT, "i18n")).replace(/\\/g, "/");
  if (!rel.startsWith(".")) rel = "./" + rel;
  const existing = src.match(/import\s*\{([^}]*)\}\s*from\s*["']([./]*\/i18n)["'];?/);
  if (existing) src = src.replace(existing[0], `import {${existing[1].trimEnd()}, t } from "${existing[2]}";`);
  else {
    const imports = [...src.matchAll(/^import[^;]*;\s*$/gm)];
    const at = imports.length ? imports[imports.length - 1].index + imports[imports.length - 1][0].length : 0;
    src = src.slice(0, at) + `\nimport { t } from "${rel}";` + src.slice(at);
  }
}
fs.writeFileSync(file, src);

// the Dutch dictionary of this file
const parent = path.basename(path.dirname(file));
const name = (["pages", "admin"].includes(parent) ? "" : parent + "-") + path.basename(file).replace(/\.\w+$/, "");
const dir = path.join(ROOT, "i18n-nl");
fs.mkdirSync(dir, { recursive: true });
const target = path.join(dir, name + ".ts");
let all = {};
if (fs.existsSync(target)) { const m = fs.readFileSync(target, "utf8").match(/export const nl[^=]*=\s*(\{[\s\S]*\});/); if (m) all = JSON.parse(m[1].replace(/,\s*\}$/, "}")); }
Object.assign(all, dict);
const body = Object.entries(all).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n");
fs.writeFileSync(target, `/** Dutch for ${path.relative(ROOT, file)}: English text -> Dutch (made with scripts/i18n). */\nexport const nl: Record<string, string> = {\n${body}\n};\n`);
// the index of all of them
const mods = fs.readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "index.ts").map((f) => f.replace(/\.ts$/, "")).sort();
fs.writeFileSync(path.join(dir, "index.ts"), `/** All the per-file Dutch dictionaries (generated by scripts/i18n/apply.cjs). */\n${mods.map((m, i) => `import { nl as m${i} } from "./${m}";`).join("\n")}\n\nexport const NL_PAGES: Record<string, string> = { ${mods.map((_, i) => `...m${i}`).join(", ")} };\n`);
console.log(`${path.basename(file)}: ${edits.length} texts wrapped, ${Object.keys(dict).length} dictionary lines -> ${path.relative(process.cwd(), target)}`);
