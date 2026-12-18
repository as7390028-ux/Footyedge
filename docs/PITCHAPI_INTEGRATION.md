# PitchAPI integration

## Official contract
- Documentation: https://pitchapi.dev/docs
- League catalogue reference: https://pitchapi.dev/docs/leagues
- Base URL: https://api.pitchapi.dev/v1
- Authentication: `X-API-KEY` request header
- Responses use a top-level `data` envelope on success and an `error` envelope on failure.
- Important observed catalogue detail: the live `GET /v1/leagues` response nests the array at `data.leagues` (not directly at `data`). The connection test accepts both the documented generic `data[]` shape and the observed `data.leagues[]` shape.

## GitHub Actions secret
Create `PITCHAPI_API_KEY` under repository Settings → Secrets and variables → Actions. Never put the key in a `NEXT_PUBLIC_*` variable, source file, workflow text, or logs.

## Verify the connection
Run Actions → Test PitchAPI connection → Run workflow on `main`. This workflow is read-only: it requests `GET /v1/leagues`, checks the returned catalogue against the approved 11-competition allowlist, and reports only approved matches. It does not import or write data.
The test requires exactly one catalogue match per approved competition. A missing or ambiguous match is reported and blocks production mapping.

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

## Season handling
Football Lab's internal display label remains `2026/27`. PitchAPI uses provider-native season strings. European autumn-to-spring competitions commonly use `2026/2027`; calendar-year competitions may use `2027`. Always use the exact season value returned by the matched league record. Do not assume a single provider season string for every competition.
The catalogue test prints the available season values and flags whether a recognized 2026/27 season value is present. A season mapping must be verified for each competition before importing fixtures or results.

## Match data endpoints
After catalogue and season mapping are verified, the importer can retrieve the documented resources as available to the account:
- `GET /v1/leagues/{id}/matches?season={providerSeason}&status=all`
- `GET /v1/matches/{id}`
- `GET /v1/matches/{id}/stats`
- `GET /v1/matches/{id}/shots`
- `GET /v1/matches/{id}/lineups`
- `GET /v1/matches/{id}/events`
- `GET /v1/matches/{id}/players`
- `GET /v1/matches/{id}/players/halves`
- `GET /v1/matches/{id}/momentum`
- `GET /v1/matches/{id}/advanced`
- `GET /v1/matches/{id}/advanced/players`
- `GET /v1/matches/{id}/advanced/network`
- `GET /v1/matches/{id}/heatmaps`

PitchAPI documents that optional fields may be omitted, lists may be empty, and `null` is not zero. Treat optional or unavailable metrics as missing/null, never as zero. Lineups must preserve each side's `confirmed` flag. Shots and events are separate resources. Advanced analytics may return `404 ANALYTICS_UNAVAILABLE`; that means the match exists but the metric is unavailable, not that the match is missing. Player half statistics may return `404 HALVES_UNAVAILABLE`. Respect `429 Retry-After` and quota headers.

## Production data guard
Only the approved 11 competitions and internal season `2026/27` may enter the production Appwrite database. Resolve provider IDs and season strings from the live catalogue; never guess them. Validate competition and season again immediately before every Appwrite write. Historical data must not be imported into production.
