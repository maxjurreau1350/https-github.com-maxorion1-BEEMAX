import { describe, expect, it } from "vitest";
import {
  createSignedDownloadToken,
  signHmacSha256Base64Url,
  timingSafeBytesEqual,
  verifyHmacSha256Base64Url,
  verifyHmacSha256Hex,
  verifySignedDownloadToken,
} from "../src/crypto-hmac";

const SECRET = "test-only-hmac-secret-for-unit-tests";

describe("Web Crypto HMAC-SHA256 helpers", () => {
  it("signs and verifies canonical base64url messages", async () => {
    const signature = await signHmacSha256Base64Url(SECRET, "asset:42:customer:alice");
    expect(signature).toMatch(/^[A-Za-z0-9_-]+$/);
    await expect(verifyHmacSha256Base64Url(SECRET, "asset:42:customer:alice", signature)).resolves.toBe(true);
    await expect(verifyHmacSha256Base64Url(SECRET, "asset:42:customer:bob", signature)).resolves.toBe(false);
    await expect(verifyHmacSha256Base64Url(SECRET, "asset:42:customer:alice", `${signature.slice(0, -1)}!`)).resolves.toBe(false);
  });

  it("verifies hex webhook signatures over raw strings and bytes", async () => {
    const signature = await signHmacSha256Base64Url(SECRET, "{\"event\":\"paid\"}");
    const raw = "{\"event\":\"paid\"}";
    const base64url = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const decoded = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/").padEnd(signature.length + ((4 - signature.length % 4) % 4), "=")), (char) => char.charCodeAt(0));
    const hex = [...decoded].map((byte) => byte.toString(16).padStart(2, "0")).join("");

    expect(base64url).toHaveLength(64);
    await expect(verifyHmacSha256Hex(SECRET, raw, hex)).resolves.toBe(true);
    await expect(verifyHmacSha256Hex(SECRET, new TextEncoder().encode(raw), hex)).resolves.toBe(true);
    await expect(verifyHmacSha256Hex(SECRET, `${raw} `, hex)).resolves.toBe(false);
    await expect(verifyHmacSha256Hex(SECRET, raw, "not-a-hex-signature")).resolves.toBe(false);
  });

  it("creates and validates signed download tokens, including expiry", async () => {
    const payload = { assetId: "asset-7", customerId: "customer-12", exp: 2_000_000_000 };
    const token = await createSignedDownloadToken(SECRET, payload);

    await expect(verifySignedDownloadToken(SECRET, token, 1_999_999_999)).resolves.toEqual({ valid: true, payload });
    await expect(verifySignedDownloadToken(SECRET, token, payload.exp)).resolves.toEqual({ valid: false, reason: "Token expired" });
    await expect(verifySignedDownloadToken("wrong-secret", token, 1_999_999_999)).resolves.toEqual({ valid: false, reason: "Invalid signature" });
    await expect(verifySignedDownloadToken(SECRET, "not-a-token", 1_999_999_999)).resolves.toEqual({ valid: false, reason: "Malformed token format" });
  });

  it("compares bytes safely and rejects invalid payloads when creating tokens", async () => {
    expect(timingSafeBytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeBytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(timingSafeBytesEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
    await expect(createSignedDownloadToken(SECRET, { assetId: "", customerId: "customer", exp: 100 })).rejects.toThrow(TypeError);
  });
});
