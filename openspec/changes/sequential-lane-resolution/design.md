## Context

See [proposal.md](proposal.md) — Why. The constraints that shape the approach:

- **`resolveRound` is pure, and online correctness depends on it.** The server
  never decides anything; both clients derive the round from the same
  commitments. Any resolution logic added here must stay pure and
  randomness-free or the two clients can disagree.
- **The fairness constraint is currently structural, not promised.** `ai.js`
  receives only completed-round history, and `Match#lockIn` never asks the
  opponent for anything. The redesign must reproduce that property at lane
  granularity rather than weaken it to a comment.
- **Zero dependencies, no build step, no database.** Rooms are in-memory and
  ephemeral; `node:test` with a seeded PRNG is the whole test story.
- **The opponent's variety comes entirely from `shapes.js`**, which this change
  retires. Something has to replace it or the opponent becomes a fixed rule the
  player solves in three rounds.

## Goals / Non-Goals

**Goals:**

- One shared budget drawn down across five steps, with resolution still pure.
- The fairness constraint restated per lane and enforced by what the opponent is
  handed, testable by structure and not just by behaviour.
- A round record shape close enough to today's that the history table and
  summary survive largely intact.
- An opponent with genuine per-lane variety and a must-win endgame that plays
  the arithmetic correctly.

**Non-Goals:**

- Keeping the simultaneous mode available in any form.
- Hidden information beyond the current lane — resolved lanes and both remaining
  budgets are fully public by decision, not oversight.
- Defending against a malicious server operator. The threat model stays "a
  cheating player", as today.
- Randomising which lane is contested at each step. Lane order is fixed 1–5.

## Decisions

### Keep the round record indexed by lane, not by step

Because lane order is fixed, step N *is* lane N. The completed-round record can
therefore keep today's shape — `playerAlloc[5]`, `aiAlloc[5]`, `laneWinners[5]`,
`playerLanes`, `aiLanes`, `outcome` — with commitments landing in it one at a
time instead of all at once.

*Why:* `history.js`, `summary.js`, and `laneMeans` keep working unchanged, and
the match history stays comparable across the change. *Alternative considered:*
a `steps: [{lane, player, opponent, winner}]` array, which is more faithful to
the new flow but rewrites every consumer for information the fixed lane order
already implies. Rejected as churn. If lane order is ever randomised, that
decision reverses and the step array becomes necessary.

### Split resolution into a lane primitive and a round tally

`rules.js` gains `resolveLane(a, b)` returning `'player' | 'ai' | 'tie'` and
`tallyRound(laneWinners)` returning `{ playerLanes, aiLanes, outcome }`.
`resolveRound(playerAlloc, aiAlloc)` stays, reimplemented as a composition of
the two.

*Why:* the live game needs the lane primitive; tests and online replay-from-log
need the whole-round form; keeping both means one definition of "who took this
lane" rather than two that can drift. Budget validation moves from
"sum ≤ 100" to a per-commitment `isValidCommitment(amount, remaining)`, with the
whole-round check retained for validating a replayed log.

### The opponent commits to lane N when lane N opens, before the player does

`Match` asks the opponent source for its lane-N commitment at the moment lane N
opens, holds it, and compares only when the player commits.

*Why:* this is exactly today's ordering, moved from round granularity to lane
granularity — the opponent's number exists before the player can influence it,
so there is no code path by which the player's current-lane commitment reaches
the decision. *Alternative considered:* asking the opponent after the player
commits and trusting it not to look. Rejected — that is precisely the promise
the current design refuses to make.

The source contract changes from `beginRound(playerHistory) → allocation` to:

```
chooseLane({ lane, remaining, opponentRevealed, playerRevealed, rounds }) → number
```

`playerRevealed` holds the player's commitments to lanes 1..N-1 only. The
current lane's value is absent from the argument object rather than present and
ignored — the structural test asserts the shape, as the existing fairness test
does today.

### Replace the shape pool with a budget-state policy

The opponent decides from `lanesNeeded` (3 minus lanes it has taken),
`lanesLeft` (including this one), and its remaining budget:

- **Round already lost** (`lanesNeeded > lanesLeft`): commit 0. Points spent on
  a decided round are wasted.
- **Must win out** (`lanesNeeded === lanesLeft`): spread the remaining budget
  across the lanes left, jittered, since conceding any of them loses the round.
- **Slack available** (`lanesNeeded < lanesLeft`): choose between conceding the
  lane cheaply and contesting it, weighted by how much budget is left per lane
  still to play.

