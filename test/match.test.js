import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Match, networkSource } from '../src/match.js';
import { WINS_FOR_MATCH, isValidAllocation } from '../src/rules.js';
import { createRng } from '../src/rng.js';

const newMatch = (options = {}) =>
  new Match({ difficulty: 'ruthless', rng: createRng(17), ...options });

/** Drive one round to completion. */
function playRound(match, allocation) {
  const record = match.lockIn(allocation);
  match.completeReveal();
  return record;
}

test('a match starts in allocating with a committed AI allocation waiting', () => {
  const match = newMatch();
  assert.equal(match.phase, 'allocating');
  assert.equal(match.roundNumber, 1);
  assert.equal(match.rounds.length, 0);
});

test('the AI allocation is fixed before the player locks in', () => {
  // Two matches with the same seed: the AI's round-1 allocation must be
  // identical no matter what the player commits.
  const timid = newMatch();
  const aggressive = newMatch();

  const a = playRound(timid, [0, 0, 0, 0, 0]);
  const b = playRound(aggressive, [100, 0, 0, 0, 0]);

  assert.deepEqual(a.aiAlloc, b.aiAlloc);
});

test('the opponent is never consulted from lockIn', () => {
  // Structural, not behavioural: the fairness constraint should be readable in
  // the source. lockIn only records the player's own allocation and compares
  // against one the source produced in #beginRound.
  const source = readFileSync(new URL('../src/match.js', import.meta.url), 'utf8');
  const lockIn = source.slice(
    source.indexOf('  lockIn(playerAllocation)'),
    source.indexOf('  receiveOpponentAllocation('),
  );
  assert.ok(lockIn.length > 0, 'lockIn not found');
  for (const forbidden of ['#source', 'beginRound', 'chooseAllocation']) {
    assert.ok(
      !lockIn.includes(forbidden),
      `lockIn must not reference ${forbidden} — it may not ask for an allocation`,
    );
  }

  const beginRound = source.slice(source.indexOf('  #beginRound()'));
  assert.ok(
    beginRound.includes('this.#source.beginRound(playerHistory)'),
    'the opponent allocation must be sourced at the start of the round',
  );
});

test('an online match cannot be handed the opponent allocation before committing', () => {
  // The server enforces this too, but the client refuses to hold numbers it
  // could still allocate against.
  const match = new Match({ source: networkSource({ code: 'TEST' }) });
  assert.equal(match.phase, 'allocating');
  assert.throws(
    () => match.receiveOpponentAllocation([20, 20, 20, 20, 20]),
    /phase "allocating"/,
  );
});

test('an online round waits for the other side, then resolves', () => {
  const match = new Match({ source: networkSource({ code: 'TEST', opponentName: 'Sam' }) });
  assert.equal(match.kind, 'online');
  assert.equal(match.opponentName, 'Sam');

  assert.equal(match.lockIn([26, 26, 26, 22, 0]), null, 'no record until both are in');
  assert.equal(match.phase, 'waiting');
  assert.deepEqual(match.pendingAllocation, [26, 26, 26, 22, 0]);

  const record = match.receiveOpponentAllocation([25, 25, 25, 25, 0]);
  assert.equal(record.outcome, 'player');
  assert.equal(record.playerLanes, 3);
  assert.equal(match.phase, 'revealing');
  assert.equal(record.aiShapeName, null, 'a human opponent has no shape name');

  match.completeReveal();
  assert.equal(match.phase, 'resolved');
  match.nextRound();
  assert.equal(match.phase, 'allocating');
  assert.equal(match.roundNumber, 2);
});

test('online: locking in twice, or receiving twice, throws', () => {
  const match = new Match({ source: networkSource() });
  match.lockIn([20, 20, 20, 20, 20]);
  assert.throws(() => match.lockIn([20, 20, 20, 20, 20]));
  match.receiveOpponentAllocation([10, 10, 10, 10, 10]);
  assert.throws(() => match.receiveOpponentAllocation([10, 10, 10, 10, 10]));
});

