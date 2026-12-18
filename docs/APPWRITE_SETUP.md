# Appwrite project setup

## Required project details

From Appwrite Console → Project Settings, copy:
- Endpoint (Cloud region endpoint or your self-hosted URL ending in `/v1`)
- Project ID

Create a Web platform for `localhost` and add the production hostname after deployment.

## Authentication settings

1. Enable the sign-in method you intend to use (email/password is the current UI).
2. Disable public account creation/sign-ups in Appwrite Auth settings.
3. Create user accounts only through the owner/admin invitation process.
4. Assign exactly one approved user label to each permitted account:
   - `football-lab-owner`
   - `football-lab-admin`
   - `football-lab-analyst`
   - `football-lab-scout`
   - `football-lab-viewer`
5. Do not assign an approved label to anyone who should not access the platform.

The application blocks the sign-up handler and checks labels on the server for every route inside the private route group. A signed-in user without an approved label is sent to `/access-pending`.

## Server API key

Create a server API key with the minimum scopes required by the SSR auth handler and TablesDB operations. In addition to the SSR handler's required user/session scopes, the CRUD API needs `rows.read` and `rows.write`. Do not grant database/table/column management scopes to this runtime key unless a separate schema-provisioning workflow needs them. Keep the key in the hosting provider's server environment variables as `APPWRITE_API_KEY`; never add it to a `NEXT_PUBLIC_*` variable, browser code, GitHub commits, screenshots, or chat.

## Database

Use **Appwrite TablesDB only** for the structured football dataset. Create a database, then tables, typed columns and indexes from `APPWRITE_SCHEMA.md`. Set permissions so there is no public access. Grant approved members read access only; all provider ingestion writes must happen from trusted server-side code. Do not create legacy Collections/Documents.

## Environment variables

Set the following in local `.env.local` and the deployment environment:

- `NEXT_PUBLIC_APPWRITE_ENDPOINT`
- `NEXT_PUBLIC_APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY`

PitchAPI values are configured separately. Do not share API keys or passwords in chat.


## Secure TablesDB CRUD API

The app now provides server-side CRUD endpoints under `/api/data`. Configure `APPWRITE_DATABASE_ID=football_lab` and the table ID variables in the hosting environment. Missing table variables fall back to the documented table IDs. The database and all tables must exist before these endpoints can succeed.

The runtime API key bypasses row-level permissions, so never expose it to a browser or client component. Application routes verify the Appwrite session and approved user label before using the key. Owner/admin roles can create and update rows; only the owner can delete. Other approved roles are read-only. Keep public permissions disabled in Appwrite.

Before testing, add the documented typed columns, especially `season` and `competitionKey` to all scope-bound child tables. For any data write, send only the columns defined in that table. The API validates 2026/27 and the approved competition keys, but it does not create databases, tables, columns, or indexes automatically.
