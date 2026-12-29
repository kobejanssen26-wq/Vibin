import { describe, expect, it } from "vitest";
import { detailsOf, kindOf, labelOf } from "./team-log";

describe("kindOf", () => {
  it("tells the kinds of action apart", () => {
    expect(kindOf("activity.update")).toBe("change");
    expect(kindOf("activity.delete")).toBe("delete");
    expect(kindOf("storage.file_trash")).toBe("delete");
    expect(kindOf("partner.archive")).toBe("delete");
    expect(kindOf("storage.view")).toBe("read");
    expect(kindOf("storage.download")).toBe("read");
    expect(kindOf("signups.export")).toBe("read");
    expect(kindOf("credential.viewed")).toBe("read");
    expect(kindOf("rbac.denied")).toBe("security");
    expect(kindOf("storage.denied")).toBe("security");
    expect(kindOf("team.permissions_changed")).toBe("security");
    expect(kindOf("outreach.send_selected")).toBe("send");
    expect(kindOf("something.unheard_of")).toBe("other");
    expect(kindOf("admin.request")).toBe("change");
  });
});

describe("detailsOf and labelOf", () => {
  it("keeps a few short plain facts and never the undo data or redacted values", () => {
    const d = detailsOf({ fields: ["title", "city"], undo: { kind: "fields" }, label: "x", token: "[redacted]", size: 12, long: "y".repeat(500), nested: { a: 1 }, empty: "" });
    expect(Object.keys(d).sort()).toEqual(["fields", "long", "size"]);
    expect(d.fields).toBe("title, city");
    expect(d.long!.length).toBeLessThanOrEqual(90);
  });
  it("keeps at most six", () => {
    const meta = Object.fromEntries(Array.from({ length: 12 }, (_v, i) => [`k${i}`, `v${i}`]));
    expect(Object.keys(detailsOf(meta))).toHaveLength(6);
  });
  it("names the thing from the label, else the best name in the row, else the id", () => {
    expect(labelOf({ label: "Escape Room", name: "other" }, "id1")).toBe("Escape Room");
    expect(labelOf({ name: "File.pdf" }, "id1")).toBe("File.pdf");
    expect(labelOf({ from: "a", to: "b.pdf" }, "id1")).toBe("b.pdf");
    expect(labelOf({}, "id1")).toBe("id1");
    expect(labelOf({}, null)).toBe("");
    expect(labelOf({ label: "z".repeat(300) }, null).length).toBeLessThanOrEqual(80);
  });
});
