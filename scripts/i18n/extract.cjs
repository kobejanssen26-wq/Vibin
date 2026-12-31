/**
 * Lists the texts a person reads in an admin source file (JSX text, labels, messages), so they can be translated and wrapped in t().
 *   node scripts/i18n/extract.cjs <file.tsx> [more files]   -> writes <scratch>/i18n/<name>.json and prints "id | kind | text"
 * Template literals become "{name}" placeholders (named after the last identifier of the expression). Nothing is changed in the source here;
 * scripts/i18n/apply.cjs does the rewrite from a translation file.
 */
const ts = require("typescript");
const fs = require("fs");
const path = require("path");

const OUT = process.env.I18N_OUT || "/tmp/i18n";
fs.mkdirSync(OUT, { recursive: true });

const SKIP_ATTRS = new Set(["className", "id", "key", "type", "href", "src", "to", "htmlFor", "name", "role", "rel", "target", "autoComplete", "inputMode", "method", "accept", "value", "style", "d", "viewBox", "fill", "stroke", "ref", "tabIndex", "data-testid", "width", "height", "min", "max", "step", "pattern", "lang", "dir", "loading", "decoding", "sizes", "srcSet", "form", "list", "wrap", "download", "cx", "cy", "r", "x", "y", "points", "transform", "xmlns"]);
const HTML_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201c", rdquo: "\u201d", hellip: "\u2026", middot: "\u00b7", ndash: "\u2013", mdash: "\u2014", times: "\u00d7", euro: "\u20ac", larr: "\u2190", rarr: "\u2192", bull: "\u2022", check: "\u2713" };
const decodeEntities = (s) => s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, e) => { if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return String.fromCodePoint(n); } return HTML_ENT[e] ?? m; });

