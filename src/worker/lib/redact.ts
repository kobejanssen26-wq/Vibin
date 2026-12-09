/**
 * Request paths are written to the error log (analytics_events) and may show up in platform logs. Some
 * paths carry a secret — an invitation token, a password-reset or verification token — so those
 * segments are replaced before anything is stored.
 */
const SECRET_SEGMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  // /api/admin/auth/invite/<token>  and the SPA link /admin/invite/<token>
  [/(\/invite\/)[^/?#]+/gi, "$1:token"],
  // generic long opaque segments (>= 24 url-safe chars) that look like a token
  [/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g, "/:token"],
];

export function redactRoute(pathname: string): string {
  let out = pathname;
  for (const [re, rep] of SECRET_SEGMENTS) out = out.replace(re, rep);
  return out.slice(0, 120);
}
