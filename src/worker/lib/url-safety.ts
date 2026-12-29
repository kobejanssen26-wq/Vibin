/**
 * Which URLs the server may fetch on someone's behalf (an event feed an admin typed in, a provider website the
 * outreach discovery visits). Workers can't reach private networks, but an open "fetch whatever address I give you"
 * is still a request-forgery / scanning tool, so only ordinary public web addresses are allowed: http(s), the normal
 * ports, no credentials in the URL, no `localhost` / intranet-style names, no IP literals in private ranges.
 *
 * `new URL()` already turns tricks like http://2130706433/ or http://0x7f.1/ into dotted-quad form, so the checks
 * below see the real address.
 *
 * Known, accepted gap: this checks the ADDRESS AS WRITTEN, not what it resolves to. A plain hostname (not an IP
 * literal) that a visitor or an admin controls the DNS for — e.g. a wildcard-DNS rebinding service — can still
 * resolve to a private or link-local address at the moment `fetch()` actually runs; nothing in JavaScript lets a
 * Worker resolve a name and pin the connection to that address first (and even a resolve-then-check has a
 * time-of-check/time-of-use race, so it would not fully close this anyway). This is accepted because a Cloudflare
 * Worker's `fetch()` has no route to RFC1918 / link-local / loopback address space at all regardless of what DNS
 * answers with — there is no VPC or service binding in wrangler.jsonc that would give it one — so the rebinding
 * itself has nowhere to land. If a VPC, Tunnel or other private-network binding is ever added, re-examine this.
 */
export function isPublicHttpUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  if (!host || host.startsWith("[")) return false; // IPv6 literals are never needed for a public website
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return false;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false; // this-net, private, loopback, multicast/reserved
    if (a === 169 && b === 254) return false; // link-local (cloud metadata lives here)
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
    return true;
  }
  return host.includes("."); // single-label names are intranet hosts
}

export function assertPublicHttpUrl(raw: unknown, what = "URL"): asserts raw is string {
  if (!isPublicHttpUrl(raw)) throw new Error(`${what} must be a public http(s) web address.`);
}

/**
 * fetch() for an address we did not choose ourselves. A plain fetch() follows a redirect to ANY address, so a public page could send us on to an
 * internal one; here the redirects are followed by hand (at most `maxRedirects`) and every hop has to be a public web address again.
 */
export async function fetchPublicHttp(fetchImpl: typeof fetch, url: string, init: RequestInit = {}, maxRedirects = 4): Promise<Response> {
  let current = url;
  for (let hop = 0; ; hop++) {
    assertPublicHttpUrl(current, "URL");
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const location = res.headers.get("location");
    await res.body?.cancel();
    if (!location) return res;
    if (hop >= maxRedirects) throw new Error("Too many redirects.");
    current = new URL(location, current).toString();
  }
}
