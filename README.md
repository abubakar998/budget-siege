# Budget Siege

A Colonel Blotto game played one lane at a time. Each round has **5 lanes** and
you get **100 points** to last all five. Lane 1 opens, both sides commit in
secret, and it is decided immediately — then lane 2 opens, and so on. **3 lanes
wins the round**, first to **5 round wins** takes the match. Draws extend it.

What you spend on lane 1 is gone from lanes 2 through 5, and once a lane resolves
you see exactly what the opponent committed to it and exactly what they have
left. So the real decisions are early, while the budgets are big and a read is
still cheap. By lane 5 there is usually only arithmetic left — that is the shape
of the game, not an oversight.

Play solo against the computer, or **online** against another person in a room.

**[doc/game.md](doc/game.md)** is the player-facing guide: full rules, a worked
round, how to read the opponent, what each difficulty tier actually changes.
This README covers running it and how the code is arranged.

## Run it

```
npm start          # serves on http://localhost:5173
npm test           # 96 tests: resolution, opponent, match flow, rooms
```

A server is needed because the game is built from ES modules and browsers refuse
to load those over `file://`. Opening `index.html` directly says so rather than
showing a blank page. `npm start` also prints your LAN addresses — that is what
the other player opens for online play.

## Playing

| Action | Control |
|---|---|
| Coarse commitment | Drag the open lane's slider |
| Exact commitment | Type into its number field, or use −/+ |
| Nudge by 1 / by 10 | Arrow keys / Page Up–Down on the focused slider |
| Commit to the lane | <kbd>Enter</kbd>, or the button |
| Move past a resolved lane | Any key, or click the board |
| Return the lane to zero | Clear |

Only one lane takes input; the others are closed. Every control clamps at the
point of input against what you have **left**, so a lane can never take points an
earlier lane already spent.

Committing 0 is legal and often correct — conceding a lane cheaply is how you
keep the budget to take the three that matter.

**Lane 5 plays itself.** Nothing carries over, so holding anything back on the
last lane can only lose a lane your budget would have taken. Both sides commit
everything left and it resolves on its own, which makes the last lane exactly
"whoever has more remaining takes it". No round ends with points unspent.

`prefers-reduced-motion` resolves each lane with no transition. It cannot skip
the steps — each one is a decision — so it removes the pause, not the sequence.

## Layout

```
index.html            markup shell; lane cards are built by board.js
serve.mjs             zero-dependency server: static files + /api
server/rooms.mjs      two-player rooms (SSE down, POST up)
src/
  rules.js            lane resolution, round tally, budget — pure, no randomness
  ai.js               the per-lane opponent policy and its difficulty tiers
  match.js            match state machine, the step axis, opponent sources
  rng.js              seedable PRNG (seeded in tests, Math.random in play)
  main.js             wiring for both modes
  net/session.js      client end of a room
  ui/board.js         one open lane, the closed ones, and the resolved ones
  ui/reveal.js        the pause between a lane resolving and the next opening
  ui/history.js       the history table
  ui/summary.js       end-of-match summary
  styles.css
doc/game.md           the player-facing guide
test/                 node:test, no dependencies
```

## How the opponent works

It decides one lane at a time, from three things: how many lanes it still needs,
how many are left, and what it has left to spend.

- **Round already decided** — it has 3 lanes, or can no longer reach 3. It
  commits 0. Points spent on a settled round are burnt.
- **Must win out** — it needs every remaining lane, so it spreads what is left
  across them rather than taking this one outright and arriving at the next
  empty.
- **Slack** — it can afford to lose one. Sometimes it does, cheaply, because that
  is what keeps the budget for the lanes it means to take.

On top of that sits the **prediction move**: it takes your mean commitment for
this lane across the match, caps it by what you can still afford this round, and
commits one point above. That is what punishes a settled habit. It fires on a
minority of lanes — every lane would make the opponent predictable in a different
way.

