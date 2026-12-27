import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: { "Cache-Control": "private, no-store" } }
  );
}

type MatchRow = {
  $id: string; $updatedAt?: string; providerId?: string; season?: string; competitionKey?: string;
  homeTeamId?: string; awayTeamId?: string; homeScore?: number; awayScore?: number; status?: string;
};
type StatRow = { $id: string; $updatedAt?: string; season?: string; competitionKey?: string; matchId?: string; teamId?: string; period?: string; metrics?: string };
type TeamRow = { providerId?: string; name?: string; shortName?: string };

const FINISHED = new Set(["finished", "played", "matchfinished", "fulltime", "ft", "completed", "aet", "afterextratime", "pen", "afterpenalties"]);
const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
function parseMetrics(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try { const parsed: unknown = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; }
  catch { return {}; }
}
function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}
function metric(metrics: Record<string, unknown>, aliases: string[]): number | null {
  const wanted = new Set(aliases.map(normalize));
  const visit = (value: unknown): number | null => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return numeric(value);
    const record = value as Record<string, unknown>;
    for (const [key, item] of Object.entries(record)) {
      if (wanted.has(normalize(key))) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const nested = item as Record<string, unknown>;
          const parsed = numeric(nested.value ?? nested.displayValue ?? nested.amount);
          if (parsed !== null) return parsed;
        }
        const parsed = numeric(item);
        if (parsed !== null) return parsed;
      }
    }
    for (const item of Object.values(record)) {
      const found = visit(item);
      if (found !== null) return found;
    }
    return null;
  };
  return visit(metrics);
}
function fullPeriod(value: unknown): boolean {
  return ["full", "all", "fullmatch", "fulltime"].includes(normalize(value));
}

