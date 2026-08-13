/**
 * Round resolution. Pure functions, no UI, no randomness.
 *
 * A round is five lanes contested one at a time, in lane order. Each side draws
 * every commitment from one budget that lasts the whole round, so step N is
 * bounded by what steps 1..N-1 left behind.
 *
 * Two representations appear here and they are deliberately the same shape:
 *   - a *commitments* array is a round in progress, `null` where a lane has not
 *     been contested yet;
 *   - an *allocation* is a completed round, five integers.
 * Lane order is fixed, so index N is lane N in both. That is what lets a
 * finished round be replayed by `resolveRound` and lets the live game use
 * `resolveLane` one step at a time without a second definition of who wins.
 *
 * Purity is load-bearing: online, the server relays commitments and resolves
 * nothing, so both clients must compute identical results from identical
 * inputs. Nothing in this file may read a clock, a random source, or a seat.
 */

export const BUDGET = 100;
export const LANE_COUNT = 5;
export const LANES_TO_WIN = 3;
export const WINS_FOR_MATCH = 5;

/** Sum of what has been committed. Uncontested lanes (`null`) count as nothing. */
export const committed = (commitments) =>
  commitments.reduce((sum, lane) => sum + (lane ?? 0), 0);

/** What a side has left to spend on the lanes still ahead of it. */
export const remainingBudget = (commitments, budget = BUDGET) =>
  budget - committed(commitments);

/** A single lane commitment: a whole number of points the side can still afford. */
export function isValidCommitment(amount, remaining) {
  return Number.isInteger(amount) && amount >= 0 && amount <= remaining;
}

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

/** A round in progress, with no lane contested yet. */
export function emptyCommitments() {
  return new Array(LANE_COUNT).fill(null);
}

/**
 * Who takes one lane.
 *
 * Equal commitments take it for nobody — including 0 against 0, which is a tie
 * rather than a win for whoever is asking.
 *
 * @returns {"player"|"ai"|"tie"}
 */
export function resolveLane(playerAmount, aiAmount) {
  if (playerAmount === aiAmount) return 'tie';
  return playerAmount > aiAmount ? 'player' : 'ai';
}

/**
 * Score a round from its five lane results.
 *
 * A side wins by taking LANES_TO_WIN lanes. Ties can leave both sides short of
 * that — 2 lanes each with one tied — and then the round is a draw and counts
 * toward neither score.
 *
 * @returns {{playerLanes: number, aiLanes: number, outcome: "player"|"ai"|"draw"}}
 */
export function tallyRound(laneWinners) {
  const playerLanes = laneWinners.filter((winner) => winner === 'player').length;
  const aiLanes = laneWinners.filter((winner) => winner === 'ai').length;

  let outcome = 'draw';
  if (playerLanes >= LANES_TO_WIN) outcome = 'player';
  else if (aiLanes >= LANES_TO_WIN) outcome = 'ai';

  return { playerLanes, aiLanes, outcome };
}

/**
 * Resolve a whole round at once, from both completed allocations.
 *
 * The live game does not go through here — it resolves lane by lane as the
 * round is played. This is the replay path: it reconstructs a round from a log,
 * which is how a reconnecting client rebuilds a match, and it is composed from
 * the same two functions the live game uses so the two cannot drift.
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

  const laneWinners = playerAlloc.map((playerLane, lane) =>
    resolveLane(playerLane, aiAlloc[lane]),
  );

  return { laneWinners, ...tallyRound(laneWinners) };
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
