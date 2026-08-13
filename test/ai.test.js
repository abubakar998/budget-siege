import test from 'node:test';
import assert from 'node:assert/strict';

import { Opponent, TIERS, lanesTaken } from '../src/ai.js';
import {
  BUDGET,
  LANE_COUNT,
  committed,
  emptyCommitments,
  isValidCommitment,
  remainingBudget,
  resolveLane,
} from '../src/rules.js';
import { createRng } from '../src/rng.js';

/**
 * Play one round against a scripted player, asking the opponent for each lane
 * in turn. Returns both sides' commitments.
 */
function playRound(opponent, playerAlloc, { rounds = [] } = {}) {
  const playerRevealed = emptyCommitments();
  const opponentRevealed = emptyCommitments();

  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const remaining = remainingBudget(opponentRevealed);
    const amount = opponent.chooseLane({
      lane,
      remaining,
      playerRevealed: playerRevealed.slice(),
      opponentRevealed: opponentRevealed.slice(),
      rounds,
    });

    assert.ok(
      isValidCommitment(amount, remaining),
      `lane ${lane}: ${amount} is not legal with ${remaining} left`,
    );

    opponentRevealed[lane] = amount;
    playerRevealed[lane] = playerAlloc[lane];
  }

  return { ai: opponentRevealed, player: playerRevealed };
}

const flat = (value) => new Array(LANE_COUNT).fill(value);

function historyOf(playerAlloc, count) {
  return Array.from({ length: count }, () => ({ playerAlloc: playerAlloc.slice() }));
}

/* ------------------------------------------------------------- legality */

for (const difficulty of Object.keys(TIERS)) {
  test(`${difficulty}: never commits more than it has left`, () => {
    const opponent = new Opponent({ difficulty, rng: createRng(7) });
    for (let round = 0; round < 200; round++) {
      // playRound asserts legality at every lane.
      const { ai } = playRound(opponent, flat(20));
      assert.ok(committed(ai) <= BUDGET, `overspent: ${ai}`);
    }
  });

  test(`${difficulty}: commits at every lane even against a player who spends everything early`, () => {
    const opponent = new Opponent({ difficulty, rng: createRng(11) });
    for (let round = 0; round < 100; round++) {
      const { ai } = playRound(opponent, [100, 0, 0, 0, 0]);
      assert.equal(ai.length, LANE_COUNT);
      for (const amount of ai) {
        assert.ok(Number.isInteger(amount) && amount >= 0, `bad commitment ${amount}`);
      }
    }
  });

  test(`${difficulty}: commits 0 rather than stalling when the budget is gone`, () => {
    const opponent = new Opponent({ difficulty, rng: createRng(3) });
    const spent = [100, null, null, null, null];
    const amount = opponent.chooseLane({
      lane: 1,
      remaining: 0,
      playerRevealed: [50, null, null, null, null],
      opponentRevealed: spent,
      rounds: [],
    });
    assert.equal(amount, 0);
  });

  test(`${difficulty}: leaves something for the lanes it still has to contest`, () => {
    const opponent = new Opponent({ difficulty, rng: createRng(5) });
    for (let round = 0; round < 100; round++) {
      const { ai } = playRound(opponent, flat(20));
      // Never dumps the entire budget on lane 1 and arrives at lane 2 empty
      // while the round is still winnable.
      assert.ok(ai[0] < BUDGET, `spent everything on the first lane: ${ai}`);
    }
  });
}

/* ------------------------------------------------- the fairness constraint */

test('chooseLane is never handed the player commitment for the lane in play', () => {
  const seen = [];
  const real = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  const spy = {
    chooseLane(view) {
      seen.push(view);
      return real.chooseLane(view);
    },
  };

  const playerAlloc = [37, 41, 13, 5, 4];
  playRound(spy, playerAlloc);

  assert.equal(seen.length, LANE_COUNT);
  seen.forEach((view, lane) => {
    // Structural: the current lane is absent from what it was given, not
    // present and politely ignored.
    assert.equal(
      view.playerRevealed[lane],
      null,
      `lane ${lane}: the player's current commitment was handed to the opponent`,
    );
    for (let ahead = lane; ahead < LANE_COUNT; ahead++) {
      assert.equal(view.playerRevealed[ahead], null, `lane ${ahead} leaked at lane ${lane}`);
    }
    // And no other field smuggles it in.
    const flattened = JSON.stringify({ ...view, playerRevealed: null, rounds: null });
    assert.ok(
      !flattened.includes(String(playerAlloc[lane])) || playerAlloc[lane] < 10,
      `lane ${lane}: current commitment ${playerAlloc[lane]} appears in ${flattened}`,
    );
  });
});

