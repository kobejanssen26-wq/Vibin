/* Rasterises the VIBIN mark into favicon + PWA + OG images.
   Run: node scripts/make-icons.mjs   (requires the `sharp` dev dependency)
   If sharp is missing the app still works with the SVG favicon. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TAGLINE_PATH, WORDMARK_PATH } from "./og-text.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(root, "public/icons"), { recursive: true });

let sharp;
try {
  sharp = (await import("sharp")).default;
} catch {
  console.warn("sharp not available — skipping PNG icon generation.");
  process.exit(0);
}

const NAVY = "#101426";
const BLUE = "#3155ff";
const LIME = "#b8f23d";
const WHITE = "#f7f8fc";

// The V mark, drawn on a 48-box. `pad` shrinks it for maskable safe zone.
const mark = (box = 48, bg = NAVY, radius = box * 0.25) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${box}" height="${box}">
  <rect width="48" height="48" rx="${(radius / box) * 48}" fill="${bg}"/>
  <line x1="10" y1="8" x2="24" y2="40" stroke="${BLUE}" stroke-width="9" stroke-linecap="round"/>
  <line x1="38" y1="8" x2="24" y2="40" stroke="${LIME}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="24" cy="40" r="4.2" fill="${WHITE}"/>
</svg>`;

const maskable = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">
  <rect width="100" height="100" fill="${NAVY}"/>
  <g transform="translate(28 28) scale(0.9)">
    <line x1="10" y1="8" x2="24" y2="40" stroke="${BLUE}" stroke-width="9" stroke-linecap="round"/>
    <line x1="38" y1="8" x2="24" y2="40" stroke="${LIME}" stroke-width="9" stroke-linecap="round"/>
    <circle cx="24" cy="40" r="4.2" fill="${WHITE}"/>
  </g>
</svg>`;

// The share image. Its text is drawn as outlines (scripts/og-text.mjs) so it is in the brand font on every computer.
const ribbons = (dot) => `
    <line x1="10" y1="8" x2="24" y2="40" stroke="${BLUE}" stroke-width="9" stroke-linecap="round"/>
    <line x1="38" y1="8" x2="24" y2="40" stroke="${LIME}" stroke-width="9" stroke-linecap="round"/>
    <circle cx="24" cy="40" r="4.2" fill="${dot}"/>`;
const og = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <rect width="1200" height="630" fill="${NAVY}"/>
  <!-- the mark once more, very large and faint, running off the edge -->
  <g opacity="0.16" transform="translate(735 -45) scale(14.5)">${ribbons(WHITE)}
  </g>
  <g transform="translate(96 210) scale(3.1)">${ribbons(WHITE)}
  </g>
  <path transform="translate(270 300)" fill="${WHITE}" d="${WORDMARK_PATH}"/>
  <path transform="translate(272 372)" fill="${LIME}" d="${TAGLINE_PATH}"/>
</svg>`;

async function png(svg, size, out) {
  const buf = await sharp(Buffer.from(svg)).resize(size).png().toBuffer();
  writeFileSync(join(root, out), buf);
  console.log("wrote", out);
}

await png(mark(512), 512, "public/icons/icon-512.png");
await png(mark(192), 192, "public/icons/icon-192.png");
await png(maskable, 512, "public/icons/icon-maskable-512.png");
await png(mark(180, NAVY, 40), 180, "public/apple-touch-icon.png");
await png(mark(32), 32, "public/favicon-32.png");
await png(mark(16), 16, "public/favicon-16.png");
writeFileSync(
  join(root, "public/og.png"),
  await sharp(Buffer.from(og)).png().toBuffer(),
);
console.log("wrote public/og.png");
