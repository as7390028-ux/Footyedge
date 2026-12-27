import { calculatePoissonForecast, type PoissonForecast } from "./poisson";

export type CompletedMatch = {
  competitionKey: string;
  season: string;
  kickoffAt: string;
  status: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
  homeXg?: number | null;
  awayXg?: number | null;
};

type TeamSplit = {
  played: number;
  valueFor: number;
  valueAgainst: number;
};

type TeamRecord = {
  home: TeamSplit;
  away: TeamSplit;
};

export type TeamStrengthSnapshot = {
  teamId: string;
  homePlayed: number;
  awayPlayed: number;
  homeAttack: number;
  homeDefence: number;
  awayAttack: number;
  awayDefence: number;
};

export type MatchPrediction = {
  competitionKey: string;
  season: "2026/27";
  homeTeamId: string;
  awayTeamId: string;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  forecast: PoissonForecast;
  featureSnapshot: {
    method: "venue-split-xg-v2";
    metricSource: "xg_with_goals_fallback";
    trainingMatches: number;
    xgTrainingMatches: number;
    goalsFallbackMatches: number;
    leagueHomeExpectedGoalsPerMatch: number;
    leagueAwayExpectedGoalsPerMatch: number;
    minimumVenueMatches: number;
    home: TeamStrengthSnapshot;
    away: TeamStrengthSnapshot;
  };
};

const ACTIVE_SEASON = "2026/27";
const MINIMUM_VENUE_MATCHES = 3;
const PRIOR_MATCHES = 3;
const FINISHED_STATUSES = new Set([
  "finished", "played", "matchfinished", "complete", "completed", "fulltime", "ft",
  "aet", "afterextratime", "pen", "penalties", "afterpenalties"
]);

function emptySplit(): TeamSplit {
  return { played: 0, valueFor: 0, valueAgainst: 0 };
}

function isFinished(match: CompletedMatch): boolean {
  return FINISHED_STATUSES.has(match.status.trim().toLowerCase().replace(/[\s_-]+/g, "")) &&
    Number.isInteger(match.homeScore) && Number.isInteger(match.awayScore) &&
    match.homeScore !== null && match.awayScore !== null &&
    match.homeScore >= 0 && match.awayScore >= 0;
}

function smoothedRate(total: number, played: number, priorRate: number): number {
  return (total + priorRate * PRIOR_MATCHES) / (played + PRIOR_MATCHES);
}

function teamSnapshot(
  teamId: string,
  record: TeamRecord,
  leagueHomeRate: number,
  leagueAwayRate: number
): TeamStrengthSnapshot {
  return {
    teamId,
    homePlayed: record.home.played,
    awayPlayed: record.away.played,
    homeAttack: smoothedRate(record.home.valueFor, record.home.played, leagueHomeRate) / leagueHomeRate,
    homeDefence: smoothedRate(record.home.valueAgainst, record.home.played, leagueAwayRate) / leagueAwayRate,
    awayAttack: smoothedRate(record.away.valueFor, record.away.played, leagueAwayRate) / leagueAwayRate,
    awayDefence: smoothedRate(record.away.valueAgainst, record.away.played, leagueHomeRate) / leagueHomeRate
  };
}

/**
 * Builds a venue-split Poisson forecast from prior completed results and,
 * where available, both teams' full-match xG. Goals are a fallback only.
 * Callers must pass history strictly earlier than the target kickoff.
 */
