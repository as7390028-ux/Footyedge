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
          typeof shirtRaw === "string" && /^\d+$/.test(shirtRaw) ? Number(shirtRaw) : undefined;
        const positionRaw = item.position ?? item.position_name ?? item.position_id;
        const displayName = item.player?.name ?? item.player?.full_name ?? item.name ?? item.full_name;
        players.push({
          playerId,
          ...(typeof displayName === "string" && displayName.trim() ? { name: displayName.trim().slice(0,255) } : {}),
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


/**
 * PitchAPI GET /matches/{id}/stats contract:
 * data.periods[] -> { period, groups[] } -> { group_name, items[] }
 * Each item has a stable key and string-valued home/away fields plus format_type.
 * Keep the provider's display value and type intact; do not coerce percentages or
 * distance strings into guessed numeric values.
 */
export function normalizeMatchStats(payload) {
  const data = payload?.data?.data ?? payload?.data ?? payload;
  if (!data || typeof data !== "object" || !Array.isArray(data.periods)) return [];

  return data.periods.flatMap((period) => {
    if (!period || typeof period !== "object" || typeof period.period !== "string" ||
        !Array.isArray(period.groups)) return [];

    const buildSideMetrics = (side) => {
      const metrics = {};
      for (const group of period.groups) {
        if (!group || typeof group !== "object" || !Array.isArray(group.items)) continue;
        const groupName = typeof group.group_name === "string" && group.group_name.trim()
          ? group.group_name.trim() : "Other";
        const values = {};
        for (const item of group.items) {
          if (!item || typeof item !== "object" || typeof item.key !== "string" || !item.key.trim()) continue;
          if (typeof item[side] !== "string") continue;
          values[item.key] = {
            title: typeof item.title === "string" ? item.title : item.key,
            value: item[side],
            formatType: typeof item.format_type === "string" ? item.format_type : ""
          };
        }
        if (Object.keys(values).length) metrics[groupName] = values;
      }
      return metrics;
    };

    const homeMetrics = buildSideMetrics("home");
    const awayMetrics = buildSideMetrics("away");
    if (!Object.keys(homeMetrics).length && !Object.keys(awayMetrics).length) return [];
    return [{
      period: period.period.trim(),
      homeTeamId: data.home_team?.id,
      awayTeamId: data.away_team?.id,
      homeMetrics,
      awayMetrics
    }];
  });
}


/** Return true for PitchAPI's full-match period labels. */
export function isFullMatchPeriod(period) {
  const label = String(period ?? "").normalize("NFKD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return ["all", "full", "fulltime", "fullmatch", "match", "total"].includes(label);
}
