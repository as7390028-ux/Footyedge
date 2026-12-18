const PITCH_BASE = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const PITCH_KEY = process.env.PITCHAPI_API_KEY;
const SOFA_BASE = "https://www.sofascore.com/api/v1";
const SOFA_TOURNAMENT_ID = 955;
const PROVIDER_SEASON = "2026/2027";
const EXPECTED_TEAMS = 18;
const EXPECTED_FIXTURES = 306;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const norm = value => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();
const teamKey = value => norm(value)
  .replace(/^al\s+/, "")
  .replace(/\b(fc|sc|club|football club)\b/g, "")
  .replace(/\s+/g, " ").trim();
const isoDay = value => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};
const utcMillis = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? NaN : date.getTime();
};
let pitchRequests = 0;

async function fetchJson(url, { headers = {}, label = url, allow404 = false } = {}) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "FootballLab-FixtureAudit/1.0 (+read-only fixture validation)",
          Referer: "https://www.sofascore.com/",
          ...headers
        },
        signal: AbortSignal.timeout(25000)
      });
      const raw = await response.text();
      if (allow404 && response.status === 404) return null;
      if (!response.ok) {
        const error = new Error(label + " returned HTTP " + response.status);
        if (![408, 429, 500, 502, 503, 504].includes(response.status) || attempt === 2) throw error;
        lastError = error;
        await pause(700 * (attempt + 1));
        continue;
      }
      try { return raw ? JSON.parse(raw) : null; }
      catch { throw new Error(label + " returned invalid JSON."); }
    } catch (error) {
      lastError = error;
      if (attempt === 2 || !/(fetch failed|timeout|network|socket)/i.test(String(error))) throw error;
      await pause(700 * (attempt + 1));
    }
  }
  throw lastError || new Error("Request failed: " + label);
}

async function pitchGet(path) {
  if (!PITCH_KEY) throw new Error("Missing PITCHAPI_API_KEY secret.");
  pitchRequests++;
  const body = await fetchJson(PITCH_BASE + path, {
    label: "PitchAPI " + path,
    headers: { "X-API-KEY": PITCH_KEY }
  });
  return body;
}

function parseSofaEvents(body) {
  if (Array.isArray(body?.events)) return body.events;
  if (Array.isArray(body?.data?.events)) return body.data.events;
  throw new Error("Unexpected SofaScore event response shape; expected events[].");
}

async function getSofaSeason() {
  const body = await fetchJson(
    SOFA_BASE + "/unique-tournament/" + SOFA_TOURNAMENT_ID + "/seasons",
    { label: "SofaScore Saudi Pro League seasons" }
  );
  const seasons = Array.isArray(body?.seasons) ? body.seasons : [];
  const season = seasons.find(item => {
    const name = norm(item?.name ?? item?.season ?? "");
    const year = String(item?.year ?? "");
    return name === "2026 2027" || name === "2026 27" ||
      (year === "2026" && /2027|26 27/.test(name));
  });
  if (!season?.id) {
    throw new Error("SofaScore 2026/27 season not found. Available seasons: " +
      JSON.stringify(seasons.map(item => ({ id: item.id, name: item.name, year: item.year }))));
  }
  return season;
}

async function getSofaEvents(seasonId, direction) {
  const all = [];
  const seen = new Set();
  for (let page = 0; page < 30; page++) {
    const url = SOFA_BASE + "/unique-tournament/" + SOFA_TOURNAMENT_ID +
      "/season/" + seasonId + "/events/" + direction + "/" + page;
    const body = await fetchJson(url, { label: "SofaScore " + direction + " page " + page, allow404: true });
    if (!body) break;
    const events = parseSofaEvents(body);
    for (const event of events) {
      if (event?.id === undefined || event?.id === null) continue;
      const id = String(event.id);
      if (!seen.has(id)) { seen.add(id); all.push(event); }
    }
    const hasNext = body.hasNextPage ?? body.has_next_page;
    if (hasNext === false || events.length === 0) break;
    if (hasNext === undefined && events.length < 30) break;
    if (page === 29) throw new Error("SofaScore pagination exceeded 30 pages for " + direction + ".");
    await pause(250);
  }
  return all;
}

