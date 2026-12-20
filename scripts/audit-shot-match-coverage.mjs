import { Client, Query, TablesDB } from "node-appwrite";
import { appendFileSync } from "node:fs";
const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9";
const databaseId = process.env.APPWRITE_DATABASE_ID, apiKey = process.env.APPWRITE_API_KEY;
const season = "2026/27", pageSize = 100, matchesTableId = "matches", shotsTableId = process.env.APPWRITE_TABLE_SHOTS || "6b278fa8002bf933cb63";
if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");
const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
const dbInfo = await db.get({ databaseId });
const norm = v => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const present = v => v !== null && v !== undefined && v !== "";
async function readAll(tableId) {
  const [cols, first] = await Promise.all([
    db.listColumns({ databaseId, tableId, queries: [Query.limit(100)] }),
    db.listRows({ databaseId, tableId, queries: [Query.limit(1)] })
  ]);
  if (!Number.isInteger(first.total)) throw new Error("No exact total for " + tableId);
  const rows = []; let cursor = null;
  while (true) {
    const queries = [Query.limit(pageSize)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await db.listRows({ databaseId, tableId, queries });
    if (!Array.isArray(page.rows)) throw new Error("Invalid page for " + tableId);
    rows.push(...page.rows);
    if (page.rows.length < pageSize) break;
    const last = page.rows[page.rows.length - 1];
    if (!last?.$id || last.$id === cursor) throw new Error("Pagination cursor failed for " + tableId);
    cursor = last.$id;
    if (rows.length > first.total + pageSize) throw new Error("Pagination exceeded total for " + tableId);
  }
  if (rows.length !== first.total) throw new Error("Incomplete scan for " + tableId + ": " + rows.length + "/" + first.total);
  return { rows, columns: cols.columns.map(c => c.key), total: first.total };
}
const [m, s] = await Promise.all([readAll(matchesTableId), readAll(shotsTableId)]);
const seasonField = m.columns.find(k => ["season","seasonName","season_name"].some(a => norm(a) === norm(k)));
if (!seasonField) throw new Error("Cannot safely scope to 2026/27: matches table has no recognized season column.");
const seasonMatches = m.rows.filter(r => String(r[seasonField] ?? "").trim() === season);
const idFields = ["$id", ...m.columns.filter(k => ["matchId","match_id","fixtureId","fixture_id","providerMatchId","provider_match_id","externalMatchId","external_match_id"].some(a => norm(a) === norm(k)))];
const shotMatchField = s.columns.find(k => ["matchId","match_id","fixtureId","fixture_id"].some(a => norm(a) === norm(k)));
if (!shotMatchField) throw new Error("Cannot find match reference field in shots table.");
const seasonIds = new Set();
for (const r of seasonMatches) for (const f of idFields) if (present(r[f])) seasonIds.add(String(r[f]));
const shotIds = new Set(); let shotsWithoutMatchId = 0;
for (const r of s.rows) { if (!present(r[shotMatchField])) shotsWithoutMatchId++; else shotIds.add(String(r[shotMatchField])); }
const coveredIds = [...shotIds].filter(id => seasonIds.has(id));
const unmatched = [...shotIds].filter(id => !seasonIds.has(id));
const missing = seasonMatches.filter(r => !idFields.some(f => present(r[f]) && shotIds.has(String(r[f]))));
const examples = missing.slice(0, 30).map(r => ({
  matchDocumentId: r.$id, matchId: r.matchId ?? r.match_id ?? null,
  providerMatchId: r.providerMatchId ?? r.provider_match_id ?? null,
  competitionKey: r.competitionKey ?? r.competition_key ?? null, season: r[seasonField]
}));
const result = {
  status: "success", mode: "read-only", season, database: dbInfo.name,
  tablesRead: [matchesTableId, shotsTableId], playerRelatedTablesRead: false,
  matchesTableRowsScanned: m.rows.length, shotsTableRowsScanned: s.rows.length,
  seasonField, seasonMatches: seasonMatches.length, shotsMatchReferenceField: shotMatchField,
  matchIdentifierFieldsUsed: idFields, distinctShotMatchReferences: shotIds.size,
  seasonMatchesWithShots: coveredIds.length, seasonMatchesWithoutShots: missing.length,
  seasonMatchCoveragePercent: seasonMatches.length ? Number((coveredIds.length / seasonMatches.length * 100).toFixed(2)) : 0,
  shotsWithoutMatchId, shotReferencesNotMatchedTo2026_27Matches: unmatched.length,
  unmatchedShotReferenceExamples: unmatched.slice(0, 20), matchesWithoutShotsExamples: examples,
  note: "Read-only comparison of matches and shots only. No player-related tables or records were accessed or modified."
};
console.log("SHOT_MATCH_COVERAGE_AUDIT " + JSON.stringify(result, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Football Lab — 2026/27 Shot Match Coverage Audit", "",
    "- Mode: READ ONLY — no database writes",
    "- Tables read: matches, shots only", "- Player-related tables read: No",
    "- 2026/27 matches: " + seasonMatches.length, "- Matches with shots: " + coveredIds.length,
    "- Matches without shots: " + missing.length, "- Match coverage: " + result.seasonMatchCoveragePercent + "%",
    "- Shot rows scanned: " + s.rows.length, "- Unmatched shot match references: " + unmatched.length, "",
    "## Matches without shots (first 30)", "",
    "| Match document ID | Match ID | Provider match ID | Competition |",
    "|---|---|---|---|",
    ...examples.map(r => "| " + r.matchDocumentId + " | " + (r.matchId ?? "—") + " | " + (r.providerMatchId ?? "—") + " | " + (r.competitionKey ?? "—") + " |")
  ];
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}
