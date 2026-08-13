## Why

Today a round is a single blind decision: you split 100 points across all five
lanes at once, everything reveals together, and the round is over. All the
reading happens *between* rounds, in the history table. Within a round there is
nothing to play — you commit once and watch.

Making lanes resolve one at a time turns a single decision into five, each with
information the last one produced. You see what the opponent actually committed
to lane 1 before you decide lane 2, and you spend from one shared budget the
whole way, so every point you win a lane by is a point you no longer have for
the lanes still ahead. The tension moves inside the round, where the player is
actually sitting.

## What Changes

- **BREAKING** Rounds resolve lane by lane. Both sides commit to lane N, that
  lane is decided immediately, and only then does lane N+1 open. Five steps per
  round instead of one.
- **BREAKING** Simultaneous whole-round allocation is removed. It is not kept as
  an alternate mode — sequential becomes the only way to play, solo and online.
- After each step both commitments are shown, and each side's remaining budget
  is shown alongside them. Information that was previously withheld until the
  round ended is now available mid-round.
- **BREAKING** The opponent decides one lane at a time, having seen the player's
  commitments to every *earlier* lane but not the current one. This retires the
  eight-shape pool and the modelling move: shapes are whole-round proportional
  forms and do not decompose into per-lane decisions.
- Difficulty continues to scale what the opponent remembers and how sharply it
  reacts, never its budget — the existing constraint that the opponent never
  gets more points than the player is preserved.
- **BREAKING** The room protocol gains a step index. The server holds a pair of
  per-lane commitments and releases them only when both have arrived, five times
  per round instead of once. Existing clients are incompatible.
- Reconnecting mid-round restores the player to the exact step they were on,
  including a commitment already made at that step.
- The history table keeps showing completed rounds as five lanes per side; the
  per-step detail is live UI, not a new permanent record.

## Capabilities

### New Capabilities

- `round-resolution`: How a round is played and decided — the five sequential
  lane steps, the shared budget drawn down across them, what is revealed after
  each step, and how lane wins settle the round and the match.
- `opponent`: The computer opponent's per-lane decision-making — what it may
  see when choosing lane N, how difficulty tiers differ, and the fairness
  constraint that it never sees the player's current-lane commitment.
- `online-play`: Two-player rooms over the sequential round — per-step paired
  commitment and release, what each side is told while waiting, and recovery
  from disconnects and refreshes mid-round.

### Modified Capabilities

None. `openspec/specs/` is currently empty, so every capability above is new.

## Impact

**Rewritten**

- [src/rules.js](../../../src/rules.js) — `resolveRound` becomes per-lane
  resolution plus a round tally over five lane results. Must stay pure and
  randomness-free; both online clients depend on that to agree without the
  server resolving anything.
- [src/match.js](../../../src/match.js) — the state machine gains a step axis.
  `lockIn` becomes a per-lane commit, and the opponent source contract changes
  from one allocation per round to one commitment per step.
- [src/ai.js](../../../src/ai.js) — replaced by a per-lane chooser. The fairness
  constraint is restated at lane granularity rather than round granularity.
- [src/ui/board.js](../../../src/ui/board.js),
  [src/ui/reveal.js](../../../src/ui/reveal.js) — one active lane at a time,
  with resolved lanes and remaining budget displayed.

**Removed**

- [src/shapes.js](../../../src/shapes.js) — the eight-shape pool and the
  modelling move have no per-lane meaning.

**Changed**

- [server/rooms.mjs](../../../server/rooms.mjs) — per-step pairing, step index
  in the round log, step-aware reconnect state.
- [src/net/session.js](../../../src/net/session.js) — client end of the same.
- [src/ui/history.js](../../../src/ui/history.js),
  [src/ui/summary.js](../../../src/ui/summary.js) — mostly spared. Lane order is
  fixed, so the completed-round record keeps its current shape and these two
  keep reading it; only wording that implies a single simultaneous reveal
  changes. See [design.md](design.md) — "Keep the round record indexed by lane".
- [test/](../../../test/) — the 63 existing tests assume whole-round
  allocation. Resolution, match-flow, and room tests need rewriting; the shape
  pool and adaptation tests are deleted with the pool.
- [README.md](../../../README.md) — the rules, the opponent section, the
  fairness constraint, and the online trust model all describe the old game.

**Not affected**

- [src/rng.js](../../../src/rng.js), [serve.mjs](../../../serve.mjs), and the
  zero-dependency, no-database, no-build posture of the project.
