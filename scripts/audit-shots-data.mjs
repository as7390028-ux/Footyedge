import { Client, Query, TablesDB } from "node-appwrite";
import { appendFileSync } from "node:fs";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const tableId = process.env.APPWRITE_TABLE_SHOTS || "6b278fa8002bf933cb63";
const pageSize = 100;

if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
const dbInfo = await db.get({ databaseId });
const [table, columnList, initial] = await Promise.all([
  db.getTable({ databaseId, tableId }),
  db.listColumns({ databaseId, tableId, queries: [Query.limit(100)] }),
  db.listRows({ databaseId, tableId, queries: [Query.limit(1)] })
]);

if (!Number.isInteger(initial.total)) throw new Error("Appwrite did not return a numeric shots row total.");
const columns = columnList.columns.map(c => c.key);
const rows = [];
const seenRowIds = new Set();
let cursor = null;
let page = 0;
const maxPages = 100000;

while (true) {
  const queries = [Query.limit(pageSize), Query.orderAsc("$id")];
  if (cursor) queries.push(Query.cursorAfter(cursor));
  const result = await db.listRows({ databaseId, tableId, queries });
  if (!Array.isArray(result.rows)) throw new Error("Invalid shots page response.");
  if (result.rows.length === 0) break;

  for (const row of result.rows) {
    if (!row?.$id) throw new Error("A shots row has no Appwrite document ID; aborting audit.");
    if (seenRowIds.has(row.$id)) {
      throw new Error("Pagination returned a duplicate row ID (" + row.$id + "); aborting to avoid an inaccurate audit.");
    }
    seenRowIds.add(row.$id);
    rows.push(row);
  }

  page++;
  const last = result.rows[result.rows.length - 1];
  if (last.$id === cursor) throw new Error("Pagination cursor did not advance.");
  cursor = last.$id;

  if (page > maxPages) throw new Error("Pagination safety limit reached; aborting audit.");
  if (result.rows.length < pageSize) break;
}

// Appwrite's reported total can change while a read-only scan is in progress.
// The complete, de-duplicated cursor scan is the authoritative scanned count.

const normalized = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases = {
  matchId: ["match_id", "matchId", "fixture_id", "fixtureId", "match"],
  xg: ["xg", "expected_goals", "expectedGoals"],
  xgot: ["xgot", "xg_on_target", "xgOnTarget", "expected_goals_on_target"],
  x: ["x", "x_coordinate", "xCoordinate", "location_x", "locationX", "end_x", "endX"],
  y: ["y", "y_coordinate", "yCoordinate", "location_y", "locationY", "end_y", "endY"],
  outcome: ["outcome", "shot_outcome", "shotOutcome", "result"],
  playerId: ["player_id", "playerId", "athlete_id", "athleteId"]
};
const fieldFor = names => columns.find(key => names.some(name => normalized(key) === normalized(name)));
const fields = Object.fromEntries(Object.entries(aliases).map(([name, names]) => [name, fieldFor(names)]));
const present = value => value !== null && value !== undefined && value !== "";
const numeric = value => present(value) && Number.isFinite(Number(value));
const coverage = {};
for (const [name, key] of Object.entries(fields)) {
  coverage[name] = {
    field: key ?? null,
    populated: key ? rows.filter(row => present(row[key])).length : null,
    numeric: key ? rows.filter(row => numeric(row[key])).length : null
  };
}

const distinctMatches = new Set();
const missingMatchId = [];
const duplicateShotIds = new Map();
const shotIdField = columns.find(key => ["shot_id", "shotId", "provider_shot_id", "providerShotId"].some(a => normalized(key) === normalized(a)));
for (const row of rows) {
  const matchValue = fields.matchId ? row[fields.matchId] : null;
  if (present(matchValue)) distinctMatches.add(String(matchValue));
  else missingMatchId.push(row.$id);
  if (shotIdField && present(row[shotIdField])) {
    const id = String(row[shotIdField]);
    duplicateShotIds.set(id, (duplicateShotIds.get(id) ?? 0) + 1);
  }
}
const duplicates = [...duplicateShotIds.entries()].filter(([, count]) => count > 1);
const result = {
  status: "success",
  mode: "read-only",
  season: "2026/27",
  database: dbInfo.name,
  table: table.name ?? tableId,
  tableId,
  totalRowsReportedAtStart: initial.total,
  rowsScanned: rows.length,
  pagesScanned: page,
  columns,
  detectedFields: fields,
  fieldCoverage: coverage,
  distinctMatchesWithShots: distinctMatches.size,
  rowsMissingMatchId: missingMatchId.length,
  shotIdentifierField: shotIdField ?? null,
  duplicateShotIdentifiers: duplicates.length,
  duplicateShotIdentifierExamples: duplicates.slice(0, 10),
  note: "Player-related tables were not read or modified. This audit reports the shots table only; xG/xGOT coverage depends on the detected schema fields."
};
console.log("SHOT_AUDIT " + JSON.stringify(result, null, 2));

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Football Lab — Shot Data Audit",
    "",
    "- Mode: READ ONLY — no database writes",
    "- Table: `shots`",
    "- Rows reported at start / scanned: " + initial.total + " / " + rows.length,
    "- Distinct matches with shots: " + distinctMatches.size,
    "- Rows missing match ID: " + missingMatchId.length,
    "- Duplicate shot identifiers: " + duplicates.length,
    "",
    "| Metric | Detected field | Populated | Numeric |",
    "|---|---|---:|---:|",
    ...Object.entries(coverage).map(([name, value]) =>
      "| " + name + " | " + (value.field ?? "NOT FOUND") + " | " +
      (value.populated ?? "—") + " | " + (value.numeric ?? "—") + " |"
    ),
    "",
    "## Schema columns",
    "",
    columns.map(key => "- `" + key + "`").join("\n")
  ];
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