function sofaFixture(event) {
  const home = event?.homeTeam?.name;
  const away = event?.awayTeam?.name;
  const timestamp = Number(event?.startTimestamp);
  const kickoff = Number.isFinite(timestamp) && timestamp > 0
    ? new Date(timestamp * 1000).toISOString()
    : (typeof event?.startTime === "string" ? new Date(event.startTime).toISOString() : null);
  if (!home || !away || !kickoff || Number.isNaN(Date.parse(kickoff))) {
    throw new Error("SofaScore event missing team or kickoff data: " + event?.id);
  }
  return {
    id: String(event.id),
    home,
    away,
    homeKey: teamKey(home),
    awayKey: teamKey(away),
    kickoff,
    date: isoDay(kickoff),
    status: event?.status?.type ?? event?.status?.description ?? "unknown"
  };
}

function pitchFixture(match) {
  const home = match?.home_team ?? match?.homeTeam ?? {};
  const away = match?.away_team ?? match?.awayTeam ?? {};
  const homeName = home.name ?? home.short_name;
  const awayName = away.name ?? away.short_name;
  const kickoff = match?.time_utc ?? match?.kickoff_at ?? match?.date;
  if (!match?.id || !homeName || !awayName || !kickoff || Number.isNaN(Date.parse(kickoff))) {
    throw new Error("PitchAPI match missing ID, team name or kickoff.");
  }
  return {
    id: String(match.id),
    home: homeName,
    away: awayName,
    homeKey: teamKey(homeName),
    awayKey: teamKey(awayName),
    kickoff: new Date(kickoff).toISOString(),
    date: isoDay(kickoff),
    status: norm(match.status)
  };
}

function isPostponed(status) {
  return /postponed|cancelled|canceled/.test(norm(status));
}

