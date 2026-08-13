# Budget Siege — the game

Five lanes, contested one at a time. One hundred points to last all five.

This document is about *playing* — the rules, how the computer opponent thinks,
and how to read it. For running the project and how the code is arranged, see
the [README](../README.md).

---

## 1. The idea

Budget Siege is a **Colonel Blotto** game taken apart into five separate
showdowns. A round is not one decision, it is five, and they are not independent:
every point you spend winning lane 1 is a point you no longer have for lanes 2
through 5.

Between the lanes you are told everything. When a lane resolves you see exactly
what the opponent committed to it, and exactly how much each side has left. So
unlike a blind Blotto round, the information problem shrinks as the round runs —
and so does the room to manoeuvre.

That produces the shape of the game:

- **Lanes 1–2 are the real decisions.** Budgets are large, the read is cheap, and
  what you learn is worth more than what it costs.
- **Lane 3 is usually where the round is won**, because it is the last lane where
  both sides still have choices.
- **Lane 4 is mostly arithmetic.** By then both remaining budgets are public and
  the choice is usually forced.
- **Lane 5 is not a decision at all**, so the game plays it for you. Both sides
  commit everything and the larger pile takes it. Your last real choice is lane
  4 — and often it was lane 3.

This is deliberate, and it is discussed honestly in §9. The game is front-loaded
on purpose.

---

## 2. Rules

- Both sides get **100 points** at the start of each round.
- There are **5 lanes**, numbered 1–5, contested in that order.
- Lane N does not open until lane N−1 has resolved.
- Each side commits to the open lane in secret. Commitments are non-negative
  whole numbers, and **at most what that side has left**.
- On resolution, **the higher commitment takes the lane.**
- **Equal commitments take the lane for nobody** — including 0 against 0.
- Both commitments and both remaining budgets are then shown, and stay shown.
- Take **3 or more lanes** and you win the round.
- If ties leave both sides short of 3, the round is a **draw** and counts toward
  neither score.
- **Lane 5 is played for you.** Both sides commit everything they have left, and
  it resolves on its own — so the last lane goes to whoever has more remaining.
- Nothing carries over between rounds, which is why lane 5 costs nothing to
  spend and why no round can end with points unspent.
- A match is **first to 5 round wins**. Draws extend it.

### Terms

| Term | Meaning |
|---|---|
| Lane | One of the 5 contested positions, played in order |
| Commitment | The points you place on the lane currently open |
| Budget | The 100 points available at the start of each round |
| Remaining | Budget minus everything you have committed this round |
| Step | One lane opening, being committed to, and resolving |
| Round | Five steps, decided by lane count |
| Match | A sequence of rounds, first to 5 wins |

### A worked round

Both sides start on 100. Remaining budgets are after the lane resolves.

| Lane | You | Opponent | Takes it | You have | They have |
|---|---|---|---|---|---|
| 1 | 30 | 25 | **you** | 70 | 75 |
| 2 | 5 | 30 | opponent | 65 | 45 |
| 3 | 25 | 20 | **you** | 40 | 25 |
| 4 | 26 | 25 | **you** | 14 | 0 |
| 5 | 14 | 0 | **you** | 0 | 0 |

**You take the round 4–1.**

Lane 2 is the move worth studying. Conceding it for 5 points looked like a loss
and was the reason the round was won: it left you 20 points richer than the
opponent going into lane 3, and they never recovered. By lane 4 they had 25 left
and could not commit more than that, so 26 took the lane with nothing wasted —
and lane 5 was already over before it opened.

---

## 3. A step, step by step

1. **The lane opens.** Only that lane accepts input. Your remaining budget is on
   screen, and so is theirs.
2. **Commit.** A deliberate action — nothing commits by accident, and it cannot
   be revised once made.
3. **Resolve.** Both numbers appear, the lane is marked taken, lost or tied, and
   both budgets update. Press any key or click the board to move on.
4. **The next lane opens.** Or, after the fifth, the round is scored.

Steps 1–3 repeat for lanes 1 through 4. **Lane 5 skips step 2**: both sides
commit everything they have left and it resolves without being asked, because
there is no version of holding back that helps. You watch it rather than play
it.

The opponent's commitment for a lane is fixed **when that lane opens**, before
you touch a control, and held until you commit. What you type cannot influence
it. It does see what you committed to *earlier* lanes — that is the point of
playing them in order.

---

## 4. Controls

