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
  $id: string;
  $updatedAt?: string;
  providerId?: string;
  season?: string;
  competitionKey?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeScore?: number;
  awayScore?: number;
  status?: string;
};
type TeamRow = { providerId?: string; name?: string; shortName?: string };

const FINISHED = new Set(["finished", "played", "matchfinished", "ft", "fulltime", "completed", "aet", "afterextratime", "pen", "afterpenalties"]);

export async function GET(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);

  const competitionKey = request.nextUrl.searchParams.get("competitionKey") || ALLOWED_COMPETITIONS[0].key;
  const competition = ALLOWED_COMPETITIONS.find(item => item.key === competitionKey);
  if (!competition) return jsonError("Competition is outside the approved 2026/27 scope.", 400);

  const matchesTableId = resolveTableId("matches");
  const teamsTableId = resolveTableId("teams");
  if (!matchesTableId) return jsonError("Matches table is not configured.", 500);

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const standings = new Map<string, { teamId: string; teamName: string; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; homeGoalsFor: number; homeGoalsAgainst: number; awayGoalsFor: number; awayGoalsAgainst: number; points: number }>();
    const ensure = (teamId: string) => {
      let row = standings.get(teamId);
      if (!row) {
        row = { teamId, teamName: teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, homeGoalsFor: 0, homeGoalsAgainst: 0, awayGoalsFor: 0, awayGoalsAgainst: 0, points: 0 };
        standings.set(teamId, row);
      }
      return row;
    };

    let cursor: string | undefined;
    const matchRows: MatchRow[] = [];
    while (true) {
      const queries = [
        Query.equal("season", ACTIVE_SEASON),
        Query.equal("competitionKey", competition.key),
        Query.limit(100),
        ...(cursor ? [Query.cursorAfter(cursor)] : [])
      ];
      const page = await tablesDB.listRows({ databaseId, tableId: matchesTableId, queries });
      const rows = (page.rows || []) as unknown as MatchRow[];
      matchRows.push(...rows.filter(match =>
        match.season === ACTIVE_SEASON &&
        match.competitionKey === competition.key &&
        (!match.providerId || !isQuarantinedMatchId(match.providerId))
      ));
      if (rows.length < 100) break;
      cursor = rows[rows.length - 1]?.$id;
      if (!cursor) throw new Error("Match pagination stopped because the last row had no ID.");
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
    for (const match of uniqueMatches.values()) {
      const status = (match.status || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
      if (!FINISHED.has(status) || !Number.isInteger(match.homeScore) || !Number.isInteger(match.awayScore) ||
          (match.homeScore as number) < 0 || (match.awayScore as number) < 0 ||
          !match.homeTeamId || !match.awayTeamId || match.homeTeamId === match.awayTeamId) continue;
      const home = ensure(match.homeTeamId);
      const away = ensure(match.awayTeamId);
      home.played++; away.played++;
      home.goalsFor += match.homeScore as number; home.goalsAgainst += match.awayScore as number;
      home.homeGoalsFor += match.homeScore as number; home.homeGoalsAgainst += match.awayScore as number;
      away.goalsFor += match.awayScore as number; away.goalsAgainst += match.homeScore as number;
      away.awayGoalsFor += match.awayScore as number; away.awayGoalsAgainst += match.homeScore as number;
      if ((match.homeScore as number) > (match.awayScore as number)) { home.won++; home.points += 3; away.lost++; }
      else if ((match.homeScore as number) < (match.awayScore as number)) { away.won++; away.points += 3; home.lost++; }
      else { home.drawn++; away.drawn++; home.points++; away.points++; }
    }

    if (teamsTableId && standings.size) {
      const teamIds = [...standings.keys()];
      for (let index = 0; index < teamIds.length; index += 100) {
        const batchIds = teamIds.slice(index, index + 100);
        const page = await tablesDB.listRows({
          databaseId,
          tableId: teamsTableId,
          queries: [Query.equal("providerId", batchIds), Query.limit(100)]
        });
        for (const team of (page.rows || []) as unknown as TeamRow[]) {
          if (team.providerId && standings.has(team.providerId) && team.name) {
            standings.get(team.providerId)!.teamName = team.shortName || team.name;
          }
        }
      }
    }

    const table = [...standings.values()].map(row => ({ ...row, goalDifference: row.goalsFor - row.goalsAgainst }))
      .sort((a, b) => b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor || a.teamName.localeCompare(b.teamName));
    return NextResponse.json({ ok: true, season: ACTIVE_SEASON, competitionKey: competition.key, competitionName: competition.name, table }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Standings request failed.", error);
    return jsonError("Unable to calculate league table. Please try again.", 500);
  }
}
