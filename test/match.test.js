import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Match, networkSource } from '../src/match.js';
import { BUDGET, LANE_COUNT, WINS_FOR_MATCH, committed, isValidAllocation } from '../src/rules.js';
import { createRng } from '../src/rng.js';

const newMatch = (options = {}) =>
  new Match({ difficulty: 'ruthless', rng: createRng(17), ...options });

/** Drive one lane to its resolution and past the reveal. */
function playLane(match, amount) {
  const step = match.commitLane(amount);
  return { step, round: match.completeReveal() };
}

/** Drive a whole round of five lanes. Returns the completed round record. */
function playRound(match, allocation) {
  let record = null;
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    record = playLane(match, allocation[lane]).round;
  }
  return record;
}

/* ------------------------------------------------------------ the step axis */

test('a match starts on lane 1, committing', () => {
  const match = newMatch();
  assert.equal(match.phase, 'committing');
  assert.equal(match.step, 0);
  assert.equal(match.roundNumber, 1);
  assert.equal(match.rounds.length, 0);
  assert.equal(match.remaining, BUDGET);
});

test('lanes open one at a time and the round ends after the fifth', () => {
  const match = newMatch();

  for (let lane = 0; lane < LANE_COUNT - 1; lane++) {
    assert.equal(match.step, lane);
    assert.equal(match.commitLane(10).lane, lane);
    assert.equal(match.phase, 'revealingStep');
    assert.equal(match.completeReveal(), null, 'the round is not over yet');
    assert.equal(match.phase, 'committing');
  }

  assert.equal(match.step, LANE_COUNT - 1);
  match.commitLane(10);
  const record = match.completeReveal();
  assert.ok(record, 'the fifth lane completes the round');
  assert.equal(match.rounds.length, 1);
  assert.equal(match.phase, 'roundResolved');
});

test('the budget draws down across the round', () => {
  const match = newMatch();
  assert.equal(match.remaining, 100);

  playLane(match, 30);
  assert.equal(match.remaining, 70);
  playLane(match, 25);
  assert.equal(match.remaining, 45);
});

test('a commitment above the remaining budget is refused and the lane stays open', () => {
  const match = newMatch();
  playLane(match, 90);

  assert.equal(match.remaining, 10);
  assert.throws(() => match.commitLane(11), /Invalid commitment/);
  assert.equal(match.phase, 'committing', 'the lane is still open');
  assert.equal(match.step, 1);
  match.commitLane(10);
});

test('unspent budget does not carry into the next round', () => {
  const match = newMatch();
  playRound(match, [10, 10, 10, 10, 10]);
  match.nextRound();
  assert.equal(match.remaining, BUDGET);
});

test('committing nothing is legal', () => {
  const match = newMatch();
  const { step } = playLane(match, 0);
  assert.equal(step.player, 0);
  assert.equal(match.remaining, BUDGET);
});

test('committing twice to the same lane throws', () => {
  const match = newMatch();
  match.commitLane(20);
  assert.throws(() => match.commitLane(20), /Cannot commit during phase/);
});

test('a commitment cannot be revised once made', () => {
  const match = new Match({ source: networkSource() });
  match.commitLane(20);
  assert.equal(match.phase, 'waitingStep');
  assert.throws(() => match.commitLane(5), /Cannot commit during phase/);
  assert.equal(match.pendingCommitment, 20);
});

/* ------------------------------------------------- the fairness constraint */

test('the opponent commitment is fixed before the player commits to that lane', () => {
  // Two matches on the same seed: what the opponent puts on lane 1 cannot
  // depend on what the player puts there.
  const timid = newMatch();
  const aggressive = newMatch();

  const a = playLane(timid, 0).step;
  const b = playLane(aggressive, 100).step;

  assert.equal(a.ai, b.ai);
});

test('the opponent is never consulted from commitLane', () => {
  // Structural, not behavioural: the fairness constraint should be readable in
  // the source. commitLane only records the player's own commitment and
  // compares against one the source produced when the lane opened.
  const source = readFileSync(new URL('../src/match.js', import.meta.url), 'utf8');
  const commitLane = source.slice(
    source.indexOf('  commitLane(amount)'),
    source.indexOf('  receiveOpponentCommitment('),
  );
  assert.ok(commitLane.length > 0, 'commitLane not found');
  for (const forbidden of ['#source', 'beginLane', 'chooseLane']) {
    assert.ok(
      !commitLane.includes(forbidden),
      `commitLane must not reference ${forbidden} — it may not ask for a commitment`,
    );
  }

  const openLane = source.slice(source.indexOf('  #openLane()'));
  assert.ok(
    openLane.includes('this.#source.beginLane('),
    'the opponent commitment must be sourced when the lane opens',
  );
});

