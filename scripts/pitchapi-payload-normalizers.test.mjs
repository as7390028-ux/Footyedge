import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTeamObjects, normalizeNetworkObjects, normalizeLineupSides, normalizeMatchStats, isFullMatchPeriod } from "./pitchapi-payload-normalizers.mjs";

test("advanced team response maps ordered home and away objects", () => {
  const result = normalizeTeamObjects({ data: [
    { side: "home", possession_value: { xt_total: 1.2 } },
    { side: "away", possession_value: { xt_total: 0.8 } }
  ]});
  assert.equal(result.length, 2);
  assert.equal(result[0].side, "home");
  assert.equal(result[1].side, "away");
});

test("pass network response maps both ordered team networks", () => {
  const result = normalizeNetworkObjects({ data: [
    { side: "home", nodes: [{ player_id: "p_home" }], edges: [] },
    { side: "away", nodes: [{ player_id: "p_away" }], edges: [] }
  ]});
  assert.equal(result.length, 2);
  assert.equal(result[0].value.nodes[0].player_id, "p_home");
  assert.equal(result[1].side, "away");
});


test("lineup normalizer keeps supplied display names for Match Centre only", () => {
  const result = normalizeLineupSides({ data: {
    home: { formation: "4-3-3", confirmed: true, starters: [
      { player: { id: "p_123456", name: "Example Forward" }, shirt_number: 9, position: "FW" }
    ] },
    away: { formation: "4-4-2", confirmed: false, starters: [] }
  }});
  assert.equal(result[0].players[0].playerId, "p_123456");
  assert.equal(result[0].players[0].name, "Example Forward");
  assert.equal(result[0].confirmed, true);
});


test("match stats normalizer follows PitchAPI periods/groups/items contract", () => {
  const result = normalizeMatchStats({ data: {
    match_id: "m_example",
    home_team: { id: "t_home", name: "Home" },
    away_team: { id: "t_away", name: "Away" },
    periods: [
      { period: "Full Time", groups: [
        { group_name: "Possession", items: [
          { title: "Possession", key: "possession", home: "58%", away: "42%", format_type: "integerWithPercentage" },
          { title: "Passes", key: "passes", home: "421", away: "307", format_type: "integer" }
        ]}
      ]},
      { period: "First Half", groups: [
        { group_name: "Possession", items: [
          { title: "Possession", key: "possession", home: "61%", away: "39%", format_type: "integerWithPercentage" }
        ]}
      ]}
    ]
  }});

  assert.equal(result.length, 2);
  assert.equal(result[0].period, "Full Time");
  assert.equal(result[0].homeTeamId, "t_home");
  assert.equal(result[0].awayMetrics.Possession.possession.value, "42%");
  assert.equal(result[0].homeMetrics.Possession.passes.formatType, "integer");
  assert.equal(result[1].homeMetrics.Possession.possession.value, "61%");
});

test("match stats normalizer rejects an unexpected response shape instead of fabricating rows", () => {
  assert.deepEqual(normalizeMatchStats({ data: { home: {}, away: {} } }), []);
});


test("PitchAPI All is the full-match period while halves are not", () => {
  assert.equal(isFullMatchPeriod("All"), true);
  assert.equal(isFullMatchPeriod("FirstHalf"), false);
  assert.equal(isFullMatchPeriod("SecondHalf"), false);
  assert.equal(isFullMatchPeriod("Full Time"), true);
  assert.equal(isFullMatchPeriod("Total"), true);
});
