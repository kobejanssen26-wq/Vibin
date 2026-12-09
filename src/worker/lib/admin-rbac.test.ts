import { describe, expect, it } from "vitest";
import {
  ADMIN_PERMISSIONS,
  ROLE_PRESETS,
  isDelegatedRole,
  isStaffRole,
  normalizePermissions,
} from "@shared/constants";
import { canGrant, requiredFor } from "./admin-rbac";

describe("requiredFor (path -> permission)", () => {
  it("maps the developer areas to their permission", () => {
    expect(requiredFor("/activities")).toBe("catalogue");
    expect(requiredFor("/activities/abc/verify")).toBe("catalogue");
    expect(requiredFor("/activities/import/preview")).toBe("catalogue");
    expect(requiredFor("/categories/reorder")).toBe("catalogue");
    expect(requiredFor("/support/tickets/1")).toBe("support");
    expect(requiredFor("/reports/7")).toBe("support");
    expect(requiredFor("/events-coverage")).toBe("events");
    expect(requiredFor("/files/list")).toBe("files.read");
    expect(requiredFor("/team/developers/x")).toBe("team.manage");
  });

  it("keeps everything else owner-only, by default", () => {
    for (const p of [
      "/overview",
      "/search",
      "/users",
      "/users/u1/status",
      "/users/u1/role",
      "/groups",
      "/settings",
      "/flags/x",
      "/audit",
      "/system",
      "/errors",
      "/funnel",
      "/providers/p1",
      "/vault",
      "/vault/1/reveal",
      "/outreach/orgs",
      "/outreach/send",
      "/swipe/decide",
      "/stats",
      "/quality",
      "/quality/summary",
      "/quality/list",
      "/quality/research/list",
      "/quality/activity/a1/research", // carries the venues' contact e-mail addresses
      "/quality/activity/a1", // owner decisions
      "/quality/restore-rule",
      "/quality/shared-emails",
      "/quality/link/a/b",
      "/quality/%73hared-emails", // percent-escaped: still the owner's area, whatever the router makes of it
      "/quality/%6Cink/a/b",
      "/rank-explain", // a group's private filters and ranking weights
      "/something-new-in-the-future",
      "/",
    ]) {
      expect(requiredFor(p), p).toBe("owner");
    }
  });

  it("does not let path tricks borrow another area's permission", () => {
    expect(requiredFor("/activitiesx")).toBe("owner");
    expect(requiredFor("/filesystem")).toBe("owner");
    expect(requiredFor("/teams")).toBe("owner");
    expect(requiredFor("//files")).toBe("owner");
    expect(requiredFor("/qualityx")).toBe("owner");
    expect(requiredFor("/%71uality/summary")).toBe("owner");
    expect(requiredFor("/files%2Flist")).toBe("owner");
  });
});

describe("canGrant", () => {
  it("lets the owner grant anything", () => {
    expect(canGrant("owner", [], ["team.manage", "files.write"])).toBe(true);
  });
  it("limits a delegated manager to what they hold, never team.manage", () => {
    const mine = ["catalogue", "files.read", "team.manage"];
    expect(canGrant("developer", mine, ["catalogue"])).toBe(true);
    expect(canGrant("developer", mine, ["files.write"])).toBe(false);
    expect(canGrant("developer", mine, ["team.manage"])).toBe(false);
    expect(canGrant("developer", mine, [])).toBe(true);
  });
});

describe("roles", () => {
  it("knows which roles may sign in to the admin panel", () => {
    expect(["owner", "admin", "developer", "user", "", null, undefined, "Admin"].map(isStaffRole)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
  it("treats everything except the owner as a delegated (permission-bound) role", () => {
    expect(isDelegatedRole("admin")).toBe(true);
    expect(isDelegatedRole("developer")).toBe(true);
    expect(isDelegatedRole("owner")).toBe(false);
    expect(isDelegatedRole("user")).toBe(false);
  });
  it("gives an admin (beheerder) no code access by default; a developer may view code but not edit it", () => {
    expect(ROLE_PRESETS.admin).toEqual(["catalogue", "support", "events"]);
    expect(ROLE_PRESETS.developer).toContain("files.read");
    for (const role of ["admin", "developer"] as const) {
      expect(ROLE_PRESETS[role]).not.toContain("files.write");
      expect(ROLE_PRESETS[role]).not.toContain("team.manage");
      // presets only contain real permission keys
      expect(normalizePermissions(ROLE_PRESETS[role])).toEqual(ROLE_PRESETS[role]);
    }
  });
  it("an admin with team.manage is limited exactly like a developer with it", () => {
    const mine = ["catalogue", "team.manage"];
    expect(canGrant("admin", mine, ["catalogue"])).toBe(true);
    expect(canGrant("admin", mine, ["files.read"])).toBe(false);
    expect(canGrant("admin", mine, ["team.manage"])).toBe(false);
  });
});

describe("normalizePermissions", () => {
  it("drops unknown keys, de-duplicates and keeps a stable order", () => {
    expect(normalizePermissions(["support", "nope", "catalogue", "support", 5, null])).toEqual(["catalogue", "support"]);
    expect(normalizePermissions("catalogue")).toEqual([]);
    expect(normalizePermissions(undefined)).toEqual([]);
  });
  it("files.write implies files.read", () => {
    expect(normalizePermissions(["files.write"])).toEqual(["files.read", "files.write"]);
  });
  it("lists every permission once", () => {
    expect(new Set(ADMIN_PERMISSIONS.map((p) => p.key)).size).toBe(ADMIN_PERMISSIONS.length);
  });
});
