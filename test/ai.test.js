import test from 'node:test';
import assert from 'node:assert/strict';

import { BASE_WEIGHT, Opponent, TIERS, trimToBudget } from '../src/ai.js';
import { SHAPE_NAMES, SHAPES, MODELLING_SHAPE_NAME } from '../src/shapes.js';
import { BUDGET, LANE_COUNT, committed, isValidAllocation } from '../src/rules.js';
import { createRng } from '../src/rng.js';

const SAMPLE_SIZE = 400;

function sample(difficulty, { history = [], size = SAMPLE_SIZE, seed = 7 } = {}) {
  const opponent = new Opponent({ difficulty, rng: createRng(seed) });
  return Array.from({ length: size }, () => opponent.chooseAllocation(history));
}

for (const difficulty of Object.keys(TIERS)) {
  test(`${difficulty}: allocations are legal`, () => {
    for (const { allocation } of sample(difficulty)) {
      assert.ok(
        isValidAllocation(allocation),
        `illegal allocation: ${JSON.stringify(allocation)}`,
      );
    }
  });

  test(`${difficulty}: allocations stay legal with player history present`, () => {
    const history = [
      [30, 30, 20, 20, 0],
      [40, 40, 20, 0, 0],
      [60, 10, 10, 10, 10],
      [20, 20, 20, 20, 20],
    ];
    for (const { allocation } of sample(difficulty, { history })) {
      assert.ok(
        isValidAllocation(allocation),
        `illegal allocation: ${JSON.stringify(allocation)}`,
      );
    }
  });

  test(`${difficulty}: every shape in the pool appears over 200 samples`, () => {
    const seen = new Set(
      sample(difficulty, { size: 200 }).map((choice) => choice.shapeName),
    );
    for (const name of SHAPE_NAMES) {
      assert.ok(seen.has(name), `shape never sampled: ${name}`);
    }
  });
}

test('casual leaves reserve and overcommits a lane', () => {
  const samples = sample('casual', { size: 200 });
  for (const { allocation } of samples) {
    assert.ok(committed(allocation) < BUDGET, 'casual should waste points');
  }
  const peaks = samples.map(({ allocation }) => Math.max(...allocation));
  const anyOvercommit = peaks.some((peak) => peak >= 45);
  assert.ok(anyOvercommit, 'expected at least one grossly overcommitted lane');
});

test('casual never models and never adapts', () => {
  const history = [
    [20, 20, 20, 20, 20],
    [20, 20, 20, 20, 20],
    [20, 20, 20, 20, 20],
    [20, 20, 20, 20, 20],
  ];
  const opponent = new Opponent({ difficulty: 'casual', rng: createRng(3) });
  for (let i = 0; i < 200; i++) {
    const { shapeName } = opponent.chooseAllocation(history);
    assert.notEqual(shapeName, MODELLING_SHAPE_NAME);
    opponent.recordResult(shapeName, 'ai');
  }
  const weights = [...opponent.shapeWeights().values()];
  assert.ok(weights.every((w) => w === BASE_WEIGHT), 'casual weights must stay flat');
});

test('the modelling move waits for at least 3 rounds of history', () => {
  for (const historyLength of [0, 1, 2]) {
    const history = Array.from({ length: historyLength }, () => [20, 20, 20, 20, 20]);
    const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(11) });
    for (let i = 0; i < 300; i++) {
      const { shapeName } = opponent.chooseAllocation(history);
      assert.notEqual(shapeName, MODELLING_SHAPE_NAME);
    }
  }
});

test('the modelling move fires, and commits just above the player mean', () => {
  const history = [
    [30, 25, 20, 15, 10],
    [30, 25, 20, 15, 10],
    [30, 25, 20, 15, 10],
  ];
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(5) });
  const modelled = [];
  for (let i = 0; i < 300; i++) {
    const choice = opponent.chooseAllocation(history);
    if (choice.shapeName === MODELLING_SHAPE_NAME) modelled.push(choice.allocation);
  }
  assert.ok(modelled.length > 0, 'modelling move never fired');

  const means = [30, 25, 20, 15, 10];
  for (const allocation of modelled) {
    assert.ok(isValidAllocation(allocation));
    const beats = allocation.filter((lane, i) => lane > means[i]).length;
    assert.ok(beats >= 3, `expected 3 lanes above the mean: ${allocation}`);
    // Exactly one lane holds the leftover dump; the fifth is empty.
    assert.equal(allocation.filter((lane) => lane === 0).length, 1);
  }
});

test('the modelling move fires on roughly the advertised share of rounds', () => {
  const history = Array.from({ length: 4 }, () => [20, 20, 20, 20, 20]);
  for (const [difficulty, expected] of [
    ['standard', 1 / 5],
    ['ruthless', 1 / 3],
  ]) {
    const opponent = new Opponent({ difficulty, rng: createRng(23) });
    let fired = 0;
    const trials = 3000;
    for (let i = 0; i < trials; i++) {
      if (opponent.chooseAllocation(history).shapeName === MODELLING_SHAPE_NAME) fired++;
    }
    const rate = fired / trials;
    assert.ok(
      Math.abs(rate - expected) < 0.05,
      `${difficulty} modelling rate ${rate.toFixed(3)}, expected ~${expected}`,
    );
  }
});