test('online: a malformed allocation from the wire is rejected', () => {
  const match = new Match({ source: networkSource() });
  match.lockIn([20, 20, 20, 20, 20]);
  assert.throws(() => match.receiveOpponentAllocation([60, 60, 0, 0, 0]), /Invalid opponent/);
  assert.throws(() => match.receiveOpponentAllocation([1, 2, 3]), /Invalid opponent/);
  assert.equal(match.phase, 'waiting', 'the round survives a bad message');
});

test('solo matches never enter the waiting phase', () => {
  const match = newMatch();
  match.lockIn([20, 20, 20, 20, 20]);
  assert.equal(match.phase, 'revealing');
});

test('phases advance allocating -> revealing -> resolved', () => {
  const match = newMatch();
  match.lockIn([25, 25, 25, 25, 0]);
  assert.equal(match.phase, 'revealing');
  match.completeReveal();
  assert.equal(match.phase, 'resolved');
  match.nextRound();
  assert.equal(match.phase, 'allocating');
  assert.equal(match.roundNumber, 2);
});

test('locking in twice in a round throws', () => {
  const match = newMatch();
  match.lockIn([25, 25, 25, 25, 0]);
  assert.throws(() => match.lockIn([25, 25, 25, 25, 0]));
});

test('over-budget allocations are rejected', () => {
  const match = newMatch();
  assert.throws(() => match.lockIn([50, 50, 50, 0, 0]));
  assert.equal(match.phase, 'allocating');
});

test('round records carry both allocations and the lane verdicts', () => {
  const match = newMatch();
  const record = playRound(match, [30, 30, 20, 20, 0]);

  assert.equal(record.roundNumber, 1);
  assert.deepEqual(record.playerAlloc, [30, 30, 20, 20, 0]);
  assert.ok(isValidAllocation(record.aiAlloc));
  assert.equal(record.laneWinners.length, 5);
  assert.equal(record.playerLanes + record.aiLanes <= 5, true);
  assert.ok(['player', 'ai', 'draw'].includes(record.outcome));
  assert.equal(typeof record.aiShapeName, 'string');
});

test('draws count separately and extend the match', () => {
  const match = newMatch();
  // Mirror the AI exactly: every lane ties, so nobody scores.
  const aiAlloc = playRound(match, [0, 0, 0, 0, 0]).aiAlloc;

  const mirrored = newMatch();
  const record = playRound(mirrored, aiAlloc);
  assert.equal(record.outcome, 'draw');
  assert.equal(mirrored.draws, 1);
  assert.equal(mirrored.playerWins, 0);
  assert.equal(mirrored.aiWins, 0);
  assert.ok(!mirrored.isOver);
});

test('a full match runs to 5 wins without restarting', () => {
  const match = newMatch();
  let guard = 0;

  while (!match.isOver) {
    assert.ok(guard++ < 500, 'match never ended');
    // A crude but adaptive player: undercut nothing, just spread and vary.
    const spread = [20, 20, 20, 20, 20];
    const record = match.lockIn(spread);
    assert.equal(record.roundNumber, match.rounds.length);
    match.completeReveal();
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

test('player averages report the habit the player did not know they had', () => {
  const match = newMatch();
  playRound(match, [40, 20, 20, 20, 0]);
  match.nextRound();
  playRound(match, [20, 20, 20, 20, 20]);

  assert.deepEqual(match.playerAverages(), [30, 20, 20, 20, 10]);
});

test('AI allocations across a whole match stay within budget', () => {
  for (const difficulty of ['casual', 'standard', 'ruthless']) {
    const match = new Match({ difficulty, rng: createRng(4) });
    while (!match.isOver) {
      const record = match.lockIn([21, 21, 21, 21, 16]);
      assert.ok(
        isValidAllocation(record.aiAlloc),
        `${difficulty} produced ${JSON.stringify(record.aiAlloc)}`,
      );
      match.completeReveal();
      if (!match.isOver) match.nextRound();
    }
  }
});