async function main() {
  console.log("Read-only Saudi Pro League 2026/27 fixture reconciliation");
  const season = await getSofaSeason();
  console.log("SofaScore season: " + JSON.stringify({ id: season.id, name: season.name, year: season.year }));
  const [past, future] = await Promise.all([
    getSofaEvents(season.id, "last"),
    getSofaEvents(season.id, "next")
  ]);
  const sofaById = new Map();
  for (const event of [...past, ...future]) sofaById.set(String(event.id), event);
  const sofaFixtures = [...sofaById.values()].map(sofaFixture);
  const pairMap = new Map();
  const teamCounts = new Map();
  for (const fixture of sofaFixtures) {
    const key = fixture.homeKey + " -> " + fixture.awayKey;
    if (!pairMap.has(key)) pairMap.set(key, []);
    pairMap.get(key).push(fixture);
    for (const [team, side] of [[fixture.homeKey, "home"], [fixture.awayKey, "away"]]) {
      if (!teamCounts.has(team)) teamCounts.set(team, { home: 0, away: 0, total: 0 });
      const counts = teamCounts.get(team);
      counts[side]++;
      counts.total++;
    }
  }
  const repeatedSofaPairs = [...pairMap.entries()].filter(([, rows]) => rows.length !== 1);
  const invalidSofaTeamCounts = [...teamCounts.entries()].filter(([, counts]) =>
    counts.home !== 17 || counts.away !== 17 || counts.total !== 34);

  const catalogueBody = await pitchGet("/leagues");
  const catalogue = Array.isArray(catalogueBody?.data?.leagues) ? catalogueBody.data.leagues : [];
  const leagues = catalogue.filter(item =>
    norm(item.name) === "saudi pro league" &&
    ["ksa", "sau", "saudi arabia"].includes(norm(item.country_code ?? item.country))
  );
  if (leagues.length !== 1) throw new Error("PitchAPI Saudi Pro League mapping is missing or ambiguous.");
  const league = leagues[0];
  const seasons = Array.isArray(league.seasons) ? league.seasons.map(item =>
    typeof item === "string" ? item : item?.name ?? item?.season ?? item?.id).map(String) : [];
  if (!seasons.includes(PROVIDER_SEASON)) throw new Error("PitchAPI 2026/27 season not verified.");
  const matchBody = await pitchGet("/leagues/" + encodeURIComponent(league.id) +
    "/matches?season=" + encodeURIComponent(PROVIDER_SEASON) + "&status=all");
  const providerRows = Array.isArray(matchBody?.data?.matches) ? matchBody.data.matches :
    (Array.isArray(matchBody?.data) ? matchBody.data : null);
  if (!providerRows) throw new Error("Unexpected PitchAPI Saudi matches response shape.");
  const providerFixtures = providerRows.map(pitchFixture);
  const candidates = new Map();
  for (const fixture of providerFixtures) {
    const key = fixture.homeKey + " -> " + fixture.awayKey;
    if (!candidates.has(key)) candidates.set(key, []);
    candidates.get(key).push(fixture);
  }

  const retained = [];
  const unresolved = [];
  const excluded = [];
  const officialKeys = new Set(pairMap.keys());
  for (const official of sofaFixtures) {
    const key = official.homeKey + " -> " + official.awayKey;
    const allCandidates = candidates.get(key) ?? [];
    const activeCandidates = allCandidates.filter(item => !isPostponed(item.status));
    const sameDate = activeCandidates.filter(item => item.date === official.date);
    let chosen = null;
    if (sameDate.length === 1) {
      chosen = sameDate[0];
    } else if (sameDate.length > 1) {
      const ranked = sameDate.map(item => ({
        item,
        differenceMinutes: Math.abs(utcMillis(item.kickoff) - utcMillis(official.kickoff)) / 60000
      })).sort((a, b) => a.differenceMinutes - b.differenceMinutes);
      if (ranked[0].differenceMinutes <= 30 &&
          (ranked.length === 1 || ranked[1].differenceMinutes - ranked[0].differenceMinutes > 5)) {
        chosen = ranked[0].item;
      }
    }
    if (!chosen) {
      unresolved.push({
        fixture: official.home + " vs " + official.away,
        officialKickoff: official.kickoff,
        providerCandidates: allCandidates.map(item => ({
          id: item.id, kickoff: item.kickoff, status: item.status
        }))
      });
      continue;
    }
    retained.push(chosen);
    for (const item of allCandidates) {
      if (item.id !== chosen.id) excluded.push({
        providerMatchId: item.id,
        home: item.home,
        away: item.away,
        kickoff: item.kickoff,
        status: item.status,
        reason: isPostponed(item.status) ? "obsolete_postponed_record" :
          item.date !== official.date ? "noncanonical_duplicate_date" : "duplicate_same_fixture"
      });
    }
  }

  const selectedIds = new Set(retained.map(item => item.id));
  const unmatchedProvider = providerFixtures.filter(item =>
    !selectedIds.has(item.id) && !excluded.some(entry => entry.providerMatchId === item.id)
  ).map(item => ({ id: item.id, home: item.home, away: item.away, kickoff: item.kickoff, status: item.status }));
  const extraPairs = [...candidates.keys()].filter(key => !officialKeys.has(key));
  const report = {
    source: "SofaScore public 2026/27 season fixtures cross-checked against PitchAPI",
    sofaTournamentId: SOFA_TOURNAMENT_ID,
    sofaSeason: { id: season.id, name: season.name, year: season.year },
    sofaEvents: sofaFixtures.length,
    sofaUniqueDirectionalPairs: pairMap.size,
    sofaRepeatedDirectionalPairs: repeatedSofaPairs.length,
    sofaTeams: teamCounts.size,
    invalidSofaTeamHomeAwayCounts: invalidSofaTeamCounts.length,
    pitchLeagueId: league.id,
    pitchRows: providerFixtures.length,
    pitchUniqueMatchIds: new Set(providerFixtures.map(item => item.id)).size,
    retainedCanonicalProviderRows: selectedIds.size,
    excludedProviderRows: excluded.length,
    excludedReasons: excluded.reduce((acc, item) => {
      acc[item.reason] = (acc[item.reason] || 0) + 1;
      return acc;
    }, {}),
    unresolvedOfficialFixtures: unresolved.length,
    unmatchedProviderRows: unmatchedProvider.length,
    extraProviderDirectionalPairs: extraPairs.length,
    sampleExcluded: excluded.slice(0, 30),
    unresolved,
    unmatchedProvider: unmatchedProvider.slice(0, 30),
    extraPairs
  };
  console.log("SAUDI_FIXTURE_RECONCILIATION " + JSON.stringify(report, null, 2));
  console.log("PitchAPI requests attempted: " + pitchRequests + ". No Appwrite connection or database writes were made.");

  if (sofaFixtures.length !== EXPECTED_FIXTURES || pairMap.size !== EXPECTED_FIXTURES ||
      repeatedSofaPairs.length || teamCounts.size !== EXPECTED_TEAMS || invalidSofaTeamCounts.length ||
      selectedIds.size !== EXPECTED_FIXTURES || unresolved.length || unmatchedProvider.length || extraPairs.length) {
    throw new Error("Saudi fixture reconciliation did not meet the 306-fixture source-of-truth checks. No data was changed.");
  }
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : "Saudi fixture reconciliation failed.");
  console.error("PitchAPI requests attempted: " + pitchRequests + ". No Appwrite connection or database writes were made.");
  process.exit(1);
});
