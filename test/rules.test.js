import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUDGET,
  committed,
  emptyAllocation,
  emptyCommitments,
  isValidAllocation,
  isValidCommitment,
  laneMeans,
  remainingBudget,
  resolveLane,
  resolveRound,
  tallyRound,
} from '../src/rules.js';

/* ------------------------------------------------------------ one lane */

test('the higher commitment takes the lane', () => {
  assert.equal(resolveLane(30, 20), 'player');
  assert.equal(resolveLane(20, 30), 'ai');
});

test('equal commitments take the lane for nobody', () => {
  assert.equal(resolveLane(25, 25), 'tie');
});

test('0 against 0 is a tie, not a win for either side', () => {
  assert.equal(resolveLane(0, 0), 'tie');
});

test('winning a lane by one point is winning it', () => {
  assert.equal(resolveLane(26, 25), 'player');
  assert.equal(resolveLane(0, 1), 'ai');
});

/* ---------------------------------------------------------- the tally */

test('three lanes takes the round', () => {
  const result = tallyRound(['player', 'player', 'player', 'ai', 'ai']);
  assert.equal(result.playerLanes, 3);
  assert.equal(result.aiLanes, 2);
  assert.equal(result.outcome, 'player');
});

test('ties can leave both sides short of 3 lanes: draw', () => {
  const result = tallyRound(['player', 'player', 'ai', 'ai', 'tie']);
  assert.equal(result.playerLanes, 2);
  assert.equal(result.aiLanes, 2);
  assert.equal(result.outcome, 'draw');
});

test('every lane tied is a draw with no lanes for anyone', () => {
  const result = tallyRound(['tie', 'tie', 'tie', 'tie', 'tie']);
  assert.equal(result.playerLanes, 0);
  assert.equal(result.aiLanes, 0);
  assert.equal(result.outcome, 'draw');
});

test('taking four lanes still reads as one round win', () => {
  assert.equal(tallyRound(['player', 'player', 'player', 'player', 'ai']).outcome, 'player');
});

/* --------------------------------------------------- budget draw-down */

test('committed ignores lanes not yet contested', () => {
  assert.equal(committed([30, 25, null, null, null]), 55);
  assert.equal(committed(emptyCommitments()), 0);
});

test('remaining budget is what the lanes ahead have to work with', () => {
  assert.equal(remainingBudget([30, 25, null, null, null]), 45);
  assert.equal(remainingBudget(emptyCommitments()), BUDGET);
  assert.equal(remainingBudget([100, null, null, null, null]), 0);
});

test('a commitment is legal up to the remaining budget and no further', () => {
  assert.ok(isValidCommitment(0, 45), 'committing nothing is always legal');
  assert.ok(isValidCommitment(45, 45), 'spending the last of it is legal');
  assert.ok(!isValidCommitment(46, 45), 'one point over is not');
  assert.ok(!isValidCommitment(1, 0), 'nothing left means nothing to give');
  assert.ok(isValidCommitment(0, 0), 'except zero, which still commits');
});

test('a commitment must be a whole, non-negative number', () => {
  assert.ok(!isValidCommitment(-1, 45), 'negative');
  assert.ok(!isValidCommitment(20.5, 45), 'fractional');
  assert.ok(!isValidCommitment(NaN, 45), 'not a number');
  assert.ok(!isValidCommitment('20', 45), 'a string that looks like one');
});

/* --------------------------------------------- whole-round replay path */

test('resolveRound reconstructs a round from both allocations', () => {
  const { laneWinners } = resolveRound([30, 30, 20, 20, 0], [20, 40, 20, 10, 10]);
  assert.deepEqual(laneWinners, ['player', 'ai', 'tie', 'player', 'ai']);
});

test('resolveRound agrees with resolving the lanes one at a time', () => {
  const player = [26, 26, 26, 22, 0];
  const ai = [25, 25, 25, 25, 0];

  const stepwise = player.map((amount, lane) => resolveLane(amount, ai[lane]));
  const wholeRound = resolveRound(player, ai);

  assert.deepEqual(wholeRound.laneWinners, stepwise);
  assert.deepEqual(
    { playerLanes: wholeRound.playerLanes, aiLanes: wholeRound.aiLanes, outcome: wholeRound.outcome },
    tallyRound(stepwise),
  );
});

test('committing nothing concedes every lane the opponent contests', () => {
  const result = resolveRound(emptyAllocation(), [30, 30, 40, 0, 0]);
  assert.deepEqual(result.laneWinners, ['ai', 'ai', 'ai', 'tie', 'tie']);
  assert.equal(result.outcome, 'ai');
});

test('resolveRound rejects allocations that were never legal', () => {
  assert.throws(() => resolveRound([50, 60, 0, 0, 0], [20, 20, 20, 20, 20]));
  assert.throws(() => resolveRound([20, 20, 20, 20, 20], [50, 60, 0, 0, 0]));
});

test('allocation validity', () => {
  assert.ok(isValidAllocation([20, 20, 20, 20, 20]));
  assert.ok(isValidAllocation([0, 0, 0, 0, 0]), 'conceding everything is legal');
  assert.ok(!isValidAllocation([21, 20, 20, 20, 20]), 'over budget');
  assert.ok(!isValidAllocation([-1, 20, 20, 20, 20]), 'negative lane');
  assert.ok(!isValidAllocation([20.5, 20, 20, 20, 19]), 'fractional lane');
  assert.ok(!isValidAllocation([20, 20, 20, 20]), 'wrong lane count');
});

/* -------------------------------------------------------------- reading */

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

/* ------------------------------------------------------------- purity */

test('resolution depends on nothing but the commitments', async () => {
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('../src/rules.js', import.meta.url), 'utf8'),
  );

  const body = source.replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\bimport\b/.test(body), 'rules.js must not import anything');
  assert.ok(!/Math\.random|Date\.now|new Date\b/.test(body), 'no clock, no randomness');
});