test('earlier lanes are visible to the opponent', () => {
  const seen = [];
  const real = new Opponent({ difficulty: 'ruthless', rng: createRng(1) });
  const spy = {
    chooseLane(view) {
      seen.push(view);
      return real.chooseLane(view);
    },
  };
  playRound(spy, [37, 41, 13, 5, 4]);

  assert.deepEqual(seen[3].playerRevealed.slice(0, 3), [37, 41, 13]);
});

/* ---------------------------------------------------------- round shape */

test('an opponent that has already lost the round stops spending', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(9) });
  // Player took lanes 1-3; the round is gone whatever happens next.
  const amount = opponent.chooseLane({
    lane: 3,
    remaining: 60,
    playerRevealed: [20, 20, 20, null, null],
    opponentRevealed: [10, 10, 10, null, null],
    rounds: [],
  });
  assert.equal(amount, 0, 'a decided round is not worth points');
});

test('an opponent that has already won the round stops spending', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(9) });
  const amount = opponent.chooseLane({
    lane: 3,
    remaining: 60,
    playerRevealed: [10, 10, 10, null, null],
    opponentRevealed: [20, 20, 20, null, null],
    rounds: [],
  });
  assert.equal(amount, 0);
});

test('an opponent that must take every remaining lane contests all of them', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(4) });
  let contested = 0;
  const trials = 200;

  for (let i = 0; i < trials; i++) {
    // Lost lanes 1 and 2: it must now take 3, 4 and 5.
    const amount = opponent.chooseLane({
      lane: 2,
      remaining: 70,
      playerRevealed: [20, 20, null, null, null],
      opponentRevealed: [10, 10, null, null, null],
      rounds: [],
    });
    if (amount > 0) contested++;
    assert.ok(amount <= 68, 'must leave a point for each of the last two lanes');
  }
  assert.equal(contested, trials, 'a must-win lane is never conceded');
});

test('lanesTaken counts only lanes already resolved', () => {
  const taken = lanesTaken([30, 10, 25, null, null], [20, 40, 25, null, null], 3);
  assert.deepEqual(taken, { player: 1, ai: 1 });
  assert.deepEqual(lanesTaken([30, 10, null, null, null], [20, 40, null, null, null], 0), {
    player: 0,
    ai: 0,
  });
});

/* ----------------------------------------------------------------- tiers */

test('casual wastes points by dumping them on a lane it had already taken', () => {
  // Since the last lane always takes everything left, nothing can be left
  // unspent at the end of a round any more. Casual's mistake is now visible
  // where it is made: a lane funded far past what winning it required, which
  // starves the four lanes around it.
  const opponent = new Opponent({ difficulty: 'casual', rng: createRng(21) });
  let gross = 0;
  const trials = 200;
  for (let i = 0; i < trials; i++) {
    const { ai } = playRound(opponent, flat(18));
    if (Math.max(...ai.slice(0, 4)) >= 45) gross++;
  }
  assert.ok(gross / trials > 0.25, `casual overcommitted in only ${gross}/${trials} rounds`);
});

test('the sharper tiers never grossly overcommit a lane', () => {
  for (const difficulty of ['standard', 'ruthless']) {
    const opponent = new Opponent({ difficulty, rng: createRng(21) });
    for (let i = 0; i < 200; i++) {
      const { ai } = playRound(opponent, flat(18));
      const peak = Math.max(...ai.slice(0, 4));
      assert.ok(peak < 45, `${difficulty} put ${peak} on a lane before the last`);
    }
  }
});

/* ----------------------------------------------------------- the last lane */

