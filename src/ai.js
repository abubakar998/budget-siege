/**
 * The opponent.
 *
 * FAIRNESS CONSTRAINT: `chooseAllocation` takes the player's *previous*
 * allocations and nothing else. It is called at the start of a round, before
 * the player has touched a control, and the result is held until reveal. There
 * is no code path by which the current-round player allocation can reach it —
 * see match.js, where `lockIn` never consults the opponent for an allocation.
 *
 * There is deliberately no best-response logic here. Blotto has no best
 * response, and a deterministic opponent gets solved in a handful of rounds.
 */
import { BUDGET, LANE_COUNT, committed, laneMeans } from './rules.js';
import { SHAPES, MODELLING_SHAPE_NAME } from './shapes.js';
import { createRng } from './rng.js';

const JITTER = 4;

export const BASE_WEIGHT = 1;
const WIN_MULTIPLIER = 1.3;
const LOSS_MULTIPLIER = 0.8;
const WEIGHT_FLOOR_RATIO = 0.15;

const MIN_HISTORY_FOR_MODELLING = 3;
const MODELLING_LANES = 3;

/**
 * Difficulty scales memory depth, not arithmetic. The opponent never gets a
 * larger budget — players spot that immediately and it reads as cheating.
 */
export const TIERS = {
  casual: {
    label: 'Casual',
    adapts: false,
    memory: 0,
    modellingChance: 0,
    wastesPoints: true,
  },
  standard: {
    label: 'Standard',
    adapts: true,
    memory: 5,
    modellingChance: 1 / 5,
    wastesPoints: false,
  },
  ruthless: {
    label: 'Ruthless',
    adapts: true,
    memory: Infinity,
    modellingChance: 1 / 3,
    wastesPoints: false,
  },
};

export class Opponent {
  #rng;
  #tier;
  #budget;
  /** @type {{shapeName: string, outcome: "player"|"ai"|"draw"}[]} */
  #results = [];

  constructor({ difficulty = 'standard', rng = createRng(), budget = BUDGET } = {}) {
    if (!TIERS[difficulty]) throw new Error(`Unknown difficulty: ${difficulty}`);
    this.difficulty = difficulty;
    this.#tier = TIERS[difficulty];
    this.#rng = rng;
    this.#budget = budget;
  }

