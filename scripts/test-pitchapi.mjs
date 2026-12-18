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
    // Keep the diagnostic below useful when an upstream proxy returns HTML or plain text.
  }

  if (!response.ok) {
    const code = body?.error?.code || "UNKNOWN_ERROR";
    const message = body?.error?.message || "No structured error message was returned.";
    throw new Error(`PitchAPI returned HTTP ${response.status} (${code}): ${message}`);
  }

  if (!body || !Array.isArray(body.data)) {
    const shape = body && typeof body === "object"
      ? Object.keys(body).join(", ") || "(empty object)"
      : typeof body;
    const preview = responseText.slice(0, 600).replace(/\\s+/g, " ").trim();
    console.error("Unexpected successful response from GET /leagues.");
    console.error(`HTTP status: ${response.status}`);
    console.error(`Content-Type: ${response.headers.get("content-type") || "not provided"}`);
    console.error(`Top-level JSON keys: ${shape}`);
    console.error(`Response preview (first 600 characters): ${preview || "(empty response)" }`);
    throw new Error("PitchAPI response shape differs from the documented { data: [...] } envelope; diagnostics printed above.");
  }

  const catalogue = body.data;
  console.log(`PitchAPI authentication successful. Catalogue contains ${catalogue.length} competitions.`);

  let matched = 0;
  for (const target of approved) {
    const found = catalogue.find((league) => {
      const name = normalize(league.name);
      const country = normalize(league.country_code ?? league.country);
      return target.names.map(normalize).includes(name) &&
        target.countries.map(normalize).includes(country);
    });

    if (!found) {
      console.log(`NOT MATCHED: ${target.key} (no provider ID guessed)`);
      continue;
    }

    matched += 1;
    const seasons = Array.isArray(found.seasons)
      ? found.seasons.map((season) => typeof season === "string" ? season : season?.name ?? season?.season ?? season?.id).filter(Boolean)
      : [];
    console.log(JSON.stringify({
      approvedKey: target.key,
      providerId: found.id,
      providerName: found.name,
      countryCode: found.country_code ?? null,
      availableSeasons: seasons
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
