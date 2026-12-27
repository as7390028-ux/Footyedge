export type TeamMatchMetricRow = {
  matchId?: string;
  teamId?: string;
  period?: string;
  metrics?: unknown;
};

export type MatchWithXg = {
  providerId?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeXg?: number | null;
  awayXg?: number | null;
};

function parseObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function metricValue(metrics: unknown): number | null {
  const groups = parseObject(metrics);
  if (!groups) return null;
  for (const group of Object.values(groups)) {
    const fields = parseObject(group);
    if (!fields) continue;
    for (const [key, raw] of Object.entries(fields)) {
      if (key.trim().toLowerCase().replace(/[\s-]+/g, "_") !== "expected_goals") continue;
      const entry = parseObject(raw);
      const value = entry && Object.hasOwn(entry, "value") ? entry.value : raw;
      // Do not coerce null, booleans, or empty strings to zero: missing xG
      // must remain missing rather than becoming a false zero-goal observation.
      const numeric = typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== ""
          ? Number(value)
          : Number.NaN;
      if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 10) return numeric;
    }
  }
  return null;
}

function isFullMatch(period: unknown): boolean {
  const value = String(period ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  return ["full", "all", "full match", "full time", "fulltime"].includes(value);
}

/**
 * Attaches the full-match team xG observations to their parent match.
 * Only matchId/teamId links are used; missing xG remains null, never zero.
 */
export function attachTeamMatchXg<T extends MatchWithXg>(
  matches: T[],
  statsRows: TeamMatchMetricRow[],
): T[] {
  const byMatchAndTeam = new Map<string, number>();
  for (const row of statsRows) {
    const matchId = String(row.matchId ?? "");
    const teamId = String(row.teamId ?? "");
    if (!matchId || !teamId || !isFullMatch(row.period)) continue;
    const xg = metricValue(row.metrics);
    if (xg === null) continue;
    byMatchAndTeam.set(matchId + "|" + teamId, xg);
  }
  return matches.map(match => {
    const matchId = String(match.providerId ?? "");
    const homeTeamId = String(match.homeTeamId ?? "");
    const awayTeamId = String(match.awayTeamId ?? "");
    return {
      ...match,
      homeXg: byMatchAndTeam.get(matchId + "|" + homeTeamId) ?? null,
      awayXg: byMatchAndTeam.get(matchId + "|" + awayTeamId) ?? null,
    };
  });
}
