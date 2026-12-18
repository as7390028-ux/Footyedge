import fixtureExclusions from "./domestic-fixture-exclusions.json";

/**
 * The ONLY competitions permitted in Football Lab production.
 * The season is deliberately fixed to 2026/27.
 * Provider IDs must be mapped from verified PitchAPI responses; never guess IDs.
 */
export const ACTIVE_SEASON = "2026/27" as const;
export const ACTIVE_SEASON_START = "2026-07-01" as const;
export const ACTIVE_SEASON_END = "2027-06-30" as const;

export const ALLOWED_COMPETITIONS = [
  { key: "premier-league", name: "Premier League", country: "England", group: "top-five" },
  { key: "la-liga", name: "La Liga", country: "Spain", group: "top-five" },
  { key: "bundesliga", name: "Bundesliga", country: "Germany", group: "top-five" },
  { key: "serie-a", name: "Serie A", country: "Italy", group: "top-five" },
  { key: "ligue-1", name: "Ligue 1", country: "France", group: "top-five" },
  { key: "uefa-champions-league", name: "UEFA Champions League", country: "Europe", group: "uefa" },
  { key: "uefa-europa-league", name: "UEFA Europa League", country: "Europe", group: "uefa" },
  { key: "uefa-conference-league", name: "UEFA Conference League", country: "Europe", group: "uefa" },
  { key: "super-lig", name: "Süper Lig", country: "Türkiye", group: "additional" },
  { key: "eredivisie", name: "Eredivisie", country: "Netherlands", group: "additional" },
  { key: "saudi-pro-league", name: "Saudi Pro League", country: "Saudi Arabia", group: "additional" }
] as const;

export type AllowedCompetitionKey = typeof ALLOWED_COMPETITIONS[number]["key"];

/** Temporary fail-closed hold until official 2026/27 fixtures are reconciled. */
export const QUARANTINED_COMPETITIONS = ["super-lig", "saudi-pro-league"] as const;
const quarantinedKeys = new Set<string>(QUARANTINED_COMPETITIONS);

export function isQuarantinedCompetition(key: string): boolean {
  return quarantinedKeys.has(key);
}

const quarantinedMatchIds = new Set<string>([
  ...fixtureExclusions.competitions["super-lig"],
  ...fixtureExclusions.competitions["saudi-pro-league"]
]);

export function isQuarantinedMatchId(providerId: string): boolean {
  return quarantinedMatchIds.has(providerId);
}

const allowedKeys = new Set<string>(ALLOWED_COMPETITIONS.map((item) => item.key));

export function isAllowedCompetition(key: string): key is AllowedCompetitionKey {
  return allowedKeys.has(key);
}

export function isActiveSeason(season: string): boolean {
  return season === ACTIVE_SEASON;
}

/** Fail-closed guard for every ingestion job and server-side data query. */
export function assertProductionScope(competitionKey: string, season: string): void {
  if (!isAllowedCompetition(competitionKey)) {
    throw new Error(`Competition is outside Football Lab's approved scope: ${competitionKey}`);
  }
  if (!isActiveSeason(season)) {
    throw new Error(`Only ${ACTIVE_SEASON} data is allowed in production; received ${season}`);
  }
}
