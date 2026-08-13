/**
 * Match state machine.
 *
 * A round is five lanes contested one at a time:
 *
 *   committing → [waitingStep] → revealingStep → (next lane | roundResolved)
 *   roundResolved → (next round | matchOver)
 *
 * The other side's commitment for a lane comes from an opponent *source*. A
 * solo source produces it when the lane opens, before the player has entered
 * anything, and the match holds it until the player commits — that ordering is
 * the fairness constraint made structural rather than promised. A network
 * source produces nothing there: the commitment arrives over the wire, and only
 * after both sides have committed (see server/rooms.mjs, which holds each
 * step's first commitment until the second arrives). Either way `commitLane`
 * never asks anyone for a commitment.
 *
 * Only *resolved* lanes are readable. While a lane is open the match may be
 * holding the opponent's commitment to it, so the opponent's remaining budget
 * is reported from resolved lanes alone — otherwise the number the player is
 * not allowed to see could be subtracted out of the one they are.
 */
import {
  BUDGET,
  LANE_COUNT,
  LANES_TO_WIN,
  WINS_FOR_MATCH,
  committed,
  emptyCommitments,
  isValidCommitment,
  laneMeans,
  remainingBudget,
  resolveLane,
  tallyRound,
} from './rules.js';
import { Opponent, TIERS } from './ai.js';
import { createRng } from './rng.js';

/**
 * @typedef {object} OpponentSource
 * @property {"solo"|"online"} kind
 * @property {string} label                 shown in the match summary
 * @property {(view: object) => (number | null)} beginLane
 */

/** The computer opponent. Decides a lane when that lane opens, and no sooner. */
export function aiSource({ difficulty = 'standard', rng = createRng(), budget = BUDGET } = {}) {
  const opponent = new Opponent({ difficulty, rng, budget });
  return {
    kind: 'solo',
    difficulty,
    label: TIERS[difficulty].label,
    opponentName: 'Opponent',
    beginLane: (view) => opponent.chooseLane(view),
  };
}

/** Another human, over the network. */
export function networkSource({ code = '', opponentName = 'Opponent' } = {}) {
  return {
    kind: 'online',
    difficulty: null,
    label: code ? `Online · room ${code}` : 'Online',
    opponentName,
    // Nothing to choose. The commitment is delivered to
    // receiveOpponentCommitment once both sides have committed to this lane.
    beginLane: () => null,
  };
}

export class Match {
  /** @type {object[]} */
  rounds = [];
  playerWins = 0;
  aiWins = 0;
  draws = 0;
  /** @type {"committing"|"waitingStep"|"revealingStep"|"roundResolved"|"matchOver"} */
  phase = 'committing';
  /** Index of the lane being contested, 0..LANE_COUNT-1. */
  step = 0;

  #source;
  #playerCommitments = emptyCommitments();
  #opponentCommitments = emptyCommitments();
  /** @type {("player"|"ai"|"tie"|null)[]} */
  #laneWinners = new Array(LANE_COUNT).fill(null);
  /** Held from lane open until the player commits. Not readable from outside. */
  #heldOpponentCommitment = null;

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

