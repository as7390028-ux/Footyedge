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

## Security

- Entire website is private and invitation-only.
- No public self-registration.
- Every protected page and API must enforce server-side authorization.
- Database row-level security is required before connecting production data.
- Secrets must remain server-side and out of Git.
- The current middleware is intentionally fail-closed: it redirects protected routes to the private login page until a verified authentication adapter is implemented. Do not weaken this gate with a client-controlled cookie.

## Stack

- Next.js App Router and TypeScript
- Tailwind CSS
- PostgreSQL
- PitchAPI adapter (provider IDs and endpoint contracts must be verified against the user's actual API plan)

## Local development

1. Copy `.env.example` to `.env.local`.
2. Configure a PostgreSQL database and approved authentication provider.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.

Do not commit API keys, database credentials, or authentication secrets.
