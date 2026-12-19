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
  ["competitions", false], ["seasons", true], ["teams", false],
  ["competition_teams", true], ["matches", true], ["match_events", true],
  ["match_lineups", true], ["team_match_stats", true], ["shots", true],
  ["standings", true], ["team_season_stats", true], ["match_period_stats", true],
  ["passing_networks", true], ["match_advanced_metrics", true], ["prediction_runs", true],
  ["model_performance", true], ["live_match_snapshots", true], ["raw_api_responses", false],
  ["import_runs", false], ["data_quality_issues", true], ["import_checkpoints", true]
];

const dbInfo = await db.get({ databaseId });
console.log("DATABASE", JSON.stringify({ id: dbInfo.$id, name: dbInfo.name, season }));
console.log("READ_ONLY_AUDIT: no create/update/delete operations will be called.");
const report = [];
for (const [tableId, hasSeason] of tables) {
  const all = await db.listRows({ databaseId, tableId, queries: [Query.limit(1)] });
  if (!Number.isInteger(all.total)) throw new Error("Appwrite did not return an exact total for " + tableId + "; refusing to report an estimated count.");
  let seasonCount = null;
  if (hasSeason) {
    const scoped = await db.listRows({
      databaseId, tableId,
      queries: [Query.equal("season", season), Query.limit(1)]
    });
    if (!Number.isInteger(scoped.total)) throw new Error("Appwrite did not return an exact season total for " + tableId + ".");
    seasonCount = scoped.total;
  }
  const row = { table: tableId, totalRecords: all.total, season2026_27Records: seasonCount, status: all.total ? "POPULATED" : "EMPTY" };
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
    "- Season filter: " + season,
    "- Database: " + dbInfo.name + " (" + databaseId + ")",
    "- Tables checked: " + report.length,
    "- Populated tables: " + populated,
    "- Empty tables: " + empty,
    "",
    "| Table | All records | 2026/27 records | Status |",
    "|---|---:|---:|---|",
    ...report.map(x => "| " + x.table + " | " + x.totalRecords + " | " + (x.season2026_27Records === null ? "—" : x.season2026_27Records) + " | " + x.status + " |")
  ];
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
