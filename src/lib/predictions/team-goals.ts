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
};

type TeamSplit = {
  played: number;
  goalsFor: number;
  goalsAgainst: number;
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
    method: "venue-split-goals-v1";
    trainingMatches: number;
    leagueHomeGoalsPerMatch: number;
    leagueAwayGoalsPerMatch: number;
    minimumVenueMatches: number;
    home: TeamStrengthSnapshot;
    away: TeamStrengthSnapshot;
  };
};

const ACTIVE_SEASON = "2026/27";
const MINIMUM_VENUE_MATCHES = 3;
const PRIOR_MATCHES = 3;
const FINISHED_STATUSES = new Set([
  "finished", "complete", "completed", "ft", "aet", "after extra time",
  "pen", "penalties", "after penalties"
]);

function emptySplit(): TeamSplit {
  return { played: 0, goalsFor: 0, goalsAgainst: 0 };
}

function isFinished(match: CompletedMatch): boolean {
  return FINISHED_STATUSES.has(match.status.trim().toLowerCase()) &&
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
    homeAttack: smoothedRate(record.home.goalsFor, record.home.played, leagueHomeRate) / leagueHomeRate,
    homeDefence: smoothedRate(record.home.goalsAgainst, record.home.played, leagueAwayRate) / leagueAwayRate,
    awayAttack: smoothedRate(record.away.goalsFor, record.away.played, leagueAwayRate) / leagueAwayRate,
    awayDefence: smoothedRate(record.away.goalsAgainst, record.away.played, leagueHomeRate) / leagueHomeRate
  };
}

/**
 * Builds a transparent venue-split Poisson baseline from completed matches
 * in one competition and the active production season. It never treats
 * missing scores as zero and refuses to forecast with sparse venue samples.
 */
export function predictMatchFromResults(
  matches: CompletedMatch[],
  fixture: { competitionKey: string; season: string; homeTeamId: string; awayTeamId: string }
): MatchPrediction | null {
  if (fixture.season !== ACTIVE_SEASON || !fixture.competitionKey ||
      !fixture.homeTeamId || !fixture.awayTeamId ||
      fixture.homeTeamId === fixture.awayTeamId) return null;

  const training = matches.filter(match =>
    match.season === ACTIVE_SEASON &&
    match.competitionKey === fixture.competitionKey &&
    match.homeTeamId !== match.awayTeamId &&
    isFinished(match)
  );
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

  let leagueHomeGoals = 0;
  let leagueAwayGoals = 0;
  for (const match of training) {
    const home = getTeam(match.homeTeamId).home;
    home.played += 1;
    home.goalsFor += match.homeScore as number;
    home.goalsAgainst += match.awayScore as number;

    const away = getTeam(match.awayTeamId).away;
    away.played += 1;
    away.goalsFor += match.awayScore as number;
    away.goalsAgainst += match.homeScore as number;

    leagueHomeGoals += match.homeScore as number;
    leagueAwayGoals += match.awayScore as number;
  }

  const leagueHomeRate = leagueHomeGoals / training.length;
  const leagueAwayRate = leagueAwayGoals / training.length;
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
      method: "venue-split-goals-v1",
      trainingMatches: training.length,
      leagueHomeGoalsPerMatch: Number(leagueHomeRate.toFixed(4)),
      leagueAwayGoalsPerMatch: Number(leagueAwayRate.toFixed(4)),
      minimumVenueMatches: MINIMUM_VENUE_MATCHES,
      home,
      away
    }
  };
}
