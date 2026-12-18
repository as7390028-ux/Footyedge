const baseUrl = (process.env.PITCHAPI_BASE_URL || "https://api.pitchapi.dev/v1").replace(/\\/+$/, "");
const apiKey = process.env.PITCHAPI_API_KEY;

if (!apiKey) {
  console.error("Missing PITCHAPI_API_KEY secret.");
  process.exit(1);
}

const approved = [
  { key: "premier-league", names: ["premier league"], countries: ["england"] },
  { key: "la-liga", names: ["laliga", "la liga"], countries: ["spain"] },
  { key: "bundesliga", names: ["bundesliga"], countries: ["germany"] },
  { key: "serie-a", names: ["serie a"], countries: ["italy"] },
  { key: "ligue-1", names: ["ligue 1"], countries: ["france"] },
  { key: "uefa-champions-league", names: ["uefa champions league", "champions league"], countries: ["europe", ""] },
  { key: "uefa-europa-league", names: ["uefa europa league", "europa league"], countries: ["europe", ""] },
  { key: "uefa-conference-league", names: ["uefa conference league", "conference league"], countries: ["europe", ""] },
  { key: "super-lig", names: ["super lig", "süper lig"], countries: ["turkiye", "türkiye", "turkey"] },
  { key: "eredivisie", names: ["eredivisie"], countries: ["netherlands"] },
  { key: "saudi-pro-league", names: ["saudi pro league"], countries: ["saudi arabia"] }
];

const normalize = (value) => String(value ?? "")
  .normalize("NFKD")
  .replace(/[\\u0300-\\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

async function main() {
  const response = await fetch(`${baseUrl}/leagues`, {
    headers: { "X-API-KEY": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000)
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const code = body?.error?.code || "UNKNOWN_ERROR";
    throw new Error(`PitchAPI returned HTTP ${response.status} (${code}). Check the key, plan and API availability.`);
  }
  if (!body || !Array.isArray(body.data)) {
    throw new Error("PitchAPI response did not contain the documented data array.");
  }

  const catalogue = body.data;
  console.log(`PitchAPI authentication successful. Catalogue contains ${catalogue.length} competitions.`);

  let matched = 0;
  for (const target of approved) {
    const found = catalogue.find((league) => {
      const name = normalize(league.name);
      const country = normalize(league.country);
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
      country: found.country,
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
