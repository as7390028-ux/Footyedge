import { readFileSync } from "node:fs";
const BASE = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const KEY = process.env.PITCHAPI_API_KEY;
const SEASON = "2026/2027";
const FIXTURE_EXCLUSIONS = JSON.parse(readFileSync(new URL("../src/lib/domestic-fixture-exclusions.json", import.meta.url), "utf8"));
const TARGETS = [
  { key: "super-lig", name: "super lig", countries: ["tur", "turkiye", "turkey"] },
  { key: "saudi-pro-league", name: "saudi pro league", countries: ["ksa", "sau", "saudi arabia"] }
];
let requests = 0;
const norm = value => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const pick = (...values) => values.find(value => value !== undefined && value !== null);
const teamOf = (match, side) => {
  const team = pick(match?.[side + "_team"], match?.[side + "Team"], {});
  return {
    id: pick(team?.id, match?.[side + "_team_id"], null),
    name: pick(team?.name, team?.short_name, "UNKNOWN")
  };
};
const getMatches = body => {
  if (Array.isArray(body?.data?.matches)) return body.data.matches;
  if (Array.isArray(body?.data)) return body.data;
  throw new Error("Unexpected matches response shape; expected data.matches[].");
};
async function get(path) {
  requests++;
  const response = await fetch(BASE + path, {
    headers: { "X-API-KEY": KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let body;
  try { body = raw ? JSON.parse(raw) : null; }
  catch { throw new Error("PitchAPI returned non-JSON at " + path + " (HTTP " + response.status + ")."); }
  const remaining = response.headers.get("x-quota-remaining");
  const limit = response.headers.get("x-quota-limit");
  console.log("REQUEST " + requests + ": HTTP " + response.status +
    "; quota remaining=" + (remaining ?? "not supplied") +
    "; quota limit=" + (limit ?? "not supplied"));
  if (!response.ok) {
    const code = body?.error?.code || "UNKNOWN_ERROR";
    throw new Error("PitchAPI HTTP " + response.status + " (" + code + ") at " + path);
  }
  return body;
}
function collectMetadataFields(value, prefix, output, depth = 0) {
  if (depth > 3 || value === null || typeof value !== "object") return;
  const entries = Array.isArray(value)
    ? value.slice(0, 3).map((item, index) => [String(index), item])
    : Object.entries(value);
  for (const [key, child] of entries) {
    const path = prefix ? prefix + "." + key : key;
    if (/(round|week|matchday|stage|phase|group|leg|season|competition|fixture)/i.test(key)) {
      const field = output.get(path) || { count: 0, samples: [] };
      field.count++;
      let sample = child;
      if (child && typeof child === "object") {
        sample = Array.isArray(child) ? "[array]" : {
          id: child.id ?? null,
          name: child.name ?? null,
          code: child.code ?? null,
          label: child.label ?? null
        };
      }
      const serialized = JSON.stringify(sample);
      if (serialized !== undefined && field.samples.length < 12 && !field.samples.includes(serialized)) {
        field.samples.push(serialized);
      }
      output.set(path, field);
    }
    if (child && typeof child === "object") collectMetadataFields(child, path, output, depth + 1);
  }
}
function validateExclusions(target, matches) {
  const blockedIds = FIXTURE_EXCLUSIONS.competitions[target.key] || [];
  const blocked = new Set(blockedIds);
  const presentIds = new Set(matches.map(match => String(match?.id ?? "")));
  const missing = blockedIds.filter(id => !presentIds.has(id));
  const excludedCount = matches.filter(match => blocked.has(String(match?.id ?? ""))).length;
  const retained = matches.filter(match => !blocked.has(String(match?.id ?? "")));
  const teams = new Set();
  const pairs = new Map();
  const counts = new Map();
  for (const match of retained) {
    const home = teamOf(match, "home"), away = teamOf(match, "away");
    const homeId = String(home.id ?? "MISSING_HOME");
    const awayId = String(away.id ?? "MISSING_AWAY");
    teams.add(homeId); teams.add(awayId);
    const pair = homeId + " -> " + awayId;
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
    for (const [id, side] of [[homeId, "home"], [awayId, "away"]]) {
      if (!counts.has(id)) counts.set(id, { home: 0, away: 0 });
      counts.get(id)[side]++;
    }
  }
  const repeated = [...pairs.entries()].filter(([, count]) => count !== 1);
  const invalidTeams = [...counts.entries()].filter(([, value]) => value.home !== 17 || value.away !== 17)
    .map(([teamId, value]) => ({ teamId, ...value }));
  const report = {
    competition: target.key,
    providerRows: matches.length,
    expectedExcludedIds: blockedIds.length,
    excludedIdsFound: excludedCount,
    missingExcludedIds: missing,
    retainedRows: retained.length,
    expectedRetainedRows: 306,
    retainedTeams: teams.size,
    uniqueDirectionalPairings: pairs.size,
    repeatedDirectionalPairings: repeated,
    invalidHomeAwayBalances: invalidTeams
  };
  console.log("EXCLUSION_REGISTRY_VALIDATION " + JSON.stringify(report));
  if (missing.length || excludedCount !== blockedIds.length || retained.length !== 306 ||
      teams.size !== 18 || pairs.size !== 306 || repeated.length || invalidTeams.length) {
    throw new Error("Domestic exclusion registry failed live-feed validation for " + target.key +
      "; refusing to treat this competition as import-ready.");
  }
}

function summarize(target, league, matches) {
  const ids = new Map(), teams = new Map(), directionalPairs = new Map(), unorderedPairs = new Map(), teamFixtures = new Map(), fixtureRows = [];
  const statuses = {}, months = {}, rounds = {}, stages = {}, groups = {};
  const outsideSeason = [];
  const metadataFields = new Map();
  for (const match of matches) {
    collectMetadataFields(match, "match", metadataFields);
    const id = String(match?.id ?? "MISSING_ID");
    ids.set(id, (ids.get(id) || 0) + 1);
    const home = teamOf(match, "home"), away = teamOf(match, "away");
    for (const team of [home, away]) {
      const key = team.id ? String(team.id) : "NAME:" + team.name;
      teams.set(key, { id: team.id, name: team.name });
    }
    const homeId = String(home.id ?? "MISSING_HOME");
    const awayId = String(away.id ?? "MISSING_AWAY");
    const directionKey = homeId + " -> " + awayId;
    const unorderedKey = [homeId, awayId].sort().join(" <-> ");
    const kickoffValue = pick(match?.time_utc, match?.kickoff_at, match?.date) ?? null;
    const fixture = { id, home: home.name, homeId, away: away.name, awayId, kickoff: kickoffValue,
      status: String(match?.status ?? "MISSING").toLowerCase() };
    if (!directionalPairs.has(directionKey)) directionalPairs.set(directionKey, []);
    directionalPairs.get(directionKey).push(fixture);
    unorderedPairs.set(unorderedKey, (unorderedPairs.get(unorderedKey) || 0) + 1);
    for (const [teamId, side, teamName] of [[homeId, "home", home.name], [awayId, "away", away.name]]) {
      if (!teamFixtures.has(teamId)) teamFixtures.set(teamId, { id: teamId, name: teamName, home: 0, away: 0, total: 0 });
      const counts = teamFixtures.get(teamId);
      counts[side]++;
      counts.total++;
    }
    fixtureRows.push(fixture);
    const status = String(match?.status ?? "MISSING").toLowerCase();
    statuses[status] = (statuses[status] || 0) + 1;
    const kickoff = pick(match?.time_utc, match?.kickoff_at, match?.date);
    const parsed = kickoff ? new Date(kickoff) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) {
      const month = parsed.toISOString().slice(0, 7);
      months[month] = (months[month] || 0) + 1;
      if (parsed < new Date("2026-07-01T00:00:00Z") || parsed >= new Date("2027-07-01T00:00:00Z")) {
        outsideSeason.push({ id, kickoff });
      }
    }
    const round = pick(match?.round, match?.matchweek, match?.week, match?.round_name);
    const stage = pick(match?.stage, match?.competition_stage, match?.phase);
    const group = pick(match?.group, match?.group_name);
    if (round !== undefined) rounds[String(round)] = (rounds[String(round)] || 0) + 1;
    if (stage !== undefined) stages[String(stage)] = (stages[String(stage)] || 0) + 1;
    if (group !== undefined) groups[String(group)] = (groups[String(group)] || 0) + 1;
  }
  const duplicateIds = [...ids.entries()].filter(([, count]) => count > 1);
  const repeatedDirectionalFixtures = [...directionalPairs.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([pair, rows]) => ({ pair, count: rows.length, fixtures: rows }));
  const unorderedPairsOverTwo = [...unorderedPairs.entries()].filter(([, count]) => count > 2);
  console.log("\\n=== " + target.key + " ===");
  console.log(JSON.stringify({
    providerLeagueId: league.id,
    providerLeagueName: league.name,
    country: league.country_code ?? league.country ?? null,
    providerRows: matches.length,
    uniqueMatchIds: ids.size,
    duplicateMatchIdRows: duplicateIds.reduce((sum, [, count]) => sum + count - 1, 0),
    duplicateMatchIdSamples: duplicateIds.slice(0, 20),
    uniqueTeamCount: teams.size,
    teams: [...teams.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    repeatedDirectionalFixturesOverOne: repeatedDirectionalFixtures,
    unorderedTeamPairsOverTwo: unorderedPairsOverTwo.slice(0, 50),
    perTeamFixtureCounts: [...teamFixtures.values()].sort((a, b) => a.name.localeCompare(b.name)),
    totalHomeFixtures: [...teamFixtures.values()].reduce((n, row) => n + row.home, 0),
    totalAwayFixtures: [...teamFixtures.values()].reduce((n, row) => n + row.away, 0),
    fixtureRows: fixtureRows.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff))),
    statusCounts: statuses,
    kickoffMonthCounts: months,
    roundCounts: rounds,
    stageCounts: stages,
    groupCounts: groups,
    candidateMetadataFields: Object.fromEntries([...metadataFields.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, value])),
    outside2026_27DateWindowCount: outsideSeason.length,
    outside2026_27DateWindowSamples: outsideSeason.slice(0, 20),
    sampleFixtures: matches.slice(0, 8).map(match => ({
      id: match.id,
      home: teamOf(match, "home"),
      away: teamOf(match, "away"),
      kickoff: pick(match.time_utc, match.kickoff_at, match.date) ?? null,
      status: match.status ?? null,
      round: pick(match.round, match.matchweek, match.week, match.round_name) ?? null,
      stage: pick(match.stage, match.competition_stage, match.phase) ?? null,
      group: pick(match.group, match.group_name) ?? null,
      leagueId: match.league?.id ?? null
    }))
  }, null, 2));
}
async function main() {
  if (!KEY) throw new Error("Missing PITCHAPI_API_KEY secret.");
  const catalogueBody = await get("/leagues");
  const catalogue = Array.isArray(catalogueBody?.data?.leagues) ? catalogueBody.data.leagues : null;
  if (!catalogue) throw new Error("Unexpected /leagues response; expected data.leagues[].");
  for (const target of TARGETS) {
    const candidates = catalogue.filter(item =>
      norm(item.name) === target.name &&
      target.countries.map(norm).includes(norm(item.country_code ?? item.country))
    );
    if (candidates.length !== 1) {
      console.log(JSON.stringify({ competition: target.key, mapping: candidates.length === 0 ? "not found" : "ambiguous",
        candidates: candidates.map(item => ({ id: item.id, name: item.name, country: item.country_code ?? item.country ?? null })) }));
      continue;
    }
    const league = candidates[0];
    const seasons = Array.isArray(league.seasons) ? league.seasons.map(item =>
      typeof item === "string" ? item : item?.name ?? item?.season ?? item?.id).map(String) : [];
    if (!seasons.includes(SEASON)) {
      console.log(JSON.stringify({ competition: target.key, providerLeagueId: league.id,
        mapping: "found but requested season not listed", availableSeasons: seasons }));
      continue;
    }
    const body = await get("/leagues/" + encodeURIComponent(league.id) +
      "/matches?season=" + encodeURIComponent(SEASON) + "&status=all");
    const matches = getMatches(body);
    validateExclusions(target, matches);
    summarize(target, league, matches);
  }
  console.log("\nDiagnostic complete. PitchAPI requests attempted: " + requests +
    ". No Appwrite connection or database writes were made.");
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : "Diagnostic failed.");
  console.error("PitchAPI requests attempted before failure: " + requests + ".");
  process.exit(1);
});