export function predictMatchFromResults(
  matches: CompletedMatch[],
  fixture: { competitionKey: string; season: string; homeTeamId: string; awayTeamId: string; kickoffAt: string }
): MatchPrediction | null {
  if (fixture.season !== ACTIVE_SEASON || !fixture.competitionKey ||
      !fixture.homeTeamId || !fixture.awayTeamId ||
      fixture.homeTeamId === fixture.awayTeamId) return null;

  const cutoff = Date.parse(fixture.kickoffAt);
  if (!Number.isFinite(cutoff)) return null;

  const trainingByFixture = new Map<string, CompletedMatch>();
  for (const match of matches) {
    if (
      !Number.isFinite(Date.parse(match.kickoffAt)) ||
      Date.parse(match.kickoffAt) >= cutoff ||
      match.season !== ACTIVE_SEASON ||
      match.competitionKey !== fixture.competitionKey ||
      !match.homeTeamId ||
      !match.awayTeamId ||
      match.homeTeamId === match.awayTeamId ||
      !isFinished(match)
    ) continue;
    // A repeated provider fixture must contribute only once to team and
    // league rates, even when a caller supplies duplicated history rows.
    const key = [
      match.competitionKey,
      match.season,
      match.kickoffAt,
      match.homeTeamId,
      match.awayTeamId
    ].join("|");
    if (!trainingByFixture.has(key)) trainingByFixture.set(key, match);
  }
  const training = [...trainingByFixture.values()];
  if (training.length < MINIMUM_VENUE_MATCHES * 2) return null;

  const teams = new Map<string, TeamRecord>();
  const getTeam = (id: string): TeamRecord => {
    let value = teams.get(id);
    if (!value) {
      value = { home: emptySplit(), away: emptySplit() };
      teams.set(id, value);
    }
    return value;
  };

  let leagueHomeValue = 0;
  let leagueAwayValue = 0;
  let xgTrainingMatches = 0;
  let goalsFallbackMatches = 0;

  for (const match of training) {
    const hasXg = Number.isFinite(match.homeXg) && Number.isFinite(match.awayXg) &&
      match.homeXg !== null && match.homeXg !== undefined &&
      match.awayXg !== null && match.awayXg !== undefined &&
      match.homeXg >= 0 && match.awayXg >= 0;
    const homeValue = hasXg ? match.homeXg as number : match.homeScore as number;
    const awayValue = hasXg ? match.awayXg as number : match.awayScore as number;
    if (hasXg) xgTrainingMatches += 1;
    else goalsFallbackMatches += 1;

    const home = getTeam(match.homeTeamId).home;
    home.played += 1;
    home.valueFor += homeValue;
    home.valueAgainst += awayValue;

    const away = getTeam(match.awayTeamId).away;
    away.played += 1;
    away.valueFor += awayValue;
    away.valueAgainst += homeValue;

    leagueHomeValue += homeValue;
    leagueAwayValue += awayValue;
  }

  const leagueHomeRate = leagueHomeValue / training.length;
  const leagueAwayRate = leagueAwayValue / training.length;
  if (leagueHomeRate <= 0 || leagueAwayRate <= 0) return null;

  const homeRecord = teams.get(fixture.homeTeamId);
  const awayRecord = teams.get(fixture.awayTeamId);
  if (!homeRecord || !awayRecord ||
      homeRecord.home.played < MINIMUM_VENUE_MATCHES ||
      homeRecord.away.played < MINIMUM_VENUE_MATCHES ||
      awayRecord.home.played < MINIMUM_VENUE_MATCHES ||
      awayRecord.away.played < MINIMUM_VENUE_MATCHES) return null;

  const home = teamSnapshot(fixture.homeTeamId, homeRecord, leagueHomeRate, leagueAwayRate);
  const away = teamSnapshot(fixture.awayTeamId, awayRecord, leagueHomeRate, leagueAwayRate);
  const expectedHomeGoals = Math.min(8, Math.max(0.05, leagueHomeRate * home.homeAttack * away.awayDefence));
  const expectedAwayGoals = Math.min(8, Math.max(0.05, leagueAwayRate * away.awayAttack * home.homeDefence));
  const forecast = calculatePoissonForecast(expectedHomeGoals, expectedAwayGoals);

  return {
    competitionKey: fixture.competitionKey,
    season: ACTIVE_SEASON,
    homeTeamId: fixture.homeTeamId,
    awayTeamId: fixture.awayTeamId,
    expectedHomeGoals: Number(expectedHomeGoals.toFixed(4)),
    expectedAwayGoals: Number(expectedAwayGoals.toFixed(4)),
    forecast,
    featureSnapshot: {
      method: "venue-split-xg-v2",
      metricSource: "xg_with_goals_fallback",
      trainingMatches: training.length,
      xgTrainingMatches,
      goalsFallbackMatches,
      leagueHomeExpectedGoalsPerMatch: Number(leagueHomeRate.toFixed(4)),
      leagueAwayExpectedGoalsPerMatch: Number(leagueAwayRate.toFixed(4)),
      minimumVenueMatches: MINIMUM_VENUE_MATCHES,
      home,
      away
    }
  };
}
