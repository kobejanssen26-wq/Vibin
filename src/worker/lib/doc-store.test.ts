import { describe, expect, it } from "vitest";
import { ALLOWED_TYPES, AREAS, COMPANY_SUBFOLDERS, MAX_NAME_LENGTH, STANDARD_TREE, canUseArea, classify, cleanName, contentDisposition, contentMatches, extensionOf, extensionsOfGroup, mayCrossAreas, nameKey, numberedName, sysFolderId, svgActiveContent, typeGroupOf } from "./doc-store";

const bytes = (...n: number[]) => new Uint8Array(n);
const text = (s: string) => new TextEncoder().encode(s);

describe("cleanName", () => {
  it("keeps an ordinary name", () => {
    expect(cleanName("Contract Acme 2026.pdf", { keepExtension: true })).toBe("Contract Acme 2026.pdf");
  });
  it("turns path separators and Windows-forbidden characters into dashes (no path can sneak in)", () => {
    const out = cleanName("../../etc/passwd")!;
    expect(out).toBe("-..-etc-passwd"); // leading dots go too, so a name can never be "." / ".." or a hidden file
    expect(out).not.toMatch(/[\\/]/);
    expect(cleanName("a\\b:c*d?e\"f<g>h|i.txt")).toBe("a-b-c-d-e-f-g-h-i.txt");
  });
  it("refuses names that are nothing (dots, spaces, empty, not a string)", () => {
    for (const bad of ["", "   ", ".", "..", "...", " . ", null, undefined, 42, {}]) expect(cleanName(bad as never)).toBeNull();
  });
  it("drops control and direction-changing characters (an 'invoice‮fdp.exe' cannot pose as a pdf)", () => {
    expect(cleanName("invoice\u202Efdp.exe")).toBe("invoicefdp.exe");
    expect(cleanName("a\u0000b\u200Bc.txt")).toBe("abc.txt");
  });
  it("squeezes whitespace and trims dots/spaces at the ends (Windows trims them silently)", () => {
    expect(cleanName("  my   file . ")).toBe("my file");
    expect(cleanName("report.pdf. ")).toBe("report.pdf");
  });
  it("defuses reserved Windows device names", () => {
    expect(cleanName("CON.txt")).toBe("_CON.txt");
    expect(cleanName("nul")).toBe("_nul");
    expect(cleanName("console.txt")).toBe("console.txt");
  });
  it("shortens an over-long name but keeps the extension of a file", () => {
    const long = "x".repeat(300) + ".pdf";
    const out = cleanName(long, { keepExtension: true })!;
    expect([...out].length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    expect(out.endsWith(".pdf")).toBe(true);
  });
  it("normalises unicode so two spellings of é are one name", () => {
    expect(nameKey(cleanName("Cafe\u0301.txt")!)).toBe(nameKey("Café.txt"));
  });
});

describe("names, keys and numbering", () => {
  it("lower-cases for uniqueness and numbers a clash", () => {
    expect(nameKey("Rapport.PDF")).toBe("rapport.pdf");
    expect(numberedName("rapport.pdf", 2)).toBe("rapport (2).pdf");
    expect(numberedName("map", 3)).toBe("map (3)");
    expect(extensionOf("a.b.PDF")).toBe("pdf");
    expect(extensionOf(".bashrc")).toBe("");
    expect(extensionOf("noext")).toBe("");
    expect(extensionOf("trailing.")).toBe("");
  });
});

describe("classify (which files are allowed at all)", () => {
  it("accepts the business formats", () => {
    for (const f of ["a.pdf", "a.DOCX", "b.xlsx", "c.csv", "d.png", "e.jpeg", "f.pptx", "g.txt", "logo.svg", "x.zip"]) expect(classify(f).ok, f).toBe(true);
  });
  it("refuses programs and scripts, whatever else is in the name", () => {
    for (const f of ["setup.exe", "run.bat", "x.js", "x.ps1", "a.sh", "x.php", "invoice.pdf.exe", "invoice.exe.pdf", "app.jar", "x.html.js"]) {
      const v = classify(f);
      expect(v.ok, f).toBe(false);
      if (!v.ok) expect(v.reason, f).toBe("blocked");
    }
  });
  it("refuses web pages (they would run script when opened), unknown types and nameless files", () => {
    expect(classify("page.html")).toMatchObject({ ok: false, reason: "unknown" });
    expect(classify("page.htm")).toMatchObject({ ok: false, reason: "unknown" });
    expect(classify("data.bin")).toMatchObject({ ok: false, reason: "unknown" });
    expect(classify("README")).toMatchObject({ ok: false, reason: "none" });
  });
  it("only formats that cannot run script may be shown inside the browser", () => {
    const inline = Object.entries(ALLOWED_TYPES).filter(([, k]) => k.inline).map(([e]) => e).sort();
    expect(inline).toEqual(["gif", "jpeg", "jpg", "pdf", "png", "txt", "webp"]);
  });
  it("every type has a group, and the groups cover each type", () => {
    const all = new Set(Object.keys(ALLOWED_TYPES));
    const covered = new Set(["pdf", "image", "video", "document", "sheet", "presentation", "text", "archive"].flatMap(extensionsOfGroup));
    expect(covered).toEqual(all);
  });
});

describe("contentMatches (is it what its name says?)", () => {
  it("recognises real files by their first bytes", () => {
    expect(contentMatches("pdf", text("%PDF-1.7\n..."))).toBe(true);
    expect(contentMatches("png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1))).toBe(true);
    expect(contentMatches("jpg", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(contentMatches("gif", text("GIF89a...."))).toBe(true);
    expect(contentMatches("webp", text("RIFF\u0000\u0000\u0000\u0000WEBPVP8 "))).toBe(true);
    expect(contentMatches("ole", bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0))).toBe(true);
    expect(contentMatches("rtf", text("{\\rtf1\\ansi"))).toBe(true);
    expect(contentMatches("text", text("hello;world\n1;2"))).toBe(true);
    expect(contentMatches("svg", text("<?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg'/>"))).toBe(true);
  });
  it("an OOXML file (docx/xlsx/pptx) is a zip that carries [Content_Types].xml", () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...text("....[Content_Types].xml....")]);
    expect(contentMatches("ooxml", zip)).toBe(true);
    expect(contentMatches("ooxml", bytes(0x50, 0x4b, 0x03, 0x04, 1, 2, 3))).toBe(false); // an ordinary zip is not a docx
    expect(contentMatches("zip", bytes(0x50, 0x4b, 0x03, 0x04, 1, 2, 3))).toBe(true);
  });
  it("refuses a file that only pretends (exe called .pdf, text called .png, script called .svg)", () => {
    const exe = bytes(0x4d, 0x5a, 0x90, 0x00, 3, 0, 0, 0); // "MZ"
    for (const k of ["pdf", "png", "jpg", "gif", "webp", "ooxml", "ole", "rtf", "zip", "odf"] as const) expect(contentMatches(k, exe), k).toBe(false);
    expect(contentMatches("text", exe)).toBe(false); // contains NUL bytes: not text
    expect(contentMatches("svg", text("<html><script>alert(1)</script></html>"))).toBe(false);
    expect(contentMatches("pdf", text("<html>not a pdf</html>"))).toBe(false);
  });
  it("an empty file is only acceptable as text (and the store refuses empty files anyway)", () => {
    expect(contentMatches("pdf", new Uint8Array())).toBe(false);
    expect(contentMatches("text", new Uint8Array())).toBe(true);
  });
});

describe("canUseArea (who may open which area)", () => {
  const owner = { role: "owner", perms: [] as string[] };
  const dev = (perms: string[]) => ({ role: "developer", perms });
  it("the owner may do everything, including the owner-only area", () => {
    for (const a of AREAS) for (const m of ["read", "write"] as const) expect(canUseArea(owner, a, m)).toBe(true);
  });
  it("nobody else ever reaches the owner area", () => {
    expect(canUseArea(dev(["storage.read", "storage.write", "contracts.write", "finance.write", "partners.write"]), "owner", "read")).toBe(false);
  });
  it("general needs only the storage permission", () => {
    expect(canUseArea(dev(["storage.read"]), "general", "read")).toBe(true);
    expect(canUseArea(dev(["storage.read"]), "general", "write")).toBe(false);
    expect(canUseArea(dev(["storage.write"]), "general", "write")).toBe(true);
    expect(canUseArea(dev([]), "general", "read")).toBe(false);
  });
  it("contracts / finance / company areas need their own permission as well", () => {
    expect(canUseArea(dev(["storage.read"]), "contracts", "read")).toBe(false);
    expect(canUseArea(dev(["storage.read", "contracts.read"]), "contracts", "read")).toBe(true);
    expect(canUseArea(dev(["storage.read", "contracts.read"]), "finance", "read")).toBe(false);
    expect(canUseArea(dev(["storage.read", "finance.read"]), "finance", "read")).toBe(true);
    expect(canUseArea(dev(["storage.read", "partners.read"]), "company", "read")).toBe(true);
    // the area permission alone is not enough: the storage permission is the door
    expect(canUseArea(dev(["contracts.read"]), "contracts", "read")).toBe(false);
  });
  it("writing needs the write permission of both the storage and the area", () => {
    expect(canUseArea(dev(["storage.write", "contracts.read"]), "contracts", "write")).toBe(false);
    expect(canUseArea(dev(["storage.read", "contracts.write"]), "contracts", "write")).toBe(false);
    expect(canUseArea(dev(["storage.write", "contracts.write"]), "contracts", "write")).toBe(true);
  });
  it("only the owner may move things between areas", () => {
    expect(mayCrossAreas(owner)).toBe(true);
    expect(mayCrossAreas(dev(["storage.write", "contracts.write"]))).toBe(false);
  });
});

describe("the standard folder tree", () => {
  it("has unique keys, parents listed before their children, and no clashing sibling names", () => {
    const seen = new Set<string>();
    const names = new Set<string>();
    for (const n of STANDARD_TREE) {
      expect(seen.has(n.key), `duplicate key ${n.key}`).toBe(false);
      if (n.parent) expect(seen.has(n.parent), `${n.key} listed before its parent ${n.parent}`).toBe(true);
      const sibling = `${n.parent}/${nameKey(n.name)}`;
      expect(names.has(sibling), `sibling clash ${sibling}`).toBe(false);
      names.add(sibling);
      expect(AREAS).toContain(n.area);
      seen.add(n.key);
    }
    expect(STANDARD_TREE.filter((n) => !n.parent).map((n) => n.key)).toEqual(["root"]);
  });
  it("keeps contracts, finance and database away from the general area", () => {
    const area = (key: string) => STANDARD_TREE.find((n) => n.key === key)!.area;
    expect(area("contracten")).toBe("contracts");
    expect(area("administratie")).toBe("finance");
    expect(area("database")).toBe("owner");
    expect(area("marketing")).toBe("general");
    expect(sysFolderId("root")).toBe("sys_root");
  });
  it("a company dossier has the five folders, with contracts and finance kept apart", () => {
    expect(COMPANY_SUBFOLDERS.map((s) => s.name)).toEqual(["Contracten", "Facturen", "Betalingen", "Contactgegevens", "Afbeeldingen"]);
    expect(COMPANY_SUBFOLDERS.find((s) => s.key === "contracten")!.area).toBe("contracts");
    expect(COMPANY_SUBFOLDERS.find((s) => s.key === "facturen")!.area).toBe("finance");
  });
});

describe("contentDisposition", () => {
  it("always has a safe ascii name plus the real one, and no way to break out of the quotes", () => {
    const h = contentDisposition("attachment", 'Café "x".pdf');
    expect(h).toContain("attachment;");
    expect(h).toContain('filename="Caf_ _x_.pdf"'.replace("_ _", "_ _"));
    expect(h).toContain("filename*=UTF-8''Caf%C3%A9%20%22x%22.pdf");
    expect(contentDisposition("inline", "a\r\nSet-Cookie: x=1.pdf")).not.toMatch(/[\r\n]/);
  });
});

describe("svgActiveContent", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;

  it("lets an ordinary logo through", () => {
    expect(svgActiveContent(enc(wrap('<rect width="10" height="10" fill="#2f3cff"/><path d="M1 1h8v8H1z" stroke="white"/><text x="1" y="5">Karting online</text>')))).toBeNull();
    expect(svgActiveContent(enc(wrap('<defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect fill="url(#g)" width="5" height="5"/>')))).toBeNull();
    expect(svgActiveContent(enc(wrap('<use xlink:href="#a"/><image href="data:image/png;base64,iVBORw0KGgo="/>')))).toBeNull();
  });
  it("lets the plain entities and doctype of old Illustrator / Inkscape exports through", () => {
    const illustrator = `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">]>${wrap("<g/>")}`;
    expect(svgActiveContent(enc(illustrator))).toBeNull();
  });
  it("refuses scripts, handlers, script links and embedded pages", () => {
    const bad: Record<string, string> = {
      script: wrap("<script>alert(1)</script>"),
      "script with attributes": wrap('<SCRIPT type="text/javascript">x</SCRIPT>'),
      onload: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      "onclick on a child": wrap('<a><rect onclick = "x()" width="1" height="1"/></a>'),
      "onmouseover with odd spacing": wrap('<rect\nonmouseover\n=\n"x"/>'),
      "javascript link": wrap('<a href="javascript:alert(1)"><rect/></a>'),
      "javascript link, odd spacing": wrap('<a xlink:href="java&#x73;cript:1"><rect/></a><a href=" JavaScript :x"/>'),
      foreignObject: wrap("<foreignObject><body xmlns='http://www.w3.org/1999/xhtml'>hi</body></foreignObject>"),
      iframe: wrap("<iframe src='/x'></iframe>"),
      "data html": wrap('<image href="data:text/html;base64,PHNjcmlwdD4="/>'),
      "external image (tracker)": wrap('<image href="https://tracker.example/p.png"/>'),
      "external xlink": wrap('<image xlink:href="//tracker.example/p.png"/>'),
      "external css": wrap('<style>rect{fill:url(https://tracker.example/x)}</style><rect/>'),
      "css import": wrap("<style>@import 'https://x.example/a.css';</style>"),
      "xxe entity": '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>',
      "entity with markup": '<!DOCTYPE svg [<!ENTITY pwn "<script>alert(1)</script>">]><svg xmlns="http://www.w3.org/2000/svg">&pwn;</svg>',
    };
    for (const [name, svg] of Object.entries(bad)) expect(svgActiveContent(enc(svg)), name).not.toBeNull();
  });
  it("looks at the whole file, not only the first few kilobytes", () => {
    const padding = "<!-- " + "x".repeat(200_000) + " -->";
    expect(svgActiveContent(enc(wrap(padding + "<script>alert(1)</script>")))).toBe("een script");
  });
  it("says what it found, in words a person understands", () => {
    expect(svgActiveContent(enc(wrap("<script>1</script>")))).toBe("een script");
    expect(svgActiveContent(enc('<svg onload="x()"/>'))).toMatch(/gebeurtenis-handler/);
  });
});


