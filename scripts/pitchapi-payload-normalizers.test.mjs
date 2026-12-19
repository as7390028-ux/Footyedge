import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTeamObjects, normalizeNetworkObjects, normalizeHeatmapCells } from "./pitchapi-payload-normalizers.mjs";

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

test("heatmap sparse triples preserve x, y and action count", () => {
  const result = normalizeHeatmapCells({ grid: { cells: [[0, 3, 7], [15, 11, 2]] } });
  assert.deepEqual(result.map(({x,y,intensity}) => [x,y,intensity]), [[0,3,7],[15,11,2]]);
});

test("heatmap ignores malformed cells rather than inventing coordinates", () => {
  const result = normalizeHeatmapCells({ grid: { cells: [[1, 2], ["x", 2, 3], {x:4,y:5,actions:6}] } });
  assert.deepEqual(result.map(({x,y,intensity}) => [x,y,intensity]), [[4,5,6]]);
});