export async function GET(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);

  const requested = request.nextUrl.searchParams.get("competitionKey");
  if (requested && !ALLOWED_COMPETITIONS.some(item => item.key === requested)) {
    return jsonError("Competition is outside the approved 2026/27 scope.", 400);
  }
  const matchesTableId = resolveTableId("matches");
  const statsTableId = resolveTableId("team_match_stats");
  const teamsTableId = resolveTableId("teams");
  if (!matchesTableId || !statsTableId) return jsonError("Match and team statistics tables are not configured.", 500);

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const competitions = requested ? ALLOWED_COMPETITIONS.filter(item => item.key === requested) : ALLOWED_COMPETITIONS;
    const matchRows: MatchRow[] = [];
    const statRows: StatRow[] = [];
    for (const competition of competitions) {
      let matchCursor: string | undefined;
      while (true) {
        const page = await tablesDB.listRows({ databaseId, tableId: matchesTableId, queries: [
          Query.equal("season", ACTIVE_SEASON), Query.equal("competitionKey", competition.key), Query.limit(100),
          ...(matchCursor ? [Query.cursorAfter(matchCursor)] : [])
        ]});
        const rows = (page.rows || []) as unknown as MatchRow[];
        matchRows.push(...rows.filter(row => row.season === ACTIVE_SEASON && row.competitionKey === competition.key && (!row.providerId || !isQuarantinedMatchId(row.providerId))));
        if (rows.length < 100) break;
        matchCursor = rows[rows.length - 1]?.$id;
        if (!matchCursor) throw new Error("Match pagination stopped because the last row had no ID.");
      }
      let statsCursor: string | undefined;
      while (true) {
        const page = await tablesDB.listRows({ databaseId, tableId: statsTableId, queries: [
          Query.equal("season", ACTIVE_SEASON), Query.equal("competitionKey", competition.key), Query.limit(100),
          ...(statsCursor ? [Query.cursorAfter(statsCursor)] : [])
        ]});
        const rows = (page.rows || []) as unknown as StatRow[];
        statRows.push(...rows.filter(row => row.season === ACTIVE_SEASON && row.competitionKey === competition.key));
        if (rows.length < 100) break;
        statsCursor = rows[rows.length - 1]?.$id;
        if (!statsCursor) throw new Error("Statistics pagination stopped because the last row had no ID.");
      }
    }

    const uniqueMatches = new Map<string, MatchRow>();
    for (const match of matchRows) {
      const key = match.providerId || match.$id;
      const previous = uniqueMatches.get(key);
      const updatedAt = Date.parse(match.$updatedAt || "");
      const previousUpdatedAt = Date.parse(previous?.$updatedAt || "");
      if (!previous ||
          (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
          (updatedAt === previousUpdatedAt && match.$id.localeCompare(previous.$id) > 0)) {
        uniqueMatches.set(key, match);
      }
    }
    const completed = [...uniqueMatches.values()].filter(row => FINISHED.has(normalize(row.status)) &&
      Number.isInteger(row.homeScore) && Number.isInteger(row.awayScore) &&
      (row.homeScore as number) >= 0 && (row.awayScore as number) >= 0 &&
      row.homeTeamId && row.awayTeamId && row.homeTeamId !== row.awayTeamId);
    const leagueTotals = { completedMatches: 0, homeGoals: 0, awayGoals: 0, totalGoals: 0 };
    const byTeam = new Map<string, {
      teamId: string; teamName: string; played: number; homePlayed: number; awayPlayed: number;
      goalsFor: number; goalsAgainst: number; homeGoalsFor: number; awayGoalsFor: number; homeGoalsAgainst: number; awayGoalsAgainst: number;
      xgTotal: number; xgMatches: number; homeXg: number; awayXg: number; homeXgMatches: number; awayXgMatches: number;
    }>();
    const ensure = (id: string) => {
      let row = byTeam.get(id);
      if (!row) {
        row = { teamId: id, teamName: id, played: 0, homePlayed: 0, awayPlayed: 0, goalsFor: 0, goalsAgainst: 0,
          homeGoalsFor: 0, awayGoalsFor: 0, homeGoalsAgainst: 0, awayGoalsAgainst: 0, xgTotal: 0, xgMatches: 0, homeXg: 0, awayXg: 0, homeXgMatches: 0, awayXgMatches: 0 };
        byTeam.set(id, row);
      }
      return row;
    };
    const matchTeams = new Map<string, { home: string; away: string }>();
    for (const match of completed) {
      const matchId = String(match.providerId || "");
      const homeId = String(match.homeTeamId); const awayId = String(match.awayTeamId);
      if (matchId) matchTeams.set(matchId, { home: homeId, away: awayId });
      const home = ensure(homeId); const away = ensure(awayId);
      leagueTotals.completedMatches++;
      leagueTotals.homeGoals += match.homeScore as number;
      leagueTotals.awayGoals += match.awayScore as number;
      leagueTotals.totalGoals += (match.homeScore as number) + (match.awayScore as number);
      home.played++; home.homePlayed++; away.played++; away.awayPlayed++;
      home.goalsFor += match.homeScore as number; home.goalsAgainst += match.awayScore as number;
      away.goalsFor += match.awayScore as number; away.goalsAgainst += match.homeScore as number;
      home.homeGoalsFor += match.homeScore as number; away.awayGoalsFor += match.awayScore as number;
      home.homeGoalsAgainst += match.awayScore as number; away.awayGoalsAgainst += match.homeScore as number;
    }

    // Imports can leave duplicate full-match rows; count one deterministic row per match/team.
    const latestStats = new Map<string, StatRow>();
    for (const stat of statRows) {
      if (!stat.matchId || !stat.teamId || !fullPeriod(stat.period)) continue;
      const teams = matchTeams.get(stat.matchId);
      if (!teams || (stat.teamId !== teams.home && stat.teamId !== teams.away)) continue;
      const key = stat.matchId + ":" + stat.teamId;
      const previous = latestStats.get(key);
      const updatedAt = Date.parse(stat.$updatedAt || "");
      const previousUpdatedAt = Date.parse(previous?.$updatedAt || "");
      if (!previous || (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt))) {
        latestStats.set(key, stat);
      }
    }
    for (const stat of latestStats.values()) {
      const teams = matchTeams.get(stat.matchId!)!;
      const xg = metric(parseMetrics(stat.metrics), ["xg", "expectedgoals", "expectedgoalsxg"]);
      if (xg === null || xg < 0) continue;
      const row = ensure(stat.teamId!);
      row.xgTotal += xg; row.xgMatches++;
      if (stat.teamId === teams.home) { row.homeXg += xg; row.homeXgMatches++; }
      else { row.awayXg += xg; row.awayXgMatches++; }
    }

    const ids = [...byTeam.keys()];
    if (teamsTableId) {
      for (let index = 0; index < ids.length; index += 100) {
        const page = await tablesDB.listRows({ databaseId, tableId: teamsTableId, queries: [
          Query.equal("providerId", ids.slice(index, index + 100)), Query.limit(100)
        ]});
        for (const team of (page.rows || []) as unknown as TeamRow[]) {
          if (team.providerId && byTeam.has(team.providerId)) byTeam.get(team.providerId)!.teamName = team.shortName || team.name || team.providerId;
        }
      }
    }
    const teams = [...byTeam.values()].map(row => ({
      ...row,
      goalsForPerMatch: row.played ? Number((row.goalsFor / row.played).toFixed(2)) : 0,
      goalsAgainstPerMatch: row.played ? Number((row.goalsAgainst / row.played).toFixed(2)) : 0,
      homeGoalsForPerMatch: row.homePlayed ? Number((row.homeGoalsFor / row.homePlayed).toFixed(2)) : 0,
      awayGoalsForPerMatch: row.awayPlayed ? Number((row.awayGoalsFor / row.awayPlayed).toFixed(2)) : 0,
      homeGoalsAgainstPerMatch: row.homePlayed ? Number((row.homeGoalsAgainst / row.homePlayed).toFixed(2)) : 0,
      awayGoalsAgainstPerMatch: row.awayPlayed ? Number((row.awayGoalsAgainst / row.awayPlayed).toFixed(2)) : 0,
      xgPerMatch: row.xgMatches ? Number((row.xgTotal / row.xgMatches).toFixed(2)) : null,
      homeXgPerMatch: row.homeXgMatches ? Number((row.homeXg / row.homeXgMatches).toFixed(2)) : null,
      awayXgPerMatch: row.awayXgMatches ? Number((row.awayXg / row.awayXgMatches).toFixed(2)) : null
    })).sort((a,b) => b.goalsFor - a.goalsFor || b.played - a.played || a.teamName.localeCompare(b.teamName));
    return NextResponse.json({ ok: true, season: ACTIVE_SEASON, competitionKey: requested || "all", completedMatches: completed.length, leagueTotals: { ...leagueTotals, averageHomeGoals: leagueTotals.completedMatches ? Number((leagueTotals.homeGoals / leagueTotals.completedMatches).toFixed(2)) : 0, averageAwayGoals: leagueTotals.completedMatches ? Number((leagueTotals.awayGoals / leagueTotals.completedMatches).toFixed(2)) : 0 }, xgCoverageTeams: teams.filter(team => team.xgMatches > 0).length, teams }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Team analytics request failed.", error);
    return jsonError("Unable to calculate team analytics. Please try again.", 500);
  }
}
