const BASE = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const KEY = process.env.PITCHAPI_API_KEY;
const SEASON = "2026/2027";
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
function summarize(target, league, matches) {
  const ids = new Map(), teams = new Map(), pairs = new Map();
  const statuses = {}, months = {}, rounds = {}, stages = {}, groups = {};
  const outsideSeason = [];
  for (const match of matches) {
    const id = String(match?.id ?? "MISSING_ID");
    ids.set(id, (ids.get(id) || 0) + 1);
    const home = teamOf(match, "home"), away = teamOf(match, "away");
    for (const team of [home, away]) {
      const key = String(team.id ?? "NO_ID") + "|" + team.name;
      teams.set(key, { id: team.id, name: team.name });
    }
    const pair = [String(home.id), String(away.id)].sort().join(" vs ");
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
    const status = String(match?.status ?? "MISSING").toLowerCase();
    statuses[status] = (statuses[status] || 0) + 1;
    const kickoff = pick(match?.time_utc, match?.kickoff_at, match?.date);
    const parsed = kickoff ? new Date(kickoff) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) {
  console.log("\n=== " + target.key + " ===");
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
  const repeatedPairs = [...pairs.entries()].filter(([, count]) => count > 2);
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
    repeatedHomeAwayPairsOverTwo: repeatedPairs.slice(0, 30),
    statusCounts: statuses,
    kickoffMonthCounts: months,
    roundCounts: rounds,
    stageCounts: stages,
    groupCounts: groups,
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
  console.log("\nDiagnostic complete. PitchAPI requests attempted: " + requests +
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
    summarize(target, league, getMatches(body));
  }
  console.log("\\nDiagnostic complete. PitchAPI requests attempted: " + requests +
    ". No Appwrite connection or database writes were made.");
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : "Diagnostic failed.");
  console.error("PitchAPI requests attempted before failure: " + requests + ".");
  process.exit(1);
});
