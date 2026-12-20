import { Client, ID, Query, TablesDB } from "node-appwrite";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";
import { ALLOWED_COMPETITIONS, ACTIVE_SEASON, isAllowedCompetition, isQuarantinedCompetition, isQuarantinedMatchId } from "@/lib/competitions";

export const ROLE_LABELS = {
  owner: "football-lab-owner",
  admin: "football-lab-admin",
  analyst: "football-lab-analyst",
  viewer: "football-lab-viewer"
} as const;

export type FootballLabRole = keyof typeof ROLE_LABELS;

const TABLE_ENV: Record<string, string> = {
  competitions: "APPWRITE_TABLE_COMPETITIONS",
  seasons: "APPWRITE_TABLE_SEASONS",
  teams: "APPWRITE_TABLE_TEAMS",
  model_features: "APPWRITE_TABLE_MODEL_FEATURES",
  team_strength_ratings: "APPWRITE_TABLE_TEAM_STRENGTH_RATINGS",
  competition_teams: "APPWRITE_TABLE_COMPETITION_TEAMS",
  matches: "APPWRITE_TABLE_MATCHES",
  match_events: "APPWRITE_TABLE_MATCH_EVENTS",
  match_lineups: "APPWRITE_TABLE_LINEUPS",
  team_match_stats: "APPWRITE_TABLE_TEAM_STATS",
  shots: "APPWRITE_TABLE_SHOTS",
  standings: "APPWRITE_TABLE_STANDINGS",
  raw_api_responses: "APPWRITE_TABLE_RAW_RESPONSES",
  import_runs: "APPWRITE_TABLE_IMPORT_RUNS",
  data_quality_issues: "APPWRITE_TABLE_DATA_QUALITY",
  prediction_runs: "APPWRITE_TABLE_PREDICTIONS",
  team_season_stats: "APPWRITE_TABLE_TEAM_SEASON_STATS",
  match_period_stats: "APPWRITE_TABLE_MATCH_PERIOD_STATS",
  passing_networks: "APPWRITE_TABLE_PASSING_NETWORKS",
  match_advanced_metrics: "APPWRITE_TABLE_MATCH_ADVANCED_METRICS",
  live_match_snapshots: "APPWRITE_TABLE_LIVE_MATCH_SNAPSHOTS",
  import_checkpoints: "APPWRITE_TABLE_IMPORT_CHECKPOINTS",
  model_performance: "APPWRITE_TABLE_MODEL_PERFORMANCE"
};

const SCOPE_REQUIRED_TABLES = new Set([
  "competition_teams", "matches", "match_events", "match_lineups",
  "team_match_stats", "shots", "standings", "prediction_runs", "model_features", "team_strength_ratings", "model_performance",
  "team_season_stats", "match_period_stats", "passing_networks", "match_advanced_metrics", "live_match_snapshots"
]);

const ADMIN_ONLY_TABLES = new Set(["raw_api_responses", "import_runs", "data_quality_issues", "import_checkpoints"]);
const RESERVED_FIELDS = new Set(["$id", "$createdAt", "$updatedAt", "$permissions", "$databaseId", "$tableId"]);

export type AuthenticatedMember = {
  id: string;
  role: FootballLabRole;
};

