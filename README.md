# Footyedge

A private football statistics platform for the **2026/27 season**. The product focuses on match information, team-level statistics, fixtures, live status, completed results and data quality.

## Product modules

- Overview dashboard with data-quality and freshness indicators
- Live centre, upcoming fixtures and completed results
- Competition standings and team-level analytics
- Match centre: events, lineups, shots and team statistics
- CSV/XLSX/PDF match report exports

Footyedge is a football statistics product. It does not provide betting advice, wagering recommendations, odds, match-outcome forecasts or gambling functionality. Never fabricate match scores, provider availability or data freshness. Show explicit unavailable/empty states when source data is missing.

## Explicitly out of scope

- Betting, odds, wagering recommendations or gambling functionality
- Match-outcome predictions, forecast generation or forecast-performance dashboards
- Player scouting, recruitment and shortlisting
- Player comparison or player intelligence dashboards
- Player profiles and standalone player statistics pages
- Player performance, physical and heatmap analytics

**Lineups are retained as match information.** Starting XI, substitutes, shirt numbers, positions and formations remain available in Match Centre. Player IDs may remain only as match attribution fields.

## Production data allowlist

Only the **2026/27 season** and these 11 competitions may be imported, queried, displayed or exported:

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

Historical data, if separately approved for internal statistical research, must be isolated from production and never represented as 2026/27 data. Provider season identifiers and season boundaries must be verified per competition.

## Access and security

- The whole website is intended to be private, not just an admin area.
- No public registration or self-service sign-up.
- Only owner-invited accounts with approved roles should access private routes.
- Authorization must be enforced server-side on every protected page and API.
- Appwrite TablesDB permissions must deny public access.
- Keep API keys server-only; never expose secrets in client bundles.
- Fail closed when authentication or authorization configuration is missing.

## Technology

- Next.js App Router, React and TypeScript
- Appwrite Authentication and SSR sessions
- Appwrite TablesDB for structured football data
- PitchAPI as the football data provider

## Local setup

1. Use Node.js 22 or newer.
2. Copy `.env.example` to `.env.local`.
3. Configure the Appwrite endpoint, project ID and server-only API key.
4. Configure the TablesDB database and tables using the current setup guides in `docs/`.
5. Configure PitchAPI credentials as server-side environment variables.
6. Run `npm install`.
7. Run `npm run dev`.

## Validation

GitHub Actions validates operational script syntax, payload normalizer tests, lint, TypeScript and a production Next.js build on pushes to `main`. A green CI run confirms those checks; it does **not** prove that production Appwrite credentials, data permissions, provider connectivity or deployment are configured correctly.

## Deployment

The repository is configured for development on `main`. Appwrite Sites is the documented hosting target for the Next.js SSR application. Follow [Appwrite Sites deployment instructions](docs/APPWRITE_SITES_DEPLOYMENT.md). Do not treat the repository homepage field as proof of a healthy production deployment.

## Branch policy

All active development is committed directly to `main` as requested. Do not use a development branch or create pull requests unless the owner changes this instruction.