  /** What the player has left for this lane and the ones after it. */
  get remaining() {
    return remainingBudget(this.#playerCommitments, this.budget);
  }

  /**
   * What the opponent has left, counting resolved lanes only. A commitment to
   * the open lane may already be held, and it is not the player's to subtract.
   */
  get opponentRemaining() {
    return this.budget - committed(this.#resolvedOpponentCommitments());
  }

  /** The player's own commitment to the lane in play, if they have made one. */
  get pendingCommitment() {
    return this.#playerCommitments[this.step] ?? null;
  }

  /** Lanes decided so far this round. Unresolved lanes read as null. */
  get laneResults() {
    return this.#laneWinners.map((winner, lane) =>
      winner === null
        ? null
        : {
            lane,
            winner,
            player: this.#playerCommitments[lane],
            ai: this.#opponentCommitments[lane],
          },
    );
  }

  /** Lanes each side has taken in this round so far. */
  get laneScore() {
    const resolved = this.#laneWinners.filter((winner) => winner !== null);
    const { playerLanes, aiLanes } = tallyRound(resolved);
    return { player: playerLanes, ai: aiLanes };
  }

  /**
   * Commit the player's points to the lane in play.
   *
   * Records and compares. It never asks the opponent for anything: by the time
   * this runs, a solo opponent's commitment was fixed when the lane opened.
   *
   * @returns the resolved lane, or null when the other side has not committed
   *   yet — online, that leaves the match in "waitingStep".
   */
  commitLane(amount) {
    if (this.phase !== 'committing') {
      throw new Error(`Cannot commit during phase "${this.phase}"`);
    }
    if (!isValidCommitment(amount, this.remaining)) {
      throw new Error(`Invalid commitment: ${JSON.stringify(amount)} of ${this.remaining}`);
    }

    this.#playerCommitments[this.step] = amount;
    if (this.#heldOpponentCommitment !== null) return this.#resolveStep();

    this.phase = 'waitingStep';
    return null;
  }

  /**
   * Deliver the other side's commitment to the lane in play. Only legal once
   * this side has already committed: nothing may hand us their number while we
   * can still change our own.
   *
   * @returns the resolved lane.
   */
  receiveOpponentCommitment(step, amount) {
    if (this.phase !== 'waitingStep') {
      throw new Error(`Cannot accept an opponent commitment during phase "${this.phase}"`);
    }
    if (step !== this.step) {
      throw new Error(`Commitment for lane ${step} arrived while lane ${this.step} is in play`);
    }
    if (!isValidCommitment(amount, this.budget - committed(this.#opponentCommitments))) {
      throw new Error(`Invalid opponent commitment: ${JSON.stringify(amount)}`);
    }

    this.#heldOpponentCommitment = amount;
    return this.#resolveStep();
  }

  /** Called when a lane's reveal finishes (or is skipped). */
  completeReveal() {
    if (this.phase !== 'revealingStep') return null;

    if (this.step < LANE_COUNT - 1) {
      this.step += 1;
      this.#openLane();
      return null;
    }
    return this.#finishRound();
  }

  nextRound() {
    if (this.phase !== 'roundResolved') {
      throw new Error(`Cannot start a round during phase "${this.phase}"`);
    }
    this.#beginRound();
  }

  /** Player's mean commitment per lane — the payoff readout of the summary. */
  playerAverages() {
    return laneMeans(this.rounds.map((round) => round.playerAlloc));
  }

  /* ------------------------------------------------------------- internals */

  #resolvedOpponentCommitments() {
    return this.#opponentCommitments.map((amount, lane) =>
      this.#laneWinners[lane] === null ? null : amount,
    );
  }

  #resolveStep() {
    const lane = this.step;
    const player = this.#playerCommitments[lane];
    const ai = this.#heldOpponentCommitment;

    this.#opponentCommitments[lane] = ai;
    this.#laneWinners[lane] = resolveLane(player, ai);
    this.#heldOpponentCommitment = null;
    this.phase = 'revealingStep';

    return {
      lane,
      player,
      ai,
      winner: this.#laneWinners[lane],
      playerRemaining: this.remaining,
      aiRemaining: this.opponentRemaining,
    };
  }

  #finishRound() {
    const laneWinners = this.#laneWinners.slice();
    const { playerLanes, aiLanes, outcome } = tallyRound(laneWinners);

    const record = {
      roundNumber: this.roundNumber,
      playerAlloc: this.#playerCommitments.map((amount) => amount ?? 0),
      aiAlloc: this.#opponentCommitments.map((amount) => amount ?? 0),
      laneWinners,
      playerLanes,
      aiLanes,
      outcome,
    };

    this.rounds.push(record);
    if (outcome === 'player') this.playerWins++;
    else if (outcome === 'ai') this.aiWins++;
    else this.draws++;

    this.phase = this.isOver ? 'matchOver' : 'roundResolved';
    return record;
  }

  #beginRound() {
    this.#playerCommitments = emptyCommitments();
    this.#opponentCommitments = emptyCommitments();
    this.#laneWinners = new Array(LANE_COUNT).fill(null);
    this.step = 0;
    this.#openLane();
  }

  /**
   * Open a lane and, for a solo match, settle the opponent's commitment to it
   * now — before the player can touch a control. What the source is given
   * contains the player's *resolved* lanes only; the lane being opened is
   * `null` in it, because the player has not committed to it yet and by the
   * time they do, this has already returned.
   */
  #openLane() {
    this.#heldOpponentCommitment = null;

    const chosen = this.#source.beginLane({
      lane: this.step,
      remaining: this.budget - committed(this.#opponentCommitments),
      playerRevealed: this.#playerCommitments.slice(),
      opponentRevealed: this.#opponentCommitments.slice(),
      rounds: this.rounds,
    });

    if (chosen !== null && chosen !== undefined) this.#heldOpponentCommitment = chosen;
    this.phase = 'committing';
  }
}

export { BUDGET, LANE_COUNT, LANES_TO_WIN, WINS_FOR_MATCH };
