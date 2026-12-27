import { Client, Query, TablesDB } from "node-appwrite";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const season = "2026/27";
const pageSize = 100;
const finishedStatuses = new Set(["finished", "match finished", "played", "ft", "full time", "after extra time", "after penalties"]);

if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
console.log("READ_ONLY_COVERAGE_AUDIT: listRows only; no create/update/delete operations will be called.");

async function listAll(tableId) {
  const rows = [];
  let cursor = null;
  while (true) {
    const queries = [Query.equal("season", season), Query.limit(pageSize)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await db.listRows({ databaseId, tableId, queries });
    const batch = Array.isArray(page.rows) ? page.rows : [];
    rows.push(...batch);
    console.log("PAGE", JSON.stringify({ table: tableId, received: batch.length, accumulated: rows.length, total: page.total }));
    if (batch.length < pageSize) {
      if (Number.isInteger(page.total) && rows.length !== page.total) {
        throw new Error(`Pagination mismatch for ${tableId}: fetched ${rows.length}, total ${page.total}`);
      }
      break;
    }
    cursor = batch[batch.length - 1]?.$id;
    if (!cursor) throw new Error("Full page without $id cursor for " + tableId);
  }
  return rows;
}

const [matches, stats] = await Promise.all([
  listAll("matches"),
  listAll("team_match_stats")
]);

const normalize = value => String(value ?? "").normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isFinished = status => finishedStatuses.has(normalize(status));
const fullPeriods = new Set(["full", "all", "full match", "full time", "fulltime"]);
const fullStats = stats.filter(row => fullPeriods.has(normalize(row.period)));

const matchById = new Map();
const invalidMatches = [];
for (const match of matches) {
  if (!match.providerId || !match.homeTeamId || !match.awayTeamId) {
    invalidMatches.push({ rowId: match.$id, providerId: match.providerId ?? null, homeTeamId: match.homeTeamId ?? null, awayTeamId: match.awayTeamId ?? null });
    continue;
  }
  if (matchById.has(match.providerId)) {
    invalidMatches.push({ rowId: match.$id, providerId: match.providerId, issue: "duplicate_match_provider_id" });
    continue;
  }
  matchById.set(match.providerId, match);
}

const statusCounts = [...matchById.values()].reduce((counts, match) => { const status = normalize(match.status) || "(empty)"; counts[status] = (counts[status] ?? 0) + 1; return counts; }, {});\nconst finished = [...matchById.values()].filter(match => isFinished(match.status));
const statsByMatch = new Map();
const duplicateKeys = new Map();
const unexpectedStats = [];
for (const row of fullStats) {
  const matchId = String(row.matchId ?? "");
  const teamId = String(row.teamId ?? "");
  const key = matchId + "|" + teamId + "|" + normalize(row.period);
  duplicateKeys.set(key, (duplicateKeys.get(key) ?? 0) + 1);
  if (!statsByMatch.has(matchId)) statsByMatch.set(matchId, new Set());
  statsByMatch.get(matchId).add(teamId);
  const match = matchById.get(matchId);
  if (!match) {
    unexpectedStats.push({ matchId, teamId, issue: "stats_without_matching_2026_27_match" });
  } else if (teamId !== match.homeTeamId && teamId !== match.awayTeamId) {
    unexpectedStats.push({ matchId, teamId, issue: "team_not_home_or_away_for_match" });
  }
}

const missing = [];
let complete = 0;
let homeOnly = 0;
let awayOnly = 0;
let neither = 0;
for (const match of finished) {
  const teamSet = statsByMatch.get(match.providerId) ?? new Set();
  const hasHome = teamSet.has(match.homeTeamId);
  const hasAway = teamSet.has(match.awayTeamId);
  if (hasHome && hasAway) complete++;
  else {
    if (hasHome) homeOnly++;
    else if (hasAway) awayOnly++;
    else neither++;
    missing.push({
      matchId: match.providerId,
      competitionKey: match.competitionKey,
      kickoffAt: match.kickoffAt,
      status: match.status,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeStatsPresent: hasHome,
      awayStatsPresent: hasAway
    });
  }
}

const duplicateRows = [...duplicateKeys.entries()]
  .filter(([, count]) => count > 1)
  .map(([key, count]) => ({ key, count }));
const matchesWithStats = [...statsByMatch.keys()].filter(id => matchById.has(id)).length;
const unmatchedMatchStats = statsByMatch.size - matchesWithStats;
const report = {
  status: "success",
  mode: "read-only",
  season,
  matchesRead: matches.length,
  teamStatsRowsRead: stats.length,
  fullMatchTeamStatsRows: fullStats.length,
  statusCounts,\n  finishedMatches: finished.length,
  completeMatches: complete,
  completeCoveragePercent: finished.length ? Number((complete / finished.length * 100).toFixed(2)) : null,
  missingMatches: missing.length,
  homeOnly,
  awayOnly,
  neither,
  duplicateFullMatchKeys: duplicateRows.length,
  unexpectedStatsRows: unexpectedStats.length,
  invalidMatchRows: invalidMatches.length,
  unmatchedMatchIdsWithStats: unmatchedMatchStats
};
console.log("TEAM_STATS_COVERAGE_REPORT " + JSON.stringify(report, null, 2));\nif (finished.length === 0 && matches.length > 0) throw new Error("No finished matches were recognized; refusing to report coverage. Inspect statusCounts.");
if (missing.length) console.log("MISSING_TEAM_STATS_MATCHES " + JSON.stringify(missing));
if (duplicateRows.length) console.log("DUPLICATE_TEAM_STATS_KEYS " + JSON.stringify(duplicateRows));
if (unexpectedStats.length) console.log("UNEXPECTED_TEAM_STATS_ROWS " + JSON.stringify(unexpectedStats));
if (invalidMatches.length) console.log("INVALID_MATCH_ROWS " + JSON.stringify(invalidMatches));

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Football Lab — Team Match Stats Coverage Audit",
    "",
    "- Mode: READ ONLY — no database writes",
    "- Season: " + season,
    "- Matches read: " + matches.length,
    "- Team-stat rows read: " + stats.length,
    "- Full-match team-stat rows: " + fullStats.length,
    "- Finished matches: " + finished.length,
    "- Complete (home + away): " + complete,
    "- Coverage: " + (report.completeCoveragePercent ?? "n/a") + "%",
    "- Missing: " + missing.length + " (home only: " + homeOnly + "; away only: " + awayOnly + "; neither: " + neither + ")",
    "- Duplicate full-match keys: " + duplicateRows.length,
    "- Unexpected stats rows: " + unexpectedStats.length,
    "- Invalid match rows: " + invalidMatches.length,
    "- Stats for match IDs absent from the season match table: " + unmatchedMatchStats,
    "",
    "## Missing match coverage",
    "",
    missing.length
      ? "| Match ID | Competition | Kickoff | Home team | Away team | Home stats | Away stats |\n|---|---|---|---|---|---|---|\n" + missing.map(row => "| " + row.matchId + " | " + row.competitionKey + " | " + row.kickoffAt + " | " + row.homeTeamId + " | " + row.awayTeamId + " | " + (row.homeStatsPresent ? "Yes" : "No") + " | " + (row.awayStatsPresent ? "Yes" : "No") + " |").join("\n")
      : "No finished matches are missing either team's full-match statistics.",
    "",
    "## Duplicate keys",
    "",
    duplicateRows.length ? duplicateRows.map(row => "- " + row.key + " (" + row.count + ")").join("\n") : "None.",
    "",
    "## Unexpected rows",
    "",
    unexpectedStats.length ? unexpectedStats.map(row => "- " + JSON.stringify(row)).join("\n") : "None."
  ];
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