On top of that sits a **prediction move**, the per-lane descendant of the
modelling move: estimate the player's commitment for this lane from their
remaining budget and their per-lane means across the match, and commit one
above it when affordable. Tier controls how often it fires and how much history
it draws on — `casual` never, and also wastes points; `standard` sometimes, over
recent rounds; `ruthless` often, over the whole match.

*Why:* it keeps difficulty scaling memory and reactivity rather than resources,
preserves the "punish a settled habit" idea that the modelling move provided,
and derives variety from jitter and weighted choice rather than from a pool of
forms that no longer decomposes. *Alternative considered:* decomposing each
shape into a per-lane schedule and revealing it stepwise. Rejected — that is the
"locked at round start" design the sequential-reactive choice explicitly ruled
out, wearing a different hat.

### The match state machine gains a step axis, not a second machine

Phases become `committing → waitingStep → revealingStep`, looping five times,
then `roundResolved → matchOver`. Round-level state (scores, history) is
untouched by the loop.

*Why:* one machine with a `step` field keeps round and match logic in one place;
a nested per-round machine would duplicate the reveal/skip handling that
`reveal.js` already owns.

### Online: a step index on the existing pairing mechanism

The room's `pending: [null, null]` becomes per-step and is joined by
`step` and `spent: [0, 0]`. `POST /allocate` becomes `POST /commit` with
`{ round, step, amount }`; the server rejects a wrong step, a repeat commitment,
or an amount above that seat's remaining budget — the last is new, because the
server previously validated a whole allocation and now must track the draw-down
itself. `reveal` becomes `step-revealed` with a step index, plus a
`round-complete` event when the fifth step resolves.

*Why:* the hold-until-both-arrive mechanism is already the right one and is the
thing that makes the game honest; it needs a step index, not a redesign. Step
advance is automatic — only round advance and rematch keep their both-must-ask
acknowledgement, since only those sit on a result someone might still be
reading.

*Rejected:* having the server resolve each lane and broadcast the winner. It
would be less code, but it makes the server authoritative over outcomes and
throws away the property that two pure clients cannot disagree.

## Risks / Trade-offs

**The last lane is not a decision** → By lane 5 both remaining budgets are
public and neither side gains from holding back, so the larger remaining budget
takes the lane; lane 4 is heavily constrained for the same reason. This follows
from full reveal plus a shared budget and is not fixable within those two
choices. The design keeps three levers within reach if it plays badly: reveal
the lane winner but not the amount, keep each side's *total spent* private while
showing per-lane amounts, or let a side hold a hidden reserve that is never
shown. Each is a spec change, so none is taken here — but none is designed out.

**The opponent is a new algorithm with no play history** → The shape pool was
tuned; this policy is not. Mitigate by keeping the tier structure and the
seeded PRNG so behaviour is reproducible, and by writing the same class of
tests the pool had — never overspends, never stalls, differs across tiers, is
not identical in identical positions.

**Rounds get five times as many interactions** → A first-to-5 match that was
~9 decisions becomes ~45. This may make matches drag. `WINS_FOR_MATCH` is
already a constant and is the obvious tuning knob; no code change is needed to
try 3.

**Losing the shape pool weakens the history table** → Reading tendencies across
rounds was the point of the table, and per-lane play moves the reading inside
the round. The table stays useful for per-lane habits (which lanes you
overcommit), which is what the prediction move keys on, but it is a smaller
part of the game now.

**Five times the round-trips online** → Five pairing windows per round means
five chances to disconnect mid-step. Mitigated by making room state
step-complete (§ `online-play` reconnect requirements) so a reconnect restores
the open step exactly rather than restarting the round.

**Reduced motion** → `prefers-reduced-motion` currently resolves all five lanes
at once with no transitions. It cannot skip the steps now, since each is a
decision; it degrades to no transition per step instead.

## Migration Plan

There is no persisted state and no schema — rooms are in-memory, and
`sessionStorage` holds only `{code, token, seat, name}`, none of which changes.
Migration is therefore just deployment:

1. Land the change; restart the server. In-flight rooms are lost, which is
   already true of any restart.
2. A stale browser tab running the old client will `POST /allocate`, which no
   longer exists, and get a 404. Return a clear "reload the page" error rather
   than a bare 404 so the failure is self-explaining.
3. Rollback is `git revert` plus a restart — no data to migrate back.

## Open Questions

- Tier tuning constants (jitter width, how often the prediction move fires,
  concede-vs-contest weighting) are placeholders until the opponent can be
  played. These change numbers in `ai.js` only — not the specs, the approach, or
  the task breakdown.
- Whether a resolved lane should stay expanded or collapse to a compact result
  chip once the next lane opens. A layout question, answerable when five
  resolved lanes plus one active lane are on screen together.