describe("video files (for the social-media clips)", () => {
  const box = (type: string, extra = 8) => new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode(type), ...new Array(extra).fill(0)]);
  it("mp4, mov and webm are allowed, as downloads only, in their own group", () => {
    for (const [name, mime] of [["clip.mp4", "video/mp4"], ["clip.MOV", "video/quicktime"], ["clip.webm", "video/webm"]] as const) {
      const v = classify(name);
      expect(v.ok, name).toBe(true);
      if (v.ok) {
        expect(v.kind.mime).toBe(mime);
        expect(v.kind.inline).toBe(false);
        expect(v.kind.group).toBe("video");
      }
    }
    expect(typeGroupOf("mp4")).toBe("video");
  });
  it("the first bytes must really be a video of that kind", () => {
    expect(contentMatches("mp4", box("ftypisom"))).toBe(true);
    expect(contentMatches("mp4", box("ftypqt  "))).toBe(true);
    expect(contentMatches("mp4", new TextEncoder().encode("<html><script>alert(1)</script></html>"))).toBe(false);
    expect(contentMatches("mp4", box("moovxxxx"))).toBe(false);
    expect(contentMatches("mp4", new Uint8Array(5))).toBe(false);
    expect(contentMatches("webm", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]))).toBe(true);
    expect(contentMatches("webm", box("ftypisom"))).toBe(false);
  });
});
