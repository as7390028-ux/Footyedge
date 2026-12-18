# Production fixture importer

The manual GitHub Actions workflow **Import approved 2026/27 fixtures** reads the PitchAPI catalogue and full fixture list for each of the 11 approved competitions, then validates the entire batch before any Appwrite writes.

## Scope and safety
- Internal production season is exactly `2026/27`; provider season is explicitly verified as `2026/2027` for each mapped competition.
- Only the 11 allowlisted competition keys in the importer are accepted.
- Provider match IDs, league IDs, home/away team IDs, status and UTC kickoff are validated. Missing required identity/time data stops the import rather than fabricating values.
- The importer writes only competitions, season metadata, teams, competition membership and match fixtures/results. It does not yet import events, lineups, shots or analytics.
- The first workflow run defaults to dry-run. Set **confirm_production_import** to true only when ready to write.
- Re-runs are idempotent: provider IDs are stable Appwrite row IDs; existing rows are updated, not duplicated.
- Raw provider data is not copied into unbounded text fields by this fixture stage.

## Required GitHub Actions configuration
Repository variables: `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_DATABASE_ID`.
Repository secrets: `APPWRITE_API_KEY`, `PITCHAPI_API_KEY`.

The Appwrite API key must have database/table read access and row read/write permissions required by TablesDB. Keep it server-side and never paste it into chat or commit it.

## Run
Open Actions → Import approved 2026/27 fixtures → Run workflow on `main`. First run with confirmation false to validate. Then rerun with confirmation true to write.

PitchAPI calls are counted including retries. Appwrite write counters count successful creates/updates. A failure exits non-zero; already-written rows remain safe to rerun because upserts are idempotent.
