import { Client, TablesDB, Query } from "node-appwrite";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";

const TABLES = [
  "competitions", "seasons", "teams", "players", "competition_teams",
  "matches", "match_events", "match_lineups", "team_match_stats",
  "player_match_stats", "shots", "standings", "raw_api_responses",
  "import_runs", "data_quality_issues", "prediction_runs", "team_season_stats",
  "player_season_stats", "match_period_stats", "player_physical_stats",
  "player_heatmap_cells", "passing_networks", "player_action_stats",
  "match_advanced_metrics", "live_match_snapshots", "import_checkpoints",
  "model_performance"
];

const endpoint = process.env.APPWRITE_ENDPOINT;
const projectId = process.env.APPWRITE_PROJECT_ID;
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const pageSize = Math.min(100, Math.max(1, Number(process.env.EXPORT_PAGE_SIZE || 100)));
const outputDir = process.env.EXPORT_DIR || "appwrite-export";

if (!endpoint || !projectId || !databaseId || !apiKey) {
  throw new Error("Missing APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");
}
if (!Number.isInteger(pageSize)) throw new Error("EXPORT_PAGE_SIZE must be an integer.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tablesDb = new TablesDB(client);
mkdirSync(outputDir, { recursive: true });

const manifest = {
  exportedAt: new Date().toISOString(),
  databaseId,
  projectId,
  mode: "read-only",
  seasonFilter: null,
  tableCountExpected: TABLES.length,
  tables: []
};

async function exportTable(tableId) {
  console.log(`EXPORT_TABLE_START ${tableId}`);
  const outPath = join(outputDir, `${tableId}.json`);
  const output = createWriteStream(outPath, { encoding: "utf8" });
  output.write("[");
  let total = 0;
  let pages = 0;
  let cursor = null;

  try {
    while (true) {
      const queries = [Query.limit(pageSize)];
      if (cursor) queries.push(Query.cursorAfter(cursor));
      const response = await tablesDb.listRows({ databaseId, tableId, queries });
      const rows = response.rows || [];
      pages++;

      for (const row of rows) {
        if (total > 0) output.write(",");
        if (!output.write(JSON.stringify(row))) await once(output, "drain");
        total++;
      }

      console.log(`EXPORT_PAGE table=${tableId} page=${pages} rows=${rows.length} total=${total}`);
      if (rows.length < pageSize) break;
      const last = rows[rows.length - 1];
      if (!last?.$id || last.$id === cursor) {
        throw new Error(`Pagination cursor did not advance for table ${tableId}.`);
      }
      cursor = last.$id;
    }

    output.write("]");
    output.end();
    await once(output, "finish");
    const result = { tableId, rows: total, pages, file: `${tableId}.json`, status: "exported" };
    console.log("EXPORT_TABLE_DONE " + JSON.stringify(result));
    return result;
  } catch (error) {
    output.destroy();
    throw new Error(`Failed exporting ${tableId} after ${total} rows: ${error.message}`);
  }
}

try {
  // Verify the configured database and ensure the requested table set exists.
  await tablesDb.get({ databaseId });
  const tableResponse = await tablesDb.listTables({ databaseId, queries: [Query.limit(100)] });
  const found = new Set((tableResponse.tables || []).map(table => table.$id));
  const missing = TABLES.filter(tableId => !found.has(tableId));
  if (missing.length) {
    throw new Error("Expected tables missing from database: " + missing.join(", "));
  }

  for (const tableId of TABLES) {
    manifest.tables.push(await exportTable(tableId));
  }

  manifest.totalRows = manifest.tables.reduce((sum, table) => sum + table.rows, 0);
  manifest.status = "success";
  writeFileSync(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log("EXPORT_COMPLETE " + JSON.stringify({
    status: manifest.status,
    tables: manifest.tables.length,
    totalRows: manifest.totalRows,
    outputDir
  }));
} catch (error) {
  manifest.status = "failed";
  manifest.error = error.message;
  writeFileSync(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.error("EXPORT_FAILED " + error.stack);
  process.exitCode = 1;
}