export function getTablesDB() {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;

  if (!endpoint || !projectId || !apiKey || !databaseId) {
    throw new Error("Appwrite server configuration is incomplete.");
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  return { tablesDB: new TablesDB(client), databaseId };
}

export async function getAuthenticatedMember(): Promise<AuthenticatedMember | null> {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  if (!endpoint || !projectId || !process.env.APPWRITE_API_KEY) return null;

  try {
    const helpers = createNextServerHelpers({ endpoint, projectId });
    const user = await helpers.getLoggedInUser();
    if (!user) return null;
    const labels: string[] = Array.isArray(user.labels) ? user.labels : [];
    const role = (Object.entries(ROLE_LABELS) as [FootballLabRole, string][])
      .find(([, label]) => labels.includes(label))?.[0];
    return role ? { id: user.$id, role } : null;
  } catch {
    return null;
  }
}

export function resolveTableId(tableKey: string): string | null {
  const envName = TABLE_ENV[tableKey];
  if (!envName) return null;
  return process.env[envName] || (tableKey === "shots" ? "6b278fa8002bf933cb63" : tableKey);
}

export function canWrite(role: FootballLabRole): boolean {
  return role === "owner" || role === "admin";
}

export function validateRecordScope(tableKey: string, data: Record<string, unknown>) {
  const relatedMatchId = typeof data.providerId === "string" ? data.providerId :
    typeof data.matchId === "string" ? data.matchId :
    data.entityType === "match-endpoint" && typeof data.entityId === "string" ? data.entityId : null;
  if (relatedMatchId && isQuarantinedMatchId(relatedMatchId)) {
    throw new Error(`Provider match ${relatedMatchId} is explicitly excluded from production.`);
  }
  for (const field of RESERVED_FIELDS) {
    if (field in data) throw new Error(`The field ${field} is managed by Appwrite.`);
  }

  if (tableKey === "competitions") {
    if (typeof data.competitionKey !== "string" || !isAllowedCompetition(data.competitionKey)) {
      throw new Error("Competition record must use one of the 11 approved competition keys.");
    }
  }

  if (tableKey === "seasons" && data.seasonKey !== ACTIVE_SEASON) {
    throw new Error(`Only the ${ACTIVE_SEASON} season can be stored in production.`);
  }

  if (tableKey === "match_period_stats" && data.entityType !== "team") {
    throw new Error("Match period statistics are team-level only.");
  }
  if (tableKey === "match_advanced_metrics" && data.entityType !== "team" && data.entityType !== "match") {
    throw new Error("Advanced metrics must describe a team or the match, never an individual player.");
  }

  if (SCOPE_REQUIRED_TABLES.has(tableKey)) {
    if (typeof data.competitionKey === "string" && isQuarantinedCompetition(data.competitionKey)) {
      throw new Error(`Competition ${data.competitionKey} is quarantined pending official fixture reconciliation.`);
    }
    if (data.season !== ACTIVE_SEASON) {
      throw new Error(`Production records must have season set to ${ACTIVE_SEASON}.`);
    }
    if (typeof data.competitionKey !== "string" || !isAllowedCompetition(data.competitionKey)) {
      throw new Error("Production records must use one of the 11 approved competition keys.");
    }
  }

  if (typeof data.season === "string" && data.season !== ACTIVE_SEASON) {
    throw new Error(`Only ${ACTIVE_SEASON} production data is allowed.`);
  }
  if (typeof data.competitionKey === "string" && !isAllowedCompetition(data.competitionKey)) {
    throw new Error("Competition is outside Football Lab's approved production scope.");
  }
}

export function buildListQueries(tableKey: string, searchParams: URLSearchParams) {
  const queries: string[] = [];
  const season = searchParams.get("season");
  const competitionKey = searchParams.get("competitionKey");
  const limitValue = Number(searchParams.get("limit") || 25);
  const limit = Number.isFinite(limitValue) ? Math.min(100, Math.max(1, Math.floor(limitValue))) : 25;
  const cursor = searchParams.get("cursor");

  if (SCOPE_REQUIRED_TABLES.has(tableKey)) {
    if (season !== ACTIVE_SEASON || !competitionKey || !isAllowedCompetition(competitionKey)) {
      throw new Error("List this table with both season=2026/27 and an approved competitionKey filter.");
    }
  } else {
    if (season && season !== ACTIVE_SEASON) throw new Error("Only the 2026/27 season is available.");
    if (competitionKey && !isAllowedCompetition(competitionKey)) throw new Error("Competition is outside the approved scope.");
  }

  if (season) queries.push(Query.equal(tableKey === "seasons" ? "seasonKey" : "season", season));
  if (competitionKey) queries.push(Query.equal("competitionKey", competitionKey));
  queries.push(Query.limit(limit));
  if (cursor) queries.push(Query.cursorAfter(cursor));
  return queries;
}

export function auditData(action: string, tableKey: string, rowId: string, member: AuthenticatedMember) {
  console.info(JSON.stringify({
    event: "football_lab_data_mutation",
    action,
    table: tableKey,
    rowId,
    actorId: member.id,
    role: member.role,
    at: new Date().toISOString()
  }));
}

export { ALLOWED_COMPETITIONS, ID, Query, ADMIN_ONLY_TABLES };
