import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client, TablesDB } from "node-appwrite";

const BASE_URL = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const PITCH_KEY = process.env.PITCHAPI_API_KEY;
const APPWRITE_ENDPOINT = process.env.APPWRITE_ENDPOINT;
const APPWRITE_PROJECT_ID = process.env.APPWRITE_PROJECT_ID;
const APPWRITE_API_KEY = process.env.APPWRITE_API_KEY;
const DATABASE_ID = process.env.APPWRITE_DATABASE_ID;
const SEASON = "2026/27";
const PROVIDER_SEASON = "2026/2027";
const PROVIDER = "pitchapi";
const FIXTURE_EXCLUSIONS = JSON.parse(readFileSync(new URL("../src/lib/domestic-fixture-exclusions.json", import.meta.url), "utf8"));
const CONCURRENCY = 2;
const MAX_RETRIES = 3;
const TIMEOUT_MS = 25000;
const WRITE_ENABLED = process.env.CONFIRM_PRODUCTION_IMPORT === "true";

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

const normalize = value => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hashId = value => createHash("sha256").update(value).digest("hex").slice(0, 32);

function unwrap(body, key) {
  const list = body?.data?.[key];
  if (!Array.isArray(list)) throw new Error("Unexpected PitchAPI response: expected data." + key + "[].");
  return list;
}
function findLeague(catalogue, target) {
  const names = target.names.map(normalize);
  const found = catalogue.filter(item => names.includes(normalize(item.name)) &&
    (target.countries === null || target.countries.map(normalize).includes(normalize(item.country_code ?? item.country))));
  if (found.length !== 1) throw new Error("Competition mapping " + target.key + " is " +
    (found.length ? "ambiguous" : "missing") + "; refusing production import.");
  const seasons = Array.isArray(found[0].seasons) ? found[0].seasons.map(s =>
    typeof s === "string" ? s : s?.name ?? s?.season ?? s?.id).filter(Boolean).map(String) : [];
  if (!seasons.includes(PROVIDER_SEASON)) {
    throw new Error("Provider season " + PROVIDER_SEASON + " not verified for " + target.key +
      "; available: " + seasons.join(", "));
  }
  return found[0];
}
let pitchRequests = 0;
async function pitchGet(path) {
  let last;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    pitchRequests++;
    try {
      const response = await fetch(BASE_URL + path, {
        headers: { "X-API-KEY": PITCH_KEY, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      const raw = await response.text();
      let body;
      try { body = raw ? JSON.parse(raw) : null; }
      catch { throw new Error("PitchAPI returned non-JSON for " + path + "."); }
      if (response.ok) return body;
      const code = body?.error?.code || "UNKNOWN_ERROR";
      const error = new Error("PitchAPI HTTP " + response.status + " " + code + " at " + path);
      if (![408,429,500,502,503,504].includes(response.status) || attempt === MAX_RETRIES) throw error;
      const retry = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1000,30000) : Math.min(1000 * 2 ** attempt,8000));
      last = error;
    } catch (error) {
      last = error;
      if (attempt === MAX_RETRIES || !/(fetch failed|timeout|network|socket)/i.test(String(error))) throw error;
      await sleep(Math.min(1000 * 2 ** attempt,8000));
    }
  }
  throw last ?? new Error("PitchAPI request failed.");
}
async function mapLimit(items, limit, worker) {
  let next = 0;
  const results = new Array(items.length);
  await Promise.all(Array.from({length:Math.min(limit,items.length)}, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i],i);
    }
  }));
  return results;
}
function teamFrom(match, side) {
  const value = match?.[side + "_team"] ?? match?.[side + "Team"];
  const id = value?.id ?? match?.[side + "_team_id"];
  if (typeof id !== "string" || !id.startsWith("t_")) throw new Error("Fixture missing valid " + side + " team ID.");
  return { id, name: typeof value?.name === "string" ? value.name : undefined,
    shortName: typeof value?.short_name === "string" ? value.short_name : undefined,
    country: typeof value?.country === "string" ? value.country : undefined,
    logoUrl: typeof value?.image === "string" ? value.image : (typeof value?.logo === "string" ? value.logo : undefined) };
}
function normalizeMatch(match, target, league) {
  if (!match || typeof match.id !== "string" || !/^m_[A-Za-z0-9]{6}$/.test(match.id)) {
    throw new Error("Invalid provider match ID in " + target.key + ".");
  }
  if (match.league?.id && match.league.id !== league.id) throw new Error("League mismatch for " + match.id + ".");
  const home = teamFrom(match,"home");
  const away = teamFrom(match,"away");
  const kickoff = match.time_utc ?? match.kickoff_at;
  if (typeof kickoff !== "string" || Number.isNaN(Date.parse(kickoff))) {
    throw new Error("Missing valid UTC kickoff timestamp for " + match.id + "; refusing to invent one.");
  }
  if (typeof match.status !== "string") throw new Error("Missing status for " + match.id + ".");
  const data = {
    providerId: match.id, provider: PROVIDER, competitionKey: target.key, season: SEASON,
    homeTeamId: home.id, awayTeamId: away.id, kickoffAt: new Date(kickoff).toISOString(),
    status: match.status, fetchedAt: new Date().toISOString()
  };
  if (Number.isInteger(match.score_home)) data.homeScore = match.score_home;
  if (Number.isInteger(match.score_away)) data.awayScore = match.score_away;
  const venue = match.stadium?.name ?? match.venue?.name ?? match.stadium ?? match.venue;
  if (typeof venue === "string") data.venue = venue.slice(0,255);
  if (typeof match.referee === "string") data.referee = match.referee.slice(0,255);
  if (Number.isInteger(match.attendance)) data.attendance = match.attendance;
  return { data, home, away };
}