| Action | How |
|---|---|
| Coarse commitment | Drag the open lane's slider |
| Exact commitment | Type into its number field |
| Nudge by 1 | −/+ buttons, or arrow keys on the focused slider |
| Jump by 10 | Page Up / Page Down on the focused slider |
| Commit | <kbd>Enter</kbd>, or the button |
| Move past a resolved lane | Any key, or click the board |
| Return the lane to zero | Clear |

The slider's range is your **remaining** budget, not 100, so it shrinks as the
round runs. Every control clamps as you type; you can never commit points you no
longer have, and nothing is ever silently taken from a lane already played.

The whole game is playable by keyboard alone.

---

## 5. How to think about it

### Three lanes is the only goal

A round won 3–2 counts exactly the same as 5–0. Points spent beyond what a lane
needed are wasted, and points spent on a lane you lose are entirely wasted. The
question is never "how do I win this lane" but **"is this one of my three, and
what is the least it costs?"**

### Conceding is a move, not a failure

You have five lanes and need three, so you can give away two. Giving one away for
0 or 3 points, early, is the single strongest thing in the game: it converts a
lane you were going to lose anyway into a budget advantage for the lanes you
mean to take.

The opponent does this too. When it commits 0 or 2 to a lane, it has not
malfunctioned — it has decided this is one of the two it can afford to lose.

### Watch the score, not just the budget

What you need changes as the round runs, and it changes what your budget has to
do:

| After | Lane score | You need | Which means |
|---|---|---|---|
| Lane 2 | 2–0 up | 1 of 3 | You can concede twice. Probe cheaply, take whichever they abandon |
| Lane 2 | 1–1 | 2 of 3 | The normal case. Concede one, contest two |
| Lane 2 | 0–2 down | all 3 | Your remaining budget must beat theirs three times running |

That last row is the one to recognise early, and the budgets decide whether it is
worth playing. Note that a tie takes the lane for nobody, so when you need all
three you have to **beat** them three times — matching is losing.

- 0–2 down with 60 against their 55: still live. You can outspend them on every
  lane, though they can still steal one by loading it.
- 0–2 down with 30 against their 70: gone. They can beat 30 three times over.
  Commit 0 to all three and keep nothing — nothing carries over, and losing 0–5
  costs exactly what losing 2–3 costs.

### The endgame is arithmetic — use it

Because both remaining budgets are public, the last lanes can be *calculated*
rather than guessed:

- **On lane 5**, whoever has more left takes it. The game commits both sides'
  remaining budgets for you, so this is settled the moment lane 4 resolves —
  which means you should already know the answer while deciding lane 4.
- **On lane 4**, if you need lanes 4 and 5 both, you must beat them here *and*
  still have more than them afterwards. With 40 against their 25: commit 26 and
  you win lane 4 by one and lane 5 with 14 against 0.
- **Never commit more than they can afford.** If they have 12 left, 13 takes the
  lane. Committing 30 wins the same lane and throws 17 points away.

That last rule is worth internalising. The remaining-budget readout beside the
board is not decoration — it is the cap on what any lane can cost you.

### Reading the history table

Per-lane play moves most of the reading inside the round, but the table still
carries what a single round cannot show: **habits by lane position**.

- **A lane you always overcommit.** The prediction move (§6) keys on exactly
  this, so a column of similar numbers is a column the opponent will undercut.
- **A lane you always concede.** Equally exploitable — they take it for 1 point.
- **A lane with an absurd number on it.** 50-plus where 20 would have won means
  the other four lanes were underfunded to pay for it.
- **Your own row.** The match summary shows your average commitment per lane,
  which is where most players discover a habit they did not know they had.

---

## 6. The computer opponent

The opponent never computes a best response — Blotto has none, and a
deterministic opponent would be solved in a handful of rounds. Instead it reads
its own position and picks a *band*, then jitters inside it.

### What it looks at

Three things, every lane: how many lanes it still **needs** (3 minus what it has
taken), how many are **left** including this one, and what it has left to
**spend**.

| Its position | What it does |
|---|---|
| Round already decided — it has 3 lanes, or cannot reach 3 | Commits **0**. Points spent on a settled round are burnt |
| Needs every lane left | Spreads what it has across them, jittered. Taking this one outright and arriving at the next empty loses the round just as surely |
| Can afford to lose one | Weighs conceding against contesting. Sometimes concedes for 0–3 points, which is what keeps its budget for the lanes it means to take |

It never commits so much that a later lane cannot be contested at all — a point
per remaining lane is held back as a floor, not a strategy.

### The prediction move

