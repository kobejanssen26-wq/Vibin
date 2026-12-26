import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { STARTER_DIR, STARTER_FILES } from "./src/worker/lib/starter-files";

/**
 * Copies the "startbestanden" (logos, partner overview, templates, policies, letters, guides — see src/worker/lib/starter-files.ts)
 * into dist/starter-files/ so the Worker can read them through its asset binding when the owner presses "Startbestanden toevoegen".
 * The Worker never serves that folder to the public (src/worker/index.ts). A file that is listed but missing fails the build.
 */
function starterFiles(): Plugin {
  return {
    name: "vibin-starter-files",
    apply: "build",
    closeBundle() {
      for (const f of STARTER_FILES) {
        const to = path.join("dist", STARTER_DIR, f.from);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(f.from, to); // throws (and so fails the build) when the file is not there
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), starterFiles()],
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./src/shared", import.meta.url)),
      "@": fileURLToPath(new URL("./src/client", import.meta.url)),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No public source maps in production. Set to "hidden" locally if you need
    // to debug a prod build without shipping the .map files.
    sourcemap: false,
    target: "es2020",
  },
  server: {
    port: 5173,
    proxy: {
      // During local dev, the React app runs on Vite (5173) and the Worker API
      // runs on `wrangler dev` (8787). Proxy API + auth cookie routes across.
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
      },
    },
  },
});
