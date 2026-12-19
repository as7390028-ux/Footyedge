export type MatchProbabilities = {
  homeWin: number;
  draw: number;
  awayWin: number;
  bothTeamsToScore: number;
  over15Goals: number;
  over25Goals: number;
  over35Goals: number;
};

export type ScorelineProbability = {
  homeGoals: number;
  awayGoals: number;
  probability: number;
};

export type PoissonForecast = {
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  probabilities: MatchProbabilities;
  mostLikelyScore: { homeGoals: number; awayGoals: number };
  scorelines: ScorelineProbability[];
  probabilityMassCaptured: number;
  method: "independent-poisson";
};

function factorial(value: number): number {
  let result = 1;
  for (let i = 2; i <= value; i += 1) result *= i;
  return result;
}

function poissonProbability(goals: number, expectedGoals: number): number {
  if (expectedGoals === 0) return goals === 0 ? 1 : 0;
  return Math.exp(-expectedGoals) * expectedGoals ** goals / factorial(goals);
}

function validateExpectedGoals(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 8) {
    throw new RangeError(`${label} must be a finite number between 0 and 8.`);
  }
}

function roundProbability(value: number): number {
  return Number(value.toFixed(6));
}

/**
 * Converts already-estimated team goal means into match probabilities.
 * This function does not estimate team strength or expected goals itself.
 */
export function calculatePoissonForecast(
  expectedHomeGoals: number,
  expectedAwayGoals: number,
  maxGoals = 12,
): PoissonForecast {
  validateExpectedGoals(expectedHomeGoals, "expectedHomeGoals");
  validateExpectedGoals(expectedAwayGoals, "expectedAwayGoals");

  if (!Number.isInteger(maxGoals) || maxGoals < 6 || maxGoals > 20) {
    throw new RangeError("maxGoals must be an integer between 6 and 20.");
  }

  const home = Array.from({ length: maxGoals + 1 }, (_, goals) =>
    poissonProbability(goals, expectedHomeGoals),
  );
  const away = Array.from({ length: maxGoals + 1 }, (_, goals) =>
    poissonProbability(goals, expectedAwayGoals),
  );

  const raw: ScorelineProbability[] = [];
  let capturedMass = 0;
  for (let homeGoals = 0; homeGoals <= maxGoals; homeGoals += 1) {
    for (let awayGoals = 0; awayGoals <= maxGoals; awayGoals += 1) {
      const probability = home[homeGoals] * away[awayGoals];
      capturedMass += probability;
      raw.push({ homeGoals, awayGoals, probability });
    }
  }

  if (!Number.isFinite(capturedMass) || capturedMass <= 0) {
    throw new Error("Unable to calculate a valid score probability distribution.");
  }

  // Normalize the finite score grid while retaining the captured mass as a
  // diagnostic so callers can see how much probability was outside the grid.
  const scorelines = raw.map((scoreline) => ({
    ...scoreline,
    probability: scoreline.probability / capturedMass,
  }));

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let bothTeamsToScore = 0;
  let over15Goals = 0;
  let over25Goals = 0;
  let over35Goals = 0;

  for (const scoreline of scorelines) {
    const totalGoals = scoreline.homeGoals + scoreline.awayGoals;
    if (scoreline.homeGoals > scoreline.awayGoals) homeWin += scoreline.probability;
    else if (scoreline.homeGoals === scoreline.awayGoals) draw += scoreline.probability;
    else awayWin += scoreline.probability;

    if (scoreline.homeGoals > 0 && scoreline.awayGoals > 0) {
      bothTeamsToScore += scoreline.probability;
    }
    if (totalGoals > 1) over15Goals += scoreline.probability;
    if (totalGoals > 2) over25Goals += scoreline.probability;
    if (totalGoals > 3) over35Goals += scoreline.probability;
  }

  const mostLikely = scorelines.reduce((best, current) =>
    current.probability > best.probability ? current : best,
  );

  return {
    expectedHomeGoals,
    expectedAwayGoals,
    probabilities: {
      homeWin: roundProbability(homeWin),
      draw: roundProbability(draw),
      awayWin: roundProbability(awayWin),
      bothTeamsToScore: roundProbability(bothTeamsToScore),
      over15Goals: roundProbability(over15Goals),
      over25Goals: roundProbability(over25Goals),
      over35Goals: roundProbability(over35Goals),
    },
    mostLikelyScore: {
      homeGoals: mostLikely.homeGoals,
      awayGoals: mostLikely.awayGoals,
    },
    scorelines: scorelines
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 10)
      .map((scoreline) => ({
        ...scoreline,
        probability: roundProbability(scoreline.probability),
      })),
    probabilityMassCaptured: roundProbability(capturedMass),
    method: "independent-poisson",
  };
}