const DUTCH_WORDS = /^(onbekend|ja|nee|geen|alle|alles|nieuw|nieuwe|oud|open|dicht|bezig|klaar|fout|mislukt|gelukt|actief|inactief|leeg|naam|datum|bedrag|omschrijving|soort|opslaan|sluiten|annuleren|verwijderen|bewerken|toevoegen|zoeken|laden|terug|volgende|vorige|meer|minder|nog|nu|vandaag|gisteren|morgen|ooit|nooit|altijd|soms|aan|uit|verstuurd|concept|goedgekeurd|afgewezen|betaald|openstaand|verlopen|ingetrokken|bevestigen|kopiëren|gekopieerd|downloaden|uploaden|bekijken|openen|herladen|vernieuwen|verzenden|versturen|gebruiker|gebruikers|bedrijf|bedrijven|bestand|bestanden|map|mappen|rij|rijen|tabel|tabellen|dag|dagen|uur|uren|minuut|minuten|week|weken|maand|maanden|jaar|stuks|totaal|gemiddeld|per|niet|wel|eigenaar|beheerder|iedereen|niemand|zelf|ook|alleen|dossier|dossiers|bijlage|bijlagen|factuur|facturen|contract|contracten|betaling|betalingen|sjabloon|sjablonen|logboek|logboeken|instelling|instellingen)$/i;
const tailwind = /(^|\s)(-?[a-z]+-[\w[\]./:%-]+|flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|truncate|underline|uppercase|italic|container|sr-only|rounded|border|shadow|ring|transition|animate-[\w-]+)(\s|$)/;
function looksProse(s, lenient) {
  const x = s.replace(/\s+/g, " ").trim();
  if (x.length < 2) return false;
  if (DUTCH_WORDS.test(x)) return true;
  if (lenient && /^[A-Za-zà-ÿÀ-Ý]{3,}[.,:;!?)…]*$/.test(x) && !/^(px|rem|em|ms|kb|mb|gb|json|csv|pdf|xlsx|docx|html|http|https|sql|api|url|uuid|id)$/i.test(x)) return true;
  if (!/[A-Za-zÀ-ÿ]{2,}/.test(x)) return false;
  if (/^[\w./:#?&=%@+-]+$/.test(x) && !/^[A-Z][a-zà-ÿ]+[.,:;!?…]*$/.test(x)) return false; // identifiers, paths, ids
  if (/^(https?:|\/|#|\.\/|\.\.\/)/.test(x) && !/\s/.test(x)) return false;
  // class lists: every word looks like a utility class (has a hyphen, colon or bracket, or is a known plain one); a sentence has ordinary words in it
  const PLAIN = new Set(["flex", "grid", "block", "inline", "hidden", "relative", "absolute", "fixed", "sticky", "truncate", "underline", "uppercase", "italic", "container", "rounded", "border", "shadow", "ring", "transition", "contents", "table", "static", "visible", "invisible", "capitalize", "lowercase", "resize", "outline", "select-none", "grow", "shrink", "basis-0"]);
  if (/\s/.test(x) && x.split(" ").every((w) => PLAIN.has(w) || (/^[\w[\]./:%!#()-]+$/.test(w) && /[-:[\]/]/.test(w) && !/[.,;!?]$/.test(w)))) return false;
  if (/^[A-Z0-9_]+$/.test(x)) return false; // CONSTANTS
  if (/^[a-z]+([A-Z][a-z]+)+$/.test(x)) return false; // camelCase ids
  return true;
}
const varName = (expr, used) => {
  const ids = expr.match(/[A-Za-z_$][\w$]*/g) || [];
  let n = ids.length ? ids[ids.length - 1] : "v";
  if (["length", "toFixed", "toString", "join", "size", "map", "filter", "count"].includes(n) && ids.length > 1) n = ids[ids.length - 2];
  if (!/^[a-z]/.test(n)) n = "v";
  let k = n, i = 2;
  while (used.has(k)) k = n + i++;
  used.add(k);
  return k;
};

function extractFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites = [];
  const isWrapped = (n) => n.parent && ts.isCallExpression(n.parent) && /^(t|tr)$/.test(n.parent.expression.getText());
  const inType = (n) => { for (let p = n.parent; p; p = p.parent) if (ts.isTypeNode(p) || ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) return true; return false; };
  const skipContext = (n) => {
    const p = n.parent;
    if (!p) return false;
    if (ts.isJsxAttribute(p) && SKIP_ATTRS.has(p.name.getText())) return true;
    if (ts.isPropertyAssignment(p) && p.name === n) return true;
    if (ts.isCaseClause(p) && p.expression === n) return true;
    if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return true;
    if (ts.isElementAccessExpression(p) && p.argumentExpression === n) return true;
    if (ts.isCallExpression(p)) { const f = p.expression.getText(); if (/^(console\.\w+|cc|api|adminApi|fetch|navigate|nav|cn|cx|clsx|classNames|require|import|localStorage\.\w+|sessionStorage\.\w+|JSON\.\w+|\w+\.(includes|startsWith|endsWith|indexOf|has|get|set|add|delete|test|match|replace|split|querySelector\w*|getAttribute|setAttribute|addEventListener|removeEventListener|toLocaleDateString|toLocaleString|toLocaleTimeString|localeCompare|padStart|padEnd))$/.test(f) && !/^t$/.test(f)) return true; }
    if (ts.isNewExpression(p) && /^(RegExp|URL|URLSearchParams|Intl\.\w+|Date|Set|Map)$/.test(p.expression.getText())) return true;
    return false;
  };
  const visit = (n) => {
    if (inType(n)) return;
    if (ts.isJsxText(n)) {
      const raw = n.getText();
      const core = raw.replace(/\s+/g, " ").trim();
      const dec = decodeEntities(core);
      const tag = n.parent && ts.isJsxElement(n.parent) ? n.parent.openingElement.tagName.getText() : "";
      if (core && !/^(code|kbd|pre|style|script|samp)$/.test(tag) && looksProse(dec, true)) {
        const start = n.getStart() + raw.search(/\S/);
        const end = n.getStart() + raw.search(/\s*$/);
        sites.push({ kind: "T", start, end, nl: dec, vars: [] });
      }
    } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (!isWrapped(n) && !skipContext(n) && looksProse(n.text)) {
        const attr = ts.isJsxAttribute(n.parent);
        sites.push({ kind: attr ? "A" : "S", start: n.getStart(), end: n.getEnd(), nl: n.text.replace(/\s+/g, " ").trim() === n.text ? n.text : n.text.replace(/\s+/g, " ").trim(), vars: [] });
      }
    } else if (ts.isTemplateExpression(n)) {
      if (!isWrapped(n) && !skipContext(n) && !ts.isTaggedTemplateExpression(n.parent)) {
        const used = new Set();
        let text = n.head.text;
        const vars = [];
        for (const span of n.templateSpans) {
          const expr = span.expression.getText();
          const name = varName(expr, used);
          vars.push({ name, expr });
          text += `{${name}}` + span.literal.text;
        }
        const probe = text.replace(/\{\w+\}/g, "");
        if (looksProse(probe) && /[A-Za-zÀ-ÿ]{2,}/.test(probe)) {
          sites.push({ kind: "M", start: n.getStart(), end: n.getEnd(), nl: text.replace(/\s+/g, " ").trim() === text ? text : text.replace(/\s+/g, " ").trim(), vars });
          return; // the pieces inside are handled here
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  sites.sort((a, b) => a.start - b.start);
  sites.forEach((s, i) => (s.id = i + 1));
  // where is the site: module level (a constant that is evaluated once)?
  return { file, sites };
}

for (const f of process.argv.slice(2)) {
  const abs = path.resolve(f);
  const res = extractFile(abs);
  const name = path.basename(f).replace(/\.\w+$/, "");
  const out = path.join(OUT, name + ".json");
  fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(`# ${f}  (${res.sites.length} texts)  -> ${out}`);
  for (const s of res.sites) console.log(`${s.id}|${s.kind}|${s.nl}${s.vars.length ? "   ⟨" + s.vars.map((v) => v.name + "=" + v.expr).join(", ") + "⟩" : ""}`);
}
