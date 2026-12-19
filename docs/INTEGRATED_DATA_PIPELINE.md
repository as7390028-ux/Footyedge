## Football Lab integrated production data pipeline

The single entry point is **Football Lab integrated PitchAPI pipeline** at `.github/workflows/football-lab-data-pipeline.yml`. It runs on `main` and covers fixture sync plus match-level enrichment for the approved 2026/27 scope.

## Scope guard

Only these 11 competitions are accepted: Premier League, La Liga, Bundesliga, Serie A, Ligue 1, UEFA Champions League, UEFA Europa League, UEFA Conference League, Türkiye Süper Lig, Eredivisie and Saudi Pro League.

The internal season is `2026/27`; the provider season string is verified as `2026/2027`. Every fixture must have a valid provider match ID, matching provider league ID, valid home/away team IDs, a status and a kickoff inside the 2026-07-01 through 2027-06-30 UTC season window. A validation failure stops the import before fixture writes.

## Request-budget protection

PitchAPI Free has a 15,000-request daily allowance, resetting at 00:00 UTC. The pipeline applies a lower hard stop of **13,500 reserved requests per UTC day**, leaving a **1,500-request safety reserve**.

- Every API attempt is reserved in Appwrite before the network call.
- Retries, failed network attempts and provider errors are counted.
- The daily ledger is stored in `raw_api_responses` using `entityType=quota-ledger`.
- The provider's `X-Quota-Remaining` and `X-Quota-Limit` headers are reconciled with the local ledger.
- A GitHub Actions concurrency group prevents overlapping runs of this pipeline.
- Each run is capped at 3,000 requests, so the job pauses and can resume in a later run.
- A provider `DAILY_QUOTA_EXCEEDED` response stops the run immediately.
- The quota ledger is written even during dry runs because dry-run API calls still consume provider quota.

The provider allowance resets at 00:00 UTC, not on a rolling 24-hour window. The local ledger follows that UTC day boundary. If the same API key is used by another application, the provider remaining header is used as an additional safety signal.

## Data collection and incremental behaviour

The pipeline first validates and syncs the 11 competition fixture lists. It then prioritises completed matches, newest first, and requests the available match resources:

- Match summary and metadata
- Events
- Shot-level data, xG, xGOT and pitch coordinates
- Lineups and confirmation status
- Team match statistics
- Player match statistics and per-half player statistics
- Team and player reference profiles
- Momentum
- Advanced team analytics
- Advanced player analytics
- Passing networks
- Heatmaps
- Live snapshots for matches marked in progress

Upcoming matches receive the match summary; lineups are requested inside the 48-hour pre-kickoff window. In-progress matches receive match, events, shots, lineups, team stats, player stats, momentum and live-snapshot requests. Completed matches receive the full enrichment set. Team and player reference records are resolved from provider IDs. Raw provider responses are retained in `raw_api_responses`; mapped structured projections are written to the existing event, shot, lineup, team/player-stat, period-stat, physical-stat, heatmap, passing-network, player-action, advanced-metric and live-snapshot tables when the payload contains the expected fields. Advanced provider payloads are retained as JSON so unparsed fields are not silently discarded. Player half/period rows are stored in `match_period_stats`; team period rows are stored when team-stat responses contain a `periods` array. Physical/action fields are projected only when provider field names identify those metric families. Heatmap cells require player IDs and numeric coordinates; passing networks require team IDs. Unsupported endpoints are recorded in both `import_checkpoints` and `data_quality_issues`. An endpoint request does not guarantee PitchAPI supplies that resource for every match or competition. Basic standings are calculated from completed 2026/27 results and explicitly marked as derived; the calculation does not claim to apply official competition-specific tie-break rules.

Responses are cached by match and endpoint. Completed-match endpoint responses are treated as stable; upcoming match summaries and lineups refresh on a six-hour cache window, while live snapshots use a ten-minute cache. `ANALYTICS_UNAVAILABLE`, `HALVES_UNAVAILABLE` and endpoint-level `RESOURCE_NOT_FOUND` responses are recorded as availability outcomes rather than repeatedly retried.

No missing metric is replaced with zero. Raw provider values and their original response payloads are preserved for audit and later metric-specific parsing.

## Competition-format safety gate

The pipeline now verifies the domestic competition format before any fixture writes:

- Türkiye Süper Lig: 18 clubs and 306 fixtures for a double round-robin. The TFF's official 2026/27 regulations specify 18 clubs and a two-leg league format: https://www.tff.org/Resources/TFF/Documents/STATULER/2026-2027/2026-2027-sezonu-super-lig-musabakalari-statusu.pdf
- Saudi Pro League: 18 clubs and 306 fixtures. The SPL's official 2026/27 fixture announcement confirms a 306-match, 34-round season: https://www.spl.com.sa/en/news/spl-announces-2026-27-rsl-fixture-schedule

Before any domestic fixture writes, the importer also checks each club's home/away balance. For both 18-club double round-robin leagues, every club must have exactly 17 home and 17 away fixtures; failures list the affected clubs and counts.

The 18 December 2026 PitchAPI read-only diagnostic returned 468 Türkiye records and 504 Saudi records, each with 18 teams and unique provider match IDs. A corrected directional-pair audit found:

