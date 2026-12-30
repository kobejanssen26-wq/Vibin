import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The roll-out workflow (.github/workflows/ci.yml) is what puts the site live by itself once the two Cloudflare secrets exist
 * (docs/automatic-deploy.md). Several chats push to main, so a few rules in it must not be undone by accident.
 */
const text = readFileSync(path.resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const deploy = text.slice(text.indexOf("\n  deploy:"));
const check = readFileSync(path.resolve(process.cwd(), ".github/workflows/rollout-check.yml"), "utf8");

describe("the roll-out workflow", () => {
  it("never cancels a run on main: a roll-out that has started must finish", () => {
    expect(text).toContain("cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}");
    expect(text).not.toMatch(/cancel-in-progress:\s*true/);
  });

  it("rolls out only from a push to main, and only after the checks passed", () => {
    expect(deploy).toMatch(/needs: verify/);
    expect(deploy).toContain("if: github.ref == 'refs/heads/main' && github.event_name == 'push'");
    expect(deploy).toMatch(/environment: production/);
  });

  it("notes the restore point, then applies the database changes, then deploys, then checks the live site", () => {
    const point = deploy.indexOf("d1 time-travel info vibin-db");
    const migrate = deploy.indexOf("d1 migrations apply vibin-db --remote");
    const ship = deploy.indexOf("command: deploy");
    const check = deploy.indexOf("/api/health");
    expect(point).toBeGreaterThan(-1);
    expect(migrate).toBeGreaterThan(point);
    expect(ship).toBeGreaterThan(migrate);
    expect(check).toBeGreaterThan(ship);
  });

  it("only ever rolls out the newest version of main: every Cloudflare step waits for the check that main has not moved on", () => {
    expect(deploy).toContain("id: fresh");
    expect(deploy).toContain("git fetch --depth=1 origin main");
    expect(deploy).toContain('"$(git rev-parse FETCH_HEAD)" = "$GITHUB_SHA"');
    const steps = deploy.split("\n      - ").slice(1);
    const cloudflare = steps.filter((s) => s.includes("cloudflare/wrangler-action@v3"));
    expect(cloudflare).toHaveLength(3);
    for (const s of cloudflare) expect(s).toContain("if: steps.fresh.outputs.newest == 'true'");
    // the build and the live check hang on the same check; only the checkout, the check itself and the notice hang on the secrets alone
    const onlySecrets = steps.filter((s) => s.includes("if: env.HAS_CLOUDFLARE_SECRETS"));
    expect(onlySecrets).toHaveLength(3);
  });

  it("only skips itself (with a notice) while the two secrets are missing, and only reads the repository", () => {
    expect(deploy).toContain("HAS_CLOUDFLARE_SECRETS: ${{ secrets.CLOUDFLARE_API_TOKEN != '' && secrets.CLOUDFLARE_ACCOUNT_ID != '' }}");
    expect(text).toMatch(/permissions:\s*\n\s+contents: read/);
    expect(text).not.toMatch(/echo[^\n]*secrets\./);
  });

  it("the roll-out check only reads and never prints a secret", () => {
    expect(check).not.toMatch(/-X\s*(POST|PUT|PATCH|DELETE)/i);
    expect(check).not.toMatch(/--data|-d\s+['"]/);
    // every use of the key is the sign-in header, a yes/no test or a length: never its value on the screen
    for (const line of check.split("\n").filter((l) => /CF_TOKEN|CF_ACCOUNT/.test(l))) {
      const harmless = /\$\{#CF_(TOKEN|ACCOUNT)\}|\[ -[nz] "\$CF_(TOKEN|ACCOUNT)" \]|Authorization: Bearer \$CF_TOKEN|\/accounts\/\$CF_ACCOUNT|^\s+CF_(TOKEN|ACCOUNT): \$\{\{ secrets\.CLOUDFLARE_(API_TOKEN|ACCOUNT_ID) \}\}$/;
      expect(line, line).toMatch(harmless);
    }
    expect(check).toContain("environment: production");
    // only main may use the production secrets, so a run on a side branch could only ever fail: do not start one
    expect(check).toMatch(/push:\s*\n\s+branches: \[main\]/);
  });
});
