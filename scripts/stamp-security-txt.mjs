/**
 * Runs after `vite build`. A security.txt must always carry an "Expires" date in the future (RFC 9116), and a date typed in by hand is forgotten after a year.
 * So every roll-out sets it to about ten months from now: as long as the site is being worked on, the file never runs out.
 */
import fs from "node:fs";

const file = new URL("../dist/.well-known/security.txt", import.meta.url);
if (!fs.existsSync(file)) {
  console.warn("stamp-security-txt: dist/.well-known/security.txt not found, skipped");
  process.exit(0);
}
const expires = new Date(Date.now() + 300 * 24 * 3600 * 1000);
expires.setUTCHours(0, 0, 0, 0);
const text = fs.readFileSync(file, "utf8");
if (!/^Expires:.*$/m.test(text)) throw new Error("security.txt has no Expires line");
fs.writeFileSync(file, text.replace(/^Expires:.*$/m, `Expires: ${expires.toISOString()}`));
console.log(`security.txt now expires ${expires.toISOString().slice(0, 10)}`);
