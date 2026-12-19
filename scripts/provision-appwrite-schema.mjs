import { Client, TablesDB, Query } from "node-appwrite";

const auditOnly = process.env.APPWRITE_SCHEMA_AUDIT_ONLY === "true";
if (!auditOnly && process.env.CONFIRM_APPWRITE_SCHEMA_PROVISION !== "true") {
  throw new Error("Schema provisioning is disabled. Set CONFIRM_APPWRITE_SCHEMA_PROVISION=true only after explicit approval.");
}

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const apiKey = process.env.APPWRITE_API_KEY;
const databaseId = process.env.APPWRITE_DATABASE_ID || "football_lab";

if (!apiKey) throw new Error("Missing APPWRITE_API_KEY.");
const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);

const V = (key, size = 255) => ({ key, type: "varchar", size });
const T = (key) => ({ key, type: "longtext" });
const I = (key) => ({ key, type: "integer" });
const F = (key) => ({ key, type: "float" });
const B = (key) => ({ key, type: "boolean" });
const D = (key) => ({ key, type: "datetime" });

const schema = [
  { id:"competitions", name:"Competitions", columns:[V("competitionKey",80),V("providerId",100),V("name"),V("country"),V("gender",30),V("type",40),B("active")], indexes:[["uq_competition_key","unique",["competitionKey"]]] },
  { id:"seasons", name:"Seasons", columns:[V("seasonKey",30),D("startDate"),D("endDate"),B("active")], indexes:[["uq_season_key","unique",["seasonKey"]]] },
  { id:"teams", name:"Teams", columns:[V("providerId",100),V("name"),V("shortName",100),V("country"),V("logoUrl",1000),V("stadium"),V("provider"),D("sourceUpdatedAt")], indexes:[["uq_team_provider","unique",["provider","providerId"]],["ix_team_name","key",["name"]]] },
  { id:"players", name:"Players", columns:[V("providerId",100),V("fullName"),D("dateOfBirth"),V("nationality"),V("position",80),V("preferredFoot",20),V("photoUrl",1000),V("provider"),D("sourceUpdatedAt")], indexes:[["uq_player_provider","unique",["provider","providerId"]],["ix_player_name","key",["fullName"]]] },
  { id:"competition_teams", name:"Competition Teams", columns:[V("competitionKey",80),V("season",20),V("teamId",100),V("providerTeamId",100)], indexes:[["uq_comp_team_season","unique",["competitionKey","season","teamId"]]] },
  { id:"matches", name:"Matches", columns:[V("providerId",100),V("provider",40),V("competitionKey",80),V("season",20),V("homeTeamId",100),V("awayTeamId",100),D("kickoffAt"),V("status",40),I("homeScore"),I("awayScore"),V("venue"),V("referee"),I("attendance"),D("sourceUpdatedAt"),D("fetchedAt")], indexes:[["uq_match_provider","unique",["provider","providerId"]],["ix_match_scope_kickoff","key",["season","competitionKey","kickoffAt"]]] },
  { id:"match_events", name:"Match Events", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("providerEventId",100),V("type",60),I("minute"),I("extraMinute"),V("teamId",100),V("playerId",100),V("relatedPlayerId",100),F("x"),F("y"),T("payload")], indexes:[["uq_event_provider","unique",["matchId","providerEventId"]],["ix_events_match","key",["matchId"]]] },
  { id:"match_lineups", name:"Match Lineups", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("teamId",100),V("playerId",100),B("isStarting"),I("shirtNumber"),V("position",50),V("formation",30),V("lineupStatus",40),F("x"),F("y")], indexes:[["uq_lineup_player","unique",["matchId","teamId","playerId"]],["ix_lineups_match","key",["matchId"]]] },
  { id:"team_match_stats", name:"Team Match Stats", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("teamId",100),V("period",30),T("metrics"),V("metricSource",80),D("sourceUpdatedAt")], indexes:[["uq_team_stats_period","unique",["matchId","teamId","period"]],["ix_team_stats_match","key",["matchId"]]] },
  { id:"player_match_stats", name:"Player Match Stats", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("playerId",100),V("teamId",100),I("minutes"),T("metrics"),V("metricSource",80),D("sourceUpdatedAt")], indexes:[["uq_player_match_stats","unique",["matchId","playerId"]],["ix_player_stats_match","key",["matchId"]]] },
  { id:"shots", name:"Shots", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("providerShotId",100),V("teamId",100),V("playerId",100),F("x"),F("y"),F("xg"),F("xgot"),V("outcome",50),V("bodyPart",50),I("minute"),T("payload")], indexes:[["uq_shot_provider","unique",["matchId","providerShotId"]],["ix_shots_match","key",["matchId"]]] },
  { id:"standings", name:"Standings", columns:[V("competitionKey",80),V("season",20),V("teamId",100),V("tableGroup",80),I("rank"),I("played"),I("won"),I("drawn"),I("lost"),I("goalsFor"),I("goalsAgainst"),I("goalDifference"),I("points"),T("payload")], indexes:[["uq_standing_team","unique",["competitionKey","season","teamId","tableGroup"]]] },
  { id:"raw_api_responses", name:"Raw API Responses", columns:[V("provider",40),V("endpoint",500),T("params"),T("response"),D("fetchedAt"),V("entityType",80),V("entityId",100),V("contentHash",128)], indexes:[["ix_raw_endpoint_fetched","key",["endpoint","fetchedAt"]]] },
  { id:"import_runs", name:"Import Runs", columns:[V("jobName",100),V("status",40),I("requestsUsed"),I("inserted"),I("updated"),I("skipped"),I("errors"),D("startedAt"),D("finishedAt"),T("details")], indexes:[["ix_import_started","key",["startedAt"]]] },
  { id:"data_quality_issues", name:"Data Quality Issues", columns:[V("entityType",80),V("entityId",100),V("field",100),V("issueType",80),T("details"),V("competitionKey",80),V("season",20),D("detectedAt"),B("resolved")], indexes:[["ix_quality_entity","key",["entityType","entityId"]],["ix_quality_scope","key",["season","competitionKey"]]] },
  { id:"prediction_runs", name:"Prediction Runs", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("modelName",100),V("modelVersion",80),T("probabilities"),T("expectedGoals"),T("featureSnapshot"),D("generatedAt"),V("methodology",100)], indexes:[["ix_prediction_match","key",["matchId"]],["ix_prediction_scope","key",["season","competitionKey"]]] },

  // Season-level aggregates are derived from validated 2026/27 match records, never mixed with history.
  { id:"team_season_stats", name:"Team Season Stats", columns:[V("competitionKey",80),V("season",20),V("teamId",100),T("metrics"),V("metricSource",80),V("metricVersion",80),D("calculatedAt"),D("sourceUpdatedAt")], indexes:[[ "uq_team_season_stats", "unique", ["competitionKey","season","teamId"] ],[ "ix_team_season_scope", "key", ["season","competitionKey"] ]] },
  { id:"player_season_stats", name:"Player Season Stats", columns:[V("competitionKey",80),V("season",20),V("playerId",100),V("teamId",100),T("metrics"),V("metricSource",80),V("metricVersion",80),D("calculatedAt"),D("sourceUpdatedAt")], indexes:[[ "uq_player_season_stats", "unique", ["competitionKey","season","playerId"] ],[ "ix_player_season_scope", "key", ["season","competitionKey"] ]] },
  // Period rows support first half, second half and any provider-defined segment without inventing values.
  { id:"match_period_stats", name:"Match Period Stats", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("entityType",20),V("entityId",100),V("period",40),T("metrics"),V("metricSource",80),D("sourceUpdatedAt")], indexes:[[ "uq_match_period_entity", "unique", ["matchId","entityType","entityId","period"] ],[ "ix_period_match", "key", ["matchId"] ]] },
  { id:"player_physical_stats", name:"Player Physical Stats", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("playerId",100),V("teamId",100),V("period",40),T("metrics"),V("metricSource",80),D("sourceUpdatedAt")], indexes:[[ "uq_player_physical_period", "unique", ["matchId","playerId","period"] ],[ "ix_physical_scope", "key", ["season","competitionKey"] ]] },
  { id:"player_heatmap_cells", name:"Player Heatmap Cells", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("playerId",100),V("teamId",100),I("cellIndex"),F("x"),F("y"),F("intensity"),T("payload"),V("metricSource",80)], indexes:[[ "uq_heatmap_cell", "unique", ["matchId","playerId","cellIndex"] ],[ "ix_heatmap_match", "key", ["matchId"] ]] },
  { id:"passing_networks", name:"Passing Networks", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("teamId",100),T("nodes"),T("edges"),T("metrics"),V("metricSource",80),D("sourceUpdatedAt")], indexes:[[ "uq_passing_network_team", "unique", ["matchId","teamId"] ],[ "ix_network_scope", "key", ["season","competitionKey"] ]] },
  { id:"player_action_stats", name:"Player Action Stats", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("playerId",100),V("teamId",100),V("actionType",80),T("metrics"),V("metricSource",80),V("metricVersion",80),D("sourceUpdatedAt")], indexes:[[ "uq_player_action_type", "unique", ["matchId","playerId","actionType"] ],[ "ix_actions_scope", "key", ["season","competitionKey"] ]] },
  { id:"match_advanced_metrics", name:"Match Advanced Metrics", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("entityType",30),V("entityId",100),V("metricGroup",80),T("metrics"),V("metricSource",80),V("metricVersion",80),D("sourceUpdatedAt")], indexes:[[ "uq_advanced_metric_group", "unique", ["matchId","entityType","entityId","metricGroup"] ],[ "ix_advanced_scope", "key", ["season","competitionKey"] ]] },
  { id:"live_match_snapshots", name:"Live Match Snapshots", columns:[V("competitionKey",80),V("season",20),V("matchId",100),V("providerSnapshotId",100),D("capturedAt"),V("matchStatus",40),T("scoreState"),T("metrics"),T("eventsState"),V("metricSource",80)], indexes:[[ "uq_live_snapshot", "unique", ["matchId","providerSnapshotId"] ],[ "ix_live_captured", "key", ["capturedAt"] ]] },
  { id:"import_checkpoints", name:"Import Checkpoints", columns:[V("jobName",100),V("season",20),V("competitionKey",80),V("matchId",100),V("endpoint",120),V("fetchStatus",30),V("projectionStatus",30),I("attempts"),T("lastError"),D("fetchedAt"),D("projectedAt"),D("updatedAt")], indexes:[[ "uq_import_checkpoint", "unique", ["jobName","season","competitionKey","matchId","endpoint"] ],[ "ix_checkpoint_status", "key", ["jobName","fetchStatus","projectionStatus"] ]] },
  { id:"model_performance", name:"Model Performance", columns:[V("competitionKey",80),V("season",20),V("modelName",100),V("modelVersion",80),V("evaluationWindow",80),I("sampleSize"),T("metrics"),T("calibration"),V("evaluationMethod",100),D("evaluatedAt")], indexes:[[ "uq_model_eval", "unique", ["competitionKey","season","modelName","modelVersion","evaluationWindow"] ],[ "ix_model_eval_scope", "key", ["season","competitionKey"] ]] },

];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function waitForAvailable(read, label) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const resource = await read();
    // Some TablesDB SDK responses omit status on successful GETs.
    // A returned resource with an ID is already readable and can be used safely.
    if (resource.status === "available" || (!resource.status && resource.$id)) return resource;
    if (resource.status === "failed") throw new Error(label + " entered failed status.");
    await sleep(1500);
  }
  throw new Error("Timed out waiting for " + label + " to become available.");
}
async function listAll(listFn) {
  const result = await listFn([Query.limit(100)]);
  return result;
}
async function ensureColumn(databaseId, tableId, column) {
  const existing = await listAll((queries) => db.listColumns({ databaseId, tableId, queries }));
  const found = existing.columns.find(item => item.key === column.key);
  if (found) {
    // Appwrite may report float columns as "double" in schema responses.
    // Both names represent the TablesDB floating-point column/API type.
    const existingType = found.type === "double" ? "float" : found.type;
    if (existingType !== column.type) {
      throw new Error(tableId + "." + column.key + " exists as " + found.type + "; expected " + column.type + ". No changes made.");
    }
    if (found.type !== column.type) {
      console.log("  Compatible existing column:", column.key, "(" + found.type + " -> " + column.type + ")");
    }
    return false;
  }
  const common = { databaseId, tableId, key: column.key, required: false };
  if (column.type === "varchar") await db.createVarcharColumn({ ...common, size: column.size });
  else if (column.type === "longtext") await db.createLongtextColumn(common);
  else if (column.type === "integer") await db.createIntegerColumn(common);
  else if (column.type === "float") await db.createFloatColumn(common);
  else if (column.type === "boolean") await db.createBooleanColumn(common);
  else if (column.type === "datetime") await db.createDatetimeColumn(common);
  else throw new Error("Unsupported column type: " + column.type);
  await waitForAvailable(
    async () => (await db.getColumn({ databaseId, tableId, key: column.key })),
    tableId + "." + column.key
  );
  return true;
}

