# Football Lab

Private, invitation-only football analytics platform.

## Approved production data scope

**Only the 2026/27 season** and these 11 competitions may enter production:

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

All other leagues and seasons are out of scope. Historical datasets, if later approved for internal model research, must be isolated from production and never shown as 2026/27 data.

## Backend

- Appwrite Authentication for invitation-only accounts and SSR sessions.
- Appwrite TablesDB (tables, columns, indexes and rows) for football records.
- Appwrite Storage for generated match reports and approved assets.
- Appwrite Functions may be used for scheduled/background ingestion if needed.
- PitchAPI adapter for football data (provider IDs and endpoint contracts must be verified against the user's plan).

## Security

- Entire website is private and invitation-only; disable account creation/sign-ups in Appwrite Auth settings as well as blocking the app's sign-up handler.
- Only owner-created/invited Appwrite users with one approved role label can enter the private route group.
- Every protected page and API must enforce server-side authorization.
- Appwrite collection/table permissions must deny public access.
- API keys are server-only and must never be exposed to browser code.
- The current access gate is intentionally fail-closed until Appwrite SSR authentication and invitation checks are implemented and tested.

## Setup

1. Add a Web platform in Appwrite for `localhost` and later the production hostname.
2. Copy `.env.example` to `.env.local`.
3. Set the Appwrite endpoint and project ID.
4. Create the Appwrite database/tables described in `docs/APPWRITE_SCHEMA.md`.
5. Add a server-only API key with only the required scopes; never commit it.
6. Install dependencies with `npm install`.
7. Run `npm run dev`.

Do not commit API keys, database credentials, or authentication secrets.
