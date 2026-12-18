const BASE_URL = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const API_KEY = process.env.PITCHAPI_API_KEY;
const ACTIVE_SEASON = "2026/27";
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_RETRIES = 3;
const CONCURRENCY = 2;

const approved = [
  { key: "premier-league", names: ["premier league"], countries: ["eng", "england"], season: "2026/2027" },
  { key: "la-liga", names: ["laliga", "la liga"], countries: ["esp", "spain"], season: "2026/2027" },
  { key: "bundesliga", names: ["bundesliga"], countries: ["ger", "deu", "germany"], season: "2026/2027" },
  { key: "serie-a", names: ["serie a"], countries: ["ita", "italy"], season: "2026/2027" },
  { key: "ligue-1", names: ["ligue 1"], countries: ["fra", "france"], season: "2026/2027" },
  { key: "uefa-champions-league", names: ["champions league", "uefa champions league"], countries: null, season: "2026/2027" },
  { key: "uefa-europa-league", names: ["europa league", "uefa europa league"], countries: null, season: "2026/2027" },
  { key: "uefa-conference-league", names: ["conference league", "uefa conference league"], countries: null, season: "2026/2027" },
  { key: "super-lig", names: ["super lig", "süper lig"], countries: ["tur", "tür", "turkiye", "türkiye", "turkey"], season: "2026/2027" },
  { key: "eredivisie", names: ["eredivisie"], countries: ["ned", "nld", "netherlands"], season: "2026/2027" },
  { key: "saudi-pro-league", names: ["saudi pro league"], countries: ["ksa", "sau", "saudi arabia"], season: "2026/2027" }
];

const normalize = (value) => String(value ?? "").normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function unwrapList(body, key) {
  const value = body?.data?.[key];
  if (!Array.isArray(value)) throw new Error(`Unexpected PitchAPI response: expected data.${key}[].`);
  return value;
}

function findLeague(catalogue, target) {
  const names = target.names.map(normalize);
  const candidates = catalogue.filter((item) => {
    if (!names.includes(normalize(item.name))) return false;
    if (target.countries === null) return true;
    return target.countries.map(normalize).includes(normalize(item.country_code ?? item.country));
  });
  if (candidates.length !== 1) {
    throw new Error(`Mapping for ${target.key} is ${candidates.length === 0 ? "missing" : "ambiguous"} (${candidates.length} exact candidates).`);
  }
  const league = candidates[0];
  const seasons = Array.isArray(league.seasons)
    ? league.seasons.map((s) => typeof s === "string" ? s : s?.name ?? s?.season ?? s?.id).filter(Boolean).map(String)
    : [];
  if (!seasons.includes(target.season)) {
    throw new Error(`Expected provider season ${target.season} for ${target.key}; found: ${seasons.join(", ") || "none"}.`);
  }
  return league;
}

async function requestJson(path) {
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}${path}`, {
        headers: { "X-API-KEY": API_KEY, Accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      const raw = await response.text();
      let body;
      try { body = raw ? JSON.parse(raw) : null; }
      catch { throw new Error(`Non-JSON response from ${path} (HTTP ${response.status}).`); }

      if (response.ok) return body;
      const code = body?.error?.code || "UNKNOWN_ERROR";
      const message = body?.error?.message || "No provider error message.";
      const error = new Error(`PitchAPI ${response.status} ${code}: ${message} (${path})`);
      if (![408, 429, 500, 502, 503, 504].includes(response.status) || attempt === MAX_RETRIES) throw error;

      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 30_000)
        : Math.min(1000 * (2 ** attempt), 8000);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      lastError = error;
    } catch (error) {
      lastError = error;
      if (attempt === MAX_RETRIES || !/(fetch failed|timeout|network|socket)/i.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** attempt), 8000)));
    }
  }
  throw lastError ?? new Error("PitchAPI request failed.");
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function main() {
  if (!API_KEY) throw new Error("Missing PITCHAPI_API_KEY.");
  console.log(`Football Lab ${ACTIVE_SEASON} fixture preflight — READ ONLY`);
  const catalogueBody = await requestJson("/leagues");
  const catalogue = unwrapList(catalogueBody, "leagues");
  const mappings = approved.map((target) => ({ target, league: findLeague(catalogue, target) }));
  console.log(`Verified ${mappings.length}/${approved.length} approved competition and season mappings.`);

  let requestsUsed = 1;
  const results = await mapLimit(mappings, CONCURRENCY, async ({ target, league }) => {
    const body = await requestJson(`/leagues/${encodeURIComponent(league.id)}/matches?season=${encodeURIComponent(target.season)}&status=all`);
    const matches = unwrapList(body, "matches");
    const seen = new Set();
    for (const match of matches) {
      if (!match || typeof match.id !== "string" || !match.id.startsWith("m_")) {
        throw new Error(`Invalid match ID returned for ${target.key}; refusing this competition's result.`);
      }
      if (match.league?.id && match.league.id !== league.id) {
        throw new Error(`League ID mismatch in match ${match.id}; refusing to count it.`);
      }
      if (seen.has(match.id)) throw new Error(`Duplicate match ID ${match.id} in ${target.key} response.`);
      seen.add(match.id);
    }
    requestsUsed += 1;
    const played = matches.filter((m) => ["played", "finished"].includes(normalize(m.status))).length;
    const upcoming = matches.length - played;
    return {
      competitionKey: target.key,
      providerLeagueId: league.id,
      providerSeason: target.season,
      matchCount: matches.length,
      playedCount: played,
      otherStatusCount: upcoming,
      uniqueMatchIds: seen.size
    };
  });

  const totalMatches = results.reduce((sum, item) => sum + item.matchCount, 0);
  console.log(JSON.stringify({
    mode: "read-only-preflight",
    internalSeason: ACTIVE_SEASON,
    competitions: results,
    totals: { competitions: results.length, matches: totalMatches, requestsUsed },
    writesPerformed: 0
  }, null, 2));
  console.log("Preflight complete. No Appwrite connection or database writes were attempted.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Fixture preflight failed.");
  process.exit(1);
});
