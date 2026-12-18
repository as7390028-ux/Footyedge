# PitchAPI integration

## Official contract
- Documentation: https://pitchapi.dev/docs
- Base URL: https://api.pitchapi.dev/v1
- Authentication: `X-API-KEY` request header
- Successful responses use a `data` envelope; errors use an `error` envelope.

## GitHub Actions secret
Create `PITCHAPI_API_KEY` under repository Settings → Secrets and variables → Actions. Never put the key in a `NEXT_PUBLIC_*` variable, source file, workflow text, or logs.

## Verify the connection
Run Actions → Test PitchAPI connection → Run workflow. This workflow is read-only: it requests `GET /v1/leagues`, checks the returned catalogue against the approved 11-competition allowlist, and reports only approved matches. It does not import or write data.

## Season handling
Football Lab's internal display label remains `2026/27`. PitchAPI uses provider-native season strings, which may be `2026/2027` for autumn-to-spring competitions and `2027` for calendar-year competitions. Always use the exact season value returned by the matched league record. Do not assume a single provider season string for every competition.

## Match data endpoints
After catalogue mapping is verified, the importer can retrieve:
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

Treat optional or unavailable metrics as missing/null, never as zero. Lineups must preserve each side's `confirmed` flag. Shots and events are separate resources. Respect 429 Retry-After responses and provider request limits.

## Production data guard
Only the approved 11 competitions and internal season `2026/27` may enter the production Appwrite database. Resolve provider IDs and season strings from the live catalogue; never guess them. Validate competition and season again immediately before every Appwrite write. Historical data must not be imported into production.
