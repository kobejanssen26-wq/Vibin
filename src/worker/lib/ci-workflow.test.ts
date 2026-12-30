import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The roll-out workflow (.github/workflows/ci.yml) is what puts the site live by itself once the two Cloudflare secrets exist
 * (docs/automatic-deploy.md). Several chats push to main, so a few rules in it must not be undone by accident.
 */
const text = readFileSync(path.resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const deploy = text.slice(text.indexOf("\n  deploy:"));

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

  it("only skips itself (with a notice) while the two secrets are missing, and only reads the repository", () => {
    expect(deploy).toContain("HAS_CLOUDFLARE_SECRETS: ${{ secrets.CLOUDFLARE_API_TOKEN != '' && secrets.CLOUDFLARE_ACCOUNT_ID != '' }}");
    expect(text).toMatch(/permissions:\s*\n\s+contents: read/);
    expect(text).not.toMatch(/echo[^\n]*secrets\./);
  });
});
