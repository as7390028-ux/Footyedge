import { Client, Query, TablesDB } from "node-appwrite";
import { predictMatchFromResults, type CompletedMatch } from "../src/lib/predictions/team-goals";
import { ACTIVE_SEASON, ALLOWED_COMPETITIONS } from "../src/lib/competitions";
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
  homeXg?: number | null;
  awayXg?: number | null;
};

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const matchesTableId = process.env.APPWRITE_TABLE_MATCHES || "matches";
const teamStatsTableId = process.env.APPWRITE_TABLE_TEAM_MATCH_STATS || "team_match_stats";
if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const db = new TablesDB(new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey));
const finishedStatuses = new Set(["finished", "match finished", "played", "ft", "full time", "after extra time", "after penalties", "complete", "completed", "aet", "pen", "penalties"]);
const normalize = (value: string) => value.trim().toLowerCase().replace(/[\\s_-]+/g, " ");

async function listRows<T>(tableId: string, competitionKey: string): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  while (true) {
    const queries = [
      Query.equal("season", ACTIVE_SEASON),
      Query.equal("competitionKey", competitionKey),
      Query.limit(100),
      ...(cursor ? [Query.cursorAfter(cursor)] : [])
    ];
    const page = await db.listRows({ databaseId: databaseId!, tableId, queries });
    const batch = (page.rows || []) as unknown as Array<T & { $id?: string }>;
    rows.push(...batch);
    if (batch.length < 100) break;
    cursor = batch[batch.length - 1]?.$id;
    if (!cursor) throw new Error("Pagination cursor missing for " + tableId);
  }
  return rows;
}

const clamp = (value: number) => Math.min(1 - 1e-15, Math.max(1e-15, value));
const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