test('the opponent commits everything it has left on the last lane', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(3) });
  for (const remaining of [0, 1, 13, 47, 100]) {
    const amount = opponent.chooseLane({
      lane: LANE_COUNT - 1,
      remaining,
      playerRevealed: [20, 20, 20, 20, null],
      opponentRevealed: [25, 25, 10, 10, null],
      rounds: [],
    });
    assert.equal(amount, remaining, `held ${remaining - amount} back on the last lane`);
  }
});

test('the last lane takes everything even when the round is already decided', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(3) });

  // Already lost the round: lanes 1-3 went to the player.
  assert.equal(
    opponent.chooseLane({
      lane: LANE_COUNT - 1,
      remaining: 40,
      playerRevealed: [30, 30, 30, 5, null],
      opponentRevealed: [10, 10, 10, 30, null],
      rounds: [],
    }),
    40,
    'points held back on the last lane are burnt either way',
  );

  // Already won it.
  assert.equal(
    opponent.chooseLane({
      lane: LANE_COUNT - 1,
      remaining: 40,
      playerRevealed: [10, 10, 10, 30, null],
      opponentRevealed: [30, 30, 30, 5, null],
      rounds: [],
    }),
    40,
  );
});

test('every round now spends the whole budget', () => {
  for (const difficulty of Object.keys(TIERS)) {
    const opponent = new Opponent({ difficulty, rng: createRng(31) });
    for (let i = 0; i < 100; i++) {
      const { ai } = playRound(opponent, flat(18));
      assert.equal(committed(ai), BUDGET, `${difficulty} ended a round holding points`);
    }
  }
});

test('casual never plays the read', () => {
  const rounds = historyOf([30, 25, 20, 15, 10], 6);
  const opponent = new Opponent({ difficulty: 'casual', rng: createRng(13) });

  // With prediction off, casual cannot be systematically landing one point
  // above the player's mean on lane 0.
  let onTheNose = 0;
  for (let i = 0; i < 300; i++) {
    const amount = opponent.chooseLane({
      lane: 0,
      remaining: BUDGET,
      playerRevealed: emptyCommitments(),
      opponentRevealed: emptyCommitments(),
      rounds,
    });
    if (amount === 31) onTheNose++;
  }
  assert.ok(onTheNose / 300 < 0.1, 'casual should not be reading the player');
});

test('the read fires more often on ruthless than on standard', () => {
  const rounds = historyOf([30, 25, 20, 15, 10], 8);
  const rateFor = (difficulty) => {
    const opponent = new Opponent({ difficulty, rng: createRng(31) });
    let hits = 0;
    const trials = 3000;
    for (let i = 0; i < trials; i++) {
      const amount = opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds,
      });
      if (amount === 31) hits++;
    }
    return hits / trials;
  };

  const standard = rateFor('standard');
  const ruthless = rateFor('ruthless');
  assert.ok(standard > 0, 'standard should sometimes play the read');
  assert.ok(ruthless > standard, `ruthless ${ruthless} should exceed standard ${standard}`);
});

test('the read waits for enough history', () => {
  for (const roundCount of [0, 1, 2]) {
    const rounds = historyOf([30, 25, 20, 15, 10], roundCount);
    const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(17) });
    let onTheNose = 0;
    for (let i = 0; i < 300; i++) {
      const amount = opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds,
      });
      if (amount === 31) onTheNose++;
    }
    assert.ok(onTheNose / 300 < 0.1, `read fired with only ${roundCount} rounds of history`);
  }
});

test('the read commits one point above the player mean for the lane', () => {
  const rounds = historyOf([40, 15, 15, 15, 15], 6);
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(2) });

  const amounts = new Set();
  for (let i = 0; i < 400; i++) {
    amounts.add(
      opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds,
      }),
    );
  }
  assert.ok(amounts.has(41), 'expected the read at mean+1 somewhere in the sample');
});

