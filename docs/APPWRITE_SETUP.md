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

Create a server API key with only the scopes required by the Appwrite SSR auth handler and future server-side admin functions. The current SSR handler needs user read/write and session write scopes as documented by Appwrite. Keep the key in the hosting provider's server environment variables as `APPWRITE_API_KEY`; never add it to a `NEXT_PUBLIC_*` variable, browser code, GitHub commits, screenshots, or chat.

## Database

Use **Appwrite TablesDB only** for the structured football dataset. Create a database, then tables, typed columns and indexes from `APPWRITE_SCHEMA.md`. Set permissions so there is no public access. Grant approved members read access only; all provider ingestion writes must happen from trusted server-side code. Do not create legacy Collections/Documents.

## Environment variables

Set the following in local `.env.local` and the deployment environment:

- `NEXT_PUBLIC_APPWRITE_ENDPOINT`
- `NEXT_PUBLIC_APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY`

PitchAPI values are configured separately. Do not share API keys or passwords in chat.