  /**
   * @param {number[][]} playerHistory allocations from *completed* rounds only
   * @returns {{allocation: number[], shapeName: string}}
   */
  chooseAllocation(playerHistory = []) {
    if (this.#shouldModel(playerHistory)) {
      const allocation = this.#modellingAllocation(playerHistory);
      // Falls through to the shape pool when the player's habits are too
      // expensive to undercut within the budget.
      if (allocation) return { allocation, shapeName: MODELLING_SHAPE_NAME };
    }

    const weights = this.shapeWeights();
    const shape = this.#tier.adapts
      ? this.#rng.pickWeighted(SHAPES, (s) => weights.get(s.name))
      : this.#rng.pick(SHAPES);

    let allocation = this.#instantiate(shape.proportions);
    if (this.#tier.wastesPoints) allocation = this.#wastePoints(allocation);

    return { allocation, shapeName: shape.name };
  }

  /** Called once per completed round, with the outcome from the AI's side. */
  recordResult(shapeName, outcome) {
    this.#results.push({ shapeName, outcome });
  }

  /**
   * Current selection weights, derived from results rather than accumulated in
   * place — that way "last 5 rounds only" is a slice, not a decay schedule.
   *
   * @returns {Map<string, number>}
   */
  shapeWeights() {
    const weights = new Map(SHAPES.map((shape) => [shape.name, BASE_WEIGHT]));
    if (!this.#tier.adapts) return weights;

    const window =
      this.#tier.memory === Infinity
        ? this.#results
        : this.#results.slice(-this.#tier.memory);

    for (const { shapeName, outcome } of window) {
      // The modelling move is not in the pool, so it has no weight to adjust.
      if (!weights.has(shapeName)) continue;
      const multiplier =
        outcome === 'ai' ? WIN_MULTIPLIER : outcome === 'player' ? LOSS_MULTIPLIER : 1;
      weights.set(shapeName, weights.get(shapeName) * multiplier);
    }

    // Floor: a shape at zero weight can be ruled out permanently by the player,
    // which quietly shrinks the pool. Never let a shape drop out entirely.
    const floor = BASE_WEIGHT * WEIGHT_FLOOR_RATIO;
    for (const name of weights.keys()) {
      weights.set(name, Math.max(floor, weights.get(name)));
    }

    // Normalise: keep the total constant so late-match behaviour does not drift
    // away from early-match behaviour for no designed reason.
    const target = BASE_WEIGHT * SHAPES.length;
    const total = [...weights.values()].reduce((sum, w) => sum + w, 0);
    const scale = target / total;
    for (const name of weights.keys()) {
      weights.set(name, weights.get(name) * scale);
    }

    return weights;
  }

  #shouldModel(playerHistory) {
    return (
      this.#tier.modellingChance > 0 &&
      playerHistory.length >= MIN_HISTORY_FOR_MODELLING &&
      this.#rng.next() < this.#tier.modellingChance
    );
  }

  /**
   * The modelling move: commit just above the player's mean in three lanes,
   * dump the remainder into a fourth. This is what punishes a settled habit.
   * It fires on a minority of rounds by design — every round would make the
   * opponent predictable in a different way.
   */
  #modellingAllocation(playerHistory) {
    const means = laneMeans(playerHistory);
    const targets = means.map((mean) => Math.floor(mean) + 1);
    const allLanes = [0, 1, 2, 3, 4];

    const costOf = (lanes) => lanes.reduce((sum, lane) => sum + targets[lane], 0);

    let lanes = this.#rng.shuffle(allLanes).slice(0, MODELLING_LANES);
    if (costOf(lanes) > this.#budget) {
      // Too expensive at random: undercut the three lanes the player starves.
      lanes = allLanes
        .slice()
        .sort((a, b) => means[a] - means[b])
        .slice(0, MODELLING_LANES);
    }

    const cost = costOf(lanes);
    if (cost > this.#budget) return null;

    const allocation = new Array(LANE_COUNT).fill(0);
    for (const lane of lanes) allocation[lane] = targets[lane];

    const remaining = allLanes.filter((lane) => !lanes.includes(lane));
    allocation[this.#rng.pick(remaining)] = this.#budget - cost;

    return allocation;
  }

  /** Scale → jitter → rebalance → permute → clamp. */
  #instantiate(proportions) {
    const scaled = proportions.map((p) => Math.round(p * this.#budget));
    const jittered = scaled.map((lane) =>
      Math.max(0, lane + this.#rng.int(-JITTER, JITTER)),
    );
    const trimmed = trimToBudget(jittered, this.#budget);

    // Permute which physical lanes the shape maps to. Without this, a shape
    // would always be recognisable by position and the pool would read as
    // eight fixed allocations.
    const order = this.#rng.shuffle([0, 1, 2, 3, 4]);
    return order.map((source) => Math.max(0, Math.trunc(trimmed[source])));
  }

  /**
   * Casual only: hold points back and overcommit one lane well past what any
   * lane needs. Both are real mistakes a weak player makes, and both are
   * visible in the history table, which is where the player learns to read
   * the opponent at all.
   */
  #wastePoints(allocation) {
    const reserve = this.#rng.int(5, 15);
    const out = trimToBudget(allocation, this.#budget - reserve);

    const target = this.#rng.int(0, LANE_COUNT - 1);
    let wanted = this.#rng.int(20, 30);
    while (wanted > 0) {
      const donor = largestIndex(out, (lane) => lane !== target && out[lane] > 0);
      if (donor === -1) break;
      out[donor] -= 1;
      out[target] += 1;
      wanted -= 1;
    }
    return out;
  }
}

/**
 * Bring an allocation down to at most `budget` by trimming the largest lanes
 * first. Overspending is a bug; leaving a little in reserve is texture.
 */
export function trimToBudget(allocation, budget) {
  const out = allocation.map((lane) => Math.max(0, Math.trunc(lane)));
  let excess = committed(out) - budget;
  while (excess > 0) {
    const index = largestIndex(out, (lane) => out[lane] > 0);
    if (index === -1) break;
    out[index] -= 1;
    excess -= 1;
  }
  return out;
}

function largestIndex(values, eligible) {
  let best = -1;
  for (let i = 0; i < values.length; i++) {
    if (!eligible(i)) continue;
    if (best === -1 || values[i] > values[best]) best = i;
  }
  return best;
}