test('the opponent remaining budget never leaks the held commitment', () => {
  const match = newMatch();
  const before = match.opponentRemaining;
  assert.equal(before, BUDGET, 'nothing resolved yet, so nothing is spent');

  // A commitment for lane 1 is already held at this point. It must not show up
  // in the opponent's remaining budget until the lane resolves.
  assert.equal(match.opponentRemaining, BUDGET);

  const { step } = playLane(match, 20);
  assert.equal(match.opponentRemaining, BUDGET - step.ai);
});

test('unresolved lanes are not readable', () => {
  const match = newMatch();
  assert.deepEqual(match.laneResults, [null, null, null, null, null]);

  playLane(match, 20);
  const results = match.laneResults;
  assert.equal(results[0].player, 20);
  assert.ok(Number.isInteger(results[0].ai));
  assert.deepEqual(results.slice(1), [null, null, null, null]);
});

/* --------------------------------------------------------------- online */

test('an online match cannot be handed a commitment before committing', () => {
  const match = new Match({ source: networkSource({ code: 'TEST' }) });
  assert.equal(match.phase, 'committing');
  assert.throws(() => match.receiveOpponentCommitment(0, 20), /phase "committing"/);
});

test('an online lane waits for the other side, then resolves', () => {
  const match = new Match({ source: networkSource({ code: 'TEST', opponentName: 'Sam' }) });
  assert.equal(match.kind, 'online');
  assert.equal(match.opponentName, 'Sam');

  assert.equal(match.commitLane(26), null, 'no result until both are in');
  assert.equal(match.phase, 'waitingStep');
  assert.equal(match.pendingCommitment, 26);

  const step = match.receiveOpponentCommitment(0, 25);
  assert.equal(step.winner, 'player');
  assert.equal(step.lane, 0);
  assert.equal(match.phase, 'revealingStep');
});

test('online: a commitment for the wrong lane is rejected', () => {
  const match = new Match({ source: networkSource() });
  match.commitLane(20);
  assert.throws(() => match.receiveOpponentCommitment(3, 20), /lane 3 arrived/);
  assert.equal(match.phase, 'waitingStep', 'the lane survives a bad message');
});

test('online: an over-budget commitment from the wire is rejected', () => {
  const match = new Match({ source: networkSource() });
  match.commitLane(20);
  assert.throws(() => match.receiveOpponentCommitment(0, 101), /Invalid opponent/);
  assert.throws(() => match.receiveOpponentCommitment(0, -1), /Invalid opponent/);
  assert.equal(match.phase, 'waitingStep');
});

test('online: receiving twice throws', () => {
  const match = new Match({ source: networkSource() });
  match.commitLane(20);
  match.receiveOpponentCommitment(0, 10);
  assert.throws(() => match.receiveOpponentCommitment(0, 10));
});

test('online: the opponent budget draws down across a round', () => {
  const match = new Match({ source: networkSource() });
  for (const [lane, theirs] of [40, 30, 20, 5, 5].entries()) {
    match.commitLane(10);
    match.receiveOpponentCommitment(lane, theirs);
    match.completeReveal();
  }
  assert.equal(match.rounds.length, 1);
  assert.deepEqual(match.lastRound.aiAlloc, [40, 30, 20, 5, 5]);
});

test('solo matches never wait', () => {
  const match = newMatch();
  match.commitLane(20);
  assert.equal(match.phase, 'revealingStep');
});

/* ---------------------------------------------------- rounds and scoring */

test('three lanes takes the round', () => {
  const match = new Match({ source: networkSource() });
  const theirs = [10, 10, 10, 40, 30];
  const mine = [11, 11, 11, 0, 0];

  for (let lane = 0; lane < LANE_COUNT; lane++) {
    match.commitLane(mine[lane]);
    match.receiveOpponentCommitment(lane, theirs[lane]);
    match.completeReveal();
  }

  const record = match.lastRound;
  assert.equal(record.playerLanes, 3);
  assert.equal(record.aiLanes, 2);
  assert.equal(record.outcome, 'player');
  assert.equal(match.playerWins, 1);
});

