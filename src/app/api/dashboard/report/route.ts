import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = Record<string, unknown> & { $id: string };
type MatchRow = Row & { providerId?: string; competitionKey?: string; season?: string; homeTeamId?: string; awayTeamId?: string; kickoffAt?: string; status?: string; homeScore?: number; awayScore?: number; };
type StatRow = Row & { matchId?: string; teamId?: string; period?: string; metrics?: string; };
const PAGE_SIZE = 100;

async function listAll(tablesDB: ReturnType<typeof getTablesDB>["tablesDB"], databaseId: string, tableId: string, competitionKey: string): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [Query.equal("season", ACTIVE_SEASON), Query.equal("competitionKey", competitionKey), Query.limit(PAGE_SIZE), ...(cursor ? [Query.cursorAfter(cursor)] : [])];
    const page = await tablesDB.listRows({ databaseId, tableId, queries });
    const batch = (page.rows || []) as unknown as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    cursor = batch[batch.length - 1]?.$id;
    if (!cursor) throw new Error("Report pagination stopped because the last row had no ID.");
  }
  return rows;
}

function parseMetrics(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}
function normalize(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export async function GET(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return NextResponse.json({ ok: false, error: "Authentication and approved membership are required." }, { status: 401 });
  const matchesTableId = resolveTableId("matches");
  const statsTableId = resolveTableId("team_match_stats");
  const teamsTableId = resolveTableId("teams");
  if (!matchesTableId || !statsTableId || !teamsTableId) return NextResponse.json({ ok: false, error: "Required Appwrite tables are not configured." }, { status: 500 });

  const requestedCompetition = request.nextUrl.searchParams.get("competitionKey");
  if (requestedCompetition && !ALLOWED_COMPETITIONS.some(item => item.key === requestedCompetition)) {
    return NextResponse.json({ ok: false, error: "Competition is outside the approved 2026/27 scope." }, { status: 400 });
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const competitions = requestedCompetition ? ALLOWED_COMPETITIONS.filter(item => item.key === requestedCompetition) : ALLOWED_COMPETITIONS;
    const matches: MatchRow[] = [];
    const stats: StatRow[] = [];
    for (const competition of competitions) {
      const [matchRows, statRows] = await Promise.all([
        listAll(tablesDB, databaseId, matchesTableId, competition.key),
        listAll(tablesDB, databaseId, statsTableId, competition.key)
      ]);
      matches.push(...matchRows as MatchRow[]);
      stats.push(...statRows as StatRow[]);
    }
    const uniqueMatches = new Map<string, MatchRow>();
    for (const match of matches) {
      if (match.season !== ACTIVE_SEASON || !match.competitionKey || (match.providerId && isQuarantinedMatchId(match.providerId))) continue;
      const key = match.providerId || match.$id;
      const previous = uniqueMatches.get(key);
      const updatedAt = Date.parse(String(match.$updatedAt || ""));
      const previousUpdatedAt = Date.parse(String(previous?.$updatedAt || ""));
      if (!previous ||
          (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
          (updatedAt === previousUpdatedAt && match.$id.localeCompare(previous.$id) > 0)) {
        uniqueMatches.set(key, match);
      }
    }
    const validMatches = [...uniqueMatches.values()];
    const matchIds = new Set(validMatches.map(row => row.providerId).filter((id): id is string => typeof id === "string"));
    const teamIds = [...new Set(validMatches.flatMap(row => [row.homeTeamId, row.awayTeamId]).filter((id): id is string => typeof id === "string" && id.length > 0))];
    const teamNames = new Map<string, string>();
    for (let index = 0; index < teamIds.length; index += 100) {
      const page = await tablesDB.listRows({ databaseId, tableId: teamsTableId, queries: [Query.equal("providerId", teamIds.slice(index, index + 100)), Query.limit(100)] });
      for (const team of (page.rows || []) as unknown as { providerId?: string; name?: string; shortName?: string }[]) {
        if (team.providerId) teamNames.set(team.providerId, team.name || team.shortName || team.providerId);
      }
    }

    const teamsByMatch = new Map<string, Set<string>>();
    for (const match of validMatches) {
      if (!match.providerId) continue;
      teamsByMatch.set(match.providerId, new Set([match.homeTeamId, match.awayTeamId].filter((id): id is string => typeof id === "string" && id.length > 0)));
    }
    const latestStats = new Map<string, StatRow>();
    for (const stat of stats) {
      const matchId = String(stat.matchId || "");
      const teamId = String(stat.teamId || "");
      if (!matchIds.has(matchId) || !teamsByMatch.get(matchId)?.has(teamId) || !["full", "all", "full match", "full time", "fulltime"].includes(normalize(stat.period))) continue;
      const key = matchId + ":" + teamId;
      const previous = latestStats.get(key);
      const updatedAt = Date.parse(String(stat.$updatedAt || ""));
      const previousUpdatedAt = Date.parse(String(previous?.$updatedAt || ""));
      if (!previous || (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
          (updatedAt === previousUpdatedAt && stat.$id.localeCompare(previous.$id) > 0)) {
        latestStats.set(key, stat);
      }
    }
    const statsByMatch = new Map<string, Map<string, Record<string, unknown>>>();
    for (const stat of latestStats.values()) {
      const matchId = String(stat.matchId || "");
      const teamId = String(stat.teamId || "");
      const byTeam = statsByMatch.get(matchId) || new Map<string, Record<string, unknown>>();
      byTeam.set(teamId, parseMetrics(stat.metrics));
      statsByMatch.set(matchId, byTeam);
    }

    const metricKeys = [...new Set([...statsByMatch.values()].flatMap(byTeam => [...byTeam.values()].flatMap(metrics => Object.keys(metrics))))].sort();
    const headers = ["season","competition","match_id","kickoff_utc","status","home_team","away_team","home_score","away_score", ...metricKeys.flatMap(key => ["home_" + key, "away_" + key])];
    const lines = [headers.map(csvCell).join(",")];
    validMatches.sort((a,b) => String(a.kickoffAt || "").localeCompare(String(b.kickoffAt || "")));
    for (const match of validMatches) {
      const byTeam = statsByMatch.get(String(match.providerId || "")) || new Map<string, Record<string, unknown>>();
      const homeMetrics = byTeam.get(String(match.homeTeamId || "")) || {};
      const awayMetrics = byTeam.get(String(match.awayTeamId || "")) || {};
      const values: unknown[] = [
        ACTIVE_SEASON,
        ALLOWED_COMPETITIONS.find(item => item.key === match.competitionKey)?.name || match.competitionKey,
        match.providerId || match.$id,
        match.kickoffAt || "",
        match.status || "",
        teamNames.get(String(match.homeTeamId || "")) || match.homeTeamId || "",
        teamNames.get(String(match.awayTeamId || "")) || match.awayTeamId || "",
        match.homeScore ?? "",
        match.awayScore ?? "",
        ...metricKeys.flatMap(key => [homeMetrics[key] ?? "", awayMetrics[key] ?? ""])
      ];
      lines.push(values.map(csvCell).join(","));
    }
    const csv = "\uFEFF" + lines.join("\r\n");
    const filename = requestedCompetition ? "footyedge-2026-27-" + requestedCompetition + "-match-report.csv" : "footyedge-2026-27-match-report.csv";
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="' + filename + '"',
        "Cache-Control": "private, no-store",
        "X-Report-Matches": String(validMatches.length),
        "X-Report-Team-Stats": String(statsByMatch.size)
      }
    });
  } catch (error) {
    console.error("Dashboard report request failed.", error);
    return NextResponse.json(
      { ok: false, error: "Unable to generate the match report. Please try again." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
