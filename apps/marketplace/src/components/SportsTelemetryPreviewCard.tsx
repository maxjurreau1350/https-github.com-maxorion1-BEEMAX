import { useEffect, useState } from "react";

interface PartitionSummary {
  league: string;
  accuracyPct?: number | null;
  clvPct?: number | null;
  sampleCount?: number | null;
}

interface MissionControlPreview {
  status: string;
  updatedAt?: string | null;
  overallAccuracyPct?: number | null;
  overallClvPct?: number | null;
  partitions: PartitionSummary[];
}

export interface SportsTelemetryPreviewCardProps {
  /** Defaults to same-origin /api/sports/mission-control */
  endpoint?: string;
  /** Optional link to the full Portal Sports Mission Control view */
  portalHref?: string;
}

function toNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeMissionControlPayload(raw: unknown): MissionControlPreview {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const v2 =
    (root.v2Telemetry && typeof root.v2Telemetry === "object"
      ? root.v2Telemetry
      : root.telemetry && typeof root.telemetry === "object"
      ? root.telemetry
      : root) as Record<string, unknown>;

  const rawPartitions = Array.isArray(v2.partitions)
    ? v2.partitions
    : Array.isArray(v2.leagues)
    ? v2.leagues
    : [];

  const partitions: PartitionSummary[] = rawPartitions
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      league: String(item.league ?? item.partition ?? item.sport ?? "UNKNOWN").toUpperCase(),
      accuracyPct: toNumberOrNull(item.accuracyPct ?? item.accuracy ?? item.winRate),
      clvPct: toNumberOrNull(item.clvPct ?? item.avgClv ?? item.clv),
      sampleCount: toNumberOrNull(item.sampleCount ?? item.predictions ?? item.count),
    }));

  return {
    status: typeof root.status === "string" ? root.status : "online",
    updatedAt:
      typeof v2.updatedAt === "string"
        ? v2.updatedAt
        : typeof root.updatedAt === "string"
        ? root.updatedAt
        : null,
    overallAccuracyPct: toNumberOrNull(v2.overallAccuracyPct ?? v2.accuracyPct ?? v2.accuracy),
    overallClvPct: toNumberOrNull(v2.overallClvPct ?? v2.avgClv ?? v2.clvPct),
    partitions,
  };
}

function formatMetric(value: number | null | undefined, suffix = "%", signed = false): string {
  if (value === null || value === undefined) return "—";
  const prefix = signed && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(1)}${suffix}`;
}

export function SportsTelemetryPreviewCard({
  endpoint = "/api/sports/mission-control",
  portalHref,
}: SportsTelemetryPreviewCardProps) {
  const [data, setData] = useState<MissionControlPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTelemetry() {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(endpoint, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const json: unknown = await res.json();
        setData(normalizeMissionControlPayload(json));
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Live telemetry unavailable");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadTelemetry();
    return () => controller.abort();
  }, [endpoint]);

  return (
    <aside
      aria-label="BEMAX Sports V2 Live Telemetry Preview"
      style={{
        border: "1px solid rgba(148, 163, 184, 0.28)",
        borderRadius: "10px",
        padding: "14px 16px",
        background: "rgba(15, 23, 42, 0.03)",
        display: "grid",
        gap: "10px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <strong style={{ fontSize: "0.95rem" }}>Sports Suite V2 · Live Telemetry</strong>
        <span style={{ fontSize: "0.75rem", opacity: 0.75 }}>
          {loading ? "Syncing…" : error ? "Offline" : data?.status ?? "Online"}
        </span>
      </div>

      {loading && <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.75 }}>Loading accuracy & CLV snapshot…</p>}

      {!loading && error && (
        <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.75 }}>
          {error}. Full partition metrics remain available in Portal Mission Control.
        </p>
      )}

      {!loading && !error && data && (
        <>
          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "0.85rem" }}>
            <div>
              <span style={{ opacity: 0.7 }}>Accuracy: </span>
              <strong>{formatMetric(data.overallAccuracyPct)}</strong>
            </div>
            <div>
              <span style={{ opacity: 0.7 }}>Avg CLV: </span>
              <strong>{formatMetric(data.overallClvPct, "%", true)}</strong>
            </div>
            <div>
              <span style={{ opacity: 0.7 }}>Partitions: </span>
              <strong>
                {data.partitions.length > 0
                  ? data.partitions.map((p) => p.league).join(" · ")
                  : "MLB · NHL"}
              </strong>
            </div>
          </div>

          {data.partitions.length > 0 && (
            <div style={{ display: "grid", gap: "4px", fontSize: "0.8rem" }}>
              {data.partitions.slice(0, 4).map((p) => (
                <div
                  key={p.league}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    borderTop: "1px solid rgba(148, 163, 184, 0.16)",
                    paddingTop: "4px",
                  }}
                >
                  <span>{p.league}</span>
                  <span>
                    Acc {formatMetric(p.accuracyPct)} · CLV {formatMetric(p.clvPct, "%", true)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {portalHref && (
        <div>
          <a href={portalHref} style={{ fontSize: "0.8rem", fontWeight: 600 }}>
            Open full Sports Mission Control →
          </a>
        </div>
      )}
    </aside>
  );
}
