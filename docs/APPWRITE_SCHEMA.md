# Appwrite TablesDB schema — prediction platform

Football Lab is a private **team-based match prediction, fixtures and results** platform. Production data is restricted to the 2026/27 season and the 11 allowlisted competitions in `src/lib/competitions.ts`.

## Product boundary

- No player profiles, statistics, comparison, scouting, recruitment, physical analytics, player heatmaps or player prediction features.
- Keep Match Centre lineups, events and shots. Provider player IDs are attribution fields only; lineup names are stored directly on lineup rows when supplied.
- Match-period and advanced metrics are **team or match level only**.
- Historical seasons must not be written to production. If historical model research is approved later, isolate it in a separate database/project.

## Tables to provision

### Competition and match foundation

| Table ID | Purpose |
|---|---|
| `competitions` | Approved competition catalogue |
| `seasons` | Active season metadata |
| `teams` | Team identity |
| `competition_teams` | Team membership |
| `matches` | Fixtures, live state and results |
| `standings` | Competition tables |

### Match and team feature data

| Table ID | Purpose |
|---|---|
| `match_events` | Goals, cards, substitutions and timeline; player IDs are attribution only |
| `match_lineups` | Starting XI, substitutes, provider-supplied player display names, shirt numbers, positions, formation and confirmation |
| `team_match_stats` | Full-match and provider-supplied team statistics |
| `6b278fa8002bf933cb63` (`shots`) | Shot coordinates, xG, xGOT, outcome and team; player ID is attribution only |
| `team_season_stats` | Derived 2026/27 team aggregates, recent form and model attack/defence strength inputs |
| `match_period_stats` | Team-only first-half/second-half or provider-defined periods |
| `passing_networks` | Team passing network |
| `match_advanced_metrics` | Team- or match-level advanced metrics, including derived pressure-index outputs |
| `live_match_snapshots` | Timestamped live score, team/match state and pressure trends |

### Prediction engine

| Table ID | Purpose |
|---|---|
| `prediction_runs` | Versioned match forecasts, probabilities, expected goals and complete reproducible feature snapshot |
| `model_performance` | Model evaluation metrics and calibration |

### Data operations

| Table ID | Purpose |
|---|---|
| `raw_api_responses` | Auditable PitchAPI payloads and provenance |
| `import_runs` | Import history, request usage and row counts |
| `data_quality_issues` | Missing, stale or invalid source data |
| `import_checkpoints` | Resumable per-match/per-endpoint state |

## Tables explicitly retired from the product

Do not provision or write to these legacy player-analytics tables:

- `player_match_stats`
- `player_season_stats`
- `player_physical_stats`
- `player_heatmap_cells`
- `player_action_stats`
- `players` (legacy standalone identity table)

The schema provisioner is additive and does not delete existing tables or rows. Export and verify a full database backup, then use the guarded **Retire legacy player analytics tables** workflow. It audits first and deletes only the six retired tables after separate backup and deletion confirmations. Do not delete `match_lineups` or player attribution fields in events/shots.

## Indexes and uniqueness

Use unique provider IDs for teams, matches, events and shots. Add query indexes for:
- matches: season + competitionKey + kickoffAt
- match child tables: matchId
- team statistics: matchId + teamId + period
- team season stats: season + competitionKey + teamId
- predictions: season + competitionKey + matchId + modelVersion
- standings: competitionKey + season + teamId + tableGroup

## Permissions and security

- No public read/write permissions.
- Every private page and API route must authenticate and authorize server-side.
- Only ingestion/model services and approved owner/admin operations may write.
- Keep Appwrite API keys server-only and least-privileged.
- The server SDK key bypasses row permissions, so application role checks are mandatory.
- Preserve source/provider, fetchedAt, sourceUpdatedAt, metric definition/version and missing-data status.
- Never turn unavailable data into zero or invent values.

## Importer boundaries

The integrated PitchAPI importer enriches already-imported match rows. It does not create competition, team, membership or fixture catalogue rows. It may request match, events, shots, lineups, team stats, momentum, team advanced metrics, passing networks and live snapshots. It must never request dedicated player profiles/statistics/halves/advanced-player/heatmap endpoints.

## Production scope

Every production match, team statistic, derived team-strength input, prediction and evaluation must use:
- `season = 2026/27`
- one of the 11 keys in `src/lib/competitions.ts`

The full feature snapshot is stored with each `prediction_runs` row for reproducibility. Derived team form and attack/defence strength are stored in `team_season_stats`; separate `model_features` and `team_strength_ratings` tables are intentionally not provisioned. Historical training/backtesting data, if introduced, must be stored outside the production database and never displayed as 2026/27.