async function main() {
  const all: MatchRow[] = [];
  const allStats: TeamMatchMetricRow[] = [];
  const rowsByCompetition: Array<{ competitionKey: string; matches: number; teamStatsRows: number }> = [];

  for (const competition of ALLOWED_COMPETITIONS) {
    const [matches, stats] = await Promise.all([
      listRows<MatchRow>(matchesTableId, competition.key),
      listRows<TeamMatchMetricRow>(teamStatsTableId, competition.key)
    ]);
    rowsByCompetition.push({ competitionKey: competition.key, matches: matches.length, teamStatsRows: stats.length });
    all.push(...matches);
    allStats.push(...stats);
  }

  const enriched = attachTeamMatchXg(all, allStats);
  const statusCounts: Record<string, number> = {};
  for (const row of enriched) {
    const status = normalize(row.status || "blank");
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }

  const seen = new Set<string>();
  const finished = enriched.filter(match => {
    const id = String(match.providerId || "");
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return match.season === ACTIVE_SEASON &&
      Boolean(match.competitionKey && match.homeTeamId && match.awayTeamId) &&
      match.homeTeamId !== match.awayTeamId &&
      Number.isFinite(Date.parse(match.kickoffAt || "")) &&
      finishedStatuses.has(normalize(match.status || "")) &&
      Number.isInteger(match.homeScore) && Number.isInteger(match.awayScore) &&
      match.homeScore! >= 0 && match.awayScore! >= 0;
  }).sort((a, b) => Date.parse(a.kickoffAt!) - Date.parse(b.kickoffAt!));

  type Evaluation = {
    competitionKey: string;
    actual: number;
    predicted: number;
    baselinePredicted: number;
    brier: number;
    logLoss: number;
    bttsBrier: number;
    over15Brier: number;
    over25Brier: number;
    over35Brier: number;
    exactScore: boolean;
    homeGoalsError: number;
    awayGoalsError: number;
    confidence: number;
    xgTrainingMatches: number;
    goalsFallbackMatches: number;
  };
  const evaluated: Evaluation[] = [];
  let insufficient = 0;

  for (const target of finished) {
    const cutoff = Date.parse(target.kickoffAt!);
    const history: CompletedMatch[] = finished
      .filter(match => match.competitionKey === target.competitionKey && Date.parse(match.kickoffAt!) < cutoff)
      .map(match => ({
        competitionKey: match.competitionKey!,
        season: match.season!,
        kickoffAt: match.kickoffAt!,
        status: match.status!,
        homeTeamId: match.homeTeamId!,
        awayTeamId: match.awayTeamId!,
        homeScore: match.homeScore!,
        awayScore: match.awayScore!,
        homeXg: match.homeXg,
        awayXg: match.awayXg
      }));

    const prediction = predictMatchFromResults(history, {
      competitionKey: target.competitionKey!,
      season: ACTIVE_SEASON,
      homeTeamId: target.homeTeamId!,
      awayTeamId: target.awayTeamId!,
      kickoffAt: target.kickoffAt!
    });
    if (!prediction) {
      insufficient++;
      continue;
    }

    const probabilities = prediction.forecast.probabilities;
    const actual = target.homeScore! > target.awayScore! ? 0 : target.homeScore === target.awayScore ? 1 : 2;
    const outcomeProbabilities = [probabilities.homeWin, probabilities.draw, probabilities.awayWin];
    const historicalOutcomeCounts = [0, 0, 0];
    for (const previous of history) {
      if (previous.homeScore! > previous.awayScore!) historicalOutcomeCounts[0] += 1;
      else if (previous.homeScore === previous.awayScore) historicalOutcomeCounts[1] += 1;
      else historicalOutcomeCounts[2] += 1;
    }
    const baselinePredicted = historicalOutcomeCounts.indexOf(Math.max(...historicalOutcomeCounts));
    const brier = outcomeProbabilities.reduce((sum, value, index) => sum + (value - (index === actual ? 1 : 0)) ** 2, 0);
    const totalGoals = target.homeScore! + target.awayScore!;
    const actualBtts = target.homeScore! > 0 && target.awayScore! > 0 ? 1 : 0;
    const actualOver15 = totalGoals >= 2 ? 1 : 0;
    const actualOver25 = totalGoals >= 3 ? 1 : 0;
    const actualOver35 = totalGoals >= 4 ? 1 : 0;
    const mostLikely = prediction.forecast.mostLikelyScore;

    evaluated.push({
      competitionKey: target.competitionKey!,
      actual,
      predicted: outcomeProbabilities.indexOf(Math.max(...outcomeProbabilities)),
      baselinePredicted,
      brier,
      logLoss: -Math.log(clamp(outcomeProbabilities[actual])),
      bttsBrier: (probabilities.bothTeamsToScore - actualBtts) ** 2,
      over15Brier: (probabilities.over15Goals - actualOver15) ** 2,
      over25Brier: (probabilities.over25Goals - actualOver25) ** 2,
      over35Brier: (probabilities.over35Goals - actualOver35) ** 2,
      exactScore: mostLikely.homeGoals === target.homeScore && mostLikely.awayGoals === target.awayScore,
      homeGoalsError: Math.abs(prediction.expectedHomeGoals - target.homeScore!),
      awayGoalsError: Math.abs(prediction.expectedAwayGoals - target.awayScore!),
      confidence: Math.max(...outcomeProbabilities),
      xgTrainingMatches: prediction.featureSnapshot.xgTrainingMatches,
      goalsFallbackMatches: prediction.featureSnapshot.goalsFallbackMatches
    });
  }

  const confidenceBins = Array.from({ length: 5 }, (_, index) => {
    const lower = 0.4 + index * 0.1;
    const upper = lower + 0.1;
    const rows = evaluated.filter(row => row.confidence >= lower && (index === 4 ? row.confidence <= 1 : row.confidence < upper));
    return { range: lower.toFixed(1) + "-" + upper.toFixed(1), matches: rows.length, accuracy: mean(rows.map(row => Number(row.actual === row.predicted))) };
  });

  const byCompetition = ALLOWED_COMPETITIONS.map(competition => {
    const rows = evaluated.filter(row => row.competitionKey === competition.key);
    return {
      competitionKey: competition.key,
      evaluated: rows.length,
      outcomeAccuracy: mean(rows.map(row => Number(row.actual === row.predicted))),
      brier: mean(rows.map(row => row.brier)),
      goalsMAE: mean(rows.flatMap(row => [row.homeGoalsError, row.awayGoalsError]))
    };
  }).filter(row => row.evaluated > 0);

  const report = {
    status: "success",
    mode: "read-only-walk-forward",
    season: ACTIVE_SEASON,
    model: "venue-split-xg-v2",
    rowsRead: all.length,
    teamStatsRowsRead: allStats.length,
    rowsByCompetition,
    statusCounts,
    finishedMatchesAvailable: finished.length,
    finishedMatchesWithXg: finished.filter(match => Number.isFinite(match.homeXg) && Number.isFinite(match.awayXg)).length,
    evaluatedPredictions: evaluated.length,
    skippedInsufficientHistory: insufficient,
    xgTrainingMatchesUsed: evaluated.reduce((sum, row) => sum + row.xgTrainingMatches, 0),
    goalsFallbackMatchesUsed: evaluated.reduce((sum, row) => sum + row.goalsFallbackMatches, 0),
    metrics: {
      outcomeAccuracy: mean(evaluated.map(row => Number(row.actual === row.predicted))),
      historicalMajorityBaselineAccuracy: mean(evaluated.map(row => Number(row.actual === row.baselinePredicted))),
      multiclassBrierScore: mean(evaluated.map(row => row.brier)),
      outcomeLogLoss: mean(evaluated.map(row => row.logLoss)),
      bttsBrierScore: mean(evaluated.map(row => row.bttsBrier)),
      over15BrierScore: mean(evaluated.map(row => row.over15Brier)),
      over25BrierScore: mean(evaluated.map(row => row.over25Brier)),
      over35BrierScore: mean(evaluated.map(row => row.over35Brier)),
      exactScoreAccuracy: mean(evaluated.map(row => Number(row.exactScore))),
      goalsMeanAbsoluteError: mean(evaluated.flatMap(row => [row.homeGoalsError, row.awayGoalsError]))
    },
    confidenceBins,
    byCompetition,
    limitations: [
      "Uses only 2026/27 completed matches and their stored full-match team xG metrics.",
      "Each forecast uses only results and xG observations earlier than that fixture's kickoff.",
      "Historical walk-forward simulation; not proof of future performance."
    ]
  };

  console.log("WALK_FORWARD_BACKTEST_REPORT " + JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    const lines = [
      "# Footyedge xG walk-forward backtest",
      "",
      "- Mode: READ ONLY — no database writes or provider requests",
      "- Season: " + ACTIVE_SEASON,
      "- Model: venue-split-xg-v2",
      "- Finished matches: " + finished.length,
      "- Finished matches with xG: " + report.finishedMatchesWithXg,
      "- Team-stat rows read: " + allStats.length,
      "- Evaluated: " + evaluated.length,
      "- Insufficient history: " + insufficient,
      "",
      "## Metrics",
      "",
      "| Metric | Result |",
      "|---|---:|",
      ...Object.entries(report.metrics).map(([key, value]) => "| " + key + " | " + (value === null ? "—" : value.toFixed(4)) + " |"),
      "",
      "## Competition coverage",
      "",
      "| Competition | Evaluated | Outcome accuracy | Brier | Goals MAE |",
      "|---|---:|---:|---:|---:|",
      ...byCompetition.map(row => "| " + row.competitionKey + " | " + row.evaluated + " | " + (row.outcomeAccuracy === null ? "—" : row.outcomeAccuracy.toFixed(4)) + " | " + (row.brier === null ? "—" : row.brier.toFixed(4)) + " | " + (row.goalsMAE === null ? "—" : row.goalsMAE.toFixed(4)) + " |")
    ];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
}

main().catch(error => {
  console.error("WALK_FORWARD_BACKTEST_FATAL", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
