export interface CorsConfig {
  /** Exact origins allowed to make credentialed cross-origin requests. */
  allowedOrigins: readonly string[];
  allowedMethods?: string;
  allowedHeaders?: string;
  maxAgeSeconds?: number;
}

const DEFAULT_ALLOWED_METHODS = "GET, POST, OPTIONS";
const DEFAULT_ALLOWED_HEADERS = "Content-Type";
const DEFAULT_MAX_AGE_SECONDS = 600;

/** Returns the canonical explicitly allowed Origin, or null if absent or unlisted. */
export function resolveAllowedOrigin(
  request: Request,
  allowedOrigins: readonly string[],
): string | null {
  const originHeader = request.headers.get("Origin");
  if (!originHeader) return null;

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    return null;
  }
  return allowedOrigins.includes(parsedOrigin) ? parsedOrigin : null;
}

/** Builds credentialed CORS headers for an explicitly allowed origin. */
export function buildCorsHeaders(request: Request, config: CorsConfig): Headers {
  const headers = new Headers({ Vary: "Origin" });
  const matchedOrigin = resolveAllowedOrigin(request, config.allowedOrigins);
  if (!matchedOrigin) return headers;

  headers.set("Access-Control-Allow-Origin", matchedOrigin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", config.allowedMethods ?? DEFAULT_ALLOWED_METHODS);
  headers.set("Access-Control-Allow-Headers", config.allowedHeaders ?? DEFAULT_ALLOWED_HEADERS);
  headers.set("Access-Control-Max-Age", String(config.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS));
  return headers;
}

/** Handles OPTIONS preflight, rejecting supplied but unlisted browser origins. */
export function handleCorsPreflight(request: Request, config: CorsConfig): Response {
  const originHeader = request.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(request, config);

  if (originHeader && !corsHeaders.has("Access-Control-Allow-Origin")) {
    return Response.json({ error: "Origin not allowed" }, {
      status: 403,
      headers: { Vary: "Origin" },
    });
  }
  return new Response(null, { status: 204, headers: corsHeaders });
}

/** Adds CORS headers to an existing response without discarding its headers or body. */
export function applyCorsHeaders(
  request: Request,
  response: Response,
  config: CorsConfig,
): Response {
  const nextHeaders = new Headers(response.headers);
  buildCorsHeaders(request, config).forEach((value, key) => nextHeaders.set(key, value));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
