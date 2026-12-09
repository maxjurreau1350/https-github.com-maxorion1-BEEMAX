import type { Env } from "../types";
import { buildMissionControlV2Telemetry } from "../../../../services/sports-v2/telemetry.js";

/** Adds v2 details without replacing the existing mission-control JSON contract. */
export async function withMissionControlV2Telemetry(request: Request, response: Response, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname !== "/api/sports/mission-control") return response;
  try {
    const base = await response.clone().json() as Record<string, unknown>;
    const telemetry = await buildMissionControlV2Telemetry(env.DB);
    return Response.json({
      ...base,
      systemHealth: telemetry.systemHealth,
      v2Telemetry: telemetry,
      activeDriftAlerts: telemetry.activeDriftAlerts,
      leaderboard: telemetry.leaderboard,
      recentClvTrend: telemetry.recentClvTrend,
    }, { status: response.status, headers: response.headers });
  } catch (error) {
    // Keep existing mission-control health data available until the additive CLV migration is applied.
    console.error("MAX-SPORTS v2 telemetry unavailable", error);
    return response;
  }
}