Difficulty scales **memory depth and how often it plays the read**, never
arithmetic. The opponent never gets a larger budget.

| Tier | Memory | Prediction | Waste |
|---|---|---|---|
| Casual | None | Never | Dumps 15–30 more on a lane than taking it needed |
| Standard | Last 5 rounds | 1 in 3 lanes | None |
| Ruthless | Whole match | 2 in 3 lanes | None |

### The fairness constraint

`Match` asks the opponent source for its lane-N commitment **when lane N opens**,
before the player can touch a control, and holds it until the player commits.
What the opponent is handed contains your commitments to lanes 1..N-1 and `null`
for the lane in play — the current value is *absent from the argument object*,
not present and politely ignored. `Match#commitLane` only records and compares;
it never asks anyone for a commitment.

Two tests assert this: one behavioural (the same seed produces the same opponent
commitment whatever the player does) and one structural (`commitLane` may not
mention `#source`, `beginLane`, or `chooseLane`; the argument object may not
carry the current lane).

The same care applies to budgets. A commitment to the open lane may already be
held, so `Match#opponentRemaining` counts **resolved lanes only** — otherwise the
number you are not allowed to see could be subtracted out of the one you are.

## Online play

Pick **Online**. One player opens a room and reads out the four-character code;
the other joins with it. Everything else — lanes, budgets, history, first to 5 —
is the same code as solo play.

Both sides commit to the open lane at once. When you commit first, you are told
the opponent has not; when they commit first, you are told *that* they have,
never what to. The lane resolves the instant the second commitment lands, and the
next one opens on its own.

### Trust model

The server is a trusted relay and **holds each lane's first commitment until the
second arrives**. Until then the waiting player's browser has been sent nothing
but a flag, so there is nothing to read out of devtools and nothing to commit
against. A round is five of these windows, so the guarantee has to hold five
times. The client enforces its side too: `Match#receiveOpponentCommitment` throws
unless this side has already committed to that lane.

The server does track the budget draw-down, because it must — a commitment is
only legal against what that seat has left, and only the server sees both seats.
It does **not** decide lanes, rounds, or matches. `resolveLane` is pure, so both
clients computing a lane from the same pair of commitments cannot disagree; each
simply sees it from its own seat.

This defends against a *cheating player*, which is the threat that matters when
two people play a game. It does not defend against a malicious server operator;
for that, commit–reveal (exchange hashes of `amount + nonce` first, amounts
second) is the exchange to build, and it would slot in behind the same `commit`
call.

### What happens when things go wrong

| | |
|---|---|
| Connection blips | `EventSource` reconnects; the room re-sends its state and the match rebuilds from the round log **and this round's resolved lanes** |
| Browser refresh | The session is kept in `sessionStorage`, so the same seat rejoins on the same lane — including a commitment already made to it |
| Opponent disconnects | Both are told; the seat is held, and play resumes if they come back |
| Opponent leaves | The seat frees and the room waits for someone else |
| Stale tab from an older build | The removed `/allocate` endpoint answers with "reload the page" rather than a bare 404 |
| Empty room | Reaped after 10 minutes |

Lanes advance on their own. **Rounds** and rematches start only when both players
ask, so nobody is rushed off a result they are still reading.

### Reach

`npm start` binds every interface, so anyone on the same network can play using
the LAN address it prints. Over the internet it needs to be hosted somewhere
reachable — it is a plain Node HTTP server with no dependencies and no database,
so anywhere that runs Node will do. SSE needs proxy buffering off; the responses
already set `x-accel-buffering: no` for nginx.

## Not built

Asymmetric lanes, carryover, fog, and uneven budgets are not implemented.
`rules.js` takes budget as a parameter and `resolveLane` is pure, which is where
the first three would go.

The simultaneous whole-round game this replaced is gone rather than kept as a
mode. `resolveRound` is still here and still pure — it is the replay path a
reconnecting client uses to rebuild a finished round from the log.
