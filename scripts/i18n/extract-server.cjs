/**
 * Lists the Dutch texts that the admin part of the server sends to the screen: error messages (badRequest, forbidden, notFound, conflict, AppError ...)
 * and the descriptive fields of a few libraries. The screen translates them (src/client/admin/i18n-server-en.ts), so the server stays as it is.
 *   node scripts/i18n/extract-server.cjs <files...>   -> /tmp/i18n/server.json and "id|file|text"
 */
const ts = require("typescript");
const fs = require("fs");
const path = require("path");
const OUT = process.env.I18N_OUT || "/tmp/i18n";
fs.mkdirSync(OUT, { recursive: true });
const DUTCH = /\b(de|het|een|van|voor|niet|wordt|worden|je|jouw|bestand\w*|ook|maar|naar|met|zijn|geen|alle|nog|dit|deze|die|als|bij|kan|kun|moet|staat|elke|hier|maak|verwijder\w*|eerst|daarna|eigenaar|herstel\w*|dossier\w*|mag|mogen|kies|vul|typ|ongeldig|bestaat|gevonden|gebruik\w*|er|is|om|te|dan|zo|wel|niets|geweigerd|opgeslagen|gelukt|mislukt|onbekend)\b/i;
const CALLS = /^(badRequest|forbidden|notFound|conflict|unauthorized|tooManyRequests|tooMany|payloadTooLarge|AppError)$/;
const PROPS = /^(reason|note|warning|warnings|message|description|detail|hint|text|label|title|blurb|why|explain|explanation|error|problem|msg|summary|blocker)$/;
const used = (set, expr) => { const ids = expr.match(/[A-Za-z_$][\w$]*/g) || []; let n = ids.length ? ids[ids.length - 1] : "v"; if (["length", "toFixed", "toString", "join"].includes(n) && ids.length > 1) n = ids[ids.length - 2]; if (!/^[a-z]/.test(n)) n = "v"; let k = n, i = 2; while (set.has(k)) k = n + i++; set.add(k); return k; };
// flatten "a" + x + `b${y}` into one pattern with {name} placeholders
function flatten(node, set) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) { let s = node.head.text; for (const sp of node.templateSpans) { s += "{" + used(set, sp.expression.getText()) + "}" + sp.literal.text; } return s; }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) { const a = flatten(node.left, set), b = flatten(node.right, set); return a === null || b === null ? null : a + b; }
  if (ts.isParenthesizedExpression(node)) return flatten(node.expression, set);
  if (ts.isConditionalExpression(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isIdentifier(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node)) return "{" + used(set, node.getText()) + "}";
  return null;
}
const out = [];
for (const f of process.argv.slice(2)) {
  const src = fs.readFileSync(f, "utf8");
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const seen = new Set();
  const add = (node) => {
    const set = new Set();
    const t = flatten(node, set);
    if (!t) return;
    const probe = t.replace(/\{\w+\}/g, "").trim();
    if (!/[A-Za-zÀ-ÿ]{3,}/.test(probe) || !/\s/.test(probe) && probe.length < 8) return;
    if (!DUTCH.test(probe)) return;
    const key = t.replace(/\s+/g, " ").trim();
    if (seen.has(key)) return; seen.add(key);
    out.push({ file: path.basename(f), nl: key });
  };
  const visit = (n) => {
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText().replace(/^.*\./, "");
      if (CALLS.test(name)) { const arg = name === "AppError" ? n.arguments[2] : n.arguments[0]; if (arg) add(arg); }
    }
    if (ts.isNewExpression(n) && /AppError$/.test(n.expression.getText()) && n.arguments && n.arguments[2]) add(n.arguments[2]);
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && PROPS.test(n.name.text) && (process.env.ALLPROPS === "1" || /sysinfo|backup|db-admin|file-access|starter|quality/.test(f))) {
      if (ts.isStringLiteral(n.initializer) || ts.isTemplateExpression(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer)) add(n.initializer);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
out.forEach((o, i) => (o.id = i + 1));
fs.writeFileSync(path.join(OUT, "server.json"), JSON.stringify(out, null, 1));
for (const o of out) console.log(`${o.id}|${o.file}|${o.nl}`);