const database = await db.get({ databaseId });
console.log("Connected to Appwrite database:", database.name, "(" + database.$id + ")");
const tableList = await listAll((queries) => db.listTables({ databaseId, queries }));
let createdTables = 0, createdColumns = 0, createdIndexes = 0;
const audit = { missingTables: [], missingColumns: [], columnTypeMismatches: [], missingIndexes: [], indexMismatches: [] };
for (const spec of schema) {
  const existing = tableList.tables.find(item => item.$id === spec.id);
  if (auditOnly) {
    if (!existing) {
      audit.missingTables.push(spec.id);
      console.log("MISSING TABLE:", spec.id);
      continue;
    }
    const columnList = await listAll((queries) => db.listColumns({ databaseId, tableId: spec.id, queries }));
    const columnsByKey = new Map(columnList.columns.map(item => [item.key, item]));
    for (const expected of spec.columns) {
      const actual = columnsByKey.get(expected.key);
      if (!actual) {
        audit.missingColumns.push(spec.id + "." + expected.key);
        console.log("MISSING COLUMN:", spec.id + "." + expected.key, "expected type:", expected.type);
        continue;
      }
      const actualType = actual.type === "double" ? "float" : actual.type;
      if (actualType !== expected.type) {
        audit.columnTypeMismatches.push({ table: spec.id, column: expected.key, actual: actual.type, expected: expected.type });
        console.log("COLUMN TYPE MISMATCH:", spec.id + "." + expected.key, "actual:", actual.type, "expected:", expected.type);
      }
    }
    const indexList = await listAll((queries) => db.listIndexes({ databaseId, tableId: spec.id, queries }));
    const indexesByKey = new Map(indexList.indexes.map(item => [item.key, item]));
    for (const [key, type, columns] of spec.indexes) {
      const actual = indexesByKey.get(key);
      if (!actual) {
        audit.missingIndexes.push(spec.id + "." + key);
        console.log("MISSING INDEX:", spec.id + "." + key);
        continue;
      }
      const actualColumns = Array.isArray(actual.columns) ? actual.columns : [];
      if (actual.type !== type || JSON.stringify(actualColumns) !== JSON.stringify(columns)) {
        audit.indexMismatches.push({ table: spec.id, index: key, actualType: actual.type, expectedType: type, actualColumns, expectedColumns: columns });
        console.log("INDEX MISMATCH:", spec.id + "." + key, JSON.stringify({ actualType: actual.type, expectedType: type, actualColumns, expectedColumns: columns }));
      }
    }
    console.log("Audited existing table:", spec.id);
    continue;
  }
  if (existing) {
    // Reconcile schema additively: preserve the table and all existing rows.
    console.log("Preserving existing table and checking schema:", spec.id);
  } else {
    await db.createTable({ databaseId, tableId: spec.id, name: spec.name, permissions: [] });
    createdTables++;
    console.log("Created missing table:", spec.id);
    await waitForAvailable(
      async () => db.getTable({ databaseId, tableId: spec.id }),
      "table " + spec.id
    );
  }

  // Add only missing columns. Existing columns with incompatible types stop the
  // run rather than being altered or deleted.
  for (const column of spec.columns) {
    if (await ensureColumn(databaseId, spec.id, column)) {
      createdColumns++;
      console.log("  Created column:", column.key);
    }
  }

  // Add only missing indexes. Never replace or delete an existing index.
  const indexList = await listAll((queries) => db.listIndexes({ databaseId, tableId: spec.id, queries }));
  const indexesByKey = new Map(indexList.indexes.map(index => [index.key, index]));
  for (const [key, type, columns] of spec.indexes) {
    const found = indexesByKey.get(key);
    if (found) {
      const actualColumns = Array.isArray(found.columns) ? found.columns : [];
      if (found.type !== type || JSON.stringify(actualColumns) !== JSON.stringify(columns)) {
        throw new Error("Existing index mismatch at " + spec.id + "." + key + "; refusing to modify it.");
      }
      continue;
    }
    await db.createIndex({ databaseId, tableId: spec.id, key, type, columns });
    await waitForAvailable(
      async () => db.getIndex({ databaseId, tableId: spec.id, key }),
      "index " + spec.id + "." + key
    );
    createdIndexes++;
    console.log("  Created index:", key);
  }
}
if (auditOnly) {
  const issueCount = audit.missingTables.length + audit.missingColumns.length + audit.columnTypeMismatches.length + audit.missingIndexes.length + audit.indexMismatches.length;
  console.log(JSON.stringify({ status: issueCount ? "audit_completed_with_issues" : "audit_passed", mode: "read-only", databaseId, expectedTables: schema.length, detectedTables: tableList.tables.length, ...audit }, null, 2));
} else {
  console.log(JSON.stringify({ status:"success", databaseId, tables: schema.length, createdTables, createdColumns, createdIndexes, permissions:"No table-level public permissions granted" }, null, 2));
}