test('the read is capped by what the player can still afford', () => {
  // Historically 40 on lane 3, but this round they have only 12 left, so
  // 13 takes the lane and anything above it is wasted.
  const rounds = historyOf([15, 15, 15, 40, 15], 6);
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(2) });

  const amounts = new Set();
  for (let i = 0; i < 600; i++) {
    amounts.add(
      opponent.chooseLane({
        lane: 3,
        remaining: 80,
        // Player has spent 88 across the first three lanes: 12 left.
        playerRevealed: [30, 30, 28, null, null],
        // Opponent took two of the first three, so lane 3 is not must-win.
        opponentRevealed: [31, 31, 10, null, null],
        rounds,
      }),
    );
  }
  assert.ok(amounts.has(13), 'expected the read capped at the player remaining budget + 1');
  assert.ok(!amounts.has(41), 'the uncapped mean should never be used');
});

test('standard forgets rounds older than its window', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(19) });
  // Five recent rounds at 10, preceded by old rounds at 60. Standard sees only
  // the recent five, so its read should land near 11, never near 61.
  const rounds = [...historyOf([60, 60, 60, 60, 60], 6), ...historyOf([10, 10, 10, 10, 10], 5)];

  const amounts = new Set();
  for (let i = 0; i < 600; i++) {
    amounts.add(
      opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds,
      }),
    );
  }
  assert.ok(amounts.has(11), 'expected a read based on the recent five rounds');
  assert.ok(!amounts.has(61), 'standard must not see past its window');
});

test('ruthless remembers the whole match', () => {
  const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(19) });
  const rounds = [...historyOf([60, 60, 60, 60, 60], 6), ...historyOf([10, 10, 10, 10, 10], 6)];

  const amounts = new Set();
  for (let i = 0; i < 600; i++) {
    amounts.add(
      opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds,
      }),
    );
  }
  // Mean over all twelve rounds is 35, not the recent 10.
  assert.ok(amounts.has(36), 'ruthless should average the whole match');
});

/* -------------------------------------------------- variety and repeatability */

test('the same position does not force the same commitment', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(42) });
  const amounts = new Set();
  for (let i = 0; i < 200; i++) {
    amounts.add(
      opponent.chooseLane({
        lane: 0,
        remaining: BUDGET,
        playerRevealed: emptyCommitments(),
        opponentRevealed: emptyCommitments(),
        rounds: [],
      }),
    );
  }
  assert.ok(amounts.size > 5, `only ${amounts.size} distinct commitments in an identical position`);
});

test('a seed reproduces a run exactly', () => {
  const run = () => {
    const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(1234) });
    const rounds = historyOf([25, 25, 20, 20, 10], 5);
    return Array.from({ length: 20 }, () => playRound(opponent, [25, 25, 20, 20, 10], { rounds }).ai);
  };
  assert.deepEqual(run(), run());
});

test('different seeds diverge', () => {
  const run = (seed) => {
    const opponent = new Opponent({ difficulty: 'ruthless', rng: createRng(seed) });
    return Array.from({ length: 20 }, () => playRound(opponent, flat(20)).ai);
  };
  assert.notDeepEqual(run(1), run(2));
});

test('an unknown difficulty is refused', () => {
  assert.throws(() => new Opponent({ difficulty: 'impossible' }));
});

test('every tier plays on the same budget', () => {
  for (const tier of Object.values(TIERS)) {
    assert.ok(!('budget' in tier), 'a tier must not carry its own budget');
  }
  for (const difficulty of Object.keys(TIERS)) {
    const opponent = new Opponent({ difficulty, rng: createRng(8) });
    for (let round = 0; round < 50; round++) {
      assert.ok(committed(playRound(opponent, flat(20)).ai) <= BUDGET);
    }
  }
});

/* ------------------------------------------------------ it actually plays */

test('the opponent beats a player who concedes everything', () => {
  const opponent = new Opponent({ difficulty: 'standard', rng: createRng(77) });
  let roundsWon = 0;
  const trials = 100;

  for (let i = 0; i < trials; i++) {
    const { ai, player } = playRound(opponent, flat(0));
    const lanes = ai.filter((amount, lane) => resolveLane(player[lane], amount) === 'ai').length;
    if (lanes >= 3) roundsWon++;
  }
  assert.ok(roundsWon / trials > 0.9, `only won ${roundsWon}/${trials} against a player committing nothing`);
});
