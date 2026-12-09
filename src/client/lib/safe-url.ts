/**
 * An `href` that can only ever be a web address. React does not block `javascript:` / `data:` URLs in an
 * attribute, so every link built from data (an organisation's website, an event page, a research source)
 * goes through this: anything that isn't http(s) simply becomes "no link".
 */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  const u = url.trim();
  return /^https?:\/\//i.test(u) ? u : undefined;
}
