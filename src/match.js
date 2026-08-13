/**
 * Match state machine: allocating → revealing → resolved → (next round | matchOver).
 *
 * The opponent's allocation for a round is computed in `#beginRound`, before
 * the player has entered anything, and stored. `lockIn` only compares. That
 * ordering is the fairness constraint made structural rather than promised.
 */
import {
  BUDGET,
  LANES_TO_WIN,
  WINS_FOR_MATCH,
  isValidAllocation,
  laneMeans,
  resolveRound,
} from './rules.js';
import { Opponent } from './ai.js';
import { createRng } from './rng.js';

export class Match {
  /** @type {import('./rules.js').RoundRecord[]} */
  rounds = [];
  playerWins = 0;
  aiWins = 0;
  draws = 0;
  /** @type {"allocating"|"revealing"|"resolved"|"matchOver"} */
  phase = 'allocating';

  #opponent;
  #pendingAiAllocation;
  #pendingShapeName;

  constructor({ difficulty = 'standard', rng = createRng(), budget = BUDGET } = {}) {
    this.difficulty = difficulty;
    this.budget = budget;
    this.#opponent = new Opponent({ difficulty, rng, budget });
    this.#beginRound();
  }

  get roundNumber() {
    return this.rounds.length + 1;
  }

  /** The round record most recently resolved, or null before the first reveal. */
  get lastRound() {
    return this.rounds.at(-1) ?? null;
  }

  get isOver() {
    return this.playerWins >= WINS_FOR_MATCH || this.aiWins >= WINS_FOR_MATCH;
  }

  /** Selection weights, for debugging. Never rendered. */
  get shapeWeights() {
    return this.#opponent.shapeWeights();
  }

  /**
   * Resolve the round against the allocation the opponent committed to at the
   * start of it. Returns the completed round record.
   */
  lockIn(playerAllocation) {
    if (this.phase !== 'allocating') {
      throw new Error(`Cannot lock in during phase "${this.phase}"`);
    }
    if (!isValidAllocation(playerAllocation, this.budget)) {
      throw new Error(`Invalid allocation: ${JSON.stringify(playerAllocation)}`);
    }

    const aiAllocation = this.#pendingAiAllocation;
    const { laneWinners, playerLanes, aiLanes, outcome } = resolveRound(
      playerAllocation,
      aiAllocation,
    );

    const record = {
      roundNumber: this.roundNumber,
      playerAlloc: playerAllocation.slice(),
      aiAlloc: aiAllocation.slice(),
      laneWinners,
      playerLanes,
      aiLanes,
      outcome,
      aiShapeName: this.#pendingShapeName, // debug only — never shown to the player
    };

    this.rounds.push(record);
    if (outcome === 'player') this.playerWins++;
    else if (outcome === 'ai') this.aiWins++;
    else this.draws++;

    this.#opponent.recordResult(record.aiShapeName, outcome);
    this.phase = 'revealing';
    return record;
  }

  /** Called when the reveal animation finishes (or is skipped). */
  completeReveal() {
    if (this.phase !== 'revealing') return;
    this.phase = this.isOver ? 'matchOver' : 'resolved';
  }

  nextRound() {
    if (this.phase !== 'resolved') {
      throw new Error(`Cannot start a round during phase "${this.phase}"`);
    }
    this.#beginRound();
  }

  /** Player's mean commitment per lane — the payoff readout of the summary. */
  playerAverages() {
    return laneMeans(this.rounds.map((round) => round.playerAlloc));
  }

  #beginRound() {
    // Computed from completed rounds only. The current round's player
    // allocation does not exist yet, which is the point.
    const playerHistory = this.rounds.map((round) => round.playerAlloc);
    const { allocation, shapeName } = this.#opponent.chooseAllocation(playerHistory);
    this.#pendingAiAllocation = allocation;
    this.#pendingShapeName = shapeName;
    this.phase = 'allocating';
  }
}

export { BUDGET, LANES_TO_WIN, WINS_FOR_MATCH };
