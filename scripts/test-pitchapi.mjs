const baseUrl = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\/+$/, "");
const apiKey = process.env.PITCHAPI_API_KEY;

if (!apiKey) {
  console.error("Missing PITCHAPI_API_KEY secret.");
  process.exit(1);
}

const approved = [
  { key: "premier-league", names: ["premier league"], countries: ["eng", "england"] },
  { key: "la-liga", names: ["laliga", "la liga"], countries: ["esp", "spain"] },
  { key: "bundesliga", names: ["bundesliga"], countries: ["ger", "deu", "germany"] },
  { key: "serie-a", names: ["serie a"], countries: ["ita", "italy"] },
  { key: "ligue-1", names: ["ligue 1"], countries: ["fra", "france"] },
  { key: "uefa-champions-league", names: ["uefa champions league", "champions league"], countries: ["int", "eur", "europe", ""] },
  { key: "uefa-europa-league", names: ["uefa europa league", "europa league"], countries: ["int", "eur", "europe", ""] },
  { key: "uefa-conference-league", names: ["uefa conference league", "conference league"], countries: ["int", "eur", "europe", ""] },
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
  // The documented envelope is { data: ... }; the live catalogue currently
  // returns { data: { leagues: [...] } }. Accept both without guessing.
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.data?.leagues)) return body.data.leagues;
  return null;
}

function getSeasonLabel(season) {
  if (typeof season === "string") return season;
  if (season && typeof season === "object") {
    return season.name ?? season.season ?? season.id ?? null;
  }
  return null;
}

async function main() {
  const response = await fetch(`${baseUrl}/leagues`, {
    headers: { "X-API-KEY": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000)
  });

  const responseText = await response.text();
  let body = null;
  try {
    body = responseText ? JSON.parse(responseText) : null;
  } catch {
    // The diagnostic below reports non-JSON responses without exposing credentials.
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
    const preview = responseText.slice(0, 600).replace(/\s+/g, " ").trim();
    console.error("Unexpected successful response from GET /leagues.");
    console.error(`HTTP status: ${response.status}`);
    console.error(`Content-Type: ${response.headers.get("content-type") || "not provided"}`);
    console.error(`Top-level JSON keys: ${shape}`);
    console.error(`data value type: ${Array.isArray(body?.data) ? "array" : typeof body?.data}`);
    console.error(`Response preview (first 600 characters): ${preview || "(empty response)" }`);
    throw new Error("PitchAPI /leagues response did not contain data as an array or data.leagues as an array.");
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
  console.log(`Catalogue response shape: ${Array.isArray(body.data) ? "data[]" : "data.leagues[]"}.`);

  let matched = 0;
  for (const target of approved) {
    const targetNames = target.names.map(normalize);
    const targetCountries = target.countries.map(normalize);
    const candidates = validCatalogue.filter((league) => {
      const name = normalize(league.name);
      const country = normalize(league.country_code ?? league.country);
      return targetNames.includes(name) && targetCountries.includes(country);
    });

    if (candidates.length !== 1) {
      const reason = candidates.length === 0 ? "no exact name/country match" : "multiple exact matches";
      console.log(`NOT MATCHED: ${target.key} (${reason}; ${candidates.length} candidates)`);
      continue;
    }

    const found = candidates[0];
    matched += 1;
    const seasons = Array.isArray(found.seasons)
      ? found.seasons.map(getSeasonLabel).filter(Boolean)
      : [];
    console.log(JSON.stringify({
      approvedKey: target.key,
      providerId: found.id,
      providerName: found.name,
      countryCode: found.country_code ?? null,
      availableSeasons: seasons,
      has2026_27Season: seasons.some((season) => ["2026/2027", "2027", "2026/27"].includes(String(season)))
    }));
  }

  console.log(`Approved competitions matched: ${matched}/${approved.length}.`);
  console.log("This is a read-only connection test; no football data was imported or written.");
  if (matched !== approved.length) {
    console.error("Catalogue mapping needs review before any production import.");
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "PitchAPI connection test failed.");
  process.exit(1);
});
