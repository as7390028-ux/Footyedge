# Appwrite TablesDB schema provisioning

The database `football_lab` must already exist. The schema is provisioned automatically; no manual table or column creation is required.

## GitHub setup

Add these repository Actions variables:
- `APPWRITE_ENDPOINT`: `https://sgp.cloud.appwrite.io/v1`
- `APPWRITE_PROJECT_ID`: your Appwrite project ID
- `APPWRITE_DATABASE_ID`: `football_lab`

Add this repository Actions secret:
- `APPWRITE_API_KEY`: a server API key for the schema workflow only. Never paste it into chat or commit it.

The API key needs database read access and schema-management scopes for tables, columns and indexes (read and write). Appwrite's API reference lists the per-resource scopes on each endpoint. Do not reuse this broad setup key as the website runtime key. Keep the runtime key limited to the app's normal authentication and row operations.

## Run it

Open GitHub → Actions → **Provision Appwrite TablesDB** → **Run workflow**. The workflow always checks out `main`.

The script creates the 16 documented tables, typed columns and indexes. It is safe to rerun: existing tables, matching columns and indexes are skipped. It never deletes tables, columns, indexes or rows. If it finds an existing column with a conflicting type, it stops and reports the conflict instead of changing it. Tables are created with an empty permissions list; no public table access is granted.

After provisioning, inspect the workflow summary/logs and verify the database schema in Appwrite Console. This workflow creates schema only; it does not import PitchAPI football data or grant member access.
