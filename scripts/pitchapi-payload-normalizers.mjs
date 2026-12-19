export function normalizeTeamObjects(payload) {
  const data = payload?.data ?? payload;
  const list = Array.isArray(data) ? data :
    Array.isArray(data?.teams) ? data.teams :
    Array.isArray(data?.team_stats) ? data.team_stats :
    Array.isArray(data?.teamStats) ? data.teamStats :
    [data?.home, data?.away].filter(Boolean);
  return list.filter(item => item && typeof item === "object").slice(0, 2)
    .map((value, index) => ({
      side: value.side === "home" || value.side === "away" ? value.side : index === 0 ? "home" : "away",
      value
    }));
}

export function normalizeNetworkObjects(payload) {
  const data = payload?.data ?? payload;
  const list = Array.isArray(data) ? data :
    Array.isArray(data?.networks) ? data.networks :
    Array.isArray(data?.teams) ? data.teams :
    [data?.home, data?.away].filter(Boolean);
  return list.filter(item => item && typeof item === "object").slice(0, 2)
    .map((value, index) => ({
      side: value.side === "home" || value.side === "away" ? value.side : index === 0 ? "home" : "away",
      value
    }));
}

export function normalizeHeatmapCells(playerMap) {
  const grid = playerMap?.grid ?? playerMap;
  const cells = Array.isArray(grid?.cells) ? grid.cells :
    Array.isArray(playerMap?.cells) ? playerMap.cells : [];
  return cells.flatMap(cell => {
    if (Array.isArray(cell) && cell.length >= 3 &&
        cell.slice(0, 3).every(value => typeof value === "number" && Number.isFinite(value))) {
      return [{ x: cell[0], y: cell[1], intensity: cell[2], raw: cell }];
    }
    if (cell && typeof cell === "object" &&
        typeof cell.x === "number" && Number.isFinite(cell.x) &&
        typeof cell.y === "number" && Number.isFinite(cell.y)) {
      const intensity = cell.actions ?? cell.intensity ?? cell.value ?? cell.weight;
      return [{ x: cell.x, y: cell.y,
        intensity: typeof intensity === "number" && Number.isFinite(intensity) ? intensity : 0,
        raw: cell }];
    }
    return [];
  });
}
