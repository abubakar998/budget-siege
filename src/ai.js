/**
 * The opponent.
 *
 * FAIRNESS CONSTRAINT: `chooseLane` is given the player's commitments to lanes
 * *already resolved* and nothing else about the current lane. The player's
 * commitment to the lane being contested is not a field of the argument object
 * — it is absent, not present-and-ignored — and `Match` calls this when the lane
 * opens, before the player can enter anything. There is no code path by which
 * the current-lane commitment reaches this decision. See match.js, where the
 * commitment is requested at lane open and held until the player commits.
 *
 * There is deliberately no best-response logic. Blotto has no best response,
 * and a deterministic opponent gets solved in a handful of rounds — so the
 * policy below chooses *bands* and jitters within them.
 */
import { BUDGET, LANE_COUNT, LANES_TO_WIN, committed, laneMeans, resolveLane } from './rules.js';
import { createRng } from './rng.js';

const JITTER = 4;
const PROBE_MAX = 3;
const MIN_HISTORY_FOR_PREDICTION = 3;

/**
 * Difficulty scales memory depth and how often the opponent plays the read,
 * never arithmetic. The opponent gets the same 100 points as the player —
 * players spot a budget advantage immediately and it reads as cheating.
 */
export const TIERS = {
  casual: {
    label: 'Casual',
    memory: 0,
    predictionChance: 0,
    wastesPoints: true,
  },
  standard: {
    label: 'Standard',
    memory: 5,
    predictionChance: 1 / 3,
    wastesPoints: false,
  },
  ruthless: {
    label: 'Ruthless',
    memory: Infinity,
    predictionChance: 2 / 3,
    wastesPoints: false,
  },
};

/**
 * How many lanes each side has taken in the lanes resolved so far this round.
 * Derived rather than passed, so it cannot disagree with the board.
 */
export function lanesTaken(playerRevealed, opponentRevealed, lane) {
  let player = 0;
  let ai = 0;
  for (let i = 0; i < lane; i++) {
    const winner = resolveLane(playerRevealed[i] ?? 0, opponentRevealed[i] ?? 0);
    if (winner === 'player') player++;
    else if (winner === 'ai') ai++;
  }
  return { player, ai };
}

export class Opponent {
  #rng;
  #tier;
  #budget;

  constructor({ difficulty = 'standard', rng = createRng(), budget = BUDGET } = {}) {
    if (!TIERS[difficulty]) throw new Error(`Unknown difficulty: ${difficulty}`);
    this.difficulty = difficulty;
    this.#tier = TIERS[difficulty];
    this.#rng = rng;
    this.#budget = budget;
  }

  /**
   * Choose this side's commitment to one lane.
   *
   * @param {object} view
   * @param {number} view.lane              index of the lane being contested
   * @param {number} view.remaining         this side's budget for this lane and the ones after
   * @param {(number|null)[]} view.playerRevealed    player commitments, `null` from `lane` onward
   * @param {(number|null)[]} view.opponentRevealed  this side's own commitments so far
   * @param {object[]} view.rounds          completed rounds of this match
   * @returns {number} a legal commitment: an integer in [0, remaining]
   */
  chooseLane({ lane, remaining, playerRevealed, opponentRevealed, rounds = [] }) {
    // The last lane is free. Nothing carries over, so holding anything back can
    // only lose a lane the budget would have taken — committing everything
    // weakly dominates whatever the position is. Both sides do it, which is
    // what makes "the larger remaining budget takes lane 5" exactly true.
    if (lane === LANE_COUNT - 1) return remaining;

    const lanesLeft = LANE_COUNT - lane; // counting this one
    const taken = lanesTaken(playerRevealed, opponentRevealed, lane);
    const needed = LANES_TO_WIN - taken.ai;

    // The round is already decided, either way. Points spent on it are burnt.
    if (needed <= 0 || needed > lanesLeft) return 0;

    const ceiling = affordableCeiling(remaining, lanesLeft);
    const playerRemaining = this.#budget - committed(playerRevealed);

    let amount;
    if (needed === lanesLeft) {
      // Must take every lane left: conceding any of them loses the round.
      amount = this.#mustWin({ lane, ceiling, remaining, lanesLeft, playerRemaining, playerRevealed, rounds });
    } else {
      amount = this.#withSlack({ lane, ceiling, remaining, needed, lanesLeft, playerRemaining, playerRevealed, rounds });
    }

    if (this.#tier.wastesPoints) amount = this.#waste(amount, ceiling);

    return clamp(amount, 0, remaining);
  }

  /* ------------------------------------------------------------ policies */

  /**
   * Every remaining lane has to be taken, so spread what is left across them
   * rather than winning this one outright and arriving at the next with nothing.
   */
  #mustWin({ lane, ceiling, remaining, lanesLeft, playerRemaining, playerRevealed, rounds }) {
    const read = this.#prediction({ lane, playerRemaining, playerRevealed, rounds });
    if (read !== null && read <= ceiling) return read;

    const share = Math.floor(remaining / lanesLeft);
    return clamp(share + this.#rng.int(-JITTER, JITTER), 0, ceiling);
  }

  /**
   * It can afford to lose a lane or more. Sometimes that is the right lane to
   * lose: giving one away cheaply is how the budget for the others survives.
   */
  #withSlack({ lane, ceiling, remaining, needed, lanesLeft, playerRemaining, playerRevealed, rounds }) {
    const spare = lanesLeft - needed;
    if (this.#rng.next() < spare / lanesLeft) {
      // Concede, but not always at zero — a small probe still takes the lane
      // against a player who conceded it too.
      return Math.min(this.#rng.int(0, PROBE_MAX), ceiling);
    }

    const read = this.#prediction({ lane, playerRemaining, playerRevealed, rounds });
    if (read !== null && read <= ceiling) return read;

    const share = Math.floor(remaining / needed);
    return clamp(share + this.#rng.int(-JITTER, JITTER), 0, ceiling);
  }

  /**
   * The read: what the player has spent on this lane in the past, capped by
   * what they can still afford now, plus one. This is what punishes a settled
   * habit — and it fires on a minority of lanes by design, because firing on
   * every lane would make the opponent predictable in a different way.
   */
  #prediction({ lane, playerRemaining, playerRevealed, rounds }) {
    if (this.#rng.next() >= this.#tier.predictionChance) return null;

    const window =
      this.#tier.memory === Infinity ? rounds : rounds.slice(-this.#tier.memory);
    if (window.length < MIN_HISTORY_FOR_PREDICTION) return null;

    const means = laneMeans(window.map((round) => round.playerAlloc));
    const expected = Math.min(Math.round(means[lane]), playerRemaining);
    return Math.max(0, expected) + 1;
  }

  /**
   * Casual only: hold back, or dump far more on a lane than taking it needed.
   * Both are real mistakes a weak player makes, and both are legible on the
   * board, which is where the player learns to read an opponent at all.
   */
  #waste(amount, ceiling) {
    if (this.#rng.next() < 0.3) {
      return Math.min(amount + this.#rng.int(15, 30), ceiling);
    }
    return Math.max(0, amount - this.#rng.int(1, 5));
  }
}

/**
 * Never spend so much on this lane that a later one cannot be contested at all.
 * Leaving a point per remaining lane is not a strategy, it is a floor.
 */
function affordableCeiling(remaining, lanesLeft) {
  return Math.max(0, remaining - Math.max(0, lanesLeft - 1));
}

const clamp = (value, low, high) => Math.max(low, Math.min(high, Math.trunc(value)));
