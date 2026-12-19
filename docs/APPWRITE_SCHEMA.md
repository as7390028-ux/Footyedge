# Appwrite TablesDB schema — prediction platform

Football Lab is a private **team-based match prediction, fixtures and results** platform. Production data is restricted to the 2026/27 season and the 11 allowlisted competitions in `src/lib/competitions.ts`.

## Product boundary

- No player profiles, statistics, comparison, scouting, recruitment, physical analytics, player heatmaps or player prediction features.
- Keep Match Centre lineups, events and shots. Provider player IDs are attribution/reference fields only.
- The `players` table is a minimal optional display-name lookup for lineup/event attribution. It must not contain scouting or performance fields and must never power a player directory.
- Match-period and advanced metrics are **team or match level only**.
- Historical seasons must not be written to production. If historical model research is approved later, isolate it in a separate database/project.

## Tables to provision

### Competition and match foundation

| Table ID | Purpose |
|---|---|
| `competitions` | Approved competition catalogue |
| `seasons` | Active season metadata |
| `teams` | Team identity |
| `players` | Minimal Match Centre name references only |
| `competition_teams` | Team membership |
| `matches` | Fixtures, live state and results |
| `standings` | Competition tables |

### Match and team feature data

| Table ID | Purpose |
|---|---|
| `match_events` | Goals, cards, substitutions and timeline; player IDs are attribution only |
| `match_lineups` | Starting XI, substitutes, shirt numbers, positions, formation and confirmation |
| `team_match_stats` | Full-match and provider-supplied team statistics |
| `shots` | Shot coordinates, xG, xGOT, outcome and team; player ID is attribution only |
| `team_season_stats` | Derived team aggregates for 2026/27 |
| `match_period_stats` | Team-only first-half/second-half or provider-defined periods |
| `passing_networks` | Team passing network |
| `match_advanced_metrics` | Team- or match-level advanced metrics only |
| `live_match_snapshots` | Timestamped live score and team/match state |

### Prediction engine

| Table ID | Purpose |
|---|---|
| `prediction_runs` | Versioned match forecasts, probabilities, expected goals and feature snapshot |
| `model_features` | Versioned team feature vectors used for a specific match forecast |
| `team_strength_ratings` | Team attacking/defensive or overall model ratings |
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

The schema provisioner is additive and does not delete existing tables or rows. Before removing any legacy Appwrite table, export/backup it, verify that no active workflow or page depends on it, then delete it explicitly in Appwrite Console. Do not delete `players`, `match_lineups`, or player attribution fields in events/shots.

## Indexes and uniqueness

Use unique provider IDs for teams, matches, events and shots. Add query indexes for:
- matches: season + competitionKey + kickoffAt
- match child tables: matchId
- team statistics: matchId + teamId + period
- team season stats/ratings: season + competitionKey + teamId
- predictions/features: season + competitionKey + matchId + modelVersion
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

Every production match, team statistic, model feature, team rating, prediction and evaluation must use:
- `season = 2026/27`
- one of the 11 keys in `src/lib/competitions.ts`

Historical training/backtesting data, if introduced, must be stored outside the production database and never displayed as 2026/27.
