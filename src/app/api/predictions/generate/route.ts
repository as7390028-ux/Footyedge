import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import {
  ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId
} from "@/lib/competitions";
import {
  canWrite, getAuthenticatedMember, getTablesDB, ID, resolveTableId
} from "@/lib/appwrite/tablesdb";
import { predictMatchFromResults, type CompletedMatch } from "@/lib/predictions/team-goals";
import { attachTeamMatchXg, type TeamMatchMetricRow } from "@/lib/predictions/team-match-xg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL_NAME = "footyedge-xg-poisson";
const MODEL_VERSION = "0.3.0";
const PAGE_SIZE = 100;
const UPCOMING_STATUSES = new Set(["scheduled", "upcoming", "notstarted", "ns", "fixture", "timed", "tbd", "pending"]);

type MatchRow = {
  $id: string;
  $updatedAt?: string;
  providerId?: string;
  competitionKey?: string;
  season?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  kickoffAt?: string;
  status?: string;
  homeScore?: number;
  awayScore?: number;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

async function listAllMatches(
  tablesDB: ReturnType<typeof getTablesDB>["tablesDB"],
  databaseId: string,
  tableId: string,
  competitionKey: string
): Promise<MatchRow[]> {
  const rows: MatchRow[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [
      Query.equal("season", ACTIVE_SEASON),
      Query.equal("competitionKey", competitionKey),
      Query.limit(PAGE_SIZE),
      ...(cursor ? [Query.cursorAfter(cursor)] : [])
    ];
    const page = await tablesDB.listRows({ databaseId, tableId, queries });
    const batch = (page.rows || []) as unknown as MatchRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    cursor = batch[batch.length - 1].$id;
    if (!cursor) throw new Error("Match pagination stopped because the last row had no ID.");
  }
  return rows;
}

async function listAllTeamStats(
  tablesDB: ReturnType<typeof getTablesDB>["tablesDB"],
  databaseId: string,
  tableId: string,
  competitionKey: string
): Promise<TeamMatchMetricRow[]> {
  const rows: TeamMatchMetricRow[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [
      Query.equal("season", ACTIVE_SEASON),
      Query.equal("competitionKey", competitionKey),
      Query.limit(PAGE_SIZE),
      ...(cursor ? [Query.cursorAfter(cursor)] : [])
    ];
    const page = await tablesDB.listRows({ databaseId, tableId, queries });
    const batch = (page.rows || []) as unknown as (TeamMatchMetricRow & { $id?: string })[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    const lastId = batch[batch.length - 1]?.$id;
    if (!lastId || lastId === cursor) throw new Error("Team-stat pagination cursor did not advance.");
    cursor = lastId;
  }
  return rows;
}

export async function POST(request: NextRequest) {
  const member = await getAuthenticatedMember();
  if (!member) return jsonError("Authentication and approved membership are required.", 401);
  if (!canWrite(member.role)) return jsonError("Only the owner or administrator can generate predictions.", 403);

  let requestedCompetition: string | null = null;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return jsonError("Request body is too large.", 413);
    if (raw.trim()) {
      const body = JSON.parse(raw) as { competitionKey?: unknown };
      if (body.competitionKey !== undefined) {
        if (typeof body.competitionKey !== "string" ||
            !ALLOWED_COMPETITIONS.some(item => item.key === body.competitionKey)) {
          return jsonError("competitionKey must be one of the 11 approved competitions.", 400);
        }
        requestedCompetition = body.competitionKey;
      }
    }
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const matchesTableId = resolveTableId("matches");
  const predictionsTableId = resolveTableId("prediction_runs");
  const teamStatsTableId = resolveTableId("team_match_stats");
  if (!matchesTableId || !predictionsTableId || !teamStatsTableId) return jsonError("Required Appwrite tables are not configured.", 500);

  try {
    const { tablesDB, databaseId } = getTablesDB();
    const competitions = requestedCompetition
      ? ALLOWED_COMPETITIONS.filter(item => item.key === requestedCompetition)
      : ALLOWED_COMPETITIONS;

    let created = 0;
    let skippedExisting = 0;
    let skippedInsufficientData = 0;
    const errors: { competitionKey: string; matchId: string; message: string }[] = [];
    const generated: { competitionKey: string; matchId: string; homeTeamId: string; awayTeamId: string }[] = [];

    for (const competition of competitions) {
      const rows = await listAllMatches(tablesDB, databaseId, matchesTableId, competition.key);
      const now = Date.now();
      const validByProviderId = new Map<string, MatchRow>();
      for (const row of rows) {
        if (
          row.season !== ACTIVE_SEASON ||
          row.competitionKey !== competition.key ||
          typeof row.providerId !== "string" ||
          isQuarantinedMatchId(row.providerId) ||
          typeof row.homeTeamId !== "string" ||
          typeof row.awayTeamId !== "string" ||
          typeof row.kickoffAt !== "string" ||
          !Number.isFinite(Date.parse(row.kickoffAt))
        ) continue;
        const previous = validByProviderId.get(row.providerId);
        const updatedAt = Date.parse(row.$updatedAt || "");
        const previousUpdatedAt = Date.parse(previous?.$updatedAt || "");
        if (!previous ||
            (Number.isFinite(updatedAt) && (!Number.isFinite(previousUpdatedAt) || updatedAt > previousUpdatedAt)) ||
            (updatedAt === previousUpdatedAt && row.$id.localeCompare(previous.$id) > 0)) {
          validByProviderId.set(row.providerId, row);
        }
      }
      const validRows = [...validByProviderId.values()];

      const statsRows = await listAllTeamStats(
        tablesDB, databaseId, teamStatsTableId, competition.key
      );
      const trainingMatches: CompletedMatch[] = attachTeamMatchXg(validRows.map(row => ({
        providerId: row.providerId,
        homeTeamId: row.homeTeamId,
        awayTeamId: row.awayTeamId,
        competitionKey: competition.key,
        season: row.season || "",
        kickoffAt: row.kickoffAt || "",
        status: row.status || "",
        homeScore: Number.isInteger(row.homeScore) ? row.homeScore as number : null,
        awayScore: Number.isInteger(row.awayScore) ? row.awayScore as number : null,
        homeXg: null,
        awayXg: null
      })), statsRows).map(match => ({
        competitionKey: match.competitionKey || competition.key,
        season: match.season || "",
        kickoffAt: match.kickoffAt || "",
        status: match.status || "",
        homeTeamId: match.homeTeamId || "",
        awayTeamId: match.awayTeamId || "",
        homeScore: match.homeScore ?? null,
        awayScore: match.awayScore ?? null,
        homeXg: match.homeXg ?? null,
        awayXg: match.awayXg ?? null
      }));

      const fixtures = validRows
        .filter(row => {
          const status = (row.status || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
          const kickoff = Date.parse(row.kickoffAt || "");
          return UPCOMING_STATUSES.has(status) && Number.isFinite(kickoff) && kickoff > now;
        })
        .sort((a, b) => Date.parse(a.kickoffAt || "") - Date.parse(b.kickoffAt || ""));

      for (const fixture of fixtures) {
        const matchId = fixture.providerId as string;
        try {
          const existing = await tablesDB.listRows({
            databaseId,
            tableId: predictionsTableId,
            queries: [
              Query.equal("matchId", matchId),
              Query.limit(100)
            ]
          });
          const existingRows = (existing.rows || []) as unknown as { modelVersion?: string }[];
          if (existingRows.some(row => row.modelVersion === MODEL_VERSION)) {
            skippedExisting += 1;
            continue;
          }

          const fixtureKickoff = Date.parse(fixture.kickoffAt || "");
          const preMatchTraining = trainingMatches.filter(match => Date.parse(match.kickoffAt) < fixtureKickoff);
          const prediction = predictMatchFromResults(preMatchTraining, {
            competitionKey: competition.key,
            season: ACTIVE_SEASON,
            homeTeamId: fixture.homeTeamId as string,
            awayTeamId: fixture.awayTeamId as string,
            kickoffAt: fixture.kickoffAt as string
          });
          if (!prediction) {
            skippedInsufficientData += 1;
            continue;
          }

          const probabilities = prediction.forecast.probabilities;
          const outcomeValues = [probabilities.homeWin, probabilities.draw, probabilities.awayWin];
          const probabilityTotal = outcomeValues.reduce((sum, value) => sum + value, 0);
          const expectedHomeGoals = prediction.expectedHomeGoals;
          const expectedAwayGoals = prediction.expectedAwayGoals;
          if (!outcomeValues.every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
              Math.abs(probabilityTotal - 1) > 0.02 ||
              !Number.isFinite(expectedHomeGoals) || expectedHomeGoals < 0 ||
              !Number.isFinite(expectedAwayGoals) || expectedAwayGoals < 0) {
            errors.push({ competitionKey: competition.key, matchId, message: "Forecast failed probability or expected-goals validation and was not saved." });
            continue;
          }

          const expectedGoals = {
            home: prediction.expectedHomeGoals,
            away: prediction.expectedAwayGoals,
            mostLikelyScore: prediction.forecast.mostLikelyScore,
            scorelines: prediction.forecast.scorelines,
            probabilityMassCaptured: prediction.forecast.probabilityMassCaptured
          };
          await tablesDB.createRow({
            databaseId,
            tableId: predictionsTableId,
            rowId: ID.unique(),
            data: {
              matchId,
              modelVersion: MODEL_VERSION,
              probabilities: JSON.stringify(prediction.forecast.probabilities),
              expectedGoals: JSON.stringify(expectedGoals),
              featureSnapshot: JSON.stringify(prediction.featureSnapshot),
              generatedAt: new Date().toISOString(),
              methodology: "Venue-split team xG/xGA with goals fallback and independent Poisson score model"
            }
          });
          created += 1;
          generated.push({
            competitionKey: competition.key,
            matchId,
            homeTeamId: prediction.homeTeamId,
            awayTeamId: prediction.awayTeamId
          });
        } catch (error) {
          errors.push({
            competitionKey: competition.key,
            matchId,
            message: error instanceof Error ? error.message : "Unknown prediction write error."
          });
        }
      }
    }

    return NextResponse.json({
      ok: true,
      season: ACTIVE_SEASON,
      modelName: MODEL_NAME,
      modelVersion: MODEL_VERSION,
      created,
      skippedExisting,
      skippedInsufficientData,
      errors,
      generated
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Prediction generation failed.";
    return jsonError(message, 500);
  }
}
