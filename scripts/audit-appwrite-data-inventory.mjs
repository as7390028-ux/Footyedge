import { Client, Query, TablesDB } from "node-appwrite";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const season = "2026/27";

if (!databaseId || !apiKey) {
  throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");
}

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);

const dbInfo = await db.get({ databaseId });
console.log("DATABASE", JSON.stringify({ id: dbInfo.$id, name: dbInfo.name, season }));
console.log("READ_ONLY_AUDIT: no create/update/delete operations will be called.");

// Discover every table in the database instead of relying on a hard-coded list.
const tableList = await db.listTables({ databaseId, queries: [Query.limit(100)] });
if (!Array.isArray(tableList.tables) || !Number.isInteger(tableList.total)) {
  throw new Error("Appwrite did not return a verifiable table inventory.");
}
if (tableList.total !== tableList.tables.length) {
  throw new Error(
    "The database contains " + tableList.total + " tables, but only " +
    tableList.tables.length + " were returned. Refusing to publish an incomplete audit."
  );
}

const report = [];
for (const table of tableList.tables) {
  const tableId = table.$id;
  const [all, columnList] = await Promise.all([
    db.listRows({ databaseId, tableId, queries: [Query.limit(1)] }),
    db.listColumns({ databaseId, tableId, queries: [Query.limit(100)] })
  ]);

  if (!Number.isInteger(all.total)) {
    throw new Error("Appwrite did not return an exact total for " + tableId + ".");
  }

  const hasSeasonColumn = columnList.columns.some(column => column.key === "season");
  let seasonCount = null;
  if (hasSeasonColumn) {
    const scoped = await db.listRows({
      databaseId,
      tableId,
      queries: [Query.equal("season", season), Query.limit(1)]
    });
    if (!Number.isInteger(scoped.total)) {
      throw new Error("Appwrite did not return an exact 2026/27 total for " + tableId + ".");
    }
    seasonCount = scoped.total;
  }

  const row = {
    table: tableId,
    name: table.name ?? tableId,
    totalRecords: all.total,
    season2026_27Records: seasonCount,
    hasSeasonColumn,
    status: all.total > 0 ? "POPULATED" : "EMPTY"
  };
  report.push(row);
  console.log("TABLE_AUDIT " + JSON.stringify(row));
}

const populated = report.filter(row => row.totalRecords > 0).length;
const empty = report.length - populated;
const seasonScoped = report.filter(row => row.season2026_27Records !== null);
const scopedTotal = seasonScoped.reduce((sum, row) => sum + row.season2026_27Records, 0);
const result = {
  status: "success",
  mode: "read-only",
  databaseId,
  tablesDiscovered: tableList.total,
  tablesAudited: report.length,
  populatedTables: populated,
  emptyTables: empty,
  tablesWithSeasonColumn: seasonScoped.length,
  total2026_27RowsAcrossSeasonScopedTables: scopedTotal,
  tables: report
};

console.log("FINAL_AUDIT " + JSON.stringify(result, null, 2));

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Football Lab — Complete Appwrite Table Audit",
    "",
    "- Mode: READ ONLY — no database writes",
    "- Season filter: 2026/27 (only where a `season` column exists)",
    "- Database: " + dbInfo.name + " (" + databaseId + ")",
    "- Tables discovered and audited: " + report.length,
    "- Populated tables: " + populated,
    "- Empty tables: " + empty,
    "",
    "| Table | All records | 2026/27 records | Season column | Status |",
    "|---|---:|---:|---|---|",
    ...report.map(row =>
      "| " + row.table + " | " + row.totalRecords + " | " +
      (row.season2026_27Records === null ? "—" : row.season2026_27Records) +
      " | " + (row.hasSeasonColumn ? "Yes" : "No") + " | " + row.status + " |"
    )
  ];
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
