/**
 * Match state machine:
 *   allocating → [waiting] → revealing → resolved → (next round | matchOver)
 *
 * The other side's allocation comes from an opponent *source*. A solo source
 * chooses it at the start of the round, before the player has entered anything,
 * and the match holds it until reveal — that ordering is the fairness
 * constraint made structural rather than promised. A network source returns
 * nothing at round start: the allocation arrives over the wire, and only after
 * both sides have committed (see server/rooms.mjs, which holds both until they
 * are in). Either way `lockIn` never asks anyone for an allocation.
 */
import {
  BUDGET,
  LANES_TO_WIN,
  WINS_FOR_MATCH,
  isValidAllocation,
  laneMeans,
  resolveRound,
} from './rules.js';
import { Opponent, TIERS } from './ai.js';
import { createRng } from './rng.js';

/**
 * @typedef {object} OpponentSource
 * @property {"solo"|"online"} kind
 * @property {string} label                 shown in the match summary
 * @property {(playerHistory: number[][]) => ({allocation: number[], shapeName: string} | null)} beginRound
 * @property {(shapeName: string, outcome: string) => void} recordResult
 */

/** The computer opponent. Chooses at round start from completed rounds only. */
export function aiSource({ difficulty = 'standard', rng = createRng(), budget = BUDGET } = {}) {
  const opponent = new Opponent({ difficulty, rng, budget });
  return {
    kind: 'solo',
    difficulty,
    label: TIERS[difficulty].label,
    opponentName: 'Opponent',
    beginRound: (playerHistory) => opponent.chooseAllocation(playerHistory),
    recordResult: (shapeName, outcome) => opponent.recordResult(shapeName, outcome),
    shapeWeights: () => opponent.shapeWeights(),
  };
}

/** Another human, over the network. */
export function networkSource({ code = '', opponentName = 'Opponent' } = {}) {
  return {
    kind: 'online',
    difficulty: null,
    label: code ? `Online · room ${code}` : 'Online',
    opponentName,
    // Nothing to choose. The allocation is delivered to
    // receiveOpponentAllocation once both sides have committed.
    beginRound: () => null,
    recordResult: () => {},
  };
}

export class Match {
  /** @type {object[]} */
  rounds = [];
  playerWins = 0;
  aiWins = 0;
  draws = 0;
  /** @type {"allocating"|"waiting"|"revealing"|"resolved"|"matchOver"} */
  phase = 'allocating';

  #source;
  #opponentAllocation = null;
  #playerAllocation = null;
  #shapeName = null;

  constructor({ difficulty = 'standard', rng = createRng(), budget = BUDGET, source } = {}) {
    this.budget = budget;
    this.#source = source ?? aiSource({ difficulty, rng, budget });
    this.difficulty = this.#source.difficulty;
    this.#beginRound();
  }

  get kind() {
    return this.#source.kind;
  }

  /** Describes the opposition, for the summary line. */
  get label() {
    return this.#source.label;
  }

  get opponentName() {
    return this.#source.opponentName ?? 'Opponent';
  }

  get roundNumber() {
    return this.rounds.length + 1;
  }

  get lastRound() {
    return this.rounds.at(-1) ?? null;
  }

  get isOver() {
    return this.playerWins >= WINS_FOR_MATCH || this.aiWins >= WINS_FOR_MATCH;
  }

  /** The player's own committed allocation for the round in progress. */
  get pendingAllocation() {
    return this.#playerAllocation?.slice() ?? null;
  }

  /** Selection weights, for debugging. Never rendered. */
  get shapeWeights() {
    return this.#source.shapeWeights?.() ?? null;
  }

  /**
   * Commit the player's allocation.
   *
   * @returns the completed round record, or null when the opponent has not
   *   committed yet — online, that leaves the match in "waiting".
   */
  lockIn(playerAllocation) {
    if (this.phase !== 'allocating') {
      throw new Error(`Cannot lock in during phase "${this.phase}"`);
    }
    if (!isValidAllocation(playerAllocation, this.budget)) {
      throw new Error(`Invalid allocation: ${JSON.stringify(playerAllocation)}`);
    }

    this.#playerAllocation = playerAllocation.slice();
    if (this.#opponentAllocation) return this.#resolve();

    this.phase = 'waiting';
    return null;
  }

  /**
   * Deliver the other side's allocation. Only legal once this side has already
   * committed: nothing may hand us the opponent's numbers while we can still
   * change our own.
   *
   * @returns the completed round record.
   */
  receiveOpponentAllocation(allocation) {
    if (this.phase !== 'waiting') {
      throw new Error(`Cannot accept an opponent allocation during phase "${this.phase}"`);
    }
    if (!isValidAllocation(allocation, this.budget)) {
      throw new Error(`Invalid opponent allocation: ${JSON.stringify(allocation)}`);
    }

    this.#opponentAllocation = allocation.slice();
    return this.#resolve();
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

  #resolve() {
    const { laneWinners, playerLanes, aiLanes, outcome } = resolveRound(
      this.#playerAllocation,
      this.#opponentAllocation,
    );

    const record = {
      roundNumber: this.roundNumber,
      playerAlloc: this.#playerAllocation.slice(),
      aiAlloc: this.#opponentAllocation.slice(),
      laneWinners,
      playerLanes,
      aiLanes,
      outcome,
      aiShapeName: this.#shapeName, // debug only — never shown to the player
    };

    this.rounds.push(record);
    if (outcome === 'player') this.playerWins++;
    else if (outcome === 'ai') this.aiWins++;
    else this.draws++;

    this.#source.recordResult(record.aiShapeName, outcome);
    this.phase = 'revealing';
    return record;
  }

  #beginRound() {
    this.#playerAllocation = null;
    this.#opponentAllocation = null;
    this.#shapeName = null;

    // Computed from completed rounds only. The current round's player
    // allocation does not exist yet, which is the point.
    const playerHistory = this.rounds.map((round) => round.playerAlloc);
    const chosen = this.#source.beginRound(playerHistory);
    if (chosen) {
      this.#opponentAllocation = chosen.allocation;
      this.#shapeName = chosen.shapeName;
    }

    this.phase = 'allocating';
  }
}

export { BUDGET, LANES_TO_WIN, WINS_FOR_MATCH };
