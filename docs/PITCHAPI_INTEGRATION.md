# PitchAPI integration

## API contract
- Documentation: https://pitchapi.dev/docs
- League catalogue: https://pitchapi.dev/docs/leagues
- Base URL: `https://api.pitchapi.dev/v1`
- Authentication: `X-API-KEY` request header
- Success envelope: `{ "data": ... }`; error envelope: `{ "error": { "code", "message" } }`.
- The league catalogue array is nested at `data.leagues`. This differs from endpoints whose `data` member is itself an array or object.

## GitHub Actions secret
Create `PITCHAPI_API_KEY` under repository Settings → Secrets and variables → Actions. Never put the key in a `NEXT_PUBLIC_*` variable, source file, workflow text, or logs.

## Verify the connection
Run Actions → Test PitchAPI connection → Run workflow on `main`. The workflow makes a read-only `GET /v1/leagues` request. It does not import or write football data.
The check requires exactly one catalogue match for every approved competition and a recognized active-season value. Ambiguous or missing mappings block production imports.

## Approved production scope
Only these competitions may enter Football Lab production:
1. Premier League
2. La Liga
3. Bundesliga
4. Serie A
5. Ligue 1
6. UEFA Champions League
7. UEFA Europa League
8. UEFA Conference League
9. Türkiye Süper Lig
10. Netherlands Eredivisie
11. Saudi Pro League

No other competition or season may be imported into, queried by, or displayed from the production dataset.

## Competition matching
Resolve every provider ID from the live `data.leagues` catalogue; never hard-code guessed IDs.
Domestic competitions require an exact normalized name and country-code match, because names such as Premier League are not globally unique.
PitchAPI's international catalogue may label the UEFA competitions simply `Champions League`, `Europa League`, and `Conference League`, without a country value equivalent to Europe. Match these by exact normalized name and require exactly one result. Do not reject them solely because their `country_code` is absent or differs from a domestic country code.

## Season handling
Football Lab's internal display label is `2026/27`. PitchAPI uses provider-native season strings:
- Autumn-to-spring competitions generally use `2026/2027`.
- Calendar-year competitions use `2026` for the 2026 calendar season.

Use the exact season string returned by each matched league record. Do not assume one season string for every competition. The test reports all available values and blocks mapping if no recognized 2026/27 equivalent is present. A provider's season string must be mapped explicitly to Football Lab's internal `2026/27` label before any import.

## Match data endpoints
After catalogue and season mapping are verified, the importer can retrieve the documented resources as available to the account:
- `GET /v1/leagues/{id}/matches?season={providerSeason}&status=all`
- `GET /v1/matches/{id}`
- `GET /v1/matches/{id}/stats`
- `GET /v1/matches/{id}/shots`
- `GET /v1/matches/{id}/lineups`
- `GET /v1/matches/{id}/events`
- `GET /v1/matches/{id}/momentum`
- `GET /v1/matches/{id}/advanced`
- `GET /v1/matches/{id}/advanced/network`

Treat optional or unavailable metrics as missing/null, never as zero. Preserve lineup confirmation status. Shots and events are separate resources. Advanced analytics may return `404 ANALYTICS_UNAVAILABLE`; that means the match exists but the metric is unavailable. Lineups, events and shots may contain player IDs for Match Centre attribution; they do not enable player analytics. Respect `429 Retry-After` and provider quota headers.

## Production data guard
Only the approved 11 competitions and internal season `2026/27` may enter the production Appwrite database. Resolve provider IDs and season strings from the live catalogue; validate competition and season again immediately before every Appwrite write. Historical data must not be imported into production.


# 2026/27 fixture ingestion

## Current safe stage: read-only preflight

Run **Actions → Preview 2026/27 fixture import → Run workflow** on `main`.

The job:
- Resolves all 11 approved provider league IDs from the live catalogue.
- Requires the exact provider season `2026/2027` for every approved competition.
- Requests each approved league's complete fixture list once using `status=all`.
- Uses two concurrent requests, bounded retries and `Retry-After` handling.
- Rejects malformed/duplicate match IDs and league-ID mismatches.
- Prints per-competition fixture counts and a total request count.
- Performs **zero database writes**.

The provider documents that one league-season fixture-list request returns the full competition list; there is no server-side pagination. Therefore this stage uses one catalogue request plus one fixture-list request per approved competition, rather than making one request per match. See the [PitchAPI leagues reference](https://pitchapi.dev/docs/leagues).

## Database import is intentionally not enabled yet

The repository currently has no verified Appwrite TablesDB database/table setup or server API key configured. Do not turn on writes until:
1. The TablesDB database and tables in `docs/APPWRITE_SCHEMA.md` have been created.
2. The exact table IDs and required typed columns are confirmed.
3. A server-only Appwrite API key is configured in the deployment/Actions environment (never in client variables).
4. A separate write-enabled importer has been tested against a small, explicitly scoped batch.

The fixture preview does not fetch per-match stats, shots, events or lineups. Those should be added as incremental enrichment jobs after match IDs are deduplicated and the database write path is verified. Optional endpoints must treat documented unavailable responses as missing data, not as match failures or zero values.

## Production scope

Only internal season `2026/27` and the 11 allowlisted competition keys in `src/lib/competitions.ts` are permitted. Never import other competitions or seasons into production.


## Prediction-only product boundary

The production importer must not call player profile, player statistics, player halves, advanced-player or player heatmap endpoints. Keep lineups, events and shots, including provider player IDs only as Match Centre attribution. Import and calculate team-level features for the prediction engine; never create player scouting or performance projections.


## Team Pressure Index

See [Team Pressure Index](./TEAM_PRESSURE_INDEX.md) for the derived team-level pressure methodology, candidate inputs, storage, live snapshot handling, data-quality requirements and prediction leakage safeguards. Pressure is not assumed to be a native PitchAPI metric; enable it only after validating actual endpoint payloads, definitions and coverage. Missing inputs remain missing, and pre-match forecasts may use only pressure aggregates from completed prior matches.
