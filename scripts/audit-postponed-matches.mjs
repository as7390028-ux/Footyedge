import { Client, Query, TablesDB } from "node-appwrite";

const envValue = name => String(process.env[name] ?? "").trim().replace(/^\\\\+/, "");
const endpoint = envValue("APPWRITE_ENDPOINT");
const projectId = envValue("APPWRITE_PROJECT_ID");
const apiKey = envValue("APPWRITE_API_KEY");
const databaseId = envValue("APPWRITE_DATABASE_ID");
const pageSize = 100;

if (!endpoint || !projectId || !apiKey || !databaseId) {
  throw new Error("Missing Appwrite configuration; check repository variables and secrets.");
}

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
const matches = [];
let offset = 0;
let totalRowsRead = 0;

while (true) {
  const page = await db.listRows({
    databaseId,
    tableId: "matches",
    queries: [Query.limit(pageSize), Query.offset(offset)]
  });
  const rows = Array.isArray(page.rows) ? page.rows : [];
  totalRowsRead += rows.length;
  for (const row of rows) {
    const status = String(row.status ?? "").normalize("NFKD")
      .replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
    if (status.includes("postponed")) {
      matches.push({
        rowId: row.$id,
        providerId: row.providerId ?? null,
        competitionKey: row.competitionKey ?? null,
        season: row.season ?? null,
        kickoffAt: row.kickoffAt ?? null,
        status: row.status ?? null,
        homeTeamId: row.homeTeamId ?? null,
        awayTeamId: row.awayTeamId ?? null
      });
    }
  }
  if (rows.length < pageSize) break;
  offset += rows.length;
  if (offset > 100000) throw new Error("Safety stop: unexpectedly large matches table.");
}

console.log(JSON.stringify({
  mode: "READ_ONLY_AUDIT",
  databaseId,
  table: "matches",
  totalRowsRead,
  postponedMatchCount: matches.length,
  postponedMatches: matches,
  deletionPerformed: false
}, null, 2));
