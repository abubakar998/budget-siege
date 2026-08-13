# Budget Siege

A single-player Colonel Blotto game. Each round you divide **100 points** across
**5 lanes** in secret; the opponent does the same. Allocations are revealed
together, the higher commitment takes each lane, equal commitments take it for
nobody, and **3 lanes wins the round**. First to **5 round wins** takes the
match. Draws extend it.

There is no optimal allocation — every fixed one loses badly to some counter.
The game is about reading tendencies, which is why the history table sits beside
the board and never goes away.

## Run it

```
npm start          # serves on http://localhost:5173
npm test           # 46 unit tests: resolution, shape pool, adaptation, match flow
```

A server is needed because the game is built from ES modules and browsers refuse
to load those over `file://`. Opening `index.html` directly says so rather than
showing a blank page.

`http://localhost:5173/?debug=1` logs the shape the opponent played each round to
the console. That is the only place shape names appear — they never reach the DOM.

## Playing

| Action | Control |
|---|---|
| Coarse allocation | Drag a lane slider |
| Exact allocation | Type into the lane's number field, or use −/+ |
| Nudge by 1 / by 10 | Arrow keys / Page Up–Down on a focused slider |
| Lock in | <kbd>Enter</kbd>, or the button |
| Skip the reveal | Any key, or click the board |
| Return everything to reserve | Clear |

Committing less than 100 is legal and sometimes correct — the game never warns
about it. Every control clamps at the point of input, so a lane can never take
points a different lane already holds.

`prefers-reduced-motion` resolves all five lanes at once with no transitions.

## Layout

```
index.html            markup shell; lane cards are built by board.js
serve.mjs             zero-dependency static server
src/
  rules.js            resolution, validity, lane means — pure, no UI, no randomness
  shapes.js           the eight-shape pool, as proportions
  ai.js               shape instantiation, adaptive weighting, the modelling move
  match.js            match state machine and round records
  rng.js              seedable PRNG (seeded in tests, Math.random in play)
  main.js             wiring
  ui/board.js         lane controls and reveal display (one component, built once)
  ui/reveal.js        staggered lane sequencing
  ui/history.js       the history table
  ui/summary.js       end-of-match summary
  styles.css
test/                 node:test, no dependencies
```

## How the opponent works

It picks from eight **shapes** — proportional forms, not fixed numbers — and
instantiates one each round: scale to budget, jitter each lane by up to ±4,
trim the largest lanes if that overspends, then permute which physical lanes the
shape lands on. The same shape never appears twice identically, so the player
learns to recognise shapes rather than allocations.

Shape weights start equal and move with results: ×1.3 after a win, ×0.8 after a
loss, unchanged on a draw. Weights are then floored at 15% of the starting weight
— a shape at zero could be ruled out permanently, which quietly shrinks the pool
— and renormalised so the total never drifts.

One move is not from the pool. The **modelling move** takes the player's mean
commitment per lane across the match and commits one point above it in three
lanes, dumping the remainder into a fourth. It fires on a minority of rounds;
every round would make the opponent predictable in a different way.

Difficulty scales **memory depth, not arithmetic**. The opponent never gets a
larger budget.

| Tier | Selection | Modelling | Waste |
|---|---|---|---|
| Casual | Uniform random | Never | Holds 5–15 back, overcommits one lane by 20–30 |
| Standard | Weighted, last 5 rounds | 1 in 5 | None |
| Ruthless | Weighted, whole match | 1 in 3 | None |

Two-fortress (45/45/5/5/0) is a structurally losing shape and is in the pool on
purpose. An opponent that never plays a losing shape has a smaller effective pool
than it appears to.

### The fairness constraint

The opponent's allocation is chosen in `Match#beginRound`, before the player has
touched a control, and held until reveal. `Match#lockIn` only compares — it never
asks the opponent for anything. `Opponent#chooseAllocation` takes previous-round
player allocations and nothing else, so there is no path by which the current
round's allocation could reach it. A test asserts both the behaviour and the
structure.

## Not built

The extensions from §9 of the brief — asymmetric lanes, carryover, fog, uneven
budgets, pass-and-play, networked play — are not implemented. `rules.js` takes
budget as a parameter and `resolveRound` is pure, which is where the first three
would go.
