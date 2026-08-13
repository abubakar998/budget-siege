# Budget Siege

A single-player Colonel Blotto game. Each round you divide **100 points** across
**5 lanes** in secret; the opponent does the same. Allocations are revealed
together, the higher commitment takes each lane, equal commitments take it for
nobody, and **3 lanes wins the round**. First to **5 round wins** takes the
match. Draws extend it.

There is no optimal allocation — every fixed one loses badly to some counter.
The game is about reading tendencies, which is why the history table sits beside
the board and never goes away.

Play solo against the computer, or **online** against another person in a room.

**[doc/game.md](doc/game.md)** is the player-facing guide: full rules, a worked
round, how to read the opponent, what each difficulty tier actually changes.
This README covers running it and how the code is arranged.

## Run it

```
npm start          # serves on http://localhost:5173
npm test           # 63 tests: resolution, shape pool, adaptation, match flow, rooms
```

A server is needed because the game is built from ES modules and browsers refuse
to load those over `file://`. Opening `index.html` directly says so rather than
showing a blank page. `npm start` also prints your LAN addresses — that is what
the other player opens for online play.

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
serve.mjs             zero-dependency server: static files + /api
server/rooms.mjs      two-player rooms (SSE down, POST up)
src/
  rules.js            resolution, validity, lane means — pure, no UI, no randomness
  shapes.js           the eight-shape pool, as proportions
  ai.js               shape instantiation, adaptive weighting, the modelling move
  match.js            match state machine, round records, opponent sources
  rng.js              seedable PRNG (seeded in tests, Math.random in play)
  main.js             wiring for both modes
  net/session.js      client end of a room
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

`Match` gets the other side's allocation from an *opponent source*. The solo
source chooses it in `Match#beginRound`, before the player has touched a control,
and the match holds it until reveal; the network source returns nothing there and
the allocation arrives later, once the server has both. Either way `Match#lockIn`
only records and compares — it never asks anyone for an allocation, and
`Opponent#chooseAllocation` takes previous-round player allocations and nothing
else. A test asserts both the behaviour and the structure.

## Online play

Pick **Online**. One player opens a room and reads out the four-character code;
the other joins with it. Everything else — lanes, reveal, history, first to 5 —
is the same code as solo play.

Both sides allocate at once. When you commit, you are told the opponent has not;
when they commit first, you are told *that* they have, never what to. The round
reveals the instant the second allocation lands.

### Trust model

The server is a trusted relay and **holds both allocations until both arrive**.
Until then the waiting player's browser has been sent nothing but a flag, so
there is nothing to read out of devtools and nothing to allocate against. The
client enforces its side too: `Match#receiveOpponentAllocation` throws unless
this side has already committed.

The server does not resolve rounds. `resolveRound` is pure, so both clients
computing it from the same pair of allocations cannot disagree — each simply
sees the round from its own seat.

This defends against a *cheating player*, which is the threat that matters when
two people play a game. It does not defend against a malicious server operator;
if you want that, §9's commit–reveal (exchange hashes of `allocation + nonce`
first, allocations second) is the exchange to build, and it would slot in behind
the same `allocate` call.

### What happens when things go wrong

| | |
|---|---|
| Connection blips | `EventSource` reconnects; the room re-sends its state and the match rebuilds from the round log |
| Browser refresh | The session is kept in `sessionStorage`, so the same seat rejoins mid-match — including an allocation already committed this round |
| Opponent disconnects | Both are told; the seat is held, and play resumes if they come back |
| Opponent leaves | The seat frees and the room waits for someone else |
| Empty room | Reaped after 10 minutes |

Rounds advance and rematches start only when **both** players ask, so nobody is
rushed off a result they are still reading.

### Reach

`npm start` binds every interface, so anyone on the same network can play using
the LAN address it prints. Over the internet it needs to be hosted somewhere
reachable — it is a plain Node HTTP server with no dependencies and no database,
so anywhere that runs Node will do. SSE needs proxy buffering off; the responses
already set `x-accel-buffering: no` for nginx.

## Not built

The remaining extensions from §9 — asymmetric lanes, carryover, fog, uneven
budgets, pass-and-play — are not implemented. `rules.js` takes budget as a
parameter and `resolveRound` is pure, which is where the first three would go.
