import { Client, ID, Query, TablesDB } from "node-appwrite";
import { predictMatchFromResults, type CompletedMatch } from "../src/lib/predictions/team-goals";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isQuarantinedMatchId } from "../src/lib/competitions";
import { attachTeamMatchXg, type TeamMatchMetricRow } from "../src/lib/predictions/team-match-xg";

type MatchRow = {
  $id: string;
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

const MODEL_NAME = "footyedge-xg-poisson";
const MODEL_VERSION = "0.3.0";
const PAGE_SIZE = 100;
const UPCOMING_STATUSES = new Set(["scheduled", "upcoming", "not_started", "ns", "fixture", "timed", "tbd", "pending"]);

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const matchesTableId = process.env.APPWRITE_TABLE_MATCHES || "matches";
const predictionsTableId = process.env.APPWRITE_TABLE_PREDICTIONS || "prediction_runs";
const teamStatsTableId = process.env.APPWRITE_TABLE_TEAM_MATCH_STATS || "team_match_stats";
const confirmWrite = process.env.CONFIRM_PREDICTION_WRITE === "true";

if (!databaseId || !apiKey) {
  throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");
}
const requiredDatabaseId: string = databaseId;

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tablesDB = new TablesDB(client);

async function listCompetitionMatches(competitionKey: string): Promise<MatchRow[]> {
  const rows: MatchRow[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [
      Query.equal("season", ACTIVE_SEASON),
      Query.equal("competitionKey", competitionKey),
      Query.limit(PAGE_SIZE),
      ...(cursor ? [Query.cursorAfter(cursor)] : [])
    ];
    const page = await tablesDB.listRows({ databaseId: requiredDatabaseId, tableId: matchesTableId, queries });
    const batch = (page.rows || []) as unknown as MatchRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    const lastId = batch[batch.length - 1]?.$id;
    if (!lastId || lastId === cursor) throw new Error("Match pagination cursor did not advance.");
    cursor = lastId;
  }
  return rows;
}

async function listCompetitionTeamStats(competitionKey: string): Promise<TeamMatchMetricRow[]> {
  const rows: TeamMatchMetricRow[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [
      Query.equal("season", ACTIVE_SEASON),
      Query.equal("competitionKey", competitionKey),
      Query.limit(PAGE_SIZE),
      ...(cursor ? [Query.cursorAfter(cursor)] : [])
    ];
    const page = await tablesDB.listRows({ databaseId: requiredDatabaseId, tableId: teamStatsTableId, queries });
    const batch = (page.rows || []) as unknown as TeamMatchMetricRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    const lastId = (batch[batch.length - 1] as TeamMatchMetricRow & { $id?: string })?.$id;
    if (!lastId || lastId === cursor) throw new Error("Team-stat pagination cursor did not advance.");
    cursor = lastId;
  }
  return rows;
}

async function hasExistingPrediction(matchId: string): Promise<boolean> {
  const result = await tablesDB.listRows({
    databaseId: requiredDatabaseId,
    tableId: predictionsTableId,
    queries: [
      Query.equal("matchId", matchId),
      Query.equal("modelVersion", MODEL_VERSION),
      Query.limit(1)
    ]
  });
  return (result.rows || []).length > 0;
}

async function main() {
const summary = {
  season: ACTIVE_SEASON,
  modelName: MODEL_NAME,
  modelVersion: MODEL_VERSION,
  mode: confirmWrite ? "WRITE" : "PREVIEW",
  created: 0,
  previewed: 0,
  skippedExisting: 0,
  skippedInsufficientData: 0,
  rowsRead: 0,
  validMatches: 0,
  futureMatches: 0,
  upcomingFixtures: 0,
  statusCounts: {} as Record<string, number>,
  errors: [] as { competitionKey: string; matchId: string; message: string }[]
};

for (const competition of ALLOWED_COMPETITIONS) {
  try {
    const [rows, statRows] = await Promise.all([listCompetitionMatches(competition.key), listCompetitionTeamStats(competition.key)]);
    summary.rowsRead += rows.length;
    for (const row of rows) {
      const status = (row.status || "blank").trim().toLowerCase().replace(/[\s-]+/g, "_");
      summary.statusCounts[status] = (summary.statusCounts[status] || 0) + 1;
      if (Date.parse(row.kickoffAt || "") > Date.now()) summary.futureMatches += 1;
    }
    const validRows = rows.filter(row =>
      row.season === ACTIVE_SEASON &&
      row.competitionKey === competition.key &&
      typeof row.providerId === "string" &&
      !isQuarantinedMatchId(row.providerId) &&
      typeof row.homeTeamId === "string" &&
      typeof row.awayTeamId === "string" &&
      typeof row.kickoffAt === "string" &&
      Number.isFinite(Date.parse(row.kickoffAt))
    );

    summary.validMatches += validRows.length;
    const baseTrainingMatches: CompletedMatch[] = validRows.map(row => ({
      providerId: row.providerId,
      competitionKey: competition.key,
      season: row.season || "",
      kickoffAt: row.kickoffAt || "",
      status: row.status || "",
      homeTeamId: row.homeTeamId || "",
      awayTeamId: row.awayTeamId || "",
      homeScore: Number.isInteger(row.homeScore) ? row.homeScore as number : null,
      awayScore: Number.isInteger(row.awayScore) ? row.awayScore as number : null
    }));
    const trainingMatches = attachTeamMatchXg(baseTrainingMatches, statRows);

    const fixtures = validRows
      .filter(row => UPCOMING_STATUSES.has((row.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_")) &&
        Date.parse(row.kickoffAt || "") > Date.now())
      .sort((a, b) => Date.parse(a.kickoffAt || "") - Date.parse(b.kickoffAt || ""));
    summary.upcomingFixtures += fixtures.length;

    for (const fixture of fixtures) {
      const matchId = fixture.providerId as string;
      try {
        if (await hasExistingPrediction(matchId)) {
          summary.skippedExisting += 1;
          continue;
        }
        const cutoff = Date.parse(fixture.kickoffAt || "");
        const preMatchTraining = trainingMatches.filter(match => Date.parse(match.kickoffAt) < cutoff);
        const prediction = predictMatchFromResults(preMatchTraining, {
          competitionKey: competition.key,
          season: ACTIVE_SEASON,
          homeTeamId: fixture.homeTeamId as string,
          awayTeamId: fixture.awayTeamId as string,
          kickoffAt: fixture.kickoffAt as string
        });
        if (!prediction) {
          summary.skippedInsufficientData += 1;
          continue;
        }

        if (!confirmWrite) {
          summary.previewed += 1;
          console.log("PREDICTION_PREVIEW", JSON.stringify({
            competitionKey: competition.key,
            matchId,
            expectedHomeGoals: prediction.expectedHomeGoals,
            expectedAwayGoals: prediction.expectedAwayGoals,
            probabilities: JSON.stringify(prediction.forecast.probabilities),
            mostLikelyScore: prediction.forecast.mostLikelyScore
          }));
          continue;
        }

        await tablesDB.createRow({
          databaseId: requiredDatabaseId,
          tableId: predictionsTableId,
          rowId: ID.unique(),
          data: {
            matchId,
            modelVersion: MODEL_VERSION,
            probabilities: JSON.stringify(prediction.forecast.probabilities),
            expectedGoals: JSON.stringify({
              home: prediction.expectedHomeGoals,
              away: prediction.expectedAwayGoals,
              mostLikelyScore: prediction.forecast.mostLikelyScore,
              scorelines: prediction.forecast.scorelines,
              probabilityMassCaptured: prediction.forecast.probabilityMassCaptured
            }),
            featureSnapshot: JSON.stringify(prediction.featureSnapshot),
            generatedAt: new Date().toISOString(),
            methodology: "Venue-split team xG/xGA with goals fallback and independent Poisson score model"
          }
        });
        summary.created += 1;
        console.log("PREDICTION_CREATED", JSON.stringify({ competitionKey: competition.key, matchId }));
      } catch (error) {
        summary.errors.push({
          competitionKey: competition.key,
          matchId,
          message: error instanceof Error ? error.message : "Unknown prediction error."
        });
      }
    }
  } catch (error) {
    summary.errors.push({
      competitionKey: competition.key,
      matchId: "competition-query",
      message: error instanceof Error ? error.message : "Unable to read competition matches."
    });
  }
}

console.log("PREDICTION_RUN_SUMMARY", JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    "# Footyedge prediction generation",
    "",
    "- Season: " + summary.season,
    "- Mode: " + summary.mode,
    "- Created: " + summary.created,
    "- Preview candidates: " + summary.previewed,
    "- Already generated: " + summary.skippedExisting,
    "- Insufficient history: " + summary.skippedInsufficientData,
    "- Errors: " + summary.errors.length,
    "",
    ...summary.errors.map(item => "- " + item.competitionKey + " / " + item.matchId + ": " + item.message)
  ].join("\n") + "\n");
}
if (summary.errors.length > 0) process.exitCode = 1;

}

main().catch(error => {
  console.error("PREDICTION_RUN_FATAL", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