test('a round record carries both sides in lane order', () => {
  const match = newMatch();
  const record = playRound(match, [30, 30, 20, 20, 0]);

  assert.equal(record.roundNumber, 1);
  assert.deepEqual(record.playerAlloc, [30, 30, 20, 20, 0]);
  assert.ok(isValidAllocation(record.aiAlloc));
  assert.ok(committed(record.aiAlloc) <= BUDGET);
  assert.equal(record.laneWinners.length, LANE_COUNT);
  assert.ok(record.playerLanes + record.aiLanes <= LANE_COUNT);
  assert.ok(['player', 'ai', 'draw'].includes(record.outcome));
});

test('the running lane score tracks the round', () => {
  const match = new Match({ source: networkSource() });
  assert.deepEqual(match.laneScore, { player: 0, ai: 0 });

  match.commitLane(20);
  match.receiveOpponentCommitment(0, 10);
  match.completeReveal();
  assert.deepEqual(match.laneScore, { player: 1, ai: 0 });

  match.commitLane(5);
  match.receiveOpponentCommitment(1, 30);
  match.completeReveal();
  assert.deepEqual(match.laneScore, { player: 1, ai: 1 });
});

test('draws count separately and extend the match', () => {
  const match = new Match({ source: networkSource() });
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    match.commitLane(20);
    match.receiveOpponentCommitment(lane, 20);
    match.completeReveal();
  }

  assert.equal(match.lastRound.outcome, 'draw');
  assert.equal(match.draws, 1);
  assert.equal(match.playerWins, 0);
  assert.equal(match.aiWins, 0);
  assert.ok(!match.isOver);
});

test('two lanes each with a tie is a draw', () => {
  const match = new Match({ source: networkSource() });
  const mine = [40, 40, 0, 10, 10];
  const theirs = [0, 0, 50, 40, 10];
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    match.commitLane(mine[lane]);
    match.receiveOpponentCommitment(lane, theirs[lane]);
    match.completeReveal();
  }
  assert.equal(match.lastRound.playerLanes, 2);
  assert.equal(match.lastRound.aiLanes, 2);
  assert.equal(match.lastRound.outcome, 'draw');
});

test('a full match runs to 5 wins without restarting', () => {
  const match = newMatch();
  let guard = 0;

  while (!match.isOver) {
    assert.ok(guard++ < 500, 'match never ended');
    const record = playRound(match, [20, 20, 20, 20, 20]);
    assert.equal(record.roundNumber, match.rounds.length);
    if (!match.isOver) match.nextRound();
  }

  assert.equal(match.phase, 'matchOver');
  assert.equal(
    Math.max(match.playerWins, match.aiWins),
    WINS_FOR_MATCH,
    'the match must end exactly at 5 wins',
  );
  assert.equal(
    match.playerWins + match.aiWins + match.draws,
    match.rounds.length,
    'every round must be accounted for',
  );
  assert.throws(() => match.nextRound(), 'no rounds after the match is over');
});

test('nextRound is refused mid-round', () => {
  const match = newMatch();
  assert.throws(() => match.nextRound(), /Cannot start a round/);
  playLane(match, 20);
  assert.throws(() => match.nextRound(), /Cannot start a round/);
});

test('player averages report the habit the player did not know they had', () => {
  const match = newMatch();
  playRound(match, [40, 20, 20, 20, 0]);
  match.nextRound();
  playRound(match, [20, 20, 20, 20, 20]);

  assert.deepEqual(match.playerAverages(), [30, 20, 20, 20, 10]);
});

test('every tier stays within budget across a whole match', () => {
  for (const difficulty of ['casual', 'standard', 'ruthless']) {
    const match = new Match({ difficulty, rng: createRng(4) });
    while (!match.isOver) {
      const record = playRound(match, [21, 21, 21, 21, 16]);
      assert.ok(
        isValidAllocation(record.aiAlloc),
        `${difficulty} produced ${JSON.stringify(record.aiAlloc)}`,
      );
      if (!match.isOver) match.nextRound();
    }
  }
});
