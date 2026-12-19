import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTeamObjects, normalizeNetworkObjects, normalizeLineupSides } from "./pitchapi-payload-normalizers.mjs";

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
