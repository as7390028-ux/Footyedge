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


/**
 * PitchAPI lineup payload normalizer.
 * Actual provider payload uses data.home/data.away, starters and subs,
 * with player_id and string shirt_number fields.
 */
export function normalizeLineupSides(payload) {
  const root = payload?.data?.data ?? payload?.data ?? payload;
  if (!root || typeof root !== "object") return [];
  const sides = [];
  for (const side of ["home", "away"]) {
    const sheet = root[side] ?? root[side + "_team"]?.lineup;
    if (!sheet || typeof sheet !== "object") continue;
    const players = [];
    const groups = [
      ["starters", true],
      ["subs", false],
      ["substitutes", false],
      ["bench", false]
    ];
    for (const [group, isStarting] of groups) {
      const list = Array.isArray(sheet[group]) ? sheet[group] : [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const playerId = item.player_id ?? item.player?.id ?? item.playerId ?? item.id;
        if (typeof playerId !== "string" || !playerId.trim()) continue;
        if (players.some(player => player.playerId === playerId)) continue;
        const shirtRaw = item.shirt_number ?? item.shirtNumber;
        const shirtNumber = typeof shirtRaw === "number" ? shirtRaw :
          typeof shirtRaw === "string" && /^\\d+$/.test(shirtRaw) ? Number(shirtRaw) : undefined;
        const positionRaw = item.position ?? item.position_name ?? item.position_id;
        players.push({
          playerId,
          isStarting,
          ...(Number.isInteger(shirtNumber) ? { shirtNumber } : {}),
          ...(typeof positionRaw === "string" && positionRaw ? { position: positionRaw } :
            Number.isFinite(positionRaw) ? { position: String(positionRaw) } : {}),
          ...(typeof item.pitch_x === "number" && Number.isFinite(item.pitch_x) ? { x: item.pitch_x } : {}),
          ...(typeof item.pitch_y === "number" && Number.isFinite(item.pitch_y) ? { y: item.pitch_y } : {})
        });
      }
    }
    sides.push({
      side,
      formation: typeof sheet.formation === "string" ? sheet.formation : undefined,
      confirmed: sheet.confirmed === true,
      players
    });
  }
  return sides;
}
