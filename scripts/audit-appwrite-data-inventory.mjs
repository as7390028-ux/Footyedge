import { Client, Query, TablesDB } from "node-appwrite";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const season = "2026/27";

if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
const tables = [
  "competitions", "seasons", "teams", "competition_teams", "matches",
  "match_events", "match_lineups", "team_match_stats", "shots", "standings",
  "team_season_stats", "match_period_stats", "passing_networks",
  "match_advanced_metrics", "prediction_runs", "model_performance",
  "live_match_snapshots", "raw_api_responses", "import_runs",
  "data_quality_issues", "import_checkpoints"
];

const dbInfo = await db.get({ databaseId });
console.log("DATABASE", JSON.stringify({ id: dbInfo.$id, name: dbInfo.name, season }));
console.log("READ_ONLY_AUDIT: no create/update/delete operations will be called.");
const report = [];
for (const tableId of tables) {
  const [all, columnList] = await Promise.all([
    db.listRows({ databaseId, tableId, queries: [Query.limit(1)] }),
    db.listColumns({ databaseId, tableId, queries: [Query.limit(100)] })
  ]);
  if (!Number.isInteger(all.total)) throw new Error("Appwrite did not return an exact total for " + tableId + "; refusing to report an estimated count.");
  const hasSeasonColumn = columnList.columns.some(column => column.key === "season");
  let seasonCount = null;
  if (hasSeasonColumn) {
    const scoped = await db.listRows({
      databaseId, tableId,
      queries: [Query.equal("season", season), Query.limit(1)]
    });
    if (!Number.isInteger(scoped.total)) throw new Error("Appwrite did not return an exact season total for " + tableId + ".");
    seasonCount = scoped.total;
  }
  const row = {
    table: tableId,
    totalRecords: all.total,
    season2026_27Records: seasonCount,
    hasSeasonColumn,
    status: all.total ? "POPULATED" : "EMPTY"
  };
  report.push(row);
  console.log("TABLE_AUDIT " + JSON.stringify(row));
}
const populated = report.filter(x => x.totalRecords > 0).length;
const empty = report.length - populated;
const scopedTotal = report.reduce((n, x) => n + (x.season2026_27Records ?? 0), 0);
const result = { status: "success", mode: "read-only", databaseId, tablesAudited: report.length, populatedTables: populated, emptyTables: empty, total2026_27RowsAcrossSeasonScopedTables: scopedTotal, tables: report };
console.log("FINAL_AUDIT " + JSON.stringify(result, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Football Lab — Existing Appwrite Data Audit",
    "",
    "- Mode: READ ONLY — no database writes",
    "- Season filter: " + season + " (only where a season column exists)",
    "- Database: " + dbInfo.name + " (" + databaseId + ")",
    "- Tables checked: " + report.length,
    "- Populated tables: " + populated,
    "- Empty tables: " + empty,
    "",
    "| Table | All records | 2026/27 records | Season column | Status |",
    "|---|---:|---:|---|---|",
    ...report.map(x => "| " + x.table + " | " + x.totalRecords + " | " + (x.season2026_27Records === null ? "—" : x.season2026_27Records) + " | " + (x.hasSeasonColumn ? "Yes" : "No") + " | " + x.status + " |")
  ];
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
