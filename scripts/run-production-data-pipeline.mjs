import { readFileSync, appendFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client, TablesDB } from "node-appwrite";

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
const RUN_CAP = 3000;
const MAX_RETRIES = 3;
const TIMEOUT_MS = 25000;
const WRITE_ENABLED = envValue("CONFIRM_PRODUCTION_IMPORT").toLowerCase() === "true";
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
  { key:"player-stats", path:"/players", priority:6 },
  { key:"player-halves", path:"/players/halves", priority:7 },
  { key:"momentum", path:"/momentum", priority:8 },
  { key:"advanced-team", path:"/advanced", priority:9 },
  { key:"advanced-players", path:"/advanced/players", priority:10 },
  { key:"passing-network", path:"/advanced/network", priority:11 },
  { key:"heatmaps", path:"/heatmaps", priority:12 },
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
const playerIdsToFetch = new Set();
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
  try { return await db.getRow({databaseId:DATABASE_ID,tableId,rowId}); }
  catch (e) { if (e?.code === 404 || e?.type === "row_not_found") return null; throw e; }
}
async function saveRow(tableId,rowId,data) {
  try {
    await db.createRow({databaseId:DATABASE_ID,tableId,rowId,data,permissions:[]});
    inserted++;
  } catch (e) {
    if (e?.code !== 409 && e?.type !== "row_already_exists") throw e;
    await db.updateRow({databaseId:DATABASE_ID,tableId,rowId,data});
    updated++;
  }
}
async function loadLedger() {
  const day = utcDay();
  ledgerRowId = hashId("pitchapi-quota-ledger|" + day);
  const row = await getRow("raw_api_responses",ledgerRowId);
  ledger = row ? JSON.parse(row.response || "{}") : {
    day, reserved:0, quotaLimit:DAILY_LIMIT, observedRemaining:null, lastAttemptAt:null
  };
  if (ledger.day !== day) throw new Error("Quota ledger date mismatch; refusing API calls.");
}
async function persistLedger() {
  await saveRow("raw_api_responses",ledgerRowId,{
    provider:PROVIDER,endpoint:"quota-ledger",params:JSON.stringify({utcDay:ledger.day}),
    response:JSON.stringify(ledger),fetchedAt:new Date().toISOString(),
    entityType:"quota-ledger",entityId:ledger.day,contentHash:hashId(JSON.stringify(ledger))
  });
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
      let body;
      try { body = raw ? JSON.parse(raw) : null; }
      catch { throw new Error("PitchAPI returned non-JSON for " + path + "."); }
      if (response.ok) { console.log("PITCHAPI_REQUEST_OK "+JSON.stringify({path,status:response.status,providerRemaining:ledger.observedRemaining})); return body; }
      const code = body?.error?.code || "UNKNOWN_ERROR";
      const error = new Error("PitchAPI HTTP " + response.status + " " + code + " at " + path);
      if (code === "DAILY_QUOTA_EXCEEDED") throw new Error("PROVIDER_DAILY_QUOTA_REACHED");
      if (code === "ANALYTICS_UNAVAILABLE" || code === "HALVES_UNAVAILABLE" || code === "RESOURCE_NOT_FOUND") {
        error.code = code;
        throw error;
      }
      if (![408,429,500,502,503,504].includes(response.status) || attempt===MAX_RETRIES) throw error;
      const retry = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(retry) && retry>0 ? Math.min(retry*1000,30000) : Math.min(1000*2**attempt,8000));
      lastError = error;
    } catch (error) {
      lastError = error;
      if (["PROVIDER_DAILY_QUOTA_REACHED","RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED"].includes(error.message)) throw error;
      if (error.code === "ANALYTICS_UNAVAILABLE" || error.code === "HALVES_UNAVAILABLE" || error.code === "RESOURCE_NOT_FOUND") throw error;
      if (attempt===MAX_RETRIES || !/(fetch failed|timeout|network|socket)/i.test(String(error))) throw error;
      await sleep(Math.min(1000*2**attempt,8000));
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
function num(v) { return typeof v==="number" && Number.isFinite(v) ? v : undefined; }
function str(v) { return typeof v==="string" && v.length ? v : undefined; }
function collectReferenceIds(match,endpointKey,result) {
  const data=result?.data ?? result;
  if (endpointKey==="events") {
    for (const item of arrayAt(data,["events"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      if (str(item.player?.id)) playerIdsToFetch.add(item.player.id);
      if (str(item.sub_in_player?.id)) playerIdsToFetch.add(item.sub_in_player.id);
    }
  }
  if (endpointKey==="shots") {
    for (const item of arrayAt(data,["shots"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      if (str(item.player?.id)) playerIdsToFetch.add(item.player.id);
    }
  }
  if (endpointKey==="player-stats" || endpointKey==="player-halves") {
    for (const item of arrayAt(data,["players","player_stats"])) {
      const playerId=str(item.player?.id) || str(item.player_id) || str(item.id);
      if (playerId) playerIdsToFetch.add(playerId);
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
    }
  }
  if (endpointKey==="lineups") {
    for (const side of ["home","away"]) {
      const sheet=data?.[side];
      if (!sheet || typeof sheet!=="object") continue;
      teamIdsToFetch.add(side==="home"?match.home.id:match.away.id);
      for (const group of ["starters","substitutes","bench"]) {
        for (const item of (Array.isArray(sheet[group])?sheet[group]:[])) {
          const playerId=str(item.player?.id) || str(item.id);
          if (playerId) playerIdsToFetch.add(playerId);
        }
      }
    }
  }
}
async function projectPayload(match,target,endpointKey,result) {
  const data=result?.data ?? result;
  if (endpointKey==="events") {
    for (const item of arrayAt(data,["events"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      if (str(item.player?.id)) playerIdsToFetch.add(item.player.id);
      if (str(item.sub_in_player?.id)) playerIdsToFetch.add(item.sub_in_player.id);
      const eventId=str(item.id) || hashId(JSON.stringify(item));
      await saveRow("match_events",hashId(match.data.providerId+"|"+eventId),{
        competitionKey:target.key,season:SEASON,matchId:match.data.providerId,providerEventId:eventId,
        type:str(item.type) || "unknown",...(Number.isInteger(item.minute)?{minute:item.minute}:{}),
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
    for (const item of arrayAt(data,["shots"])) {
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      if (str(item.player?.id)) playerIdsToFetch.add(item.player.id);
      const shotId=str(item.id) || hashId(JSON.stringify(item));
      await saveRow("shots",hashId(match.data.providerId+"|"+shotId),{
        competitionKey:target.key,season:SEASON,matchId:match.data.providerId,providerShotId:shotId,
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
    const sides=[["home",data?.home],["away",data?.away]];
    for (const [side,metrics] of sides) {
      if (!metrics || typeof metrics!=="object") continue;
      const teamId=side==="home"?match.home.id:match.away.id;
      await saveRow("team_match_stats",hashId(match.data.providerId+"|"+teamId+"|full"),{
        competitionKey:target.key,season:SEASON,matchId:match.data.providerId,teamId,
        period:"full",metrics:JSON.stringify(metrics),metricSource:PROVIDER,sourceUpdatedAt:new Date().toISOString()
      });
    }
  }
  if (endpointKey==="player-stats" || endpointKey==="player-halves") {
    for (const item of arrayAt(data,["players","player_stats"])) {
      const playerId=str(item.player?.id) || str(item.player_id) || str(item.id);
      if (!playerId) continue;
      playerIdsToFetch.add(playerId);
      if (str(item.team_id)) teamIdsToFetch.add(item.team_id);
      if (endpointKey==="player-halves") continue;
      await saveRow("player_match_stats",hashId(match.data.providerId+"|"+playerId),{
        competitionKey:target.key,season:SEASON,matchId:match.data.providerId,playerId,
        ...(str(item.team_id)?{teamId:item.team_id}:{}),
        ...(Number.isInteger(item.minutes)?{minutes:item.minutes}:{}),
        metrics:JSON.stringify(item),metricSource:PROVIDER,sourceUpdatedAt:new Date().toISOString()
      });
    }
  }
  if (endpointKey==="lineups") {
    for (const side of ["home","away"]) {
      const sheet=data?.[side];
      if (!sheet || typeof sheet!=="object") continue;
      const teamId=side==="home"?match.home.id:match.away.id;
      teamIdsToFetch.add(teamId);
      const groups=[["starters",true],["substitutes",false],["bench",false]];
      for (const [group,isStarting] of groups) {
        for (const item of (Array.isArray(sheet[group])?sheet[group]:[])) {
          const playerId=str(item.player?.id) || str(item.id);
          if (!playerId) continue;
          playerIdsToFetch.add(playerId);
          await saveRow("match_lineups",hashId(match.data.providerId+"|"+teamId+"|"+playerId),{
            competitionKey:target.key,season:SEASON,matchId:match.data.providerId,teamId,playerId,
            isStarting, ...(Number.isInteger(item.shirt_number)?{shirtNumber:item.shirt_number}:{}),
            ...(str(item.position)?{position:item.position.slice(0,50)}:{}),
            ...(str(sheet.formation)?{formation:sheet.formation.slice(0,30)}:{}),
            lineupStatus:sheet.confirmed===true?"confirmed":"predicted",
            ...(num(item.pitch_x)!==undefined?{x:item.pitch_x}:{}),
            ...(num(item.pitch_y)!==undefined?{y:item.pitch_y}:{})
          });
        }
      }
    }
  }
}
async function syncFixtures() {
  monitor("fixture_validation","Loading fixtures for the approved 2026/27 competitions.");
  const catalogue=unwrap(await pitchGet("/leagues"),"leagues");
  const mappings=approved.map(target=>({target,league:findLeague(catalogue,target)}));
  const all=[];
  for (const {target,league} of mappings) {
    monitor("fixture_validation","Fetching "+target.key+" fixtures.",{competition:target.key});
    const body=await pitchGet("/leagues/"+encodeURIComponent(league.id)+
      "/matches?season="+encodeURIComponent(PROVIDER_SEASON)+"&status=all");
    const matches=unwrap(body,"matches");
    const seen=new Set();
    let normalized=matches.map(item=>normalizeMatch(item,target,league));
    if (target.key==="saudi-pro-league") {
      const obsoleteSaudiIds=new Set();
      for (const [obsoleteId,officialDateTime] of Object.entries(SAUDI_RESCHEDULED_KICKOFFS)) {
        const obsolete=normalized.find(row=>row.data.providerId===obsoleteId);
        if (!obsolete || !normalize(obsolete.data.status).includes("postponed")) {
          throw new Error("Saudi revised-calendar validation failed: expected postponed record missing for "+obsoleteId+".");
        }
        const replacements=normalized.filter(row=>row.data.providerId!==obsoleteId &&
          row.home.id===obsolete.home.id && row.away.id===obsolete.away.id);
        if (replacements.length!==1) {
          throw new Error("Saudi revised-calendar validation failed: expected exactly one replacement for "+obsoleteId+
            ", found "+replacements.length+".");
        }
        const replacement=replacements[0];
        const expectedDate=officialDateTime.slice(0,10);
        const replacementDate=replacement.data.kickoffAt.slice(0,10);
        if (normalize(replacement.data.status).includes("postponed") || replacementDate!==expectedDate) {
          throw new Error("Saudi revised-calendar validation failed for "+obsoleteId+
            ": replacement "+replacement.data.providerId+" does not match official date "+expectedDate+".");
        }
        obsoleteSaudiIds.add(obsoleteId);
        console.log("EXCLUDED_OBSOLETE_POSTPONED_FIXTURE "+JSON.stringify({
          providerMatchId:obsoleteId,
          replacementProviderMatchId:replacement.data.providerId,
          homeTeam:obsolete.home.name || obsolete.home.id,
          awayTeam:obsolete.away.name || obsolete.away.id,
          obsoleteStatus:obsolete.data.status,
          replacementStatus:replacement.data.status,
          officialRevisedDate:expectedDate,
          replacementKickoffAt:replacement.data.kickoffAt
        }));
      }
      if (obsoleteSaudiIds.size!==54) {
        throw new Error("Saudi revised-calendar validation failed: expected 54 obsolete postponed rows, verified "+
          obsoleteSaudiIds.size+".");
      }
      console.log("Saudi postponed-record reconciliation: verified "+obsoleteSaudiIds.size+
        " obsolete rows against unique replacement fixtures; obsolete rows excluded from canonical import.");
    }
    const blockedIds=FIXTURE_EXCLUSIONS.competitions[target.key] || [];
    if (blockedIds.length) {
      const blockedSet=new Set(blockedIds);
      const presentBlocked=normalized.filter(row=>blockedSet.has(row.data.providerId));
      if (presentBlocked.length!==blockedSet.size) {
        const presentIds=new Set(presentBlocked.map(row=>row.data.providerId));
        const missing=blockedIds.filter(id=>!presentIds.has(id));
        throw new Error("Domestic exclusion registry mismatch for "+target.key+": expected "+blockedSet.size+
          " blocked IDs, found "+presentBlocked.length+"; missing="+missing.join(", "));
      }
      normalized=normalized.filter(row=>!blockedSet.has(row.data.providerId));
      console.log("EXCLUDED_VERIFIED_DOMESTIC_FIXTURES "+JSON.stringify({competition:target.key,count:presentBlocked.length,providerMatchIds:blockedIds}));
    }
    const expectedFormat=EXPECTED_DOMESTIC_FORMATS[target.key];
    if (expectedFormat) {
      const clubIds=new Set(normalized.flatMap(row=>[row.home.id,row.away.id]));
      const directionalGroups=new Map();
      const perTeamCounts=new Map();
      for (const row of normalized) {
        const key=row.home.id+" -> "+row.away.id;
        if (!directionalGroups.has(key)) directionalGroups.set(key,[]);
        directionalGroups.get(key).push({
          providerMatchId:row.data.providerId,
          home:row.home.name || row.home.id,
          away:row.away.name || row.away.id,
          kickoffAt:row.data.kickoffAt,
          status:row.data.status
        });
        for (const [team,side] of [[row.home,"home"],[row.away,"away"]]) {
          if (!perTeamCounts.has(team.id)) perTeamCounts.set(team.id,{
            teamId:team.id,teamName:team.name || team.id,home:0,away:0,total:0
          });
          const counts=perTeamCounts.get(team.id);
          counts[side]++;
          counts.total++;
        }
      }
      const repeatedDirectionalFixtures=[...directionalGroups.entries()]
        .filter(([,rows])=>rows.length>1)
        .map(([pair,rows])=>({pair,count:rows.length,fixtures:rows}));
      const expectedPerSide=expectedFormat.teams-1;
      const invalidTeamCounts=[...perTeamCounts.values()]
        .filter(row=>row.home!==expectedPerSide || row.away!==expectedPerSide || row.total!==expectedPerSide*2)
        .sort((a,b)=>a.teamName.localeCompare(b.teamName));
      console.log(target.key+" provider format check: "+clubIds.size+" clubs, "+normalized.length+
        " records, "+directionalGroups.size+" distinct home-away pairings, "+
        repeatedDirectionalFixtures.length+" repeated directional pairings, "+
        invalidTeamCounts.length+" clubs with invalid home/away counts; expected "+
        expectedFormat.teams+" clubs, "+expectedFormat.matches+" fixtures and "+
        expectedPerSide+" home plus "+expectedPerSide+" away per club.");
      if (clubIds.size!==expectedFormat.teams || normalized.length!==expectedFormat.matches ||
          directionalGroups.size!==expectedFormat.matches || repeatedDirectionalFixtures.length>0 ||
          perTeamCounts.size!==expectedFormat.teams || invalidTeamCounts.length>0) {
        console.error("DOMESTIC_FIXTURE_ANOMALIES "+JSON.stringify({
          competition:target.key,
          expectedTeams:expectedFormat.teams,
          expectedFixtures:expectedFormat.matches,
          expectedHomeAwayPerTeam:{home:expectedPerSide,away:expectedPerSide},
          receivedTeams:clubIds.size,
          receivedRecords:normalized.length,
          distinctDirectionalPairings:directionalGroups.size,
          repeatedDirectionalFixtures,
          invalidTeamCounts
        }));
        throw new Error("Competition fixture data anomaly for "+target.key+
          ". Refusing to import until every club has the official home-away fixture balance.");
      }
    }
    const postponed=normalized.filter(row=>normalize(row.data.status).includes("postponed"));
    const rows=normalized.filter(row=>!normalize(row.data.status).includes("postponed"));
    for (const row of rows) {
      teamIdsToFetch.add(row.home.id); teamIdsToFetch.add(row.away.id);
      if (seen.has(row.data.providerId)) throw new Error("Duplicate fixture ID in "+target.key);
      seen.add(row.data.providerId);
    }
    console.log(target.key+": excluded "+postponed.length+" genuinely postponed fixture(s) from production sync.");
    for (const item of postponed) {
      console.log("POSTPONED_FIXTURE "+JSON.stringify({
        competition:target.key,
        providerMatchId:item.data.providerId,
        homeTeam:item.home.name || item.home.id,
        awayTeam:item.away.name || item.away.id,
        kickoffAt:item.data.kickoffAt,
        status:item.data.status
      }));
    }
    all.push({target,league,rows,postponedCount:postponed.length});
  }
  const total=all.reduce((n,item)=>n+item.rows.length,0);
  totalMatches=total;
  console.log("Validated "+total+" fixtures across "+all.length+" approved competitions.");
  monitor("fixture_validation","Validated "+total+" fixtures across "+all.length+" approved competitions.",{fixturesValidated:total,competitionsValidated:all.length});
  console.log("Competition counts (postponed excluded): "+all.map(x=>x.target.key+"="+x.rows.length).join(", "));
  console.log("Postponed fixtures excluded: "+all.reduce((n,item)=>n+item.postponedCount,0));
  if (!WRITE_ENABLED) return {all,total};
  await saveRow("seasons","season-2026-27",{seasonKey:SEASON,active:true});
  const teamsSeen=new Set(), membershipsSeen=new Set();
  for (const item of all) {
    await saveRow("competitions",item.target.key,{
      competitionKey:item.target.key,providerId:item.league.id,name:item.league.name,
      ...(str(item.league.country)?{country:item.league.country}:{}),active:true
    });
    for (const match of item.rows) {
      for (const team of [match.home,match.away]) {
        if (!teamsSeen.has(team.id)) {
          await saveRow("teams",team.id,{
            providerId:team.id,provider:PROVIDER,
            ...(str(team.name)?{name:team.name}:{}),...(str(team.shortName)?{shortName:team.shortName}:{}),
            ...(str(team.country)?{country:team.country}:{}),...(str(team.logoUrl)?{logoUrl:team.logoUrl}:{})
          });
          teamsSeen.add(team.id);
        }
        const membership=item.target.key+"|"+team.id;
        if (!membershipsSeen.has(membership)) {
          await saveRow("competition_teams",hashId(membership+"|"+SEASON),{
            competitionKey:item.target.key,season:SEASON,teamId:team.id,providerTeamId:team.id
          });
          membershipsSeen.add(membership);
        }
      }
      await saveRow("matches",match.data.providerId,match.data);
    }
  }
  return {all,total};
}
async function enrichMatches(all) {
  monitor("match_enrichment","Starting match endpoint enrichment.");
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
  let enriched=0, skippedByBudget=0;
  for (const entry of matches) {
    completedMatches++;
    if (completedMatches===1 || completedMatches%25===0 || completedMatches===matches.length) monitor("match_enrichment","Processing match "+completedMatches+" of "+matches.length+".",{matchId:entry.match.data.providerId,competition:entry.target.key});
    const status=normalize(entry.match.data.status);
    const finished=["finished","played","ft","full time","after extra time","after penalties"].includes(status);
    const started=["started","live","in progress","in play","first half","second half","half time","halftime","extra time","penalties"].includes(status);
    const kickoff=Date.parse(entry.match.data.kickoffAt);
    const nearKickoff=Number.isFinite(kickoff) && kickoff>Date.now() && kickoff-Date.now()<=48*60*60*1000;
    const selected=finished
      ? endpoints.filter(item=>item.key!=="live-snapshot")
      : started
        ? endpoints.filter(item=>["match","lineups","live-snapshot"].includes(item.key))
        : nearKickoff
          ? endpoints.filter(item=>["match","lineups"].includes(item.key))
          : endpoints.filter(item=>item.key==="match");
    for (const endpoint of selected) {
      const path="/matches/"+encodeURIComponent(entry.match.data.providerId)+endpoint.path;
      console.log("MATCH_ENDPOINT "+JSON.stringify({matchId:entry.match.data.providerId,competition:entry.target.key,endpoint:endpoint.key,matchProgress:completedMatches+"/"+matches.length}));
      const cache=await cachedPayload(entry.match,endpoint);
      if (cache) { collectReferenceIds(entry.match,endpoint.key,cache.body); skipped++; continue; }
      try {
        const result=await pitchGet(path);
        await savePayload(entry.match.data.providerId,endpoint,path,result,entry.match.data.status);
        await projectPayload(entry.match,entry.target,endpoint.key,result);
        enriched++;
      } catch (error) {
        if (["ANALYTICS_UNAVAILABLE","HALVES_UNAVAILABLE","RESOURCE_NOT_FOUND"].includes(error.code)) {
          await savePayload(entry.match.data.providerId,endpoint,path,{error:{code:error.code},data:null},entry.match.data.status);
          skipped++;
          continue;
        }
        if (["RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED","PROVIDER_DAILY_QUOTA_REACHED"].includes(error.message)) {
          skippedByBudget++;
          console.log("Enrichment paused safely: "+error.message);
          return {enriched,skippedByBudget};
        }
        errors++;
        console.error("Endpoint failed for "+entry.match.data.providerId+" ("+endpoint.key+"): "+error.message);
      }
    }
  }
  return {enriched,skippedByBudget};
}
async function syncReferenceProfiles() {
  if (!WRITE_ENABLED) return {teams:0,players:0};
  let teams=0,players=0;
  for (const teamId of teamIdsToFetch) {
    const rowId=hashId("pitchapi-reference|team|"+teamId);
    const cached=await getRow("raw_api_responses",rowId);
    if (cached) { skipped++; continue; }
    try {
      const path="/teams/"+encodeURIComponent(teamId);
      const result=await pitchGet(path);
      const data=result?.data ?? result;
      await saveRow("teams",teamId,{
        providerId:teamId,provider:PROVIDER,
        ...(str(data.name)?{name:data.name}:{}),
        ...(str(data.short_name)?{shortName:data.short_name}:{}),
        ...(str(data.country)?{country:data.country}:{}),
        ...(str(data.image_url ?? data.image)?{logoUrl:data.image_url ?? data.image}:{}),
        ...(str(data.stadium?.name ?? data.stadium)?{stadium:data.stadium?.name ?? data.stadium}:{})
      });
      await saveRow("raw_api_responses",rowId,{
        provider:PROVIDER,endpoint:path,params:JSON.stringify({id:teamId}),
        response:JSON.stringify(result),fetchedAt:new Date().toISOString(),
        entityType:"reference-profile",entityId:teamId,contentHash:hashId(JSON.stringify(result))
      });
      teams++;
    } catch (error) {
      if (["RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED","PROVIDER_DAILY_QUOTA_REACHED"].includes(error.message)) {
        console.log("Reference-profile sync paused safely: "+error.message);
        return {teams,players,paused:true};
      }
      if (error.code==="RESOURCE_NOT_FOUND") {
        await saveRow("raw_api_responses",rowId,{
          provider:PROVIDER,endpoint:"/teams/"+teamId,params:JSON.stringify({id:teamId}),
          response:JSON.stringify({error:{code:error.code}}),fetchedAt:new Date().toISOString(),
          entityType:"reference-profile",entityId:teamId,contentHash:hashId(error.code)
        });
      } else { errors++; console.error("Team profile failed for "+teamId+": "+error.message); }
    }
  }
  for (const playerId of playerIdsToFetch) {
    const rowId=hashId("pitchapi-reference|player|"+playerId);
    const cached=await getRow("raw_api_responses",rowId);
    if (cached) { skipped++; continue; }
    try {
      const path="/players/"+encodeURIComponent(playerId);
      const result=await pitchGet(path);
      const data=result?.data ?? result;
      await saveRow("players",playerId,{
        providerId:playerId,provider:PROVIDER,
        ...(str(data.name ?? data.full_name)?{fullName:data.name ?? data.full_name}:{}),
        ...(str(data.country ?? data.nationality)?{nationality:data.country ?? data.nationality}:{}),
        ...(str(data.position)?{position:data.position}:{}),
        ...(str(data.image_url ?? data.image)?{photoUrl:data.image_url ?? data.image}:{})
      });
      await saveRow("raw_api_responses",rowId,{
        provider:PROVIDER,endpoint:path,params:JSON.stringify({id:playerId}),
        response:JSON.stringify(result),fetchedAt:new Date().toISOString(),
        entityType:"reference-profile",entityId:playerId,contentHash:hashId(JSON.stringify(result))
      });
      players++;
    } catch (error) {
      if (["RUN_BUDGET_REACHED","DAILY_SAFETY_CAP_REACHED","PROVIDER_DAILY_QUOTA_REACHED"].includes(error.message)) {
        console.log("Reference-profile sync paused safely: "+error.message);
        return {teams,players,paused:true};
      }
      if (error.code==="RESOURCE_NOT_FOUND") {
        await saveRow("raw_api_responses",rowId,{
          provider:PROVIDER,endpoint:"/players/"+playerId,params:JSON.stringify({id:playerId}),
          response:JSON.stringify({error:{code:error.code}}),fetchedAt:new Date().toISOString(),
          entityType:"reference-profile",entityId:playerId,contentHash:hashId(error.code)
        });
      } else { errors++; console.error("Player profile failed for "+playerId+": "+error.message); }
    }
  }
  return {teams,players};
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
      "# Football Lab — PitchAPI import report\\n\\n" +
      "- Run ID: " + (process.env.GITHUB_RUN_ID || "unknown") + "\\n" +
      "- Started: " + startedAt + "\\n" +
      "- Season: " + SEASON + "\\n" +
      "- Mode: " + (WRITE_ENABLED ? "PRODUCTION WRITE" : "READ-ONLY DRY RUN") + "\\n" +
      (runUrl ? "- [Open live workflow logs](" + runUrl + ")\\n" : "") +
      "\\n## Live progress\\n");
  }
  console.log("=== FOOTBALL LAB PIPELINE RUN " + (process.env.GITHUB_RUN_ID || "local") + " ===");
  console.log("Previous runs are retained separately; this run starts with a fresh summary.");
  monitor("startup","Checking credentials and required Appwrite tables.");
  if (!PITCH_KEY) throw new Error("Missing PITCHAPI_API_KEY.");
  if (!APPWRITE_API_KEY || !DATABASE_ID) throw new Error("Missing Appwrite server configuration.");
  for (const table of ["competitions","seasons","teams","players","competition_teams","matches","match_events","match_lineups",
    "team_match_stats","player_match_stats","shots","standings","raw_api_responses","import_runs"]) {
    await db.getTable({databaseId:DATABASE_ID,tableId:table});
  }
  await loadLedger();
  monitor("startup",WRITE_ENABLED?"Production write mode enabled.":"READ-ONLY DRY RUN: production data writes are disabled.");
  console.log("Football Lab integrated data pipeline | "+SEASON);
  console.log("Mode: "+(WRITE_ENABLED?"PRODUCTION WRITE":"READ-ONLY DRY RUN"));
  console.log("Quota policy: 15,000/day provider limit; hard stop at "+HARD_DAILY_CAP+"; reserve "+SAFETY_RESERVE+".");
  console.log("UTC daily requests already reserved: "+ledger.reserved+
    (ledger.observedRemaining===null?"":"; provider remaining: "+ledger.observedRemaining));
  const fixtureResult=await syncFixtures();
  monitor("database_sync",WRITE_ENABLED?"Fixture validation complete; writing core records.":"Dry run: core database writes skipped.",{fixturesValidated:fixtureResult.total});
  const derivedStandingRows=await buildDerivedStandings(fixtureResult.all);
  monitor("standings","Standings calculation stage finished.",{derivedStandingRows});
  const enrichment=await enrichMatches(fixtureResult.all);
  monitor("match_enrichment","Match enrichment stage finished.",enrichment||{});
  monitor("reference_profiles","Synchronizing team and player profiles.");
  const referenceProfiles=await syncReferenceProfiles();
  monitor("reference_profiles","Reference profile stage finished.",referenceProfiles);
  if (WRITE_ENABLED) {
    const finishedAt=new Date().toISOString();
    await saveRow("import_runs",hashId("integrated-pipeline|"+startedAt),{
      jobName:"pitchapi-integrated-2026-27",status:errors?"partial":"success",
      requestsUsed:runRequests,inserted,updated,skipped,errors,startedAt,finishedAt,
      details:JSON.stringify({
        season:SEASON,competitions:approved.map(x=>x.key),fixtures:fixtureResult.total,
        enrichedEndpoints:enrichment?.enriched||0,pausedForBudget:enrichment?.skippedByBudget||0,
        derivedStandingRows,referenceProfiles,
        quotaDay:ledger.day,quotaReserved:ledger.reserved,quotaRemainingObserved:ledger.observedRemaining,
        hardDailyCap:HARD_DAILY_CAP,safetyReserve:SAFETY_RESERVE
      })
    });
  }
  monitor("completed","Pipeline reached final reporting.",{fixturesValidated:fixtureResult.total,derivedStandingRows,referenceProfiles,enrichment:enrichment||{}});
  console.log(JSON.stringify({
    status:"success",mode:WRITE_ENABLED?"write":"dry-run",season:SEASON,
    fixtures:fixtureResult.total,requestsUsed:runRequests,quotaDay:ledger.day,
    quotaReserved:ledger.reserved,providerRemaining:ledger.observedRemaining,
    hardDailyCap:HARD_DAILY_CAP,enrichment,derivedStandingRows,referenceProfiles,inserted,updated,skipped,errors
  },null,2));
}
main().catch(error=>{
  monitor("failed","Pipeline stopped: "+(error instanceof Error?error.message:"Unknown failure"),{error:error instanceof Error?error.stack:String(error)});
  console.error("PIPELINE STOPPED: "+(error instanceof Error?error.message:"Unknown failure"));
  process.exit(1);
});
