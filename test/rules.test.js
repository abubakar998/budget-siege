import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUDGET,
  committed,
  emptyAllocation,
  isValidAllocation,
  laneMeans,
  reserveOf,
  resolveRound,
} from '../src/rules.js';

test('the higher commitment takes the lane', () => {
  const { laneWinners } = resolveRound([30, 30, 20, 20, 0], [20, 40, 20, 10, 10]);
  assert.deepEqual(laneWinners, ['player', 'ai', 'tie', 'player', 'ai']);
});

test('a majority of lanes wins the round', () => {
  const result = resolveRound([26, 26, 26, 22, 0], [25, 25, 25, 25, 0]);
  assert.equal(result.playerLanes, 3);
  assert.equal(result.aiLanes, 1);
  assert.equal(result.outcome, 'player');
});

test('equal commitments take the lane for nobody, including 0 vs 0', () => {
  const { laneWinners } = resolveRound([0, 50, 0, 0, 0], [0, 50, 0, 0, 0]);
  assert.deepEqual(laneWinners, ['tie', 'tie', 'tie', 'tie', 'tie']);
});

test('identical allocations are a draw', () => {
  const alloc = [20, 20, 20, 20, 20];
  const result = resolveRound(alloc, alloc);
  assert.equal(result.outcome, 'draw');
  assert.equal(result.playerLanes, 0);
  assert.equal(result.aiLanes, 0);
});

test('ties can leave both sides short of 3 lanes: draw', () => {
  // Player takes lane 0, AI takes lane 1, the rest tie.
  const result = resolveRound([10, 0, 30, 30, 30], [0, 10, 30, 30, 30]);
  assert.equal(result.playerLanes, 1);
  assert.equal(result.aiLanes, 1);
  assert.equal(result.outcome, 'draw');
});

test('committing nothing concedes every lane the AI contests', () => {
  const result = resolveRound(emptyAllocation(), [30, 30, 40, 0, 0]);
  assert.deepEqual(result.laneWinners, ['ai', 'ai', 'ai', 'tie', 'tie']);
  assert.equal(result.outcome, 'ai');
});

test('2 lanes each with a tie is a draw, not a player win', () => {
  const result = resolveRound([40, 40, 0, 10, 10], [0, 0, 50, 40, 10]);
  assert.equal(result.playerLanes, 2);
  assert.equal(result.aiLanes, 2);
  assert.equal(result.outcome, 'draw');
});

test('reserve is budget minus committed', () => {
  assert.equal(committed([10, 20, 30, 0, 0]), 60);
  assert.equal(reserveOf([10, 20, 30, 0, 0]), 40);
  assert.equal(reserveOf(emptyAllocation()), BUDGET);
});

test('allocation validity', () => {
  assert.ok(isValidAllocation([20, 20, 20, 20, 20]));
  assert.ok(isValidAllocation([0, 0, 0, 0, 0]), 'sandbagging everything is legal');
  assert.ok(!isValidAllocation([21, 20, 20, 20, 20]), 'over budget');
  assert.ok(!isValidAllocation([-1, 20, 20, 20, 20]), 'negative lane');
  assert.ok(!isValidAllocation([20.5, 20, 20, 20, 19]), 'fractional lane');
  assert.ok(!isValidAllocation([20, 20, 20, 20]), 'wrong lane count');
});

test('resolveRound rejects invalid allocations', () => {
  assert.throws(() => resolveRound([50, 60, 0, 0, 0], [20, 20, 20, 20, 20]));
  assert.throws(() => resolveRound([20, 20, 20, 20, 20], [50, 60, 0, 0, 0]));
});

test('laneMeans averages per lane', () => {
  assert.deepEqual(
    laneMeans([
      [10, 20, 30, 40, 0],
      [30, 20, 10, 0, 40],
    ]),
    [20, 20, 20, 20, 20],
  );
  assert.deepEqual(laneMeans([]), [0, 0, 0, 0, 0]);
});
