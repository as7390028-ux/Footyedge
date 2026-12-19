# Team Pressure Index

## Purpose

Football Lab calculates a transparent, team-level pressure indicator to answer: **which team is applying more sustained attacking and territorial pressure?**

This is a Football Lab derived metric. Do not label it as a PitchAPI-provided score unless the provider explicitly returns that exact metric and its definition.

## Storage

Use the existing schema; do not create another table.

- `match_advanced_metrics`: store team-level pressure outputs with `entityType = "team"` and `metricGroup = "pressure_index"`.
- `live_match_snapshots`: store timestamped pressure values and component snapshots inside `metrics`, so pressure momentum can be plotted over time.
- `team_season_stats`: store season-level aggregates and recent pre-match pressure trends only after enough validated match samples exist.
- `prediction_runs.featureSnapshot`: record the exact pressure features, source coverage, calculation version and cutoff time used by each forecast.

## Candidate inputs

Use only values actually returned by PitchAPI or calculated from validated underlying team/match data:

| Component | What it indicates | Candidate source |
|---|---|---|
| Final-third entries | Frequency of getting into advanced territory | Provider team stats or validated event/possession data |
| Opposition-box touches/entries | Attacks reaching dangerous areas | Provider team stats or validated event data |
| High turnovers / recoveries | Regaining possession in advanced areas | Provider advanced metrics or validated events |
| PPDA | Defensive pressing intensity; lower PPDA generally indicates more pressure | Provider advanced metrics, only with a verified definition |
| Field tilt / final-third possession share | Territorial dominance | Provider advanced metrics or validated possession data |
| Sustained attacking sequences | Repeated possession in advanced areas | Validated event/sequence data, if available |
| Shots and box shots | Attacking activity and threat | Team shot records; use as supporting evidence, not a substitute for pressure |

Do not assume every candidate is available from every endpoint or subscription. Inspect real payloads and preserve provider metric definitions. A missing component remains missing; it is never converted to zero.

## Scoring method

1. Calculate each component separately for each team.
2. Verify units, direction, period and denominator before comparing values.
3. Normalize comparable components against a suitable 2026/27 competition baseline. Use a robust percentile or bounded standard score, and retain the baseline/version used.
4. Reverse-direction metrics where appropriate (for example, lower PPDA maps to a higher pressing-intensity contribution).
5. Combine only components with validated definitions. Renormalize weights over the available components and publish a coverage indicator.
6. Convert the combined value to a 0–100 display scale only after calibration against observed match distributions.
7. Return `null` rather than a score when minimum data coverage or sample requirements are not met.

The initial production weights and minimum coverage thresholds must be chosen only after inspecting actual PitchAPI payload coverage and backtesting. Do not invent fixed weights or display a score from insufficient inputs.

## Live pressure

For live matches, calculate pressure from the latest eligible team-level observations and store each timestamped result in `live_match_snapshots`. Show:

- Home and away pressure scores, if valid
- Difference between teams
- Direction of change over recent snapshots
- Component coverage and last-updated time
- Stale/unavailable state when observations are old or incomplete

Avoid presenting a short burst as sustained dominance. Smooth the trend over a documented recent window and show the raw timestamped observations behind it.

## Prediction safeguards

- A pre-match forecast may use only pressure aggregates calculated from matches completed before that forecast's cutoff time.
- Never use the current match's live pressure, final score, post-match events or future observations as pre-match features.
- Store the feature cutoff timestamp, source match IDs/window, component values, coverage, baseline version and calculation version in the prediction feature snapshot.
- Evaluate whether pressure adds out-of-sample predictive value. Keep it out of the production model if it does not improve calibration or forecast performance.
- Live in-play indicators and pre-match model features must remain separate and clearly labelled.

## Data quality and validation

Before enabling the metric:
1. Capture representative raw responses for the approved 2026/27 competitions.
2. Confirm exact endpoint, field names, units, team attribution and metric definitions.
3. Measure availability by competition and match state.
4. Test calculations against manually checked match examples.
5. Test missing-data, stale-snapshot, partial-match and duplicate-snapshot cases.
6. Backtest using time-ordered splits to prevent future-data leakage.
7. Version the calculation and retain its inputs for reproducibility.

## UI presentation

Use neutral language such as "Pressure Index", "Territorial pressure" and "Pressure trend". Explain that this is a derived indicator, show coverage and freshness, and avoid claiming that it directly measures a team's chance of scoring.
