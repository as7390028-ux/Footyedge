import { NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ACTIVE_SEASON } from "@/lib/competitions";
import { getAuthenticatedMember, getTablesDB, resolveTableId } from "@/lib/appwrite/tablesdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PredictionRow = {
  $id: string;
  matchId?: string;
  modelVersion?: string;
  probabilities?: string;
  expectedGoals?: string;
  generatedAt?: string;
  methodology?: string;
  featureSnapshot?: string;
};
type MatchRow = {
  providerId?: string;
  season?: string;
  competitionKey?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  kickoffAt?: string;
  status?: string;
  homeScore?: number;
  awayScore?: number;
};
type TeamRow = { providerId?: string; name?: string; shortName?: string };

function parseJson(value: string | undefined) {
  if (!value) return null;
  try { return JSON.parse(value) as Record<string, unknown>; }
  catch { return null; }
}

export async function GET() {
  const member = await getAuthenticatedMember();
  if (!member) return NextResponse.json({ ok: false, error: "Authentication and approved membership are required." }, { status: 401 });

  const predictionsTableId = resolveTableId("prediction_runs");
  const matchesTableId = resolveTableId("matches");
  const teamsTableId = resolveTableId("teams");
  if (!predictionsTableId || !matchesTableId) {
    return NextResponse.json({ ok: false, error: "Prediction and match tables are not configured." }, { status: 500 });
  }

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const orderedRows: PredictionRow[] = [];
    let predictionCursor: string | undefined;
    while (orderedRows.length < 10000) {
      const page = await tablesDB.listRows({
        databaseId,
        tableId: predictionsTableId,
        queries: [
          Query.orderDesc("generatedAt"),
          Query.limit(100),
          ...(predictionCursor ? [Query.cursorAfter(predictionCursor)] : [])
        ]
      });
      const pageRows = (page.rows || []) as unknown as PredictionRow[];
      orderedRows.push(...pageRows);
      if (pageRows.length < 100) break;
      predictionCursor = pageRows[pageRows.length - 1]?.$id;
      if (!predictionCursor) throw new Error("Prediction pagination stopped because the last row had no ID.");
    }
    const latestByMatch = new Map<string, PredictionRow>();
    for (const row of orderedRows) {
      if (row.matchId && !latestByMatch.has(row.matchId)) latestByMatch.set(row.matchId, row);
    }
    const predictionRows = [...latestByMatch.values()];
    const matchIds = predictionRows.map(row => row.matchId).filter((id): id is string => typeof id === "string" && id.length > 0);
    const matchMap = new Map<string, MatchRow>();

    for (let index = 0; index < matchIds.length; index += 100) {
      const batchIds = matchIds.slice(index, index + 100);
      const matchPage = await tablesDB.listRows({
        databaseId,
        tableId: matchesTableId,
        queries: [Query.equal("season", ACTIVE_SEASON), Query.equal("providerId", batchIds), Query.limit(100)]
      });
      for (const match of (matchPage.rows || []) as unknown as MatchRow[]) {
        if (match.providerId) matchMap.set(match.providerId, match);
      }
    }

    const teamIds = [...new Set([...matchMap.values()].flatMap(match => [match.homeTeamId, match.awayTeamId]).filter((id): id is string => typeof id === "string" && id.length > 0))];
    const teamNames = new Map<string, string>();
    if (teamsTableId && teamIds.length) {
      for (let index = 0; index < teamIds.length; index += 100) {
        const batchIds = teamIds.slice(index, index + 100);
        const teamPage = await tablesDB.listRows({
          databaseId,
          tableId: teamsTableId,
          queries: [Query.equal("providerId", batchIds), Query.limit(100)]
        });
        for (const team of (teamPage.rows || []) as unknown as TeamRow[]) {
          if (team.providerId && (team.shortName || team.name)) teamNames.set(team.providerId, team.shortName || team.name || team.providerId);
        }
      }
    }

    const predictions = predictionRows.map(row => {
      const match = matchMap.get(row.matchId || "");
      return {
        id: row.$id,
        matchId: row.matchId || "",
        modelVersion: row.modelVersion || "unknown",
        generatedAt: row.generatedAt || null,
        methodology: row.methodology || "",
        featureSnapshot: parseJson(row.featureSnapshot),
        competitionKey: match?.competitionKey || "",
        kickoffAt: match?.kickoffAt || null,
        status: match?.status || "",
        homeScore: Number.isInteger(match?.homeScore) ? match?.homeScore : null,
        awayScore: Number.isInteger(match?.awayScore) ? match?.awayScore : null,
        homeTeamId: match?.homeTeamId || "",
        awayTeamId: match?.awayTeamId || "",
        homeTeamName: match?.homeTeamId ? teamNames.get(match.homeTeamId) || match.homeTeamId : "Home team",
        awayTeamName: match?.awayTeamId ? teamNames.get(match.awayTeamId) || match.awayTeamId : "Away team",
        probabilities: parseJson(row.probabilities),
        expectedGoals: parseJson(row.expectedGoals)
      };
    }).filter(row => row.competitionKey);

    return NextResponse.json({ ok: true, season: ACTIVE_SEASON, total: predictions.length, scannedPredictionRows: orderedRows.length, predictions });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load stored predictions.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
