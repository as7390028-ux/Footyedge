import { Client, Query, TablesDB } from "node-appwrite";

const endpoint = String(process.env.APPWRITE_ENDPOINT || "").trim();
const project = String(process.env.APPWRITE_PROJECT_ID || "").trim();
const databaseId = String(process.env.APPWRITE_DATABASE_ID || "").trim();
const apiKey = String(process.env.APPWRITE_API_KEY || "").trim();
if (!endpoint || !project || !databaseId || !apiKey) {
  throw new Error("Missing Appwrite server configuration.");
}

const client = new Client().setEndpoint(endpoint).setProject(project).setKey(apiKey);
const db = new TablesDB(client);
const tableId = "raw_api_responses";
const rows = [];
let cursor = null;

while (true) {
  const queries = [Query.limit(100)];
  if (cursor) queries.push(Query.cursorAfter(cursor));
  const page = await db.listRows({ databaseId, tableId, queries });
  const batch = Array.isArray(page.rows) ? page.rows : [];
  rows.push(...batch);
  if (batch.length < 100) break;
  cursor = batch[batch.length - 1].$id;
  if (!cursor) throw new Error("Appwrite pagination returned a full page without a cursor.");
}

const shotRows = rows.filter(row =>
  String(row.provider || "").toLowerCase() === "pitchapi" &&
  /(?:^|\\/)shots(?:\\?|$)/i.test(String(row.endpoint || ""))
);
const matches = new Map();
let malformed = 0;
let errors = 0;
let empty = 0;
let nonEmpty = 0;
let totalShots = 0;
const examples = [];

function getShotItems(response) {
  const root = response?.data ?? response;
  const items = [];
  const add = value => { if (Array.isArray(value)) items.push(...value); };
  add(root?.shots);
  if (Array.isArray(root?.periods)) {
    for (const period of root.periods) {
      if (Array.isArray(period)) add(period);
      else add(period?.shots);
    }
  }
  if (!items.length && Array.isArray(root?.halves)) {
    for (const half of root.halves) add(half?.shots);
  }
  return items;
}

for (const row of shotRows) {
  let params = {};
  let response;
  try {
    params = JSON.parse(row.params || "{}");
    response = JSON.parse(row.response || "null");
  } catch {
    malformed++;
    continue;
  }
  const matchId = String(row.entityId || params.matchId || "").trim();
  if (matchId) matches.set(matchId, row);
  if (response?.error?.code && !response?.data) errors++;
  const items = getShotItems(response);
  if (items.length) {
    nonEmpty++;
    totalShots += items.length;
  } else {
    empty++;
  }
  if (examples.length < 25) {
    examples.push({
      matchId: matchId || null,
      endpoint: row.endpoint || null,
      fetchedAt: row.fetchedAt || null,
      providerError: response?.error?.code || null,
      responseTopLevelKeys: response && typeof response === "object" ? Object.keys(response).slice(0, 12) : [],
      dataKeys: response?.data && typeof response.data === "object" ? Object.keys(response.data).slice(0, 12) : [],
      extractedShotCount: items.length
    });
  }
}

const report = {
  status: "success",
  mode: "read-only",
  season: "2026/27",
  tableRead: tableId,
  totalRawResponseRowsScanned: rows.length,
  pitchApiShotCacheRows: shotRows.length,
  distinctMatchesWithShotCache: matches.size,
  cacheRowsWithNonEmptyShots: nonEmpty,
  cacheRowsWithNoExtractedShots: empty,
  cacheRowsWithProviderErrors: errors,
  malformedCacheRows: malformed,
  totalShotItemsInCachedResponses: totalShots,
  samples: examples,
  note: "Read-only cache inventory. No PitchAPI requests, no Appwrite writes, and no player-related tables accessed."
};
console.log("SHOT_RAW_CACHE_AUDIT " + JSON.stringify(report, null, 2));
