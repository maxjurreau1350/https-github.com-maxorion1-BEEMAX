import { describe, expect, it, vi } from "vitest";
import {
  createSignedDownloadToken,
  signHmacSha256Base64Url,
  timingSafeBytesEqual,
  verifyHmacSha256Base64Url,
  verifyHmacSha256Hex,
  verifySignedDownloadToken,
} from "../src/crypto-hmac";
import {
  applyCorsHeaders,
  buildCorsHeaders,
  handleCorsPreflight,
  resolveAllowedOrigin,
} from "../src/cors";

const TEST_SECRET = "test-downloads-or-webhook-secret-key-2026";

async function computeHexHmac(secret: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("");
}

describe("Web Crypto HMAC-SHA256 helpers", () => {
  it("signs and verifies base64url HMAC-SHA256 payloads", async () => {
    const message = "asset_101:cust_alice:1800000000";
    const signature = await signHmacSha256Base64Url(TEST_SECRET, message);

    expect(signature).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(signature.length).toBeGreaterThan(20);
    await expect(verifyHmacSha256Base64Url(TEST_SECRET, message, signature)).resolves.toBe(true);
    await expect(verifyHmacSha256Base64Url(TEST_SECRET, "asset_101:cust_bob:1800000000", signature)).resolves.toBe(false);
    await expect(verifyHmacSha256Base64Url("wrong-secret", message, signature)).resolves.toBe(false);
  });

  it("verifies hex HMAC-SHA256 webhook signatures over raw body strings", async () => {
    const rawBody = '{"event":"order.paid","id":"evt_99"}';
    const signature = await computeHexHmac(TEST_SECRET, rawBody);

    await expect(verifyHmacSha256Hex(TEST_SECRET, rawBody, signature)).resolves.toBe(true);
    await expect(verifyHmacSha256Hex(TEST_SECRET, rawBody, signature.toUpperCase())).resolves.toBe(true);
    await expect(verifyHmacSha256Hex(TEST_SECRET, '{"id":"evt_99","event":"order.paid"}', signature)).resolves.toBe(false);
    await expect(verifyHmacSha256Hex(TEST_SECRET, rawBody, "not-valid-hex")).resolves.toBe(false);
  });

  it("creates, verifies, and expires signed download tokens based on exp", async () => {
    const nowSeconds = 1_750_000_000;
    const payload = { assetId: "pack-chaos-01", customerId: "cust_alice", exp: nowSeconds + 300 };
    const token = await createSignedDownloadToken(TEST_SECRET, payload);

    await expect(verifySignedDownloadToken(TEST_SECRET, token, nowSeconds + 120)).resolves.toEqual({
      valid: true,
      payload,
    });
    await expect(verifySignedDownloadToken(TEST_SECRET, token, nowSeconds + 300)).resolves.toEqual({
      valid: false,
      reason: "Token expired",
    });

    const parts = token.split(".");
    const tamperedToken = `${parts[0]}.${parts[1]!.slice(0, -1)}${parts[1]!.endsWith("a") ? "b" : "a"}`;
    await expect(verifySignedDownloadToken(TEST_SECRET, tamperedToken, nowSeconds + 10)).resolves.toEqual({
      valid: false,
      reason: "Invalid signature",
    });
  });

  it("delegates equal-length comparisons to Web Crypto timingSafeEqual", () => {
    const spy = vi.spyOn(crypto.subtle, "timingSafeEqual");
    const a = new Uint8Array([1, 2, 3, 4]);
    const same = new Uint8Array([1, 2, 3, 4]);
    const different = new Uint8Array([1, 2, 3, 9]);
    const shorter = new Uint8Array([1, 2, 3]);

    expect(timingSafeBytesEqual(a, same)).toBe(true);
    expect(timingSafeBytesEqual(a, different)).toBe(false);
    expect(timingSafeBytesEqual(a, shorter)).toBe(false);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe("CORS origin allowlist helpers", () => {
  const corsConfig = {
    allowedOrigins: [
      "https://marketplace.example.com",
      "https://staging.marketplace.example.com",
    ],
  };

  it("resolves exact allowlisted origins and rejects unlisted or missing origins", () => {
    const allowedRequest = new Request("https://api.example.com/api/chess/review", {
      headers: { Origin: "https://marketplace.example.com" },
    });
    expect(resolveAllowedOrigin(allowedRequest, corsConfig.allowedOrigins)).toBe("https://marketplace.example.com");

    const attackerRequest = new Request("https://api.example.com/api/chess/review", {
      headers: { Origin: "https://marketplace.example.com.attacker.test" },
    });
    expect(resolveAllowedOrigin(attackerRequest, corsConfig.allowedOrigins)).toBeNull();
    expect(resolveAllowedOrigin(new Request("https://api.example.com/api/chess/review"), corsConfig.allowedOrigins)).toBeNull();
  });

  it("sets credentialed CORS headers only for allowlisted origins and varies by Origin", () => {
    const request = new Request("https://api.example.com/api/chess/review", {
      headers: { Origin: "https://staging.marketplace.example.com" },
    });
    const headers = buildCorsHeaders(request, corsConfig);
    expect(headers.get("Access-Control-Allow-Origin")).toBe("https://staging.marketplace.example.com");
    expect(headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(headers.get("Vary")).toBe("Origin");

    const blockedHeaders = buildCorsHeaders(new Request("https://api.example.com/api/chess/review", {
      headers: { Origin: "https://evil.example.org" },
    }), corsConfig);
    expect(blockedHeaders.get("Access-Control-Allow-Origin")).toBeNull();
    expect(blockedHeaders.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(blockedHeaders.get("Vary")).toBe("Origin");
  });

  it("returns 204 for allowed preflight and 403 for disallowed origins", async () => {
    const allowed = handleCorsPreflight(new Request("https://api.example.com/api/chess/review/save", {
      method: "OPTIONS",
      headers: { Origin: "https://marketplace.example.com" },
    }), corsConfig);
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("https://marketplace.example.com");
    expect(allowed.headers.get("Access-Control-Allow-Credentials")).toBe("true");

    const rejected = handleCorsPreflight(new Request("https://api.example.com/api/chess/review/save", {
      method: "OPTIONS",
      headers: { Origin: "https://disallowed.example.net" },
    }), corsConfig);
    expect(rejected.status).toBe(403);
    expect(rejected.headers.get("Access-Control-Allow-Origin")).toBeNull();
    await expect(rejected.json()).resolves.toEqual({ error: "Origin not allowed" });
  });

  it("preserves response status, headers, and body when adding CORS headers", async () => {
    const request = new Request("https://api.example.com/api/chess/review", {
      headers: { Origin: "https://marketplace.example.com" },
    });
    const baseResponse = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Existing": "preserved" },
    });

    const wrapped = applyCorsHeaders(request, baseResponse, corsConfig);
    expect(wrapped.status).toBe(200);
    expect(wrapped.headers.get("Access-Control-Allow-Origin")).toBe("https://marketplace.example.com");
    expect(wrapped.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(wrapped.headers.get("Vary")).toBe("Origin");
    expect(wrapped.headers.get("X-Existing")).toBe("preserved");
    await expect(wrapped.json()).resolves.toEqual({ ok: true });
  });
});
