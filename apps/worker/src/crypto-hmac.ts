export interface SignedDownloadPayload {
  assetId: string;
  customerId: string;
  /** Unix expiration timestamp in epoch seconds. */
  exp: number;
}

const textEncoder = new TextEncoder();
const MAX_TOKEN_LENGTH = 16_384;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) return null;
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function importHmacKey(secret: string, usages: KeyUsage[]): Promise<CryptoKey> {
  if (!secret) throw new Error("HMAC secret must not be empty");
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

/** Constant-time comparison for equal-length byte arrays using Workers Web Crypto. */
export function timingSafeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Signs a canonical message and returns a base64url HMAC-SHA256 digest. */
export async function signHmacSha256Base64Url(secret: string, canonicalMessage: string): Promise<string> {
  const key = await importHmacKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, textEncoder.encode(canonicalMessage));
  return base64UrlEncode(new Uint8Array(signature));
}

/** Verifies a base64url HMAC-SHA256 signature with a constant-time tag comparison. */
export async function verifyHmacSha256Base64Url(
  secret: string,
  canonicalMessage: string,
  signatureBase64Url: string,
): Promise<boolean> {
  const provided = base64UrlDecode(signatureBase64Url);
  if (!provided) return false;
  const key = await importHmacKey(secret, ["sign"]);
  const expected = await crypto.subtle.sign("HMAC", key, textEncoder.encode(canonicalMessage));
  return timingSafeBytesEqual(provided, new Uint8Array(expected));
}

/** Verifies a hex-encoded HMAC-SHA256 signature over the exact raw body bytes. */
export async function verifyHmacSha256Hex(
  secret: string,
  rawBody: string | Uint8Array,
  signatureHex: string,
): Promise<boolean> {
  const provided = hexToBytes(signatureHex);
  if (!provided) return false;
  const bodyBytes = typeof rawBody === "string" ? textEncoder.encode(rawBody) : rawBody;
  const key = await importHmacKey(secret, ["sign"]);
  const expected = await crypto.subtle.sign("HMAC", key, bodyBytes);
  return timingSafeBytesEqual(provided, new Uint8Array(expected));
}

/** Creates a signed download token containing a JSON payload and HMAC-SHA256 signature. */
export async function createSignedDownloadToken(
  secret: string,
  payload: SignedDownloadPayload,
): Promise<string> {
  if (!payload.assetId || !payload.customerId || !Number.isSafeInteger(payload.exp)) {
    throw new TypeError("Invalid signed download payload");
  }
  const encodedPayload = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const signature = await signHmacSha256Base64Url(secret, encodedPayload);
  return `${encodedPayload}.${signature}`;
}

/** Validates token shape, signature, payload fields, and expiration in epoch seconds. */
export async function verifySignedDownloadToken(
  secret: string,
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ valid: true; payload: SignedDownloadPayload } | { valid: false; reason: string }> {
  if (token.length > MAX_TOKEN_LENGTH) return { valid: false, reason: "Malformed token format" };
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Malformed token format" };
  }

  const [encodedPayload, signature] = parts;
  const signatureValid = await verifyHmacSha256Base64Url(secret, encodedPayload!, signature!);
  if (!signatureValid) return { valid: false, reason: "Invalid signature" };

  const decoded = base64UrlDecode(encodedPayload!);
  if (!decoded) return { valid: false, reason: "Invalid payload encoding" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(decoded));
  } catch {
    return { valid: false, reason: "Invalid JSON payload" };
  }

  if (
    typeof parsed !== "object" || parsed === null || Array.isArray(parsed) ||
    typeof (parsed as Record<string, unknown>).assetId !== "string" ||
    !(parsed as Record<string, unknown>).assetId ||
    typeof (parsed as Record<string, unknown>).customerId !== "string" ||
    !(parsed as Record<string, unknown>).customerId ||
    typeof (parsed as Record<string, unknown>).exp !== "number" ||
    !Number.isSafeInteger((parsed as Record<string, unknown>).exp)
  ) {
    return { valid: false, reason: "Invalid payload fields" };
  }

  const payload = parsed as SignedDownloadPayload;
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds >= payload.exp) {
    return { valid: false, reason: "Token expired" };
  }
  return { valid: true, payload };
}
