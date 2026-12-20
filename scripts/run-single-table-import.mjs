import { readFileSync, appendFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client, Query, TablesDB } from "node-appwrite";
import { normalizeTeamObjects, normalizeNetworkObjects, normalizeLineupSides, normalizeMatchStats, isFullMatchPeriod } from "./pitchapi-payload-normalizers.mjs";

// Strip accidental leading backslashes from GitHub Actions variables before use.
const envValue = name => String(process.env[name] ?? "").trim().replace(/^\\+/, "");
const BASE = (envValue("PITCHAPI_BASE_URL") || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const PITCH_KEY = envValue("PITCHAPI_API_KEY");
const APPWRITE_ENDPOINT = envValue("APPWRITE_ENDPOINT");
const APPWRITE_PROJECT_ID = envValue("APPWRITE_PROJECT_ID");
const APPWRITE_API_KEY = envValue("APPWRITE_API_KEY");
const DATABASE_ID = envValue("APPWRITE_DATABASE_ID");
const SEASON = "2026/27";
const PROVIDER_SEASON = "2026/2027";
const PROVIDER = "pitchapi";
const FIXTURE_EXCLUSIONS = JSON.parse(readFileSync(new URL("../src/lib/domestic-fixture-exclusions.json", import.meta.url), "utf8"));
const DAILY_LIMIT = 15000;
const SAFETY_RESERVE = 1500;
const HARD_DAILY_CAP = DAILY_LIMIT - SAFETY_RESERVE;
// A full 2026/27 team-stats pass needs 3,066 match requests; allow headroom for retries.
// The separate daily hard cap remains 13,500 requests, preserving the 1,500-request reserve.
const RUN_CAP = 4000;
const SHOT_REQUEST_DELAY_MS = 250;
// Keep diagnostic runs small. Set MAX_MATCHES=0 only for a deliberate full import.
const MAX_MATCHES = Math.max(0, Math.floor(Number(envValue("MAX_MATCHES") || 0)));
const MAX_RETRIES = 5;
const TIMEOUT_MS = 45000;
const WRITE_ENABLED = envValue("CONFIRM_PRODUCTION_IMPORT").toLowerCase() === "true";
const TARGET_TABLE = envValue("TARGET_TABLE");
const SHOTS_TABLE_ID = envValue("APPWRITE_TABLE_SHOTS") || "6b278fa8002bf933cb63";
const appwriteTableId = tableKey => tableKey === "shots" ? SHOTS_TABLE_ID : tableKey;
const ALLOWED_TARGET_TABLES = new Set(["competitions","seasons","teams","competition_teams","matches","match_events","match_lineups","team_match_stats","shots","standings","raw_api_responses","import_runs","data_quality_issues","prediction_runs","team_season_stats","match_period_stats","passing_networks","match_advanced_metrics","live_match_snapshots","import_checkpoints","model_performance"]);
if (!ALLOWED_TARGET_TABLES.has(TARGET_TABLE)) {
  throw new Error("TARGET_TABLE must be one of the approved football data table IDs.");
}
const TABLE_ENDPOINTS = {
  match_events:["events"],
  match_lineups:["lineups"],
  team_match_stats:["team-stats"],
  shots:["shots"],
  match_period_stats:["team-stats"],
  passing_networks:["passing-network"],
  match_advanced_metrics:["momentum","advanced-team"],
  live_match_snapshots:["live-snapshot"],
  raw_api_responses:["match","events","shots","lineups","team-stats","momentum","advanced-team","passing-network","live-snapshot"],
  data_quality_issues:["match","events","shots","lineups","team-stats","momentum","advanced-team","passing-network","live-snapshot"],
  import_checkpoints:["match","events","shots","lineups","team-stats","momentum","advanced-team","passing-network","live-snapshot"],
  import_runs:["match","events","shots","lineups","team-stats","momentum","advanced-team","passing-network","live-snapshot"]
};
const CORE_TABLES = new Set(["competitions","seasons","teams","competition_teams","matches"]);
const MODEL_OWNED_TABLES = new Set(["prediction_runs","model_performance"]);

const startedAt = new Date().toISOString();

const approved = [
  { key:"premier-league", names:["premier league"], countries:["eng","england"] },
  { key:"la-liga", names:["laliga","la liga"], countries:["esp","spain"] },
  { key:"bundesliga", names:["bundesliga"], countries:["ger","deu","germany"] },
  { key:"serie-a", names:["serie a"], countries:["ita","italy"] },
  { key:"ligue-1", names:["ligue 1"], countries:["fra","france"] },
  { key:"uefa-champions-league", names:["champions league","uefa champions league"], countries:null },
  { key:"uefa-europa-league", names:["europa league","uefa europa league"], countries:null },
  { key:"uefa-conference-league", names:["conference league","uefa conference league"], countries:null },
  { key:"super-lig", names:["super lig","süper lig"], countries:["tur","tür","turkiye","türkiye","turkey"] },
  { key:"eredivisie", names:["eredivisie"], countries:["ned","nld","netherlands"] },
  { key:"saudi-pro-league", names:["saudi pro league"], countries:["ksa","sau","saudi arabia"] }
];
// Official revised dates for the 54 postponed Saudi fixtures, verified against the SPL 2026/27 calendar.
// These IDs identify obsolete postponed provider rows; their matching replacement rows are retained.
// Official source: https://images.spl.com.sa/image/private/fl_attachment/prd/m54jmnwpd2embhoz8bvb.pdf
// Dates are compared in UTC. Replacement kickoff times remain sourced from the current provider row.
const SAUDI_RESCHEDULED_KICKOFFS = Object.freeze({
  // Original 5 Nov round -> official Matchweek 13
  "m_03Zo52":"2026-11-28T12:15:00.000Z",
  "m_1T3GDL":"2026-11-26T15:05:00.000Z",
  "m_4L8CPp":"2026-11-28T17:30:00.000Z",
  "m_2wgXuN":"2026-11-27T12:15:00.000Z",
  "m_4Dm3W9":"2026-11-26T14:25:00.000Z",
  "m_3yHUaq":"2026-11-27T14:20:00.000Z",
  "m_2hHndE":"2026-11-27T17:30:00.000Z",
  "m_4bEimT":"2026-11-28T14:20:00.000Z",
  "m_0kk1Pt":"2026-11-26T17:30:00.000Z",
  // Original 20 Nov round -> official Matchweek 14
  "m_2PdyzE":"2026-12-04T15:15:00.000Z",
  "m_2nc6Ss":"2026-12-04T17:30:00.000Z",
  "m_4HfCh4":"2026-12-04T12:40:00.000Z",
  "m_1WT7cr":"2026-12-03T17:30:00.000Z",
  "m_30r25V":"2026-12-04T12:55:00.000Z",
  "m_24smAv":"2026-12-05T12:15:00.000Z",
  "m_3HbnWW":"2026-12-05T14:40:00.000Z",
  "m_45cqSV":"2026-12-03T14:40:00.000Z",
  "m_0sfpwB":"2026-12-03T14:45:00.000Z",
  // Original 26 Nov round -> official Matchweek 15
  "m_4WNud8":"2026-12-12T17:30:00.000Z",
  "m_13WXAm":"2026-12-10T12:30:00.000Z",
  "m_255Pbt":"2026-12-10T17:30:00.000Z",
  "m_1UHime":"2026-12-11T17:30:00.000Z",
  "m_1iDXrp":"2026-12-11T14:50:00.000Z",
  "m_2rJQtR":"2026-12-11T11:40:00.000Z",
  "m_1EC1v2":"2026-12-12T14:25:00.000Z",
  "m_47xpY9":"2026-12-10T14:45:00.000Z",
  "m_4SGmNj":"2026-12-12T12:40:00.000Z",
  // Original 3 Dec round -> official Matchweek 16
  "m_1dx3Yv":"2026-12-16T14:30:00.000Z",
  "m_1aCNJ6":"2026-12-16T14:45:00.000Z",
  "m_2LvSOg":"2026-12-16T17:30:00.000Z",
  "m_0XhorB":"2026-12-17T17:30:00.000Z",
  "m_4Y85Cc":"2026-12-15T14:50:00.000Z",
  "m_2Q61q8":"2026-12-18T17:30:00.000Z",
  "m_2E66mK":"2026-12-15T17:30:00.000Z",
  "m_3KBiXT":"2026-12-18T13:00:00.000Z",
  "m_3x6tE0":"2026-12-17T14:45:00.000Z",
  // Original 10 Dec round -> official Matchweek 17
  "m_1g4cYi":"2027-01-02T14:55:00.000Z",
  "m_06Ucoy":"2027-01-01T14:00:00.000Z",
  "m_1Txoyw":"2027-01-02T13:30:00.000Z",
  "m_20D4CF":"2026-12-31T13:10:00.000Z",
  "m_2KiMs5":"2027-01-02T17:30:00.000Z",
  "m_0VYGAe":"2027-01-01T17:30:00.000Z",
  "m_3e5FLP":"2026-12-31T15:10:00.000Z",
  "m_2QTUQb":"2026-12-31T17:30:00.000Z",
  "m_3piMNP":"2027-01-01T12:50:00.000Z",
  // Original 14 Dec round -> official Matchweek 18
  "m_2CDuUu":"2027-01-07T17:30:00.000Z",
  "m_0njQGt":"2027-01-08T13:35:00.000Z",
  "m_4MvmgT":"2027-01-07T13:35:00.000Z",
  "m_0kUjCF":"2027-01-09T15:00:00.000Z",
  "m_095GAk":"2027-01-09T17:30:00.000Z",
  "m_107kaQ":"2027-01-07T15:10:00.000Z",
  "m_2F1i7V":"2027-01-08T14:45:00.000Z",
  "m_3bV3b9":"2027-01-08T17:30:00.000Z",
  "m_0gt0tm":"2027-01-09T12:30:00.000Z"
});
if (Object.keys(SAUDI_RESCHEDULED_KICKOFFS).length !== 54 ||
    Object.values(SAUDI_RESCHEDULED_KICKOFFS).some(value => Number.isNaN(Date.parse(value)))) {
  throw new Error("Saudi revised fixture calendar mapping failed its 54-entry validation.");
}
// Official 2026/27 formats: both domestic leagues have 18 clubs playing a double round-robin (306 fixtures).
// Sources: TFF 2026/27 Süper Lig regulations and the SPL 2026/27 fixture announcement.
const EXPECTED_DOMESTIC_FORMATS = Object.freeze({
  "super-lig": { teams: 18, matches: 306 },
  "saudi-pro-league": { teams: 18, matches: 306 }
});

const endpoints = [
  { key:"match", path:"", priority:1 },
  { key:"events", path:"/events", priority:2 },
  { key:"shots", path:"/shots", priority:3 },
  { key:"lineups", path:"/lineups", priority:4 },
  { key:"team-stats", path:"/stats", priority:5 },
  { key:"momentum", path:"/momentum", priority:8 },
  { key:"advanced-team", path:"/advanced", priority:9 },
  { key:"passing-network", path:"/advanced/network", priority:11 },
  { key:"live-snapshot", path:"/live", priority:13 }
];

const client = new Client().setEndpoint(APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1")
  .setProject(APPWRITE_PROJECT_ID || "6b24fef5000f5d237cd9").setKey(APPWRITE_API_KEY || "");
const db = new TablesDB(client);
const hashId = value => createHash("sha256").update(String(value)).digest("hex").slice(0,32);
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const normalize = value => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
let runRequests = 0, inserted = 0, updated = 0, skipped = 0, errors = 0;
let ledgerRowId = "";
let ledger = null;
let currentStage = "initializing";
let completedMatches = 0;
let totalMatches = 0;
function monitor(stage, message, details = {}) {
  currentStage = stage;
  const snapshot = {at:new Date().toISOString(),stage,message,requestsUsed:runRequests,runRequestLimit:RUN_CAP,
    dailyReserved:ledger?.reserved ?? null,providerRemaining:ledger?.observedRemaining ?? null,
    inserted,updated,skipped,errors,completedMatches,totalMatches,...details};
  console.log("PIPELINE_MONITOR "+JSON.stringify(snapshot));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const pct=totalMatches?Math.floor(completedMatches/totalMatches*100):0;
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n- **${stage}** — ${message} | Matches ${completedMatches}/${totalMatches} (${pct}%) | Requests ${runRequests}/${RUN_CAP} | Inserted ${inserted} | Updated ${updated} | Skipped ${skipped} | Errors ${errors}\n`);
  }
}
const teamIdsToFetch = new Set();

function unwrap(body,key) {
  const list = body?.data?.[key];
  if (!Array.isArray(list)) throw new Error("Unexpected PitchAPI response: expected data." + key + "[].");
  return list;
}
function findLeague(catalogue,target) {
  const names = target.names.map(normalize);
  const found = catalogue.filter(item => names.includes(normalize(item.name)) &&
    (target.countries === null || target.countries.map(normalize).includes(normalize(item.country_code ?? item.country))));
  if (found.length !== 1) throw new Error("Competition mapping " + target.key + " is " +
    (found.length ? "ambiguous" : "missing") + ".");
  const seasons = Array.isArray(found[0].seasons) ? found[0].seasons.map(s =>
    typeof s === "string" ? s : s?.name ?? s?.season ?? s?.id).filter(Boolean).map(String) : [];
  if (!seasons.includes(PROVIDER_SEASON)) throw new Error("Provider season not verified for " + target.key + ".");
  return found[0];
}
function utcDay() { return new Date().toISOString().slice(0,10); }
async function getRow(tableId,rowId) {
  try { return await db.getRow({databaseId:DATABASE_ID,tableId:appwriteTableId(tableId),rowId}); }
  catch (e) { if (e?.code === 404 || e?.type === "row_not_found") return null; throw e; }
}
async function saveRow(tableId,rowId,data) {
  // Strict single-table mode. Shots imports may also write their own response cache and checkpoints so interrupted work can resume without refetching completed matches.
  if (tableId !== TARGET_TABLE && !(TARGET_TABLE === "shots" && ["raw_api_responses","import_checkpoints"].includes(tableId))) return false;
  try {
    await db.createRow({databaseId:DATABASE_ID,tableId:appwriteTableId(tableId),rowId,data,permissions:[]});
    inserted++;
  } catch (e) {
    if (e?.code !== 409 && e?.type !== "row_already_exists") throw e;
    await db.updateRow({databaseId:DATABASE_ID,tableId:appwriteTableId(tableId),rowId,data});
    updated++;
  }
}
async function loadLedger() {
  const day = utcDay();
  ledgerRowId = hashId("pitchapi-quota-ledger|" + day);
  // Quota state lives only in the workflow cache; never read another Appwrite table.
  let databaseLedger = null;
  const cachePath = ".pitchapi-quota/ledger.json";
  let cachedLedger = null;
  if (existsSync(cachePath)) {
    try { cachedLedger = JSON.parse(readFileSync(cachePath,"utf8")); } catch {
      throw new Error("Cached PitchAPI quota ledger is invalid; refusing API calls.");
    }
  }
  const ledgers=[databaseLedger,cachedLedger].filter(item=>item && item.day===day);
  const remainingValues=ledgers.map(item=>Number(item.observedRemaining)).filter(Number.isFinite);
  ledger = {
    day,
    reserved:Math.max(0,...ledgers.map(item=>Number(item.reserved)||0)),
    quotaLimit:Math.max(DAILY_LIMIT,...ledgers.map(item=>Number(item.quotaLimit)||0)),
    observedRemaining:remainingValues.length?Math.min(...remainingValues):null,
    lastAttemptAt:ledgers.map(item=>item.lastAttemptAt).filter(Boolean).sort().at(-1)||null
  };
  if (ledger.day !== day) throw new Error("Quota ledger date mismatch; refusing API calls.");
}
async function persistLedger() {
  mkdirSync(".pitchapi-quota",{recursive:true});
  writeFileSync(".pitchapi-quota/ledger.json",JSON.stringify(ledger));
  // The workflow cache carries quota state across one-table runs. No Appwrite side writes.
}
async function reserveRequest() {
  // Dry runs still consume provider quota, so ledger reservations are always persisted.
  if (runRequests >= RUN_CAP) throw new Error("RUN_BUDGET_REACHED");
  const observedUsed = Number.isFinite(ledger.observedRemaining)
    ? Math.max(0, Number(ledger.quotaLimit || DAILY_LIMIT) - ledger.observedRemaining) : 0;
  const effectiveUsed = Math.max(Number(ledger.reserved || 0),observedUsed);
  if (effectiveUsed >= HARD_DAILY_CAP) throw new Error("DAILY_SAFETY_CAP_REACHED");
  ledger.reserved = Number(ledger.reserved || 0) + 1;
  ledger.lastAttemptAt = new Date().toISOString();
  runRequests++;
  await persistLedger();
}
async function pitchGet(path) {
  console.log("PITCHAPI_REQUEST_START "+JSON.stringify({path,requestsUsed:runRequests,runLimit:RUN_CAP,dailyReserved:ledger?.reserved??null}));
  let lastError;
  for (let attempt=0; attempt<=MAX_RETRIES; attempt++) {
    await reserveRequest();
    try {
      const response = await fetch(BASE + path,{
        headers:{"X-API-KEY":PITCH_KEY,Accept:"application/json"},
        signal:AbortSignal.timeout(TIMEOUT_MS)
      });
      const remainingHeader=response.headers.get("x-quota-remaining");
      const limitHeader=response.headers.get("x-quota-limit");
      const remaining=remainingHeader===null?NaN:Number(remainingHeader);
      const limit=limitHeader===null?NaN:Number(limitHeader);
      if (Number.isFinite(remaining)) ledger.observedRemaining=remaining;
      if (Number.isFinite(limit) && limit>0) ledger.quotaLimit=limit;
      await persistLedger();
      const raw = await response.text();
      if (response.ok) {
        let body;
        try { body = raw ? JSON.parse(raw) : null; }
        catch { throw new Error("PitchAPI returned non-JSON for successful response at " + path + "."); }
        console.log("PITCHAPI_REQUEST_OK "+JSON.stringify({path,status:response.status,providerRemaining:ledger.observedRemaining}));
        return body;
      }
      // Some upstream/proxy failures (notably HTTP 521) return HTML or an empty
      // body. Classify the HTTP status before parsing JSON so these are retried.
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch {}
      const code = body?.error?.code || "UNKNOWN_ERROR";
      const error = new Error("PitchAPI HTTP " + response.status + " " + code + " at " + path);
      if (code === "DAILY_QUOTA_EXCEEDED") throw new Error("PROVIDER_DAILY_QUOTA_REACHED");
      if (code === "ANALYTICS_UNAVAILABLE" || code === "HALVES_UNAVAILABLE" || code === "RESOURCE_NOT_FOUND") {
        error.code = code;
        throw error;
      }
      const retryableStatus = [408,429,500,502,503,504,520,521,522,523,524,525,526,527].includes(response.status);
      if (!retryableStatus || attempt===MAX_RETRIES) throw error;
      const retry = Number(response.headers.get("retry-after"));
      const delay = Number.isFinite(retry) && retry>0
        ? Math.min(retry*1000,30000)
        : Math.min(1000*2**attempt,15000);
      console.warn("PITCHAPI_RETRY "+JSON.stringify({path,status:response.status,code,attempt:attempt+1,maxAttempts:MAX_RETRIES+1,delayMs:delay}));
      await sleep(delay);
      lastError = error;
    } catch (error) {
      lastError = error;
      if (["PROVIDER_DAILY_QUOTA_REACHED","RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED"].includes(error.message)) throw error;
      if (error.code === "ANALYTICS_UNAVAILABLE" || error.code === "HALVES_UNAVAILABLE" || error.code === "RESOURCE_NOT_FOUND") throw error;
      if (attempt===MAX_RETRIES || !/(fetch failed|timeout|network|socket|ECONNRESET|ECONNREFUSED|EAI_AGAIN)/i.test(String(error))) throw error;
      const delay=Math.min(1000*2**attempt,15000);
      console.warn("PITCHAPI_NETWORK_RETRY "+JSON.stringify({path,attempt:attempt+1,maxAttempts:MAX_RETRIES+1,delayMs:delay,error:String(error).slice(0,300)}));
      await sleep(delay);
    }
  }
  throw lastError || new Error("PitchAPI request failed.");
}
function matchTeams(match,side) {
  const team = match?.[side+"_team"] ?? match?.[side+"Team"];
  const id = team?.id ?? match?.[side+"_team_id"];
  if (typeof id !== "string" || !/^t_[A-Za-z0-9]{6}$/.test(id)) throw new Error("Invalid " + side + " team ID.");
  return {id,name:team?.name,shortName:team?.short_name,country:team?.country,logoUrl:team?.image ?? team?.logo};
}
function normalizeMatch(match,target,league) {
  if (!match || typeof match.id !== "string" || !/^m_[A-Za-z0-9]{6}$/.test(match.id)) throw new Error("Invalid match ID.");
  if (match.league?.id && match.league.id !== league.id) throw new Error("Provider league mismatch for " + match.id);
  const home = matchTeams(match,"home"), away = matchTeams(match,"away");
  const kickoff = match.time_utc ?? match.kickoff_at;
  if (typeof kickoff !== "string" || Number.isNaN(Date.parse(kickoff))) throw new Error("Missing kickoff for " + match.id);
  const date = new Date(kickoff);
  if (date < new Date("2026-07-01T00:00:00Z") || date >= new Date("2027-07-01T00:00:00Z")) {
    throw new Error("Fixture outside approved 2026/27 date window: " + match.id);
  }
  if (typeof match.status !== "string") throw new Error("Missing match status for " + match.id);
  const data = {
    providerId:match.id,provider:PROVIDER,competitionKey:target.key,season:SEASON,
    homeTeamId:home.id,awayTeamId:away.id,kickoffAt:date.toISOString(),status:match.status,
    fetchedAt:new Date().toISOString()
  };
  if (Number.isInteger(match.score_home)) data.homeScore=match.score_home;
  if (Number.isInteger(match.score_away)) data.awayScore=match.score_away;
  const venue=match.stadium?.name ?? match.venue?.name ?? match.stadium ?? match.venue;
  if (typeof venue==="string") data.venue=venue.slice(0,255);
  if (typeof match.referee==="string") data.referee=match.referee.slice(0,255);
  if (Number.isInteger(match.attendance)) data.attendance=match.attendance;
  return {data,home,away};
}
async function cachedPayload(match,endpoint) {
  // Reproject cached shot and lineup responses without another PitchAPI request.
  // Other endpoint cache reads remain exclusive to the raw_api_responses target.
  if (TARGET_TABLE !== "raw_api_responses" && !(TARGET_TABLE === "shots" && endpoint.key === "shots") && !(TARGET_TABLE === "match_lineups" && endpoint.key === "lineups")) return null;
  const matchId=match.data.providerId;
  const rowId=hashId("pitchapi-cache|"+matchId+"|"+endpoint.key);
  const row=await getRow("raw_api_responses",rowId);
  if (!row) return null;
  const age=Date.now()-Date.parse(row.fetchedAt || 0);
  const status=normalize(match.data.status);
  const finished=["finished","played","ft","full time","after extra time","after penalties"].includes(status);
  let ttl=365*24*60*60*1000;
  if (endpoint.key==="live-snapshot") ttl=10*60*1000;
  else if (!finished && (endpoint.key==="lineups" || endpoint.key==="match")) ttl=6*60*60*1000;
  let priorStatus="";
  try { priorStatus=JSON.parse(row.params || "{}").status || ""; } catch {}
  const priorFinished=["finished","played","ft","full time","after extra time","after penalties"].includes(normalize(priorStatus));
  if (finished && !priorFinished && ["match","lineups"].includes(endpoint.key)) return null;
  if (!Number.isFinite(age) || age>ttl) return null;
  try { return {rowId,body:JSON.parse(row.response),cached:true}; } catch { return null; }
}
async function savePayload(matchId,endpoint,path,result,status) {
  if (TARGET_TABLE !== "raw_api_responses" && TARGET_TABLE !== "shots") return;
  const rowId=hashId("pitchapi-cache|"+matchId+"|"+endpoint.key);
  await saveRow("raw_api_responses",rowId,{
    provider:PROVIDER,endpoint:path,params:JSON.stringify({matchId,season:SEASON,status}),
    response:JSON.stringify(result),fetchedAt:new Date().toISOString(),
    entityType:"match-endpoint",entityId:matchId,
    contentHash:hashId(JSON.stringify(result))
  });
}
function arrayAt(data,names) {
  for (const name of names) if (Array.isArray(data?.[name])) return data[name];
  return Array.isArray(data) ? data : [];
}
function shotItemsFromPayload(data) {
  const root = data?.data ?? data;
  const shots = [];
  const seen = new Set();
  const add = (items, period) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const key = str(item.id) || hashId(JSON.stringify(item));
      if (seen.has(key)) continue;
      seen.add(key);
      shots.push({item,period});
    }
  };
  add(root?.shots, root?.period ?? root?.period_name);
  if (Array.isArray(root?.periods)) {
    for (const period of root.periods) {
      if (Array.isArray(period)) add(period, undefined);
      else add(period?.shots, period?.name ?? period?.period ?? period?.period_name ?? period?.type);
    }
  }
  // Some provider versions wrap period payloads one level deeper.
  if (!shots.length && Array.isArray(root?.halves)) {
    for (const half of root.halves) add(half?.shots, half?.name ?? half?.period);
  }
  return shots;
}
function num(v) { return typeof v==="number" && Number.isFinite(v) ? v : undefined; }
function str(v) { return typeof v==="string" && v.length ? v : undefined; }
function collectReferenceIds(match,endpointKey,result) {
  const data=result?.data ?? result;
  if (endpointKey==="events") {
    for (const item of arrayAt(data,["events"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
    }
  }
  if (endpointKey==="shots") {
    for (const item of arrayAt(data,["shots"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
    }
  }
  if (endpointKey==="lineups") {
    for (const lineup of normalizeLineupSides(result)) {
      teamIdsToFetch.add(lineup.side==="home"?match.home.id:match.away.id);
    }
  }
}
function sourceTimestamp(data) {
  const value=data?.updated_at ?? data?.updatedAt ?? data?.timestamp ?? data?.captured_at;
  const parsed=typeof value==="number" ? new Date(value<1e12?value*1000:value) : new Date(value || Date.now());
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}
function periodName(item) {
  const value=item?.period ?? item?.half ?? item?.segment ?? item?.period_name ?? item?.periodName;
  if (typeof value==="number") return "period-" + value;
  if (typeof value==="string" && value.trim()) return value.trim().slice(0,40);
  return "provider-period-unspecified";
}
async function recordEndpointAvailability(match,target,endpointKey,issueType,details) {
  if (TARGET_TABLE !== "data_quality_issues") return;
  const issueId=hashId("endpoint-quality|"+match.data.providerId+"|"+endpointKey+"|"+issueType);
  await saveRow("data_quality_issues",issueId,{
    entityType:"match-endpoint",entityId:match.data.providerId,field:endpointKey,issueType,
    details:JSON.stringify(details || {}),competitionKey:target.key,season:SEASON,
    detectedAt:new Date().toISOString(),resolved:false
  });
}
async function projectPayload(match,target,endpointKey,result) {
  const data=result?.data ?? result;
  const scope={competitionKey:target.key,season:SEASON,matchId:match.data.providerId};
  if (endpointKey==="events") {
    for (const item of arrayAt(data,["events"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      const eventId=str(item.id) || hashId(JSON.stringify(item));
      await saveRow("match_events",hashId(match.data.providerId+"|"+eventId),{
        ...scope,providerEventId:eventId,type:str(item.type) || "unknown",
        ...(Number.isInteger(item.minute)?{minute:item.minute}:{}),
        ...(Number.isInteger(item.minute_added)?{extraMinute:item.minute_added}:{}),
        ...(str(item.team_id)?{teamId:item.team_id}:{}),
        ...(str(item.player?.id)?{playerId:item.player.id}:{}),
        ...(str(item.sub_in_player?.id)?{relatedPlayerId:item.sub_in_player.id}:{}),
        ...(num(item.x)!==undefined?{x:item.x}:{}),...(num(item.y)!==undefined?{y:item.y}:{}),
        payload:JSON.stringify(item)
      });
    }
  }
  if (endpointKey==="shots") {
    for (const {item,period} of shotItemsFromPayload(data)) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      const shotId=str(item.id) || hashId(JSON.stringify(item));
      await saveRow("shots",hashId(match.data.providerId+"|"+shotId),{
        ...scope,providerShotId:shotId,
        ...(str(item.team_id)?{teamId:item.team_id}:{}),...(str(item.player?.id)?{playerId:item.player.id}:{}),
        ...(num(item.x)!==undefined?{x:item.x}:{}),...(num(item.y)!==undefined?{y:item.y}:{}),
        ...(num(item.expected_goals)!==undefined?{xg:item.expected_goals}:{}),
        ...(num(item.expected_goals_on_target)!==undefined?{xgot:item.expected_goals_on_target}:{}),
        ...(str(item.event_type)?{outcome:item.event_type.slice(0,50)}:{}),
        ...(str(item.shot_type)?{bodyPart:item.shot_type.slice(0,50)}:{}),
        ...(Number.isInteger(item.minute)?{minute:item.minute}:{}),payload:JSON.stringify(item)
      });
    }
  }
  if (endpointKey==="team-stats") {
    const normalizedPeriods=normalizeMatchStats(result);
    if (!normalizedPeriods.length) {
      throw new Error("PitchAPI team-stats payload did not match data.periods[].groups[].items[]; no rows were written.");
    }
    let fullMatchRows=0;
    for (const item of normalizedPeriods) {
      // PitchAPI labels its aggregate full-match period "All"; halves remain period-level rows.
      const isFullMatch=isFullMatchPeriod(item.period);
      for (const side of ["home","away"]) {
        const teamId=side==="home" ? (item.homeTeamId || match.home.id) : (item.awayTeamId || match.away.id);
        const metrics=side==="home" ? item.homeMetrics : item.awayMetrics;
        if (!teamId || !metrics || !Object.keys(metrics).length) continue;
        if (isFullMatch) {
          await saveRow("team_match_stats",hashId(match.data.providerId+"|"+teamId+"|full"),{
            ...scope,teamId,period:"full",metrics:JSON.stringify(metrics),metricSource:PROVIDER,
            sourceUpdatedAt:sourceTimestamp(data)
          });
          fullMatchRows++;
        } else {
          await saveRow("match_period_stats",hashId(match.data.providerId+"|team|"+teamId+"|"+periodName({period:item.period})),{
            ...scope,entityType:"team",entityId:teamId,period:periodName({period:item.period}),
            metrics:JSON.stringify(metrics),metricSource:PROVIDER,sourceUpdatedAt:sourceTimestamp(data)
          });
        }
      }
    }
    if (TARGET_TABLE==="team_match_stats" && fullMatchRows===0) {
      const diagnostic = normalizedPeriods.map(period => ({
        period: period.period,
        normalized: normalize(period.period),
        homeMetricGroups: Object.keys(period.homeMetrics || {}),
        awayMetricGroups: Object.keys(period.awayMetrics || {})
      }));
      console.error("TEAM_STATS_PERIOD_DIAGNOSTIC "+JSON.stringify({
        matchId: match.data.providerId,
        rawPeriodKeys: Array.isArray(data?.periods) ? [...new Set(data.periods.flatMap(p => p && typeof p === "object" ? Object.keys(p) : []))] : [],
        periods: diagnostic
      }));
      throw new Error("No full-match period recognised. Provider periods observed: "+
        diagnostic.map(item => JSON.stringify({period:item.period,normalized:item.normalized})).join(", ")+
        ". No team_match_stats rows were written.");
    }
  }
  if (endpointKey==="lineups") {
    const normalizedSides=normalizeLineupSides(result);
    for (const lineup of normalizedSides) {
      const teamId=lineup.side==="home"?match.home.id:match.away.id;
      teamIdsToFetch.add(teamId);
      for (const player of lineup.players) {
        await saveRow("match_lineups",hashId(match.data.providerId+"|"+teamId+"|"+player.playerId),{
          ...scope,teamId,playerId:player.playerId,
          ...(player.name?{playerName:player.name}:{}),isStarting:player.isStarting,
          ...(player.shirtNumber!==undefined?{shirtNumber:player.shirtNumber}:{}),
          ...(player.position?{position:player.position.slice(0,50)}:{}),
          ...(lineup.formation?{formation:lineup.formation.slice(0,30)}:{}),
          lineupStatus:lineup.confirmed?"confirmed":"predicted",
          ...(player.x!==undefined?{x:player.x}:{}),
          ...(player.y!==undefined?{y:player.y}:{})
        });
      }
    }
  }
  if (endpointKey==="momentum") {
    await saveRow("match_advanced_metrics",hashId(match.data.providerId+"|match|"+match.data.providerId+"|momentum"),{
      ...scope,entityType:"match",entityId:match.data.providerId,metricGroup:"momentum",
      metrics:JSON.stringify(data),metricSource:PROVIDER,metricVersion:"provider-raw-v1",
      sourceUpdatedAt:sourceTimestamp(data)
    });
  }
  if (endpointKey==="advanced-team") {
    const teamItems=normalizeTeamObjects(data);
    for (const item of teamItems) {
      const teamId=item.value.team_id || item.value.teamId || item.value.team?.id ||
        (item.side==="home"?match.home.id:match.away.id);
      if (!str(teamId)) continue;
      await saveRow("match_advanced_metrics",hashId(match.data.providerId+"|team|"+teamId+"|advanced-team"),{
        ...scope,entityType:"team",entityId:teamId,metricGroup:"advanced-team",
        metrics:JSON.stringify(item.value),metricSource:PROVIDER,metricVersion:"provider-raw-v1",
        sourceUpdatedAt:sourceTimestamp(data)
      });
    }
    if (!teamItems.length) {
      await saveRow("match_advanced_metrics",hashId(match.data.providerId+"|match|"+match.data.providerId+"|advanced-team"),{
        ...scope,entityType:"match",entityId:match.data.providerId,metricGroup:"advanced-team",
        metrics:JSON.stringify(data),metricSource:PROVIDER,metricVersion:"provider-raw-v1",
        sourceUpdatedAt:sourceTimestamp(data)
      });
    }
  }
  if (endpointKey==="passing-network") {
    for (const item of normalizeNetworkObjects(data)) {
      const network=item.value;
      const teamId=network.team_id || network.teamId || network.team?.id ||
        (item.side==="home"?match.home.id:match.away.id);
      if (!str(teamId)) continue;
      await saveRow("passing_networks",hashId(match.data.providerId+"|"+teamId),{
        ...scope,teamId,nodes:JSON.stringify(network.nodes ?? []),edges:JSON.stringify(network.edges ?? []),
        metrics:JSON.stringify(network.metrics ?? network),metricSource:PROVIDER,
        sourceUpdatedAt:sourceTimestamp(data)
      });
    }
  }
  if (endpointKey==="live-snapshot") {
    const snapshotId=str(data?.id) || str(data?.snapshot_id) || hashId(JSON.stringify(data));
    await saveRow("live_match_snapshots",hashId(match.data.providerId+"|"+snapshotId),{
      ...scope,providerSnapshotId:snapshotId,capturedAt:sourceTimestamp(data),
      matchStatus:match.data.status,
      scoreState:JSON.stringify(data?.score ?? data?.score_state ?? {
        home:match.data.homeScore ?? null,away:match.data.awayScore ?? null
      }),
      metrics:JSON.stringify(data?.statistics ?? data?.metrics ?? {}),
      eventsState:JSON.stringify(data?.events ?? []),metricSource:PROVIDER
    });
  }
}

async function listFirstRow(tableId, queries) {
  const result = await db.listRows({databaseId:DATABASE_ID,tableId,queries:[...queries,Query.limit(1)]});
  return Array.isArray(result.rows) ? result.rows[0] ?? null : null;
}
async function syncCoreTableFromCatalogue() {
  const catalogueBody = await pitchGet("/leagues");
  const catalogue = unwrap(catalogueBody,"leagues");
  const leagues = approved.map(target => ({target,league:findLeague(catalogue,target)}));
  if (TARGET_TABLE === "seasons") {
    const existing = await listFirstRow("seasons",[Query.equal("seasonKey",SEASON)]);
    if (existing) { skipped++; return {inserted:0,skipped:1,source:"existing season preserved"}; }
    await saveRow("seasons",hashId("football-lab-season|"+SEASON),{
      seasonKey:SEASON,startDate:"2026-07-01T00:00:00.000Z",endDate:"2027-06-30T23:59:59.999Z",active:true
    });
    return {inserted:1,skipped:0};
  }
  if (TARGET_TABLE === "competitions") {
    let created=0,kept=0;
    for (const {target,league} of leagues) {
      const existing=await listFirstRow("competitions",[Query.equal("competitionKey",target.key)]);
      if (existing) { kept++; skipped++; continue; }
      await saveRow("competitions",hashId("football-lab-competition|"+target.key),{
        competitionKey:target.key,providerId:league.id,name:league.name,country:league.country||"",
        gender:league.gender||"men",type:league.type||"league",active:true
      });
      created++;
    }
    return {inserted:created,skipped:kept};
  }
  let created=0,kept=0,fixturesRead=0,blockedCompetitions=[];
  for (const {target,league} of leagues) {
    const response=await pitchGet("/leagues/"+encodeURIComponent(league.id)+"/matches?season="+encodeURIComponent(PROVIDER_SEASON)+"&status=all");
    const matches=unwrap(response,"matches");
    fixturesRead+=matches.length;
    // Türkiye and Saudi fixture IDs still contain unresolved duplicate pairings.
    // Never guess a canonical fixture when the official date/time cannot identify it.
    if (TARGET_TABLE==="matches" && ["super-lig","saudi-pro-league"].includes(target.key)) {
      blockedCompetitions.push(target.key);
      continue;
    }
    const seenTeams=new Map();
    for (const match of matches) {
      const home=matchTeams(match,"home"),away=matchTeams(match,"away");
      for (const team of [home,away]) seenTeams.set(team.id,team);
    }
    if (TARGET_TABLE==="teams") {
      for (const team of seenTeams.values()) {
        const existing=await listFirstRow("teams",[Query.equal("provider",PROVIDER),Query.equal("providerId",team.id)]);
        if (existing) { kept++; skipped++; continue; }
        await saveRow("teams",hashId("football-lab-team|"+PROVIDER+"|"+team.id),{
          providerId:team.id,provider:PROVIDER,name:team.name||team.id,
          ...(team.shortName?{shortName:team.shortName}:{}),...(team.country?{country:team.country}:{}),
          ...(team.logoUrl?{logoUrl:team.logoUrl}:{}),sourceUpdatedAt:new Date().toISOString()
        });
        created++;
      }
    } else if (TARGET_TABLE==="competition_teams") {
      for (const team of seenTeams.values()) {
        const existing=await listFirstRow("competition_teams",[
          Query.equal("competitionKey",target.key),Query.equal("season",SEASON),Query.equal("teamId",team.id)
        ]);
        if (existing) { kept++; skipped++; continue; }
        await saveRow("competition_teams",hashId(target.key+"|"+SEASON+"|"+team.id),{
          competitionKey:target.key,season:SEASON,teamId:team.id,providerTeamId:team.id
        });
        created++;
      }
    } else if (TARGET_TABLE==="matches") {
      for (const match of matches) {
        const excluded=(FIXTURE_EXCLUSIONS.competitions?.[target.key]||[]).includes(match.id);
        if (excluded) { skipped++; continue; }
        const existing=await listFirstRow("matches",[Query.equal("provider",PROVIDER),Query.equal("providerId",match.id)]);
        if (existing) { kept++; skipped++; continue; }
        const normalized=normalizeMatch(match,target,league);
        await saveRow("matches",hashId("football-lab-match|"+PROVIDER+"|"+match.id),normalized.data);
        created++;
      }
    }
    monitor("core_table_import","Processed "+target.key+" catalogue data.",{
      selectedTable:TARGET_TABLE,competition:target.key,providerMatchesRead:matches.length,
      inserted:created,skipped:kept
    });
  }
  return {inserted:created,skipped:kept,fixturesRead,blockedCompetitions};
}


async function listAllScopedRows(tableId,competitionKey) {
  const rows=[];
  let cursor=null;
  while (true) {
    const queries=[Query.equal("season",SEASON),Query.equal("competitionKey",competitionKey),Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page=await db.listRows({databaseId:DATABASE_ID,tableId,queries});
    const batch=Array.isArray(page.rows)?page.rows:[];
    rows.push(...batch);
    if (batch.length<100) break;
    cursor=batch[batch.length-1].$id;
    if (!cursor) throw new Error("Appwrite pagination returned a full page without a cursor for "+tableId+".");
  }
  return rows;
}
function parseStoredMetrics(value) {
  if (typeof value!=="string") return value ?? {};
  try { return JSON.parse(value); } catch { return {raw:value}; }
}
async function saveSeasonAggregate(tableId,uniqueQueries,rowId,data) {
  const existing=await listFirstRow(tableId,uniqueQueries);
  if (existing) {
    await db.updateRow({databaseId:DATABASE_ID,tableId,rowId:existing.$id,data});
    updated++;
  } else {
    await saveRow(tableId,rowId,data);
  }
}
async function syncSeasonAggregateTable() {
  const sourceTable="team_match_stats";
  const groups=new Map();
  let sourceRows=0;
  for (const target of approved) {
    const rows=await listAllScopedRows(sourceTable,target.key);
    sourceRows+=rows.length;
    for (const row of rows) {
      const entityId=row.teamId;
      if (!str(entityId)) continue;
      const key=target.key+"|"+entityId;
      if (!groups.has(key)) groups.set(key,{
        competitionKey:target.key,season:SEASON,entityId,records:[]
      });
      groups.get(key).records.push({
        matchId:row.matchId,period:row.period||"full",
        metrics:parseStoredMetrics(row.metrics),
        ...(row.sourceUpdatedAt?{sourceUpdatedAt:row.sourceUpdatedAt}:{})
      });
    }
  }
  for (const group of groups.values()) {
    group.records.sort((a,b)=>String(a.matchId).localeCompare(String(b.matchId))||String(a.period).localeCompare(String(b.period)));
    const metrics={aggregation:"provider-team-record-bundle-v1",matchRecordCount:group.records.length,records:group.records};
    const data={competitionKey:group.competitionKey,season:SEASON,teamId:group.entityId,
      metrics:JSON.stringify(metrics),metricSource:PROVIDER,metricVersion:"provider-team-record-bundle-v1",
      calculatedAt:new Date().toISOString()};
    const uniqueQueries=[Query.equal("competitionKey",group.competitionKey),Query.equal("season",SEASON),Query.equal("teamId",group.entityId)];
    await saveSeasonAggregate(TARGET_TABLE,uniqueQueries,
      hashId(TARGET_TABLE+"|"+group.competitionKey+"|"+SEASON+"|"+group.entityId),data);
  }
  return {sourceTable,sourceRows,entitiesBuilt:groups.size};
}

async function syncFixtures() {
  monitor("existing_match_load","Loading already-imported 2026/27 match rows for enrichment only.");
  const all=[];
  for (const target of approved) {
    const rows=[];
    let cursor=null;
    while (true) {
      const queries=[Query.equal("season",SEASON),Query.equal("competitionKey",target.key),Query.limit(100)];
      if (cursor) queries.push(Query.cursorAfter(cursor));
      const page=await db.listRows({databaseId:DATABASE_ID,tableId:"matches",queries});
      const batch=Array.isArray(page.rows)?page.rows:[];
      for (const row of batch) {
        if (!str(row.providerId) || !str(row.homeTeamId) || !str(row.awayTeamId) ||
            !str(row.kickoffAt) || !str(row.status)) {
          throw new Error("Existing match row is missing required enrichment fields: "+(row.$id||"unknown"));
        }
        rows.push({
          data:{
            providerId:row.providerId,provider:row.provider||PROVIDER,competitionKey:target.key,season:SEASON,
            homeTeamId:row.homeTeamId,awayTeamId:row.awayTeamId,kickoffAt:row.kickoffAt,status:row.status,
            ...(Number.isInteger(row.homeScore)?{homeScore:row.homeScore}:{}),
            ...(Number.isInteger(row.awayScore)?{awayScore:row.awayScore}:{})
          },
          home:{id:row.homeTeamId},away:{id:row.awayTeamId}
        });
      }
      if (batch.length<100) break;
      cursor=batch[batch.length-1].$id;
      if (!cursor) throw new Error("Appwrite match pagination returned a full page without a row cursor.");
    }
    all.push({target,rows,postponedCount:0});
    monitor("existing_match_load","Loaded existing matches for "+target.key+".",{competition:target.key,existingMatchesLoaded:rows.length});
  }
  const total=all.reduce((n,item)=>n+item.rows.length,0);
  totalMatches=total;
  monitor("existing_match_load","Loaded "+total+" existing match rows. No competitions, teams, memberships or match records will be fetched or written.",{
    existingMatchesLoaded:total,coreRecordsWritten:0,coreImportSkipped:true
  });
  return {all,total};
}
const CHECKPOINT_JOB="pitchapi-enrichment-2026-27";
function checkpointId(matchId,competitionKey,endpointKey) {
  return hashId(CHECKPOINT_JOB+"|"+SEASON+"|"+competitionKey+"|"+matchId+"|"+endpointKey);
}
async function readCheckpoint(matchId,competitionKey,endpointKey) {
  if (TARGET_TABLE !== "import_checkpoints" && TARGET_TABLE !== "shots") return null;
  return getRow("import_checkpoints",checkpointId(matchId,competitionKey,endpointKey));
}
async function writeCheckpoint(matchId,competitionKey,endpointKey,values={}) {
  if (TARGET_TABLE !== "import_checkpoints" && TARGET_TABLE !== "shots") return;
  const id=checkpointId(matchId,competitionKey,endpointKey);
  const previous=await getRow("import_checkpoints",id);
  await saveRow("import_checkpoints",id,{
    jobName:CHECKPOINT_JOB,season:SEASON,competitionKey,matchId,endpoint:endpointKey,
    fetchStatus:values.fetchStatus||previous?.fetchStatus||"pending",
    projectionStatus:values.projectionStatus||previous?.projectionStatus||"pending",
    attempts:Number(previous?.attempts||0)+(values.incrementAttempt?1:0),
    ...(values.lastError?{lastError:String(values.lastError).slice(0,4000)}:{}),
    ...(values.fetchedAt?{fetchedAt:values.fetchedAt}:previous?.fetchedAt?{fetchedAt:previous.fetchedAt}:{}),
    ...(values.projectedAt?{projectedAt:values.projectedAt}:previous?.projectedAt?{projectedAt:previous.projectedAt}:{}),
    updatedAt:new Date().toISOString()
  });
}
async function enrichMatches(all) {
  monitor("match_enrichment","Starting enrichment of existing Appwrite match rows only.");
  if (!WRITE_ENABLED) return;
  const matches=all.flatMap(item=>item.rows.map(row=>({target:item.target,match:row})));
  totalMatches=matches.length; completedMatches=0;
  monitor("match_enrichment","Prepared "+matches.length+" matches for enrichment.");
  matches.sort((a,b)=>{
    const ap=normalize(a.match.data.status).includes("finish")?0:1;
    const bp=normalize(b.match.data.status).includes("finish")?0:1;
    if (ap!==bp) return ap-bp;
    return Date.parse(b.match.data.kickoffAt)-Date.parse(a.match.data.kickoffAt);
  });
  if (MAX_MATCHES > 0 && matches.length > MAX_MATCHES) {
    matches.length = MAX_MATCHES;
    console.log("MATCH_LIMIT_APPLIED "+JSON.stringify({maxMatches:MAX_MATCHES,selectedMatches:matches.length}));
  }
  let enriched=0, skippedByBudget=0;
  for (const entry of matches) {
    completedMatches++;
    if (completedMatches===1 || completedMatches%25===0 || completedMatches===matches.length) monitor("match_enrichment","Processing match "+completedMatches+" of "+matches.length+".",{matchId:entry.match.data.providerId,competition:entry.target.key});
    const status=normalize(entry.match.data.status);
    const finished=["finished","played","ft","full time","after extra time","after penalties"].includes(status);
    const started=["started","live","in progress","in play","first half","second half","half time","halftime","extra time","penalties"].includes(status);
    const kickoff=Date.parse(entry.match.data.kickoffAt);
    const nearKickoff=Number.isFinite(kickoff) && kickoff>Date.now() && kickoff-Date.now()<=48*60*60*1000;
    const requiredKeys = TABLE_ENDPOINTS[TARGET_TABLE] || [];
    const selected = endpoints.filter(item => requiredKeys.includes(item.key) &&
      (item.key!=="live-snapshot" || started) &&
      (item.key!=="shots" || finished) &&
      (finished || started || item.key==="match" || (nearKickoff && item.key==="lineups")));
    for (const endpoint of selected) {
      const path="/matches/"+encodeURIComponent(entry.match.data.providerId)+endpoint.path;
      console.log("MATCH_ENDPOINT "+JSON.stringify({matchId:entry.match.data.providerId,competition:entry.target.key,endpoint:endpoint.key,matchProgress:completedMatches+"/"+matches.length}));
      const matchId=entry.match.data.providerId;
      const checkpoint=await readCheckpoint(matchId,entry.target.key,endpoint.key);
      const cache=await cachedPayload(entry.match,endpoint);
      // Always reproject shots from the existing raw response: earlier checkpoints may
      // have been marked complete even when the old top-level-only parser extracted zero rows.
      if (checkpoint?.projectionStatus==="complete" && cache) {
        skipped++;
        continue;
      }
      try {
        let result;
        if (cache) {
          result=cache.body;
          collectReferenceIds(entry.match,endpoint.key,result);
          skipped++;
        } else {
          // The shots target now performs a real provider backfill for uncached finished matches.
          // A small delay smooths the single-run request rate; quota reservations remain enforced.
          if (TARGET_TABLE === "shots") await sleep(SHOT_REQUEST_DELAY_MS);
          result=await pitchGet(path);
          await savePayload(matchId,endpoint,path,result,entry.match.data.status);
        }
        await writeCheckpoint(matchId,entry.target.key,endpoint.key,{
          fetchStatus:"complete",projectionStatus:"pending",
          fetchedAt:new Date().toISOString(),incrementAttempt:!cache
        });
        if (!(result?.error?.code && !result?.data)) {
          await projectPayload(entry.match,entry.target,endpoint.key,result);
        }
        await writeCheckpoint(matchId,entry.target.key,endpoint.key,{
          fetchStatus:"complete",projectionStatus:"complete",projectedAt:new Date().toISOString()
        });
        if (!cache) enriched++;
      } catch (error) {
        if (["ANALYTICS_UNAVAILABLE","HALVES_UNAVAILABLE","RESOURCE_NOT_FOUND"].includes(error.code)) {
          await recordEndpointAvailability(entry.match,entry.target,endpoint.key,"endpoint_unavailable",{providerCode:error.code});
          await savePayload(matchId,endpoint,path,{error:{code:error.code},data:null},entry.match.data.status);
          await writeCheckpoint(matchId,entry.target.key,endpoint.key,{
            fetchStatus:"unsupported",projectionStatus:"complete",lastError:error.code,
            fetchedAt:new Date().toISOString(),projectedAt:new Date().toISOString(),incrementAttempt:true
          });
          skipped++;
          continue;
        }
        if (["RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED","PROVIDER_DAILY_QUOTA_REACHED"].includes(error.message)) {
          skippedByBudget++;
          console.log("Enrichment paused safely: "+error.message);
          return {enriched,skippedByBudget};
        }
        errors++;
        await writeCheckpoint(matchId,entry.target.key,endpoint.key,{
          fetchStatus:checkpoint?.fetchStatus||"failed",projectionStatus:"failed",
          lastError:error.message,incrementAttempt:true
        });
        console.error("Endpoint failed for "+matchId+" ("+endpoint.key+"): "+error.message);
      }
    }
  }
  return {enriched,skippedByBudget};
}
async function buildDerivedStandings(all) {
  if (!WRITE_ENABLED) return 0;
  let count=0;
  for (const item of all) {
    const table=new Map();
    const ensure=id=>{
      if (!table.has(id)) table.set(id,{teamId:id,played:0,won:0,drawn:0,lost:0,goalsFor:0,goalsAgainst:0,points:0});
      return table.get(id);
    };
    for (const fixture of item.rows) {
      ensure(fixture.home.id); ensure(fixture.away.id);
      const status=normalize(fixture.data.status);
      const finished=["finished","played","ft","full time","after extra time","after penalties"].includes(status);
      if (!finished || !Number.isInteger(fixture.data.homeScore) || !Number.isInteger(fixture.data.awayScore)) continue;
      const home=ensure(fixture.home.id),away=ensure(fixture.away.id);
      home.played++; away.played++;
      home.goalsFor+=fixture.data.homeScore; home.goalsAgainst+=fixture.data.awayScore;
      away.goalsFor+=fixture.data.awayScore; away.goalsAgainst+=fixture.data.homeScore;
      if (fixture.data.homeScore>fixture.data.awayScore) { home.won++; away.lost++; home.points+=3; }
      else if (fixture.data.homeScore<fixture.data.awayScore) { away.won++; home.lost++; away.points+=3; }
      else { home.drawn++; away.drawn++; home.points++; away.points++; }
    }
    const ranked=[...table.values()].sort((a,b)=>
      b.points-a.points || (b.goalsFor-b.goalsAgainst)-(a.goalsFor-a.goalsAgainst) ||
      b.goalsFor-a.goalsFor || a.teamId.localeCompare(b.teamId));
    for (let i=0;i<ranked.length;i++) {
      const row=ranked[i],gd=row.goalsFor-row.goalsAgainst;
      await saveRow("standings",hashId(item.target.key+"|"+SEASON+"|"+row.teamId+"|derived-basic"),{
        competitionKey:item.target.key,season:SEASON,teamId:row.teamId,tableGroup:"derived-basic",
        rank:i+1,played:row.played,won:row.won,drawn:row.drawn,lost:row.lost,
        goalsFor:row.goalsFor,goalsAgainst:row.goalsAgainst,goalDifference:gd,points:row.points,
        payload:JSON.stringify({source:"calculated_from_pitchapi_results",ranking:"points, goal difference, goals for, team ID",officialTieBreakersApplied:false})
      });
      count++;
    }
  }
  return count;
}
async function main() {
  // Each workflow run gets a fresh Step Summary. Older GitHub run logs remain
  // available in their own run and are deliberately not deleted.
  if (process.env.GITHUB_STEP_SUMMARY) {
    const runUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? process.env.GITHUB_SERVER_URL + "/" + process.env.GITHUB_REPOSITORY + "/actions/runs/" + process.env.GITHUB_RUN_ID
      : "";
    writeFileSync(process.env.GITHUB_STEP_SUMMARY,
      "# Football Lab — PitchAPI import report\n\n" +
      "- Run ID: " + (process.env.GITHUB_RUN_ID || "unknown") + "\n" +
      "- Started: " + startedAt + "\n" +
      "- Season: " + SEASON + "\n" +
      "- Mode: " + (WRITE_ENABLED ? "PRODUCTION WRITE" : "READ-ONLY DRY RUN") + "\n" +
      (runUrl ? "- [Open live workflow logs](" + runUrl + ")\n" : "") +
      "\n## Live progress\n");
  }
  console.log("=== FOOTBALL LAB PIPELINE RUN " + (process.env.GITHUB_RUN_ID || "local") + " ===");
  console.log("Previous runs are retained separately; this run starts with a fresh summary.");
  monitor("startup","Checking credentials and required Appwrite tables.");
  if (!PITCH_KEY) throw new Error("Missing PITCHAPI_API_KEY.");
  if (!APPWRITE_API_KEY || !DATABASE_ID) throw new Error("Missing Appwrite server configuration.");
  // Validate only the selected destination and the existing matches source needed for enrichment.
  await db.getTable({databaseId:DATABASE_ID,tableId:appwriteTableId(TARGET_TABLE)});
  if (TARGET_TABLE==="shots") {
    // Read existing raw shot cache where available; uncached matches are fetched directly.
    await db.getTable({databaseId:DATABASE_ID,tableId:"raw_api_responses"});
    await db.getTable({databaseId:DATABASE_ID,tableId:"import_checkpoints"});
  }
  if (TABLE_ENDPOINTS[TARGET_TABLE] || TARGET_TABLE==="standings" ||
      TARGET_TABLE==="team_season_stats") {
    await db.getTable({databaseId:DATABASE_ID,tableId:"matches"});
  }
  await loadLedger();
  monitor("startup",WRITE_ENABLED?"Production write mode enabled.":"READ-ONLY DRY RUN: production data writes are disabled.");
  console.log("Football Lab strict single-table importer | "+SEASON+" | selected destination: "+TARGET_TABLE);
  console.log("Mode: "+(WRITE_ENABLED?"PRODUCTION WRITE":"READ-ONLY DRY RUN"));
  console.log("Quota policy: 15,000/day provider limit; hard stop at "+HARD_DAILY_CAP+"; reserve "+SAFETY_RESERVE+".");
  console.log("UTC daily requests already reserved: "+ledger.reserved+
    (ledger.observedRemaining===null?"":"; provider remaining: "+ledger.observedRemaining));

  if (TARGET_TABLE==="team_season_stats") {
    if (!WRITE_ENABLED) throw new Error("Production confirmation is required; this importer does not run a dry-run import.");
    const result=await syncSeasonAggregateTable();
    console.log(JSON.stringify({status:"success",selectedTable:TARGET_TABLE,season:SEASON,...result,inserted,updated,skipped,errors},null,2));
    return;
  }
  if (CORE_TABLES.has(TARGET_TABLE)) {
    if (!WRITE_ENABLED) throw new Error("Production confirmation is required; this importer does not run a dry-run import.");
    const result=await syncCoreTableFromCatalogue();
    const finishedAt=new Date().toISOString();
    console.log(JSON.stringify({status:"success",selectedTable:TARGET_TABLE,season:SEASON,...result,inserted,updated,skipped,errors,finishedAt},null,2));
    return;
  }
  if (MODEL_OWNED_TABLES.has(TARGET_TABLE)) {
    throw new Error(TARGET_TABLE+" is Football Lab model-owned data, not a PitchAPI import target. It must be populated by the corresponding model/evaluation pipeline; no writes were made.");
  }
  if (!WRITE_ENABLED) throw new Error("Production confirmation is required; this importer does not run a dry-run import.");
  const fixtureResult=await syncFixtures();
  monitor("database_sync",WRITE_ENABLED?"Core competition, team, membership and match imports are disabled; existing match rows are enrichment inputs only.":"Dry run: production data writes are disabled.",{existingMatchesLoaded:fixtureResult.total,coreRecordsWritten:0,coreImportSkipped:true});
  const derivedStandingRows=TARGET_TABLE==="standings" ? await buildDerivedStandings(fixtureResult.all) : 0;
  monitor("standings","Standings calculation stage finished.",{derivedStandingRows});
  const enrichment=TABLE_ENDPOINTS[TARGET_TABLE] ? await enrichMatches(fixtureResult.all) : {enriched:0,skippedByBudget:0};
  monitor("match_enrichment","Match enrichment stage finished.",enrichment||{});
  // Do not create an import_runs record as a side effect of another table's import.
  // The selected table is the only Appwrite write destination.
  monitor("completed","Pipeline reached final reporting.",{fixturesValidated:fixtureResult.total,derivedStandingRows,enrichment:enrichment||{}});
  const finalReport={
    status:enrichment?.skippedByBudget>0?"paused_for_quota_or_run_budget":errors===0?"success":"partial_success",mode:"production-write",selectedTable:TARGET_TABLE,season:SEASON,
    existingMatchesLoaded:fixtureResult.total,coreRecordsWritten:0,requestsUsed:runRequests,quotaDay:ledger.day,
    quotaReserved:ledger.reserved,providerRemaining:ledger.observedRemaining,
    hardDailyCap:HARD_DAILY_CAP,maxMatches:MAX_MATCHES || "all",enrichment,derivedStandingRows,inserted,updated,skipped,errors,
    warning:enrichment?.skippedByBudget>0?"Import paused safely at its run or daily quota budget. Completed matches are cached and checkpointed; rerun the same shots import to resume without refetching completed matches.":errors>0?"Import completed with isolated endpoint/write errors. Successful rows remain saved; inspect failed endpoint logs/checkpoints for targeted recovery.":null
  };
  console.log(JSON.stringify(finalReport,null,2));
  // Endpoint-level failures remain visible in the report and logs, but do not
  // invalidate a completed import when other matches were successfully saved.
  // Fatal setup, quota, and uncaught database errors still fail the workflow.
}
main().catch(error=>{
  monitor("failed","Pipeline stopped: "+(error instanceof Error?error.message:"Unknown failure"),{error:error instanceof Error?error.stack:String(error)});
  console.error("PIPELINE STOPPED: "+(error instanceof Error?error.message:"Unknown failure"));
  process.exit(1);
});
