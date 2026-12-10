import type { Env } from "./types";
import { marketplaceApi, reconcilePayments } from "./marketplace";
import { sellerApi } from "./marketplace-seller";
import { chessReviews } from "./chess-reviews";
import { handleWardrobeCheckout } from "./wardrobe-checkout";
import { buildCorsHeaders, resolveAllowedOrigin } from "./cors";
import {
  grantFromRequest,
  resolveMarketplaceDownloadGrant,
} from "./marketplace-downloads";
export { InstantSpaceDurableObject } from "./InstantSpaceDurableObject";
export { MicrokernelProcessActor } from "./kernel";
export { ProductFactoryActor } from "./factory";

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? env.MARKETPLACE_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

async function proxyMissionControl(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  if (!env.SPORTS_API) {
    return Response.json(
      { error: "Sports mission control service binding is not configured" },
      { status: 502 },
    );
  }
  if (!env.SPORTS_TELEMETRY_TOKEN) {
    return Response.json(
      { error: "Sports telemetry authorization is not configured" },
      { status: 502 },
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(
    `${incomingUrl.pathname}${incomingUrl.search}`,
    "https://sports.internal",
  );
  const headers = new Headers({
    Accept: "application/json",
    Authorization: `Bearer ${env.SPORTS_TELEMETRY_TOKEN}`,
  });
  return env.SPORTS_API.fetch(
    new Request(targetUrl.toString(), { method: "GET", headers }),
  );
}

export default {
  async scheduled(
    _event: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(reconcilePayments(env));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const configuredOrigins = allowedOrigins(env);
    const corsConfig = {
      allowedOrigins: configuredOrigins,
      allowedMethods: "GET, POST, OPTIONS",
      allowedHeaders: "Content-Type, Idempotency-Key",
    };
    const headers = new Headers({
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
    });
    buildCorsHeaders(request, corsConfig).forEach((value, key) => headers.set(key, value));

    if (
      (origin && !resolveAllowedOrigin(request, configuredOrigins)) ||
      (request.method === "POST" && !origin)
    ) {
      return Response.json(
        { error: "Origin not allowed. Add this exact Pages origin to MARKETPLACE_ORIGIN." },
        { status: 403, headers },
      );
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!url.pathname.startsWith("/api/"))
      return Response.json({ error: "Not found" }, { status: 404, headers });
    try {
      let response: Response;
      if (url.pathname === "/api/sports/mission-control") {
        response = await proxyMissionControl(request, env);
      } else if (url.pathname === "/api/wardrobe/checkout") {
        response = await handleWardrobeCheckout(request, env);
      } else if (url.pathname === "/api/downloads/resolve") {
        response = await resolveMarketplaceDownloadGrant(request, env);
      } else if (
        url.pathname === "/api/downloads" &&
        request.method === "POST" &&
        env.DOWNLOADS_SECRET
      ) {
        response = await grantFromRequest(request, env);
      } else if (url.pathname === "/api/downloads/grant" && request.method === "POST") {
        response = await grantFromRequest(request, env);
      } else {
        response = await chessReviews(request, env) ?? await sellerApi(request, env) ?? await marketplaceApi(request, env);
      }
      headers.forEach((value, key) => response.headers.set(key, value));
      return response;
    } catch (error) {
      const malformed =
        error instanceof SyntaxError ||
        (error instanceof Error && ["Expected a JSON object", "Request is too large"].includes(error.message));
      return Response.json(
        { error: malformed ? "Invalid request body" : "Marketplace service is temporarily unavailable" },
        { status: malformed ? 400 : 503, headers },
      );
    }
  },
} satisfies ExportedHandler<Env>;