if (!PITCH_KEY) throw new Error("Missing PITCHAPI_API_KEY.");
if (!APPWRITE_ENDPOINT || !APPWRITE_PROJECT_ID || !APPWRITE_API_KEY || !DATABASE_ID) {
  throw new Error("Missing Appwrite Actions variables/secrets. Check APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_DATABASE_ID and APPWRITE_API_KEY.");
}
const client = new Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT_ID).setKey(APPWRITE_API_KEY);
const db = new TablesDB(client);
const startedAt = new Date().toISOString();
let inserted = 0, updated = 0, skipped = 0;
const touchedTeams = new Set();
const touchedMemberships = new Set();

async function upsert(tableId, rowId, data) {
  try {
    await db.createRow({ databaseId:DATABASE_ID, tableId, rowId, data, permissions:[] });
    inserted++;
  } catch (error) {
    if (error?.code !== 409 && error?.type !== "row_already_exists") throw error;
    await db.updateRow({ databaseId:DATABASE_ID, tableId, rowId, data });
    updated++;
  }
}
async function main() {
  console.log("Football Lab production fixture import | internal season " + SEASON);
  console.log("Mode: " + (WRITE_ENABLED ? "WRITE ENABLED" : "DRY RUN — no database writes"));
  const catalog = unwrap(await pitchGet("/leagues"),"leagues");
  const mappings = approved.map(target => ({target,league:findLeague(catalog,target)}));
  console.log("Verified approved mappings: " + mappings.length + "/11.");

  const fetched = await mapLimit(mappings,CONCURRENCY,async ({target,league}) => {
    const body = await pitchGet("/leagues/" + encodeURIComponent(league.id) +
      "/matches?season=" + encodeURIComponent(PROVIDER_SEASON) + "&status=all");
    const matches = unwrap(body,"matches");
    const seen = new Set();
    const rows = matches.map(match => {
      const normalized = normalizeMatch(match,target,league);
      if (seen.has(normalized.data.providerId)) throw new Error("Duplicate match " + normalized.data.providerId + ".");
      seen.add(normalized.data.providerId);
      return normalized;
    });
    return {target,league,rows};
  });

  // Explicit user-approved exclusion registry: these provider IDs never enter the import set.
  for (const item of fetched) {
    const blockedIds=FIXTURE_EXCLUSIONS.competitions[item.target.key] || [];
    if (blockedIds.length) {
      const blockedSet=new Set(blockedIds);
      const present=item.rows.filter(row=>blockedSet.has(row.data.providerId));
      if (present.length!==blockedSet.size) {
        const presentIds=new Set(present.map(row=>row.data.providerId));
        const missing=blockedIds.filter(id=>!presentIds.has(id));
        throw new Error("Domestic exclusion registry mismatch for "+item.target.key+": expected "+blockedSet.size+
          " blocked IDs, found "+present.length+"; missing="+missing.join(", "));
      }
      item.rows=item.rows.filter(row=>!blockedSet.has(row.data.providerId));
      console.log("EXCLUDED_VERIFIED_DOMESTIC_FIXTURES "+JSON.stringify({competition:item.target.key,count:present.length,providerMatchIds:blockedIds}));
    }
    const postponed=item.rows.filter(row=>normalize(row.data.status).includes("postponed"));
    item.rows=item.rows.filter(row=>!normalize(row.data.status).includes("postponed"));
    if (postponed.length) console.log("EXCLUDED_POSTPONED_FIXTURES "+JSON.stringify({competition:item.target.key,count:postponed.length,providerMatchIds:postponed.map(row=>row.data.providerId)}));
  }

  // Fail closed: quarantine domestic feeds unless they contain exactly one home and one away fixture per opponent.
  const domesticExpected = { "super-lig": { teams:18, fixtures:306 }, "saudi-pro-league": { teams:18, fixtures:306 } };
  const quarantined = [];
  for (const item of fetched) {
    const expected = domesticExpected[item.target.key];
    if (!expected) continue;
    const clubs = new Set();
    const groups = new Map();
    const counts = new Map();
    for (const row of item.rows) {
      clubs.add(row.home.id); clubs.add(row.away.id);
      const pair = row.home.id + " -> " + row.away.id;
      if (!groups.has(pair)) groups.set(pair, []);
      groups.get(pair).push({ providerMatchId:row.data.providerId, kickoffAt:row.data.kickoffAt, status:row.data.status });
      for (const [team,side] of [[row.home,"home"],[row.away,"away"]]) {
        if (!counts.has(team.id)) counts.set(team.id,{team:team.name || team.id,home:0,away:0});
        counts.get(team.id)[side]++;
      }
    }
    const repeated = [...groups.entries()].filter(([,rows])=>rows.length>1).map(([pair,rows])=>({pair,records:rows}));
    const invalidCounts = [...counts.entries()].filter(([,v])=>v.home!==17 || v.away!==17).map(([teamId,v])=>({teamId,...v}));
    const reasons = [];
    if (clubs.size!==expected.teams) reasons.push("unexpected club count");
    if (item.rows.length!==expected.fixtures) reasons.push("unexpected fixture record count");
    if (groups.size!==expected.fixtures) reasons.push("unexpected unique directional pairing count");
    if (repeated.length) reasons.push("repeated home-away pairings");
    if (invalidCounts.length) reasons.push("club home/away balance is not 17/17");
    if (reasons.length) quarantined.push({competition:item.target.key,status:"BLOCKED",reasons,expected,received:{teams:clubs.size,records:item.rows.length,uniqueDirectionalPairings:groups.size},repeatedDirectionalPairings:repeated,invalidClubCounts:invalidCounts});
  }
  if (quarantined.length) {
    console.error("DOMESTIC_FIXTURE_QUARANTINE " + JSON.stringify(quarantined,null,2));
    throw new Error("Domestic fixture quarantine active. No fixtures from this import run will be written.");
  }

  const total = fetched.reduce((n,item)=>n+item.rows.length,0);
  console.log("Validated " + total + " fixtures across 11 approved competitions. Domestic quarantine: clear.");
  if (!WRITE_ENABLED) {
    console.log(JSON.stringify({mode:"dry-run",season:SEASON,competitions:fetched.map(x=>({key:x.target.key,fixtures:x.rows.length})),totalFixtures:total,pitchApiRequests:pitchRequests,writes:0},null,2));
    console.log("Set CONFIRM_PRODUCTION_IMPORT=true in the workflow dispatch input to enable the actual import.");
    return;
  }

  await db.get({databaseId:DATABASE_ID});
  const tableIds = ["competitions","seasons","teams","competition_teams","matches","import_runs"];
  for (const tableId of tableIds) await db.getTable({databaseId:DATABASE_ID,tableId});
  await upsert("seasons","season-2026-27",{seasonKey:SEASON,active:true});

  for (const item of fetched) {
    const {target,league,rows} = item;
    await upsert("competitions",target.key,{
      competitionKey:target.key,providerId:league.id,name:league.name,
      ...(typeof league.country === "string" ? {country:league.country} : {}),
      active:true
    });
    for (const record of rows) {
      const {data,home,away} = record;
      for (const team of [home,away]) {
        if (!touchedTeams.has(team.id)) {
          await upsert("teams",team.id,{
            providerId:team.id,provider:PROVIDER,
            ...(team.name ? {name:team.name} : {}),
            ...(team.shortName ? {shortName:team.shortName} : {}),
            ...(team.country ? {country:team.country} : {}),
            ...(team.logoUrl ? {logoUrl:team.logoUrl} : {})
          });
          touchedTeams.add(team.id);
        } else skipped++;
        const membershipKey = target.key + "|" + team.id;
        if (!touchedMemberships.has(membershipKey)) {
          const rowId = hashId(membershipKey + "|" + SEASON);
          await upsert("competition_teams",rowId,{
            competitionKey:target.key,season:SEASON,teamId:team.id,providerTeamId:team.id
          });
          touchedMemberships.add(membershipKey);
        }
      }
      await upsert("matches",data.providerId,data);
    }
    console.log("Imported " + target.key + ": " + rows.length + " fixtures.");
  }

  const finishedAt = new Date().toISOString();
  await upsert("import_runs",hashId("fixture-import|" + startedAt),{
    jobName:"pitchapi-fixtures-2026-27",status:"success",requestsUsed:pitchRequests,
    inserted,updated,skipped,errors:0,startedAt,finishedAt,
    details:JSON.stringify({season:SEASON,competitions:fetched.map(x=>x.target.key),fixtures:total,teams:touchedTeams.size})
  });
  console.log(JSON.stringify({status:"success",season:SEASON,competitions:fetched.length,fixtures:total,teams:touchedTeams.size,pitchApiRequests:pitchRequests,inserted,updated,skipped,errors:0},null,2));
}
main().catch(error=>{
  console.error(error instanceof Error ? error.message : "Production fixture import failed.");
  process.exit(1);
});
