// Publishes the Worker and tells it which commit it is (shown in the admin under Developer → What is live).
// Used by `npm run deploy` (and so by deploy.bat). The automatic roll-out passes the same value in .github/workflows/ci.yml.
import { execSync, spawnSync } from "node:child_process";

let sha = "";
try {
  sha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
} catch {
  /* not a git checkout: the version is then shown as unknown */
}
const args = ["wrangler", "deploy", ...process.argv.slice(2)];
if (/^[0-9a-f]{40}$/.test(sha)) args.push("--var", `DEPLOY_SHA:${sha}`);
const result = spawnSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
process.exit(result.status ?? 1);
