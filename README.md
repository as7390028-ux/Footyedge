# Football Lab

A private, invitation-only football intelligence platform for the **2026/27 season**. The interface uses a monochrome black-and-white visual system and is designed for desktop and mobile.

## Product modules

- Command centre dashboard
- Live centre, fixtures and results
- Competition standings
- Team analytics and player intelligence
- Match centre: events, lineups, shot maps, xG/xGOT and team/player statistics
- Player comparison and scouting
- Team comparison and tactical analysis
- Forecast Lab for educational statistical forecasts, including uncertainty and model explanations
- Model performance and validation
- Data quality, source freshness and ingestion monitoring
- Private settings and access management
- Match report exports: PDF, XLSX and CSV

Modules must show an explicit unavailable/empty state until verified data exists. Never fabricate match scores, player metrics, model outputs, or provider availability.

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

No other leagues or seasons may enter production. Historical data, if separately approved for internal model research, must be isolated from production and never represented as 2026/27 data. Provider season identifiers and season boundaries must be verified per competition; do not assume a single date convention for every league.

## Access and security

- Entire website is private, not just the admin area.
- No public registration or self-service sign-up.
- Only owner-invited accounts with approved roles can access private routes.
- Roles: Owner, Administrator, Analyst, Scout, Viewer.
- Authorization must be enforced server-side on every protected page and API.
- Appwrite TablesDB permissions must deny public access.
- Use server-only API keys; never expose secrets in client bundles.
- Include session protection, rate limiting, audit trails and account revocation.
- Fail closed when authentication or authorization configuration is missing.

## Technology

- Next.js App Router, React and TypeScript
- Tailwind CSS and Lucide icons
- Appwrite Authentication and SSR sessions
- Appwrite TablesDB for structured football data
- Appwrite Storage for generated reports
- PitchAPI as the football data provider

## Data engineering requirements

- Validate competition and season allowlists immediately before every database write and every production read.
- Preserve provider IDs, raw source payloads, source timestamps and import provenance.
- Keep provider-supplied metrics distinct from independently calculated metrics.
- Track unavailable fields rather than filling them with guessed values.
- Support pagination, incremental sync, idempotent upserts, caching, bounded concurrency, retry/backoff and request-budget logging.
- Respect provider rate limits and Retry-After headers.
- Avoid repeated per-match requests when cached or bulk resources can be reused.

## Local setup

1. Use Node.js 22 or newer.
2. Copy `.env.example` to `.env.local`.
3. Configure the Appwrite endpoint, project ID and server-only API key.
4. Create the TablesDB database and tables using the current setup guide.
5. Configure PitchAPI credentials as server-side environment variables or GitHub Actions secrets.
6. Run `npm install`.
7. Run `npm run dev`.

## Current implementation status

The current branch contains the redesigned monochrome dashboard shell and an initial invitation-only route gate. The dashboard intentionally shows **not connected / no verified data** states. Appwrite project setup, role provisioning, PitchAPI season mapping, production ingestion, export generation and full module implementations still require integration and verification. A committed file or a green-looking UI is not proof that live data or backend services are connected.

## Branch policy

All active development is committed directly to `main` as requested. Do not use a development branch or create pull requests unless the owner changes this instruction.
