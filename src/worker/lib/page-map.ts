/**
 * Reads the list of screens out of the router files (src/client/App.tsx and src/client/admin/AdminApp.tsx): which address shows
 * which component, which file that component lives in, and who may open it. Used by the developer overview. Reading the source is
 * enough because both routers are written the same simple way; developer-overview.test.ts fails when that stops being true.
 */

export interface PageEntry {
  path: string;
  component: string;
  file: string | null;
  /** "public" | "logged-out" | "signed-in" | "account" for the site; the permission ("owner", "staff" …) for the admin. */
  access: string;
}

const WRAPPERS = new Set(["Route", "Routes", "Protected", "GuestOnly", "Suspense", "LoadingScreen", "Loading", "Guard", "Navigate", "Shell", "AdminAuthProvider", "AdminLangProvider"]);

/** "./pages/Landing" seen from "src/client/App.tsx" -> "src/client/pages/Landing" (no extension). */
export function resolveImport(from: string, spec: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** Component name -> file path without extension, from the import lines (also lazy ones). */
function importsOf(source: string, file: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of source.matchAll(/^import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*"(\.[^"]*)"/gm)) {
    const target = resolveImport(file, m[3]!);
    if (m[1]) out.set(m[1], target);
    for (const part of (m[2] ?? "").split(",")) {
      const name = part.replace(/^\s*type\s+/, "").split(/\s+as\s+/).pop()?.trim();
      if (name) out.set(name, target);
    }
  }
  for (const m of source.matchAll(/const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*"(\.[^"]*)"/g)) out.set(m[1]!, resolveImport(file, m[2]!));
  return out;
}

const withExtension = (path: string, files: ReadonlySet<string>): string => {
  if (!files.size) return `${path}.tsx`;
  return [`${path}.tsx`, `${path}.ts`, `${path}/index.tsx`, `${path}/index.ts`].find((f) => files.has(f)) ?? `${path}.tsx`;
};

/**
 * @param source the router file's text
 * @param file   its repository path
 * @param files  every file in the repository (to pick the right extension)
 * @param prefix put in front of every address ("/admin" for the admin router)
 */
export function parsePages(source: string, file: string, files: ReadonlySet<string>, prefix = ""): PageEntry[] {
  const imports = importsOf(source, file);
  const out: PageEntry[] = [];
  const pieces = source.split(/<Route(?=\s)/).slice(1);
  for (const piece of pieces) {
    const at = piece.match(/^\s*path="([^"]*)"\s+element=\{/) ?? piece.match(/^\s*path="([^"]*)"[\s\S]*?element=\{/);
    if (!at) continue;
    const path = at[1]!;
    if (path === "*") continue;
    const element = piece.slice(at[0].length, piece.indexOf("</Routes>") < 0 ? undefined : piece.indexOf("</Routes>"));
    const names = [...element.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]!).filter((n) => !WRAPPERS.has(n));
    const component = names[0];
    if (!component) continue;
    const access = prefix
      ? (element.match(/<Guard need="([^"]+)"/)?.[1] ?? "staff")
      : element.includes("<GuestOnly")
        ? "logged-out"
        : /<Protected\s+account/.test(element)
          ? "account"
          : element.includes("<Protected")
            ? "signed-in"
            : "public";
    const target = imports.get(component);
    out.push({
      path: `${prefix}${path === "/" && prefix ? "" : path.replace(/\/\*$/, "")}` || "/",
      component,
      // a component written inside the router file itself lives there
      file: target ? withExtension(target, files) : new RegExp(`function\\s+${component}\\b|const\\s+${component}\\s*=`).test(source) ? file : null,
      access,
    });
  }
  return out;
}
