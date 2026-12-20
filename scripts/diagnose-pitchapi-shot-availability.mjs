import { Client, Query, TablesDB } from "node-appwrite";

const env = name => String(process.env[name] ?? "").trim().replace(/^\\\\+/, "");
const endpoint = env("APPWRITE_ENDPOINT");
const project = env("APPWRITE_PROJECT_ID");
const databaseId = env("APPWRITE_DATABASE_ID");
const apiKey = env("APPWRITE_API_KEY");
const pitchKey = env("PITCHAPI_API_KEY");
const base = (env("PITCHAPI_BASE_URL") || "https://api.pitchapi.dev/v1").replace(/\\/+$/, "");
const CONFIRM = env("CONFIRM_PROVIDER_TEST").toLowerCase() === "true";
const MAX_REQUESTS = 5;
const SEASON = "2026/27";
const COMPETITIONS = new Set([
  "premier-league","la-liga","bundesliga","serie-a","ligue-1",
  "uefa-champions-league","uefa-europa-league","uefa-conference-league",
  "super-lig","eredivisie","saudi-pro-league"
]);
if (!CONFIRM) throw new Error("Set CONFIRM_PROVIDER_TEST=true to authorize up to five PitchAPI requests.");
if (!endpoint || !project || !databaseId || !apiKey || !pitchKey) {
  throw new Error("Missing required Appwrite or PitchAPI configuration.");
}
const client = new Client().setEndpoint(endpoint).setProject(project).setKey(apiKey);
const db = new TablesDB(client);

async function readAll(tableId, queries = []) {
  const rows = [];
  let cursor = null;
  while (true) {
    const pageQueries = [...queries, Query.limit(100)];
    if (cursor) pageQueries.push(Query.cursorAfter(cursor));
    const page = await db.listRows({ databaseId, tableId, queries: pageQueries });
    const batch = Array.isArray(page.rows) ? page.rows : [];
    rows.push(...batch);
    if (batch.length < 100) break;
    cursor = batch[batch.length - 1].$id;
    if (!cursor) throw new Error("Appwrite pagination returned a full page without a cursor.");
  }
  return rows;
}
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
const finished = new Set(["finished","played","ft","full time","after extra time","after penalties"]);
const normalize = value => String(value ?? "").normalize("NFKD")
  .replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const [matchRows, rawRows] = await Promise.all([
  readAll("matches", [Query.equal("season", SEASON)]),
  readAll("raw_api_responses")
]);
const cachedMatchIds = new Set();
for (const row of rawRows) {
  if (String(row.provider || "").toLowerCase() !== "pitchapi" ||
      !/(?:^|\\/)shots(?:\\?|$)/i.test(String(row.endpoint || ""))) continue;
  let params = {};
  try { params = JSON.parse(row.params || "{}"); } catch {}
  const id = String(row.entityId || params.matchId || "").trim();
  if (id) cachedMatchIds.add(id);
}
const candidates = matchRows.filter(row =>
  row.season === SEASON &&
  COMPETITIONS.has(String(row.competitionKey || "")) &&
  finished.has(normalize(row.status)) &&
  /^m_[A-Za-z0-9]{6}$/.test(String(row.providerId || "")) &&
  !cachedMatchIds.has(row.providerId)
).sort((a,b) =>
  String(a.competitionKey).localeCompare(String(b.competitionKey)) ||
  String(a.providerId).localeCompare(String(b.providerId))
);
if (!candidates.length) {
  console.log("SHOT_PROVIDER_DIAGNOSTIC " + JSON.stringify({
    status: "no_candidates", season: SEASON, matchesScanned: matchRows.length,
    cachedShotMatches: cachedMatchIds.size, requestsMade: 0,
    note: "No eligible finished matches without cached shot responses were found. No provider requests or database writes."
  }, null, 2));
  process.exit(0);
}
// Spread the small sample across competitions where possible.
const byCompetition = new Map();
for (const row of candidates) {
  if (!byCompetition.has(row.competitionKey)) byCompetition.set(row.competitionKey, []);
  byCompetition.get(row.competitionKey).push(row);
}
const selected = [];
while (selected.length < MAX_REQUESTS) {
  let added = false;
  for (const rows of byCompetition.values()) {
    if (rows.length && selected.length < MAX_REQUESTS) {
      selected.push(rows.shift());
      added = true;
    }
  }
  if (!added) break;
}
const results = [];
for (const row of selected) {
  const path = "/matches/" + encodeURIComponent(row.providerId) + "/shots";
  const startedAt = Date.now();
  try {
    // One request per match, no retries, no response body or player data in logs.
    const response = await fetch(base + path, {
      method: "GET",
      headers: { "X-API-KEY": pitchKey, Accept: "application/json" },
      signal: AbortSignal.timeout(20000)
    });
    const raw = await response.text();
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch {}
    const shots = response.ok ? getShotItems(body) : [];
    results.push({
      competitionKey: row.competitionKey,
      httpStatus: response.status,
      providerErrorCode: body?.error?.code || body?.error?.type || null,
      responseIsJson: body !== null,
      responseTopLevelKeys: body && typeof body === "object" ? Object.keys(body).slice(0, 8) : [],
      dataKeys: body?.data && typeof body.data === "object" ? Object.keys(body.data).slice(0, 8) : [],
      extractedShotCount: shots.length,
      elapsedMs: Date.now() - startedAt
    });
  } catch (error) {
    results.push({
      competitionKey: row.competitionKey,
      httpStatus: null,
      providerErrorCode: error?.name === "TimeoutError" ? "TIMEOUT" : "NETWORK_ERROR",
      responseIsJson: false,
      extractedShotCount: 0,
      elapsedMs: Date.now() - startedAt
    });
  }
}
const report = {
  status: "completed",
  mode: "read-only-provider-diagnostic",
  season: SEASON,
  matchesScanned: matchRows.length,
  existingCachedShotMatches: cachedMatchIds.size,
  eligibleUncachedFinishedMatches: candidates.length,
  requestLimit: MAX_REQUESTS,
  requestsMade: results.length,
  results,
  note: "Maximum five PitchAPI GET requests; no retries, no Appwrite writes, no raw responses stored, and no player-related tables accessed."
};
console.log("SHOT_PROVIDER_DIAGNOSTIC " + JSON.stringify(report, null, 2));
