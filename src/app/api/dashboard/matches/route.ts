import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MatchRow = {
  $id: string;
  $updatedAt?: string;
  providerId?: string;
  season?: string;
  competitionKey?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  kickoffAt?: string;
  status?: string;
  homeScore?: number;
  awayScore?: number;
};

const LIVE = new Set(["live", "inplay", "1h", "2h", "ht", "halftime", "extratime", "penalties"]);
const FINISHED = new Set(["finished", "played", "matchfinished", "fulltime", "ft", "completed", "aet", "afterextratime", "pen", "afterpenalties"]);
const UPCOMING = new Set(["scheduled", "upcoming", "notstarted", "ns", "fixture", "timed", "tbd", "pending"]);

export async function GET(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return NextResponse.json({ ok: false, error: "Authentication and approved membership are required." }, { status: 401 });

  const tableId = resolveTableId("matches");
  if (!tableId) return NextResponse.json({ ok: false, error: "Matches table is not configured." }, { status: 500 });

  const requestedView = request.nextUrl.searchParams.get("view") || "all";
  if (!["all", "live", "upcoming", "results"].includes(requestedView)) {
    return NextResponse.json({ ok: false, error: "view must be all, live, upcoming or results." }, { status: 400 });
  }

  const requestedCompetition = request.nextUrl.searchParams.get("competitionKey");
  if (requestedCompetition && !ALLOWED_COMPETITIONS.some(item => item.key === requestedCompetition)) {
    return NextResponse.json({ ok: false, error: "Competition is outside the approved 2026/27 scope." }, { status: 400 });
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const competitions = requestedCompetition
      ? ALLOWED_COMPETITIONS.filter(item => item.key === requestedCompetition)
      : ALLOWED_COMPETITIONS;
    const matches: (MatchRow & { competitionName: string })[] = [];

    for (const competition of competitions) {
      let cursor: string | undefined;
      while (true) {
        const queries = [
          Query.equal("season", ACTIVE_SEASON),
          Query.equal("competitionKey", competition.key),
          Query.limit(100),
          ...(cursor ? [Query.cursorAfter(cursor)] : [])
        ];
        const page = await tablesDB.listRows({ databaseId, tableId, queries });
        const rows = (page.rows || []) as unknown as MatchRow[];
        for (const row of rows) {
          if (row.season !== ACTIVE_SEASON || row.competitionKey !== competition.key) continue;
          if (row.providerId && isQuarantinedMatchId(row.providerId)) continue;
          matches.push({ ...row, competitionName: competition.name });
        }
        if (rows.length < 100) break;
        cursor = rows[rows.length - 1]?.$id;
        if (!cursor) throw new Error("Match pagination stopped because the last row had no ID.");
      }
    }

    const uniqueMatches = new Map<string, (typeof matches)[number]>();
    for (const match of matches) {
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
    matches.length = 0;
    matches.push(...uniqueMatches.values());
    const now = Date.now();
    const filteredMatches = matches.filter(match => {
      const status = (match.status || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
      const kickoff = Date.parse(match.kickoffAt || "");
      if (requestedView === "live") return LIVE.has(status);
      if (requestedView === "upcoming") return UPCOMING.has(status) && Number.isFinite(kickoff) && kickoff > now;
      if (requestedView === "results") return FINISHED.has(status);
      return true;
    });
    matches.length = 0;
    matches.push(...filteredMatches);

    matches.sort((a, b) => {
      const aTime = Date.parse(a.kickoffAt || "");
      const bTime = Date.parse(b.kickoffAt || "");
      const direction = requestedView === "results" ? -1 : 1;
      return (Number.isFinite(aTime) ? aTime : 0) > (Number.isFinite(bTime) ? bTime : 0) ? direction :
        (Number.isFinite(aTime) ? aTime : 0) < (Number.isFinite(bTime) ? bTime : 0) ? -direction : 0;
    });

    const limitValue = Number(request.nextUrl.searchParams.get("limit") || 50);
    const limit = Number.isFinite(limitValue) ? Math.min(100, Math.max(1, Math.floor(limitValue))) : 50;
    const offsetValue = Number(request.nextUrl.searchParams.get("offset") || 0);
    const offset = Number.isFinite(offsetValue) ? Math.min(10000, Math.max(0, Math.floor(offsetValue))) : 0;
    const pageMatches = matches.slice(offset, offset + limit);
    const teamsTableId = resolveTableId("teams");
    const teamIds = [...new Set(pageMatches.flatMap(match => [match.homeTeamId, match.awayTeamId]).filter((id): id is string => typeof id === "string" && id.length > 0))];
    const teamNames = new Map<string, string>();
    if (teamsTableId && teamIds.length) {
      for (let index = 0; index < teamIds.length; index += 100) {
        const batchIds = teamIds.slice(index, index + 100);
        const teamPage = await tablesDB.listRows({
          databaseId,
          tableId: teamsTableId,
          queries: [Query.equal("providerId", batchIds), Query.limit(100)]
        });
        for (const team of (teamPage.rows || []) as unknown as { providerId?: string; name?: string; shortName?: string }[]) {
          if (team.providerId && (team.shortName || team.name)) {
            teamNames.set(team.providerId, team.shortName || team.name || team.providerId);
          }
        }
      }
    }
    for (const match of pageMatches) {
      match.homeTeamName = match.homeTeamId ? teamNames.get(match.homeTeamId) || match.homeTeamId : "Home team";
      match.awayTeamName = match.awayTeamId ? teamNames.get(match.awayTeamId) || match.awayTeamId : "Away team";
    }
    return NextResponse.json({
      ok: true,
      season: ACTIVE_SEASON,
      view: requestedView,
      total: matches.length,
      offset,
      limit,
      matches: pageMatches
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Dashboard matches request failed.", error);
    return NextResponse.json(
      { ok: false, error: "Unable to load match records. Please try again." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
