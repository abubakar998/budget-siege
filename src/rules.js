/**
 * Round resolution. Pure functions, no UI, no randomness.
 *
 * An Allocation is an array of 5 non-negative integers whose sum is at most
 * the budget. Unspent budget is called reserve and is always legal.
 */

export const BUDGET = 100;
export const LANE_COUNT = 5;
export const LANES_TO_WIN = 3;
export const WINS_FOR_MATCH = 5;

export const committed = (allocation) =>
  allocation.reduce((sum, lane) => sum + lane, 0);

export const reserveOf = (allocation, budget = BUDGET) =>
  budget - committed(allocation);

export function isValidAllocation(allocation, budget = BUDGET) {
  return (
    Array.isArray(allocation) &&
    allocation.length === LANE_COUNT &&
    allocation.every((lane) => Number.isInteger(lane) && lane >= 0) &&
    committed(allocation) <= budget
  );
}

export function emptyAllocation() {
  return new Array(LANE_COUNT).fill(0);
}

/**
 * Compare two allocations lane by lane.
 *
 * Equal commitments take the lane for nobody — including 0 against 0. A side
 * wins the round by taking LANES_TO_WIN lanes; if ties leave both sides short
 * of that, the round is a draw and counts toward neither score.
 *
 * @returns {{laneWinners: ("player"|"ai"|"tie")[], playerLanes: number,
 *            aiLanes: number, outcome: "player"|"ai"|"draw"}}
 */
export function resolveRound(playerAlloc, aiAlloc) {
  if (!isValidAllocation(playerAlloc)) {
    throw new Error(`Invalid player allocation: ${JSON.stringify(playerAlloc)}`);
  }
  if (!isValidAllocation(aiAlloc)) {
    throw new Error(`Invalid AI allocation: ${JSON.stringify(aiAlloc)}`);
  }

  const laneWinners = playerAlloc.map((playerLane, lane) => {
    const aiLane = aiAlloc[lane];
    if (playerLane === aiLane) return 'tie';
    return playerLane > aiLane ? 'player' : 'ai';
  });

  const playerLanes = laneWinners.filter((w) => w === 'player').length;
  const aiLanes = laneWinners.filter((w) => w === 'ai').length;

  let outcome = 'draw';
  if (playerLanes >= LANES_TO_WIN) outcome = 'player';
  else if (aiLanes >= LANES_TO_WIN) outcome = 'ai';

  return { laneWinners, playerLanes, aiLanes, outcome };
}

/** Mean commitment per lane across a list of allocations. */
export function laneMeans(allocations) {
  if (allocations.length === 0) return emptyAllocation();
  const totals = emptyAllocation();
  for (const allocation of allocations) {
    for (let lane = 0; lane < LANE_COUNT; lane++) totals[lane] += allocation[lane];
  }
  return totals.map((sum) => sum / allocations.length);
}
