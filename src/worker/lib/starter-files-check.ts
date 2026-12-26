/** Test helpers for the starter files (kept out of starter-files.ts: that file is also read by the build). */
import { svgActiveContent } from "./doc-store";
export { STARTER_FILES, starterAssetPath } from "./starter-files";
export const svgActiveContentOf = (buf: Uint8Array | Buffer): string | null => svgActiveContent(new Uint8Array(buf));
