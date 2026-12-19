# Integrated data pipeline — prediction-only scope

## Purpose

This pipeline enriches existing 2026/27 match rows with team- and match-level information for statistical match forecasts, fixtures, results and Match Centre. It does not build player analytics or scouting features.

## Permitted provider endpoints

- `GET /matches/{id}` — match metadata and score/status
- `GET /matches/{id}/events` — match timeline; player IDs are attribution only
- `GET /matches/{id}/shots` — shot coordinates, xG/xGOT and outcomes; player IDs are attribution only
- `GET /matches/{id}/lineups` — starting XI, substitutes, formation and confirmation status
- `GET /matches/{id}/stats` — team match statistics and available periods
- `GET /matches/{id}/momentum` — match momentum, when available
- `GET /matches/{id}/advanced` — team/match advanced metrics, when available
- `GET /matches/{id}/advanced/network` — team passing networks, when available
- `GET /matches/{id}/live` — live match snapshots

Never request `/players`, `/players/halves`, `/advanced/players` or player heatmap endpoints. Never project player statistics, physical metrics, player heatmaps or player action metrics.

## Production data boundaries

- Only season 2026/27 and the 11 allowlisted competitions.
- Existing competition, team, membership and match rows are read-only enrichment inputs in this pipeline.
- Match lineups remain enabled. Provider player IDs in lineups/events/shots are identifiers only.
- Period statistics and advanced metrics must be team- or match-level.
- Unsupported optional endpoints are recorded as unavailable; they are not treated as zero or as missing matches.
- Preserve raw responses, source timestamps, import checkpoints, retry/backoff and quota accounting.

## Prediction feature preparation

Calculate team-level features from validated match records:
- goals for/against, home/away splits, recent form and rest days
- xG/xGA and shot-quality summaries where provider coverage is sufficient
- first-half/second-half team scoring and conceding rates
- clean sheets, failed-to-score rates and points per match
- optional team-level PPDA, possession, territory, progressive actions and set-piece metrics when available

Keep provider metrics distinct from Football Lab calculated features. Every feature set must carry a model/feature version and an as-of timestamp so future information cannot leak into a past forecast.

## Prediction and evaluation

The PitchAPI importer does not generate model outputs. The separate model workflow writes `model_features`, `team_strength_ratings`, `prediction_runs` and `model_performance`. Evaluate chronologically and report probability calibration, Brier score, log loss, expected-goals error and coverage. Forecasts are neutral statistical estimates, not wagering advice.
