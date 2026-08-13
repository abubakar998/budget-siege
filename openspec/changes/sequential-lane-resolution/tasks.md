## 1. Pure core — rules.js

- [x] 1.1 Add `resolveLane(a, b)` returning `'player' | 'ai' | 'tie'`, with equal
      commitments — including 0 against 0 — taking the lane for neither side
- [x] 1.2 Add `tallyRound(laneWinners)` returning `{ playerLanes, aiLanes, outcome }`,
      where fewer than 3 lanes for both sides is a draw
- [x] 1.3 Reimplement `resolveRound(playerAlloc, aiAlloc)` as a composition of 1.1
      and 1.2 so there is one definition of who takes a lane
- [x] 1.4 Add `isValidCommitment(amount, remaining)` (non-negative integer, at most
      remaining) and a remaining-budget helper over commitments made so far
- [x] 1.5 Confirm `rules.js` still imports nothing and contains no randomness — the
      property both online clients depend on
- [x] 1.6 Rewrite `test/rules.test.js` for the new surface: lane primitive, tally,
      0-against-0, the 2–2–1-tie draw, commitment validation at the budget edge

## 2. Opponent — ai.js

- [x] 2.1 Delete `src/shapes.js` and `test/shapes.test.js`
- [x] 2.2 Replace `chooseAllocation` with
      `chooseLane({ lane, remaining, opponentRevealed, playerRevealed, rounds })`,
      where `playerRevealed` carries lanes 1..N-1 only and the current lane's
      player commitment is absent from the object entirely
- [x] 2.3 Implement the budget-state policy: concede when the round is already
      lost, spread remaining budget when it must win every lane left, and choose
      between conceding and contesting when it has slack
- [x] 2.4 Implement the prediction move — estimate the player's commitment for
      this lane from their remaining budget and per-lane means, commit one above
      it when affordable
- [x] 2.5 Re-wire the three tiers onto memory depth and prediction frequency;
      keep `casual` wasting points, and keep every tier on the same 100-point budget
- [x] 2.6 Rewrite `test/ai.test.js`: never exceeds remaining budget, always commits
      something legal at every lane including with 0 left, tiers differ in
      behaviour, a seed reproduces a run exactly
- [x] 2.7 Add the structural fairness test — assert the argument object handed to
      `chooseLane` has no field carrying the player's current-lane commitment,
      mirroring how the existing fairness test asserts structure and not just
      behaviour

## 3. Match state machine — match.js

- [x] 3.1 Add the step axis: phases `committing → waitingStep → revealingStep`
      looping five times, then `roundResolved → matchOver`
- [x] 3.2 Replace `lockIn(allocation)` with a per-lane commit that validates
      against the player's remaining budget
- [x] 3.3 Ask the opponent source for its lane-N commitment when lane N opens —
      before the player can commit — and hold it until the player has
- [x] 3.4 Change `receiveOpponentAllocation` to a per-step equivalent that still
      throws unless this side has already committed to that step
- [x] 3.5 Accumulate commitments into the existing lane-indexed round record and
      push it once the fifth lane resolves
- [x] 3.6 Verify match scoring is untouched: 3 lanes takes the round, 5 round wins
      takes the match, draws extend it
- [x] 3.7 Rewrite `test/match.test.js` for stepwise flow, including that a commit
      is rejected out of phase and that a commitment cannot be revised

## 4. Solo UI — board.js, reveal.js

- [x] 4.1 Rework `board.js` so exactly one lane accepts input and the rest are
      closed, clamping at the point of input against remaining budget
- [x] 4.2 Show each resolved lane with both commitments and which side took it,
      and keep resolved lanes visible for the rest of the round
- [x] 4.3 Show both sides' remaining budgets, updating as each lane resolves
- [x] 4.4 Rework `reveal.js` from a five-lane stagger to a single-lane reveal, and
      open the next lane when it finishes or is skipped
- [x] 4.5 Under `prefers-reduced-motion`, resolve each step with no transition
      rather than collapsing the steps
- [x] 4.6 Confirm `history.js` and `summary.js` still render from the unchanged
      record shape; fix only wording that implies a simultaneous reveal
- [x] 4.7 Keep the keyboard controls working against the active lane — arrows,
      Page Up/Down, Enter to commit, Clear

## 5. Online — server/rooms.mjs

- [x] 5.1 Extend the room model with `step`, per-step `pending`, and `spent` totals
      per seat
- [x] 5.2 Replace `POST /allocate` with `POST /commit` taking `{ round, step, amount }`
- [x] 5.3 Reject a commitment naming the wrong step, repeating a step this seat has
      already committed to, or exceeding that seat's remaining budget
- [x] 5.4 Hold each step's first commitment and release the pair only when both
      have arrived, emitting `step-revealed` with the step index
- [x] 5.5 Emit `round-complete` when the fifth step resolves; keep `next` and
      `rematch` requiring both players, and keep step advance automatic
- [x] 5.6 Extend `roomStateFor` with the open step, this round's resolved steps,
      this seat's own pending commitment, spent totals, and an opponent-committed
      flag carrying no amount
- [x] 5.7 Make the removed `/allocate` path answer with a clear "reload the page"
      error so a stale tab explains itself
- [x] 5.8 Rewrite `test/rooms.test.js`: a commitment is held until both arrive, a
      waiting seat receives no amount, wrong-step and overspend are rejected,
      reconnect state restores the open step without leaking the pending value

## 6. Online — client

- [x] 6.1 Replace `session.allocate(round, allocation)` with
      `session.commit(round, step, amount)`
- [x] 6.2 Subscribe to `step-revealed` and `round-complete`; carry the step index
      through `locked` and `hello`
- [x] 6.3 Rebuild the match from room state on reconnect so the player resumes at
      the exact step, still committed if they had committed
- [x] 6.4 Wire the network opponent source in `main.js` to deliver per-step
      commitments into the match
- [x] 6.5 Keep the waiting messages honest — that the opponent has committed,
      never what to

## 7. Documentation and close-out

- [x] 7.1 Rewrite the README rules summary and the Playing table for stepwise play
- [x] 7.2 Rewrite "How the opponent works" for the budget-state policy and the
      prediction move; remove the shape pool and the two-fortress note
- [x] 7.3 Restate the fairness constraint at lane granularity
- [x] 7.4 Update "Online play" and the trust model for per-step pairing
- [x] 7.5 Update the Layout tree — `shapes.js` is gone
- [x] 7.6 Run the full suite and update the test count quoted in the README
- [x] 7.8 Rewrite doc/game.md, the player-facing guide, for stepwise play:
      rules, worked round, strategy, the opponent policy, edge cases
- [ ] 7.7 Play a full solo match and a full online match end to end, confirming a
      refresh mid-step resumes on the same lane
