import { NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "@/lib/competitions";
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
  $id?: string;
  $updatedAt?: string;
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
    const matchMap = new Map<string, MatchRow>();
    let matchCursor: string | undefined;
    while (true) {
      const matchPage = await tablesDB.listRows({
        databaseId,
        tableId: matchesTableId,
        queries: [
          Query.equal("season", ACTIVE_SEASON),
          Query.limit(100),
          ...(matchCursor ? [Query.cursorAfter(matchCursor)] : [])
        ]
      });
      const pageMatches = (matchPage.rows || []) as unknown as (MatchRow & { $id?: string })[];
      for (const match of pageMatches) {
        if (!match.providerId || !match.competitionKey ||
            !ALLOWED_COMPETITIONS.some(item => item.key === match.competitionKey) ||
            isQuarantinedMatchId(match.providerId)) continue;
        const previous = matchMap.get(match.providerId) as (MatchRow & { $id?: string; $updatedAt?: string }) | undefined;
        const updatedAt = Date.parse(match.$updatedAt || "");
        const previousUpdatedAt = Date.parse(previous?.$updatedAt || "");
        if (!previous ||
            (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
            (updatedAt === previousUpdatedAt && (match.$id || "").localeCompare(previous.$id || "") > 0)) {
          matchMap.set(match.providerId, match);
        }
      }
      if (pageMatches.length < 100) break;
      matchCursor = pageMatches[pageMatches.length - 1]?.$id;
      if (!matchCursor) throw new Error("Match pagination stopped because the last row had no ID.");
    }

    const matchIds = [...matchMap.keys()];
    const latestByMatch = new Map<string, PredictionRow>();
    let scannedPredictionRows = 0;
    for (let index = 0; index < matchIds.length; index += 100) {
      const batchIds = matchIds.slice(index, index + 100);
      let predictionCursor: string | undefined;
      while (true) {
        const page = await tablesDB.listRows({
          databaseId,
          tableId: predictionsTableId,
          queries: [
            Query.equal("matchId", batchIds),
            Query.orderDesc("generatedAt"),
            Query.limit(100),
            ...(predictionCursor ? [Query.cursorAfter(predictionCursor)] : [])
          ]
        });
        const pageRows = (page.rows || []) as unknown as PredictionRow[];
        scannedPredictionRows += pageRows.length;
        for (const row of pageRows) {
          if (row.matchId && !latestByMatch.has(row.matchId)) latestByMatch.set(row.matchId, row);
        }
        if (pageRows.length < 100) break;
        predictionCursor = pageRows[pageRows.length - 1]?.$id;
        if (!predictionCursor) throw new Error("Prediction pagination stopped because the last row had no ID.");
      }
    }
    const predictionRows = [...latestByMatch.values()];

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

    return NextResponse.json({ ok: true, season: ACTIVE_SEASON, total: predictions.length, scannedPredictionRows, predictions });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load stored predictions.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
