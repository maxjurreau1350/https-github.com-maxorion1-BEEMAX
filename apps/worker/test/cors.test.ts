import { describe, expect, it } from "vitest";
import {
  applyCorsHeaders,
  buildCorsHeaders,
  handleCorsPreflight,
  resolveAllowedOrigin,
} from "../src/cors";

const allowedOrigins = ["https://marketplace.example.com", "http://localhost:5174"];

describe("CORS origin helpers", () => {
  it("only resolves an explicitly allowed canonical origin", () => {
    expect(resolveAllowedOrigin(new Request("https://api.example.test", {
      headers: { Origin: "https://marketplace.example.com" },
    }), allowedOrigins)).toBe("https://marketplace.example.com");
    expect(resolveAllowedOrigin(new Request("https://api.example.test"), allowedOrigins)).toBeNull();
    expect(resolveAllowedOrigin(new Request("https://api.example.test", {
      headers: { Origin: "https://attacker.example" },
    }), allowedOrigins)).toBeNull();
    expect(resolveAllowedOrigin(new Request("https://api.example.test", {
      headers: { Origin: "not a URL" },
    }), allowedOrigins)).toBeNull();
  });

  it("sets credentialed CORS headers only for allowed origins and always varies by Origin", () => {
    const request = new Request("https://api.example.test", {
      headers: { Origin: "https://marketplace.example.com" },
    });
    const headers = buildCorsHeaders(request, { allowedOrigins });
    expect(headers.get("Access-Control-Allow-Origin")).toBe("https://marketplace.example.com");
    expect(headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
    expect(headers.get("Access-Control-Allow-Headers")).toBe("Content-Type");
    expect(headers.get("Access-Control-Max-Age")).toBe("600");
    expect(buildCorsHeaders(new Request("https://api.example.test"), { allowedOrigins }).get("Vary")).toBe("Origin");
  });

  it("returns 204 for allowed preflight and 403 for unlisted origins", async () => {
    const allowed = handleCorsPreflight(new Request("https://api.example.test", {
      method: "OPTIONS",
      headers: { Origin: "https://marketplace.example.com" },
    }), { allowedOrigins, allowedHeaders: "Content-Type, Idempotency-Key" });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type, Idempotency-Key");

    const rejected = handleCorsPreflight(new Request("https://api.example.test", {
      method: "OPTIONS",
      headers: { Origin: "https://attacker.example" },
    }), { allowedOrigins });
    expect(rejected.status).toBe(403);
    expect(await rejected.json()).toEqual({ error: "Origin not allowed" });
  });

  it("preserves existing response headers and body when adding CORS headers", async () => {
    const request = new Request("https://api.example.test", {
      headers: { Origin: "https://marketplace.example.com" },
    });
    const response = applyCorsHeaders(request, Response.json({ ok: true }, {
      headers: { "X-Existing": "preserved" },
    }), { allowedOrigins });
    expect(response.headers.get("X-Existing")).toBe("preserved");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://marketplace.example.com");
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