- Türkiye: 306 distinct home-to-away pairings and 162 extra records spread across repeated directional pairings.
- Saudi Arabia: 306 distinct home-to-away pairings and 198 extra records spread across repeated directional pairings. The 198 groups consist of 54 postponed records with a corresponding replacement record and 144 other repeated pairings.
- The 54 postponed Saudi rows have each been matched to exactly one same-direction replacement record. All 54 replacement dates match the official revised SPL calendar; 36 replacements are finished and 18 are upcoming. The importer now excludes only those 54 obsolete postponed provider rows, retains their replacement records, and logs the exact old/new provider IDs. It does not alter or delete any Appwrite data.
- The remaining 144 Saudi repeated pairings are still unresolved: 117 have a same-day midnight placeholder and 27 form three nine-match cohorts with a generic 20:00 UTC timestamp. These are flagged for official-calendar reconciliation and are not automatically discarded.
- Türkiye still has 162 repeated directional pairings. The official TFF week-17 schedule confirms that the first group of duplicate records includes generic dates/times that conflict with the published fixture times (for example, Gaziantep FK–Galatasaray is officially 15 January 2027 at 20:00 Türkiye time). The remaining Turkish groups still require full-season official-calendar matching.
- The official TFF 2026/27 fixture-list page publishes the home/away pairings for all 34 rounds. Its detailed scheduled dates and kick-off times are currently published for rounds 17–19; rounds 20–34 show pairings without confirmed match dates/times. This allows a full-season opponent-pair check, but it is not sufficient to select one of two provider IDs for every future duplicate. Source: https://www.tff.org/Default.aspx?hafta=19&pageId=198
- The SPL's 9 November revised calendar confirms matchweeks 13–21 (81 fixtures), and its 15 December update amends kick-off times for 20 fixtures through 30 January 2027. The published revised schedule does not establish the final dates/times for all remaining matchweeks 22–34. Sources: https://www.spl.com.sa/en/news/rsl-schedule-2026-27 and https://www.spl.com.sa/en/news/spl-announces-changes-20-rsl-fixtures
- The diagnostic exposes each repeated pairing with provider match IDs, kickoff timestamps and statuses. It also records each club's home/away/total fixture counts.

The 306 distinct directional pairings are consistent with the official 306-match formats, but do not by themselves prove which record is canonical. The importer remains blocked for both competitions until every remaining repeated pairing is reconciled against the official TFF/SPL fixture calendars and each club's 17 home and 17 away fixtures are verified. The Saudi change above only excludes the 54 specifically verified obsolete postponed rows; no other records are removed. The read-only diagnostic used three PitchAPI requests and made no Appwrite connection or writes.

## Running it

1. Open GitHub Actions.
2. Select **Football Lab integrated PitchAPI pipeline**.
3. Run on `main` with `confirm_production_import=false` first.
4. Review the validation output and request ledger.
5. Only after the dry run is reviewed, run again with `confirm_production_import=true` to write production rows.

The dry run writes only quota-accounting state; it does not write football competition, fixture or analytics rows. Production data import has not been started by this workflow unless the confirmation input is true.

## Important

The older fixture-only and preview workflow names are retained as aliases, but both now call the same integrated pipeline and share its concurrency group and quota ledger. Use the integrated workflow as the primary entry point. Do not launch unrelated PitchAPI workflows in parallel; other API-key consumers are reconciled only when the provider quota headers are observed.


## Appwrite schema provisioning safety

The schema-provisioning script is guarded by `CONFIRM_APPWRITE_SCHEMA_PROVISION=true`. Its manual GitHub Actions input defaults to `false`; it creates missing tables, columns and indexes only when an operator explicitly confirms. Do not enable this workflow as part of fixture diagnostics or ordinary CI. No schema provisioning was run as part of this safety change.


## One-table-at-a-time importer

Use **Football Lab single-table PitchAPI importer** at `.github/workflows/football-lab-single-table-import.yml` when loading a single Appwrite table. Choose one exact table ID from the workflow dropdown and set `confirm_production_import=true`. Strict mode validates only the selected destination plus the minimum required source table (currently `matches` for match enrichment). For a match-enrichment target, it reads only the existing 2026/27 match rows needed to identify fixtures, requests only the endpoint(s) mapped to the selected target, and writes only rows in that target. It does not read/write `import_checkpoints` or `raw_api_responses` as side effects for another target; progress/quota state is carried by the GitHub Actions cache. No other table is provisioned, deleted, truncated, or modified.

Supported table routes:
- `competitions` and `seasons`: verified 11-competition catalogue and the active 2026/27 season.
- `teams` and `competition_teams`: identities and season membership derived from approved league fixtures.
- `matches`: new 2026/27 fixtures only; existing provider IDs are preserved. Süper Lig and Saudi Pro League fixture additions are held because unresolved duplicate provider pairings remain; no canonical fixture is guessed.
- Match enrichment tables: `match_events`, `match_lineups`, `team_match_stats`, `player_match_stats`, `shots`, `match_period_stats`, `player_physical_stats`, `player_heatmap_cells`, `passing_networks`, `player_action_stats`, `match_advanced_metrics`, and `live_match_snapshots`. Only the selected table receives structured projection rows.
- `players`: referenced player profiles discovered from the selected match endpoints.
- `standings`: explicitly labelled basic standings derived from completed 2026/27 match results.
- `team_season_stats` and `player_season_stats`: season bundles of original provider match-stat records. The importer preserves source values and does not invent unsupported sums or averages.
- `raw_api_responses`, `data_quality_issues`, `import_checkpoints`, and `import_runs`: each is written only when it is the selected table.

`prediction_runs` and `model_performance` are Football Lab model-output/evaluation tables, not PitchAPI datasets. The PitchAPI single-table importer deliberately refuses those selections instead of inventing predictions or model scores; they require the separate model-generation/evaluation workflow.

The daily PitchAPI quota ledger is carried between serialized workflow runs using a date-scoped GitHub Actions cache. When `raw_api_responses` is selected, its quota ledger is also stored in that selected table. The workflow shares the existing production concurrency group, has a 3,000-request per-run cap and retains the 1,500-request daily safety reserve.

The older integrated workflow remains available. Do not run it in parallel with the single-table workflow; both share the same concurrency group.
