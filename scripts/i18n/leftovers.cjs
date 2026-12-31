/** Lists what is still Dutch in a file after apply: unwrapped prose with Dutch words, and single Dutch UI words.  node scripts/i18n/leftovers.cjs <file> ... */
const ts = require("typescript"); const fs = require("fs");
const WORDS = /^(onbekend|ja|nee|geen|alle|alles|nieuw|nieuwe|oud|open|dicht|bezig|klaar|fout|mislukt|gelukt|actief|inactief|leeg|naam|datum|status|bedrag|omschrijving|type|soort|opslaan|sluiten|annuleren|verwijderen|bewerken|toevoegen|zoeken|laden|terug|volgende|vorige|meer|minder|nog|nu|vandaag|gisteren|morgen|ooit|nooit|altijd|soms|aan|uit|ok|oké|verstuurd|concept|goedgekeurd|afgewezen|betaald|openstaand|verlopen|ingetrokken|bevestigen|kopiëren|gekopieerd|downloaden|uploaden|bekijken|openen|herladen|vernieuwen|ververs\w*|verzenden|versturen|gebruiker|gebruikers|bedrijf|bedrijven|bestand|bestanden|map|mappen|rij|rijen|tabel|tabellen|dag|dagen|uur|uren|minuut|minuten|week|weken|maand|maanden|jaar|stuks|totaal|gemiddeld|per|van|tot|met|zonder|of|en|maar|want)$/i;
const DUTCH = /\b(de|het|een|van|voor|niet|wordt|worden|je|jouw|ook|maar|naar|met|zijn|geen|alle|nog|dit|deze|die|als|bij|kan|kun|moet|staat|elke|hier|hoe|wat|waar|maak|nieuwe?|verwijder\w*|toevoegen|annuleren|fout|mislukt|gelukt|klaar|bezig|bestand\w*|opslaan|sluiten|zoek\w*|alleen|zonder|tussen|binnen|door|uit|over|onder|tot|of|en)\b/i;
for (const f of process.argv.slice(2)) {
  const src = fs.readFileSync(f, "utf8");
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = [];
  const wrapped = (n) => n.parent && ts.isCallExpression(n.parent) && /^(t|tr)$/.test(n.parent.expression.getText());
  const inType = (n) => { for (let p = n.parent; p; p = p.parent) if (ts.isTypeNode(p) || ts.isImportDeclaration(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) return true; return false; };
  const visit = (n) => {
    if (inType(n)) return;
    let text = null;
    if (ts.isJsxText(n)) text = n.getText().replace(/\s+/g, " ").trim();
    else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !wrapped(n)) text = n.text;
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) text = n.text;
    if (text && /[A-Za-zÀ-ÿ]{2,}/.test(text) && !/^[\w./:#?&=%@+-]+$/.test(text.trim()) === false ? false : text && /[A-Za-zÀ-ÿ]{2,}/.test(text)) {
      const w = text.trim();
      if ((DUTCH.test(w) && /\s/.test(w)) || WORDS.test(w) || (DUTCH.test(w) && w.length > 12)) { const { line } = sf.getLineAndCharacterOfPosition(n.getStart()); out.push(`${line + 1}: ${w.slice(0, 110)}`); }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  console.log(`# ${f}: ${out.length} left`); out.forEach((l) => console.log("  " + l));
}
