import { Client, Query, TablesDB } from "node-appwrite";

function cleanEnv(name, fallback = "") {
  return String(process.env[name] ?? fallback).trim().replace(/^\\+/, "").replace(/^["']|["']$/g, "");
}
const endpoint = cleanEnv("APPWRITE_ENDPOINT", "https://sgp.cloud.appwrite.io/v1");
const projectId = cleanEnv("APPWRITE_PROJECT_ID", "6b24fef5000f5d237cd9");
const databaseId = cleanEnv("APPWRITE_DATABASE_ID");
const apiKey = cleanEnv("APPWRITE_API_KEY");
const season = "2026/27";
const pageSize = 100;
const finishedStatuses = new Set(["finished", "match finished", "played", "ft", "full time", "after extra time", "after penalties"]);
if (!databaseId || !apiKey) throw new Error("Missing APPWRITE_DATABASE_ID or APPWRITE_API_KEY.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new TablesDB(client);
console.log("READ_ONLY_METRIC_AUDIT: listRows only; no create/update/delete and no PitchAPI requests.");

async function listAll(tableId) {
  const rows = [];
  let cursor = null;
  while (true) {
    const queries = [Query.equal("season", season), Query.limit(pageSize)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await db.listRows({ databaseId, tableId, queries });
    const batch = Array.isArray(page.rows) ? page.rows : [];
    rows.push(...batch);
    console.log("PAGE", JSON.stringify({ table: tableId, received: batch.length, accumulated: rows.length, total: page.total }));
    if (batch.length < pageSize) {
      if (Number.isInteger(page.total) && rows.length !== page.total) throw new Error("Pagination mismatch for " + tableId);
      break;
    }
    cursor = batch[batch.length - 1]?.$id;
    if (!cursor) throw new Error("Missing pagination cursor for " + tableId);
  }
  return rows;
}
const normalize = value => String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isFinished = status => finishedStatuses.has(normalize(status));
function parseMetrics(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return null;
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" ? parsed : null; }
  catch { return null; }
}
function metricEntries(metrics) {
  const entries = [];
  for (const [group, values] of Object.entries(metrics || {})) {
    if (!values || typeof values !== "object" || Array.isArray(values)) continue;
    for (const [key, item] of Object.entries(values)) {
      if (item && typeof item === "object" && Object.hasOwn(item, "value")) {
        entries.push({ group, key, title: String(item.title ?? key), value: item.value, formatType: String(item.formatType ?? "") });
      } else {
        entries.push({ group, key, title: key, value: item, formatType: "" });
      }
    }
  }
  return entries;
}
const [matches, stats] = await Promise.all([listAll("matches"), listAll("team_match_stats")]);
const matchById = new Map(matches.filter(m => m.providerId && m.homeTeamId && m.awayTeamId).map(m => [String(m.providerId), m]));
const finished = [...matchById.values()].filter(m => isFinished(m.status));
const finishedIds = new Set(finished.map(m => String(m.providerId)));
const relevantRows = stats.filter(r => finishedIds.has(String(r.matchId)) && ["full","all","full match","full time","fulltime"].includes(normalize(r.period)));
// Physical-performance coverage by competition and match (read-only).
const physicalMetric = entry => /physical|distance|sprint|running|walking/i.test(
  String(entry.group)+" "+String(entry.key)+" "+String(entry.title)
);
const physicalByMatch = new Map(finished.map(m => [String(m.providerId), {
  competitionKey: String(m.competitionKey ?? m.competition ?? m.leagueKey ?? "unknown"),
  matchId: String(m.providerId),
  homeTeamId: String(m.homeTeamId),
  awayTeamId: String(m.awayTeamId),
  home: false,
  away: false,
  homeFields: [],
  awayFields: []
}]));
for (const row of relevantRows) {
  const match = matchById.get(String(row.matchId));
  if (!match) continue;
  const parsed = parseMetrics(row.metrics);
  if (!parsed) continue;
  const entries = metricEntries(parsed).filter(physicalMetric);
  const side = String(row.teamId) === String(match.homeTeamId) ? "home" :
    String(row.teamId) === String(match.awayTeamId) ? "away" : null;
  if (!side) continue;
  const populated = entries.filter(e => e.value !== null && e.value !== undefined && String(e.value).trim() !== "");
  const item = physicalByMatch.get(String(row.matchId));
  if (populated.length) item[side] = true;
  item[side+"Fields"] = [...new Set([...item[side+"Fields"], ...populated.map(e => e.title)])];
}
const physicalCompetitionMap = new Map();
for (const item of physicalByMatch.values()) {
  const c = physicalCompetitionMap.get(item.competitionKey) || {
    competitionKey:item.competitionKey, finishedMatches:0, bothTeamsWithPhysicalMetrics:0,
    oneTeamWithPhysicalMetrics:0, neitherTeamWithPhysicalMetrics:0, missingOrPartialMatchIds:[]
  };
  c.finishedMatches++;
  const count = Number(item.home)+Number(item.away);
  if (count===2) c.bothTeamsWithPhysicalMetrics++;
  else if (count===1) c.oneTeamWithPhysicalMetrics++;
  else c.neitherTeamWithPhysicalMetrics++;
  if (count!==2) c.missingOrPartialMatchIds.push({
    matchId:item.matchId, homeTeamId:item.homeTeamId, awayTeamId:item.awayTeamId,
    homeHasPhysicalMetrics:item.home, awayHasPhysicalMetrics:item.away,
    homeFields:item.homeFields, awayFields:item.awayFields
  });
  physicalCompetitionMap.set(item.competitionKey,c);
}
const physicalCoverageByCompetition=[...physicalCompetitionMap.values()].sort((a,b)=>a.competitionKey.localeCompare(b.competitionKey));
const fieldCounts = new Map();
const groupCounts = new Map();
const rowIssues = { malformedMetrics: 0, emptyMetrics: 0, rowsWithoutFields: 0, unexpectedTeams: 0 };
const sideByMatch = new Map();
let totalFields = 0;
for (const row of relevantRows) {
  const match = matchById.get(String(row.matchId));
  if (match && row.teamId !== match.homeTeamId && row.teamId !== match.awayTeamId) rowIssues.unexpectedTeams++;
  const parsed = parseMetrics(row.metrics);
  if (!parsed) { rowIssues.malformedMetrics++; continue; }
  const entries = metricEntries(parsed);
  if (!entries.length) { rowIssues.emptyMetrics++; rowIssues.rowsWithoutFields++; continue; }
  const side = match && row.teamId === match.homeTeamId ? "home" : "away";
  const matchKey = String(row.matchId);
  if (!sideByMatch.has(matchKey)) sideByMatch.set(matchKey, { home: new Set(), away: new Set() });
  for (const entry of entries) {
    totalFields++;
    const id = entry.group + "||" + entry.key;
    const current = fieldCounts.get(id) || { group: entry.group, key: entry.key, title: entry.title, rows: 0, nonEmpty: 0, numeric: 0, zero: 0, nonNumeric: 0, examples: [] };
    current.rows++;
    const value = entry.value;
    const textValue = value === null || value === undefined ? "" : String(value).trim();
    if (textValue !== "") current.nonEmpty++;
    const numericText = textValue.replace(/,/g, "").replace(/%$/, "");
    if (textValue !== "" && Number.isFinite(Number(numericText))) {
      current.numeric++;
      if (Number(numericText) === 0) current.zero++;
    } else if (textValue !== "") current.nonNumeric++;
    if (current.examples.length < 3 && textValue !== "" && !current.examples.includes(textValue)) current.examples.push(textValue.slice(0, 80));
    fieldCounts.set(id, current);
    const group = groupCounts.get(entry.group) || { group: entry.group, rows: 0, fields: new Set() };
    group.rows++;
    group.fields.add(entry.key);
    groupCounts.set(entry.group, group);
    sideByMatch.get(matchKey)[side].add(id);
  }
}
let asymmetricPairs = 0;
let missingHomeFields = 0;
let missingAwayFields = 0;
for (const pair of sideByMatch.values()) {
  const all = new Set([...pair.home, ...pair.away]);
  let differs = false;
  for (const field of all) {
    if (pair.home.has(field) !== pair.away.has(field)) {
      differs = true;
      if (!pair.home.has(field)) missingHomeFields++;
      if (!pair.away.has(field)) missingAwayFields++;
    }
  }
  if (differs) asymmetricPairs++;
}
const fields = [...fieldCounts.values()].sort((a,b) => b.rows-a.rows || a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
const groups = [...groupCounts.values()].map(g => ({ group:g.group, metricObservations:g.rows, distinctMetricKeys:g.fields.size })).sort((a,b) => b.metricObservations-a.metricObservations);
const keyFindings = fields.filter(f => /(^|[^a-z])(xg|expected goals|shots|possession|passes|corners|fouls|yellow cards|red cards|shots on target)([^a-z]|$)/i.test(f.key+" "+f.title));
const report = {
  status:"success", mode:"read-only", season, matchesRead:matches.length, finishedMatches:finished.length,
  teamStatsRowsRead:stats.length, finishedFullMatchRows:relevantRows.length,
  distinctMetricFields:fields.length, metricObservations:totalFields, rowsWithoutFields:rowIssues.rowsWithoutFields,
  rowIssues, asymmetricMatchesWithMetricDifferences:asymmetricPairs, missingHomeMetricInstances:missingHomeFields, missingAwayMetricInstances:missingAwayFields,
  groups, physicalCoverageByCompetition, keyFindings, topFields:fields.slice(0,100)
};
console.log("TEAM_STATS_METRIC_CONTENT_REPORT " + JSON.stringify(report,null,2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "# Footyedge — Team Stats Metric Content Audit","",
    "- Mode: READ ONLY — Appwrite listRows only; no PitchAPI requests",
    "- Season: "+season,"- Finished matches: "+finished.length,
    "- Finished full-match team-stat rows: "+relevantRows.length,
    "- Distinct metric fields: "+fields.length,"- Metric observations: "+totalFields,
    "- Malformed metrics JSON: "+rowIssues.malformedMetrics,
    "- Empty metrics objects: "+rowIssues.emptyMetrics,
    "- Rows with unexpected team IDs: "+rowIssues.unexpectedTeams,
    "- Matches with home/away metric-key differences: "+asymmetricPairs,
    "- Missing home-side field instances: "+missingHomeFields,
    "- Missing away-side field instances: "+missingAwayFields,"",
    "## Physical metric coverage by competition","",\n    "| Competition key | Finished matches | Both teams covered | One team covered | Neither covered |","|---|---:|---:|---:|---:|",\n    ...physicalCoverageByCompetition.map(c=>"| "+c.competitionKey+" | "+c.finishedMatches+" | "+c.bothTeamsWithPhysicalMetrics+" | "+c.oneTeamWithPhysicalMetrics+" | "+c.neitherTeamWithPhysicalMetrics+" |"),\n    "","## Metric groups","",
    "| Group | Observations | Distinct keys |","|---|---:|---:|",
    ...groups.map(g=>"| "+g.group+" | "+g.metricObservations+" | "+g.distinctMetricKeys+" |"),
    "","## Important metric fields","",
    "| Group | Key | Title | Rows | Non-empty | Numeric | Zero | Non-numeric | Examples |",
    "|---|---|---|---:|---:|---:|---:|---:|---|",
    ...keyFindings.map(f=>"| "+f.group+" | "+f.key+" | "+f.title+" | "+f.rows+" | "+f.nonEmpty+" | "+f.numeric+" | "+f.zero+" | "+f.nonNumeric+" | "+f.examples.join("; ").replace(/\|/g,"/")+" |"),
    "","## Most common fields","",
    "| Group | Key | Rows | Non-empty | Numeric | Zero |",
    "|---|---|---:|---:|---:|---:|",
    ...fields.slice(0,100).map(f=>"| "+f.group+" | "+f.key+" | "+f.rows+" | "+f.nonEmpty+" | "+f.numeric+" | "+f.zero+" |")
  ];
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\n")+"\n");
}
