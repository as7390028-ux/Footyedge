const baseUrl = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const apiKey = process.env.PITCHAPI_API_KEY;

const approved = [
  { key: "premier-league", names: ["premier league"], countries: ["eng", "england"] },
  { key: "la-liga", names: ["laliga", "la liga"], countries: ["esp", "spain"] },
  { key: "bundesliga", names: ["bundesliga"], countries: ["ger", "deu", "germany"] },
  { key: "serie-a", names: ["serie a"], countries: ["ita", "italy"] },
  { key: "ligue-1", names: ["ligue 1"], countries: ["fra", "france"] },
  // PitchAPI's international catalogue names these without the UEFA prefix.
  // Match by exact name and require a unique result; country_code is not reliable
  // for international competitions and must not be used as a hard filter.
  { key: "uefa-champions-league", names: ["champions league", "uefa champions league"], countries: null },
  { key: "uefa-europa-league", names: ["europa league", "uefa europa league"], countries: null },
  { key: "uefa-conference-league", names: ["conference league", "uefa conference league"], countries: null },
  { key: "super-lig", names: ["super lig", "süper lig"], countries: ["tur", "tür", "turkiye", "türkiye", "turkey"] },
  { key: "eredivisie", names: ["eredivisie"], countries: ["ned", "nld", "netherlands"] },
  { key: "saudi-pro-league", names: ["saudi pro league"], countries: ["ksa", "sau", "saudi arabia"] }
];

const normalize = (value) => String(value ?? "")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

function getLeagueList(body) {
  if (Array.isArray(body?.data?.leagues)) return body.data.leagues;
  if (Array.isArray(body?.data)) return body.data;
  return null;
}

function getSeasonLabel(season) {
  if (typeof season === "string") return season;
  if (season && typeof season === "object") {
    return season.name ?? season.season ?? season.id ?? null;
  }
  return null;
}

function findCandidates(catalogue, target) {
  const targetNames = target.names.map(normalize);
  return catalogue.filter((league) => {
    if (!targetNames.includes(normalize(league.name))) return false;
    if (target.countries === null) return true;
    const country = normalize(league.country_code ?? league.country);
    return target.countries.map(normalize).includes(country);
  });
}

async function main() {
  if (!apiKey) {
    throw new Error("Missing PITCHAPI_API_KEY secret.");
  }

  const response = await fetch(`${baseUrl}/leagues`, {
    headers: { "X-API-KEY": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000)
  });

  const responseText = await response.text();
  let body = null;
  try {
    body = responseText ? JSON.parse(responseText) : null;
  } catch {
    throw new Error(`PitchAPI returned non-JSON content (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const code = body?.error?.code || "UNKNOWN_ERROR";
    const message = body?.error?.message || "No structured error message was returned.";
    throw new Error(`PitchAPI returned HTTP ${response.status} (${code}): ${message}`);
  }

  const catalogue = getLeagueList(body);
  if (!catalogue) {
    const shape = body && typeof body === "object"
      ? Object.keys(body).join(", ") || "(empty object)"
      : typeof body;
    throw new Error(`Unexpected /leagues response: top-level keys ${shape}; expected data.leagues[] or data[].`);
  }

  const validCatalogue = catalogue.filter((league) =>
    league && typeof league === "object" &&
    typeof league.id === "string" &&
    typeof league.name === "string"
  );
  if (validCatalogue.length !== catalogue.length) {
    console.warn(`Ignored ${catalogue.length - validCatalogue.length} malformed league record(s).`);
  }

  console.log(`PitchAPI authentication successful. Catalogue contains ${validCatalogue.length} valid competitions.`);
  console.log(`Catalogue response shape: ${Array.isArray(body.data?.leagues) ? "data.leagues[]" : "data[]"}.`);

  let matched = 0;
  let seasonReady = 0;

  for (const target of approved) {
    const candidates = findCandidates(validCatalogue, target);

    if (candidates.length !== 1) {
      const reason = candidates.length === 0 ? "no exact match" : "ambiguous exact match";
      console.log(`NOT MATCHED: ${target.key} (${reason}; ${candidates.length} candidates)`);
      const nearMatches = validCatalogue.filter((league) =>
        target.names.some((name) => {
          const needle = normalize(name);
          const actual = normalize(league.name);
          return actual.includes(needle) || needle.includes(actual);
        })
      );
      if (nearMatches.length) {
        console.log("Possible catalogue records:", JSON.stringify(nearMatches.map((league) => ({
          id: league.id, name: league.name, country_code: league.country_code ?? null
        }))));
      }
      continue;
    }

    const found = candidates[0];
    matched += 1;
    const seasons = Array.isArray(found.seasons)
      ? found.seasons.map(getSeasonLabel).filter(Boolean).map(String)
      : [];
    // Match the production importer exactly: it requires the provider season label 2026/2027.
    // Do not accept alternate labels here, or this test could pass while production import fails.
    const seasonCandidates = seasons.filter((season) => season === "2026/2027");
    const hasActiveSeason = seasonCandidates.length > 0;
    if (hasActiveSeason) seasonReady += 1;

    console.log(JSON.stringify({
      approvedKey: target.key,
      providerId: found.id,
      providerName: found.name,
      countryCode: found.country_code ?? null,
      availableSeasons: seasons,
      activeSeasonCandidates: seasonCandidates,
      has2026_27Season: hasActiveSeason
    }));
  }

  console.log(`Approved competitions matched: ${matched}/${approved.length}.`);
  console.log(`Approved competitions with a recognized 2026/27 season: ${seasonReady}/${approved.length}.`);
  console.log("This is a read-only connection test; no football data was imported or written.");

  if (matched !== approved.length || seasonReady !== approved.length) {
    console.error("Competition/season mapping is incomplete. Production import remains blocked.");
    process.exitCode = 2;
  } else {
    console.log("All approved competition and season mappings are present. This does not yet run a data import.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "PitchAPI connection test failed.");
  process.exit(1);
});