test('modelling falls back to the pool when the player is too expensive to undercut', () => {
  // Every lane averages 33, so three lanes at 34 costs 102 — over budget, and
  // the cheapest-three fallback is equally unaffordable. A legal history can
  // never reach this state; the guard exists so a bad history cannot produce
  // an over-budget allocation.
  const history = Array.from({ length: 3 }, () => [33, 33, 33, 33, 33]);
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(2) });
  for (let i = 0; i < 300; i++) {
    const { allocation, shapeName } = opponent.chooseAllocation(history);
    assert.notEqual(shapeName, MODELLING_SHAPE_NAME);
    assert.ok(isValidAllocation(allocation));
  }
});

test('winning raises a shape weight, losing lowers it', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  const [winner, loser] = SHAPE_NAMES;
  opponent.recordResult(winner, 'ai');
  opponent.recordResult(loser, 'player');

  const weights = opponent.shapeWeights();
  assert.ok(weights.get(winner) > BASE_WEIGHT);
  assert.ok(weights.get(loser) < BASE_WEIGHT);
});

test('weights are floored and normalised', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  const [doomed] = SHAPE_NAMES;
  for (let i = 0; i < 100; i++) opponent.recordResult(doomed, 'player');

  const weights = opponent.shapeWeights();
  const floor = BASE_WEIGHT * 0.15;
  assert.ok(
    weights.get(doomed) >= floor * 0.5,
    'a punished shape must never fall out of the pool',
  );
  for (const weight of weights.values()) assert.ok(weight > 0);

  const total = [...weights.values()].reduce((sum, w) => sum + w, 0);
  assert.ok(
    Math.abs(total - BASE_WEIGHT * SHAPES.length) < 1e-9,
    `weights must renormalise to a constant total, got ${total}`,
  );
});

test('standard forgets results older than 5 rounds', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(1) });
  const [tracked] = SHAPE_NAMES;
  opponent.recordResult(tracked, 'ai');
  for (let i = 0; i < 5; i++) opponent.recordResult(SHAPE_NAMES[1], 'draw');

  const weights = opponent.shapeWeights();
  assert.ok(
    Math.abs(weights.get(tracked) - BASE_WEIGHT) < 1e-9,
    'the win should have aged out of the 5-round window',
  );
});

test('ruthless remembers the whole match', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  const [tracked] = SHAPE_NAMES;
  opponent.recordResult(tracked, 'ai');
  for (let i = 0; i < 20; i++) opponent.recordResult(SHAPE_NAMES[1], 'draw');

  assert.ok(opponent.shapeWeights().get(tracked) > BASE_WEIGHT);
});

test('draws leave weights unchanged', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  for (const name of SHAPE_NAMES) opponent.recordResult(name, 'draw');
  for (const weight of opponent.shapeWeights().values()) {
    assert.ok(Math.abs(weight - BASE_WEIGHT) < 1e-9);
  }
});

test('adaptation shifts selection toward shapes that win', () => {
  const winner = SHAPE_NAMES[0];
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(99) });
  for (let i = 0; i < 12; i++) opponent.recordResult(winner, 'ai');

  let hits = 0;
  const trials = 2000;
  for (let i = 0; i < trials; i++) {
    if (opponent.chooseAllocation([]).shapeName === winner) hits++;
  }
  assert.ok(
    hits / trials > 1 / SHAPES.length,
    'a repeatedly winning shape should be picked more often than baseline',
  );
});

test('shape instantiation varies: the same shape is never a fixed allocation', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(42) });
  const variantsByShape = new Map();
  for (let i = 0; i < 400; i++) {
    const { allocation, shapeName } = opponent.chooseAllocation([]);
    if (!variantsByShape.has(shapeName)) variantsByShape.set(shapeName, new Set());
    variantsByShape.get(shapeName).add(allocation.join(','));
  }
  for (const [shapeName, variants] of variantsByShape) {
    assert.ok(variants.size > 5, `${shapeName} produced only ${variants.size} variants`);
  }
});

test('allocations are always 5 non-negative integers', () => {
  for (const difficulty of Object.keys(TIERS)) {
    for (const { allocation } of sample(difficulty, { size: 200, seed: 13 })) {
      assert.equal(allocation.length, LANE_COUNT);
      for (const lane of allocation) {
        assert.ok(Number.isInteger(lane) && lane >= 0, `bad lane value ${lane}`);
      }
    }
  }
});

test('trimToBudget takes from the largest lanes first', () => {
  assert.deepEqual(trimToBudget([50, 50, 10, 0, 0], 100), [45, 45, 10, 0, 0]);
  assert.equal(committed(trimToBudget([60, 60, 60, 60, 60], 100)), 100);
  assert.deepEqual(trimToBudget([10, 10, 0, 0, 0], 100), [10, 10, 0, 0, 0]);
});
