import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateEncryptionKey,
  hasEncryptionKey,
  openBytes,
  sealBytes,
} from "./crypto-box";

describe("crypto-box (AES-256-GCM secret encryption)", () => {
  it("round-trips a secret and never leaks the plaintext", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const packed = await encryptSecret(env, "s3cr3t-provider-password");
    expect(packed).not.toContain("s3cr3t");
    expect(packed).toMatch(/^[A-Za-z0-9+/]+=*$/); // base64
    expect(await decryptSecret(env, packed)).toBe("s3cr3t-provider-password");
  });

  it("produces a different ciphertext each time (random IV)", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const a = await encryptSecret(env, "same");
    const b = await encryptSecret(env, "same");
    expect(a).not.toEqual(b);
    expect(await decryptSecret(env, a)).toBe("same");
    expect(await decryptSecret(env, b)).toBe("same");
  });

  it("fails to decrypt with the wrong key", async () => {
    const packed = await encryptSecret({ ENCRYPTION_KEY: generateEncryptionKey() }, "x");
    await expect(
      decryptSecret({ ENCRYPTION_KEY: generateEncryptionKey() }, packed),
    ).rejects.toBeTruthy();
  });

  it("rejects tampered ciphertext (GCM auth tag)", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const packed = await encryptSecret(env, "authentic");
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const last = bytes.length - 1;
    bytes[last] = (bytes[last] ?? 0) ^ 0x01;
    const tampered = btoa(String.fromCharCode(...bytes));
    await expect(decryptSecret(env, tampered)).rejects.toBeTruthy();
  });

  it("requires a 32-byte key and reports configuration", async () => {
    expect(hasEncryptionKey({})).toBe(false);
    expect(hasEncryptionKey({ ENCRYPTION_KEY: generateEncryptionKey() })).toBe(true);
    await expect(encryptSecret({ ENCRYPTION_KEY: btoa("too-short") }, "x")).rejects.toThrow();
  });
});

describe("sealBytes / openBytes (the back-up parts)", () => {
  it("round-trips bytes and the sealed form does not contain the plaintext", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const plain = new TextEncoder().encode("owner@example.com $pbkdf2$ the whole database");
    const sealed = await sealBytes(env, plain, "label");
    expect(new TextDecoder("latin1").decode(sealed)).not.toContain("owner@example.com");
    expect(sealed.length).toBe(plain.length + 12 + 16);
    expect(await openBytes(env, sealed, "label")).toEqual(plain);
  });
  it("a fresh random IV every time", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const a = await sealBytes(env, new Uint8Array([1, 2, 3]), "x");
    const b = await sealBytes(env, new Uint8Array([1, 2, 3]), "x");
    expect(a).not.toEqual(b);
  });
  it("refuses another key, another label (a part moved to another table) and a single changed byte", async () => {
    const env = { ENCRYPTION_KEY: generateEncryptionKey() };
    const sealed = await sealBytes(env, new TextEncoder().encode("rows"), "vibin-backup:uid:users:0");
    await expect(openBytes({ ENCRYPTION_KEY: generateEncryptionKey() }, sealed, "vibin-backup:uid:users:0")).rejects.toThrow();
    await expect(openBytes(env, sealed, "vibin-backup:uid:users:1")).rejects.toThrow();
    await expect(openBytes(env, sealed, "vibin-backup:uid:groups:0")).rejects.toThrow();
    for (const at of [0, 12, sealed.length - 1]) {
      const bad = sealed.slice();
      bad[at] = bad[at]! ^ 1;
      await expect(openBytes(env, bad, "vibin-backup:uid:users:0"), `byte ${at}`).rejects.toThrow();
    }
    await expect(openBytes(env, sealed.slice(0, 20), "x")).rejects.toThrow();
  });
  it("needs a key", async () => {
    await expect(sealBytes({}, new Uint8Array(1), "x")).rejects.toThrow(/ENCRYPTION_KEY/);
    await expect(openBytes({}, new Uint8Array(40), "x")).rejects.toThrow(/ENCRYPTION_KEY/);
  });
});
