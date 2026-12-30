/**
 * Web Push (RFC 8030/8291/8292) with WebCrypto only.
 *
 * The site's own key pair (VAPID) is made on first use and kept, sealed with ENCRYPTION_KEY, in system_settings: nothing has to
 * be set up by hand. The push address comes from the visitor's browser, so only the known push services are ever called.
 */
import type { Env } from "../env";
import { getSetting, setSetting, SETTINGS } from "./system-settings";
import { openBytes, sealBytes } from "./crypto-box";

const enc = new TextEncoder();

export const b64u = (b: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/i;

export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

interface Vapid {
  publicKey: string;
  privateJwk: JsonWebKey;
}

export async function vapidKeys(env: Env): Promise<Vapid | null> {
  if (!env.ENCRYPTION_KEY) return null;
  const read = async (): Promise<Vapid | null> => {
    const stored = await getSetting(env, SETTINGS.vapidKeys);
    if (!stored) return null;
    return JSON.parse(new TextDecoder().decode(await openBytes(env, unb64u(stored), "vapid"))) as Vapid;
  };
  const existing = await read();
  if (existing) return existing;
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const made: Vapid = {
    publicKey: b64u((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    privateJwk: (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey,
  };
  await setSetting(env, SETTINGS.vapidKeys, b64u(await sealBytes(env, enc.encode(JSON.stringify(made)), "vapid")), null);
  return (await read()) ?? made;
}

async function hkdf(salt: Uint8Array, ikm: ArrayBuffer | Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** The aes128gcm body for one subscriber. */
export async function encryptPayload(p256dh: string, auth: string, text: string): Promise<Uint8Array> {
  const ua = unb64u(p256dh);
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const mine = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", mine.publicKey)) as ArrayBuffer);
  // (the Workers types spell the peer key "$public"; the runtime takes the standard "public")
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as never, mine.privateKey, 256);
  const ikm = await hkdf(unb64u(auth), shared, concat(enc.encode("WebPush: info\0"), ua, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, sealed);
}

async function vapidHeader(keys: Vapid, endpoint: string, now: number): Promise<string> {
  const part = (o: object) => b64u(enc.encode(JSON.stringify(o)));
  const data = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: now + 12 * 3600, sub: "mailto:contact@vibin.be" })}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(data));
  return `vapid t=${data}.${b64u(sig)}, k=${keys.publicKey}`;
}

export type PushResult = "sent" | "gone" | "failed";

export async function sendWebPush(env: Env, sub: { endpoint: string; p256dh: string; auth: string }, message: object): Promise<PushResult> {
  if (!isPushEndpoint(sub.endpoint)) return "gone";
  const keys = await vapidKeys(env);
  if (!keys) return "failed";
  try {
    const body = await encryptPayload(sub.p256dh, sub.auth, JSON.stringify(message));
    const authorization = await vapidHeader(keys, sub.endpoint, Math.floor(Date.now() / 1000));
    // outside production no external service is contacted
    if (env.APP_ENV !== "production") return "sent";
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: { authorization, ttl: "43200", "content-encoding": "aes128gcm", "content-type": "application/octet-stream" },
      body,
      redirect: "manual",
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch (e) {
    console.error("web push failed:", e instanceof Error ? e.message : String(e));
    return "failed";
  }
}