On top of the position sits the read. It takes your **mean commitment for this
lane** across the match, caps it by **what you can still afford this round**, and
commits one point above that.

The cap is the sharp part. If you have historically put 40 on lane 4 but have
only 12 left this round, it commits 13 — not 40. It cannot be baited into
overspending by a habit you can no longer afford.

It needs at least three rounds of history before it can fire, and it fires on a
minority of lanes. Every lane would just make the opponent predictable in a
different way.

This is the move that punishes settling into a routine. If you commit roughly the
same amount to the same lane every round, it will find it.

### Difficulty

Difficulty scales **memory depth and how often it plays the read**, not
arithmetic. The opponent never gets a bigger budget, and never gets to break a
rule you have to follow.

| Tier | Memory | Prediction fires | Wasted points |
|---|---|---|---|
| **Casual** | None | Never | Sometimes dumps 15–30 more on a lane than taking it needed, starving the rest |
| **Standard** | Last 5 rounds | 1 lane in 3 | None |
| **Ruthless** | Whole match | 2 lanes in 3 | None |

Casual's mistake is visible on the board as it happens: an absurd number on a
lane that a fraction of it would have taken, leaving it short everywhere else.
It is the tier to learn the budget readout on.

Standard's five-round window keeps sliding, so a habit you broke early is
forgotten later. Ruthless never forgets.

Changing difficulty starts a new match.

---

## 7. Playing another person

Pick **Online**. One player opens a room and reads out the four-character code;
the other joins with it. Everything else — lanes, budgets, history, first to 5 —
is identical to solo play, except the opponent is named and is also guessing.

**Nobody can peek.** For every lane, the server holds the first commitment until
the second arrives. While you wait you are told only *that* your opponent has
committed, never what to; and if they commit first, your browser has been sent a
flag and nothing else. A round is five of these windows, and the guarantee holds
in all five. The lane resolves the instant the second commitment lands, on both
screens at once.

Lanes advance on their own. **Rounds** and rematches start only when both players
ask, so nobody is rushed off a result they are still reading.

If a connection drops, the seat is held and both players are told. Refreshing
rejoins the same seat **on the same lane**, including a commitment already made
to it. If someone leaves for good, the seat frees and the room waits for another
player. Empty rooms are cleaned up after ten minutes.

---

## 8. Edge cases

| Situation | What happens |
|---|---|
| You commit 0 to every lane | Legal. Every lane they contest goes to them; any lane they also left at 0 is a tie |
| Both sides commit the same to every lane | Every lane ties, the round is a draw |
| Ties leave it 2–2 | Draw. Neither side reached 3 |
| You spend all 100 on lane 1 | You take it, then have 0 for four lanes and lose the round 1–4 unless they also run dry |
| Both sides are out of budget | The remaining lanes are 0-against-0 ties, and the round is decided by the lanes already played |
| You reach lane 5 with nothing left | It commits 0 for you. They take it unless they are also empty, in which case it ties |
| The round is already decided before lane 5 | It is still played and still counts toward the lane score — 4–1 rather than 3–1 — but it cannot change who won |
| Long run of draws | The match simply continues; draws are counted separately |
| You try to exceed what you have left | The control clamps. Points are never taken from a lane already played |

---

## 9. Three design notes

**The endgame is knowingly thin, so the game stops pretending otherwise.** Full
reveal plus one shared budget means the last lane is settled before it opens:
both sides know both piles, neither gains from holding back, and the bigger pile
wins. Asking the player to drag a slider to its maximum and press Commit would be
asking them to confirm arithmetic, so lane 5 is played automatically instead. The
trade was made on purpose — a thin fifth lane is the price of the information
that makes lanes 1–3 interesting, and those are the lanes the player actually
plays. If it ever needs changing, the levers are to hide the amount and show only
the winner, to keep running totals private, or to allow a hidden reserve; any of
those would give lane 5 a decision back and the automation would come out.

**The history table is a smaller part of the game than it was.** When a whole
round revealed at once, reading tendencies across rounds *was* the game. Now most
of the reading happens inside the round, live. The table survives because it
still shows the one thing a single round cannot — which lane you always
overcommit and which you always abandon — and that is exactly what the prediction
move hunts for.

**The opponent is deliberately not smarter than this.** It would be easy to give
it a full game-tree search of the remaining lanes; the endgame is small enough to
solve exactly. That would make it *more* deterministic, not less, and a
deterministic Blotto opponent is one the player solves once and then beats
forever. Position-plus-jitter is already enough to be unbeatable by rote.
