import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MatchDataRow = Record<string, unknown> & { $id: string; matchId?: string; providerId?: string; season?: string; competitionKey?: string };

const DETAIL_TABLES = [
  ["match_events", "events"],
  ["match_lineups", "lineups"],
  ["shots", "shots"],
  ["team_match_stats", "teamStats"]
] as const;

export async function GET(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return NextResponse.json({ ok: false, error: "Authentication and approved membership are required." }, { status: 401 });

  const matchId = request.nextUrl.searchParams.get("matchId")?.trim();
  const competitionKey = request.nextUrl.searchParams.get("competitionKey")?.trim();
  if (!matchId || matchId.length > 128 || !competitionKey || !ALLOWED_COMPETITIONS.some(item => item.key === competitionKey)) {
    return NextResponse.json({ ok: false, error: "A valid matchId and approved competitionKey are required." }, { status: 400 });
  }
  if (isQuarantinedMatchId(matchId)) {
    return NextResponse.json({ ok: false, error: "This match is excluded from production analytics." }, { status: 400 });
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const matchesTableId = resolveTableId("matches");
    if (!matchesTableId) {
      return NextResponse.json({ ok: false, error: "Matches table is not configured." }, { status: 500 });
    }
    const matchPage = await tablesDB.listRows({
      databaseId,
      tableId: matchesTableId,
      queries: [
        Query.equal("season", ACTIVE_SEASON),
        Query.equal("competitionKey", competitionKey),
        Query.equal("providerId", matchId),
        Query.limit(1)
      ]
    });
    const verifiedMatch = (matchPage.rows || []).find(row =>
      row.season === ACTIVE_SEASON &&
      row.competitionKey === competitionKey &&
      row.providerId === matchId
    );
    if (!verifiedMatch) {
      return NextResponse.json({ ok: false, error: "Match was not found in the approved 2026/27 competition scope." }, { status: 404 });
    }

    const detail: Record<string, MatchDataRow[]> = {};
    const unavailable: string[] = [];

    await Promise.all(DETAIL_TABLES.map(async ([tableKey, outputKey]) => {
      const tableId = resolveTableId(tableKey);
      if (!tableId) {
        detail[outputKey] = [];
        unavailable.push(tableKey);
        return;
      }
      try {
        const rows: MatchDataRow[] = [];
        let cursor: string | undefined;
        while (true) {
          const page = await tablesDB.listRows({
            databaseId,
            tableId,
            queries: [
              Query.equal("season", ACTIVE_SEASON),
              Query.equal("competitionKey", competitionKey),
              Query.equal("matchId", matchId),
              Query.limit(100),
              ...(cursor ? [Query.cursorAfter(cursor)] : [])
            ]
          });
          const pageRows = (page.rows || []) as unknown as MatchDataRow[];
          rows.push(...pageRows.filter(row =>
            row.season === ACTIVE_SEASON && row.competitionKey === competitionKey &&
            row.matchId === matchId
          ));
          if (pageRows.length < 100) break;
          cursor = pageRows[pageRows.length - 1]?.$id;
          if (!cursor) throw new Error("Match detail pagination stopped because the last row had no ID.");
        }
        detail[outputKey] = rows;
      } catch {
        detail[outputKey] = [];
        unavailable.push(tableKey);
      }
    }));

    detail.events?.sort((a, b) => Number(a.minute ?? 0) - Number(b.minute ?? 0) || Number(a.extraMinute ?? 0) - Number(b.extraMinute ?? 0));
    detail.lineups?.sort((a, b) =>
      String(a.teamId ?? "").localeCompare(String(b.teamId ?? "")) ||
      Number(b.isStarting === true) - Number(a.isStarting === true) ||
      Number(a.shirtNumber ?? 999) - Number(b.shirtNumber ?? 999)
    );
    detail.shots?.sort((a, b) => Number(a.minute ?? 0) - Number(b.minute ?? 0));
    detail.teamStats?.sort((a, b) => String(a.teamId ?? "").localeCompare(String(b.teamId ?? "")));

    return NextResponse.json({
      ok: true,
      season: ACTIVE_SEASON,
      matchId,
      competitionKey,
      ...detail,
      unavailable
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Match centre request failed.", error);
    return NextResponse.json(
      { ok: false, error: "Match details could not be loaded. Please try again." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
