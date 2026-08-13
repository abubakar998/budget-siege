# Budget Siege — the game

Five lanes. One hundred points. Both sides commit blind, then reveal together.

This document is about *playing* — the rules, how the computer opponent thinks,
and how to read it. For running the project and how the code is arranged, see
the [README](../README.md).

---

## 1. The idea

Budget Siege is a dressed-up **Colonel Blotto** game. Each round you divide a
fixed budget across five lanes without seeing what the other side is doing. The
allocations are revealed at the same time, each lane goes to whoever committed
more, and a majority of lanes wins the round.

The interesting part is that **there is no optimal allocation.** Every fixed way
of splitting 100 points loses badly to some counter-split. Spread evenly and you
lose to someone spreading slightly less evenly across four lanes. Concentrate and
you lose to someone who concedes your fortress and takes the other three cheaply.

So the game is not solvable arithmetic. It is reading tendencies — which is why
the match history sits beside the board and never goes away.

---

## 2. Rules

- Both sides get **100 points** each round.
- There are **5 lanes**, numbered 1–5, left to right.
- Each side allocates points across the lanes in secret. Allocations are
  non-negative whole numbers.
- You may leave points unspent. That is legal and sometimes correct.
- On reveal, each lane is compared on its own. **The higher commitment takes the
  lane.**
- **Equal commitments take the lane for nobody** — including 0 against 0.
- Take **3 or more lanes** and you win the round.
- If ties leave both sides short of 3, the round is a **draw** and counts toward
  neither score.
- A match is **first to 5 round wins**. Draws extend it.

### Terms

| Term | Meaning |
|---|---|
| Lane | One of the 5 contested positions |
| Allocation | The five numbers you commit, one per lane |
| Budget | The 100 points available each round |
| Committed | Points you have placed into lanes |
| Reserve | Budget minus committed — points held back |
| Round | One allocate-and-reveal cycle |
| Match | A sequence of rounds, first to 5 wins |

### A worked round

| | L1 | L2 | L3 | L4 | L5 | |
|---|---|---|---|---|---|---|
| **You** | 26 | 26 | 26 | 22 | 0 | 100 committed |
| **Opponent** | 25 | 25 | 25 | 25 | 0 | 100 committed |
| | **you** | **you** | **you** | opponent | tie | **You take the round, 3–1** |

Three lanes won by a single point each. The fourth is conceded by 3, and the
fifth is a 0–0 tie that neither side takes. Winning by one point costs exactly as
much as winning by fifty, which is the whole game in one line.

---

## 3. A round, step by step

1. **Allocate.** Distribute up to 100 points. Reserve is always on screen.
2. **Lock in.** A deliberate action — nothing commits by accident.
3. **Reveal.** Lanes resolve one at a time, left to right, about half a second
   apart, with the running lane count updating as they go. Press any key or click
   the board to skip. If your system asks for reduced motion, all five resolve at
   once.
4. **Resolve.** The round winner is declared, the score updates, the round is
   appended to the history.
5. **Continue.** Next round, or the match summary at 5 wins.

The opponent's allocation is fixed **before** you touch a control, and held until
reveal. There is no way for what you type to influence it, and no fake "thinking"
pause before the reveal.

---

## 4. Controls

| Action | How |
|---|---|
| Coarse allocation | Drag a lane slider |
| Exact allocation | Type into the lane's number field |
| Nudge by 1 | −/+ buttons, or arrow keys on a focused slider |
| Jump by 10 | Page Up / Page Down on a focused slider |
| Move between lanes | Tab |
| Lock in | <kbd>Enter</kbd>, or the button |
| Skip the reveal | Any key, or click the board |
| Return everything to reserve | Clear |

Every control clamps as you type, so a lane can never take points another lane
already holds and you can never exceed 100. Committing under 100 is never
blocked and never warned about.

The whole game is playable by keyboard alone.

---

## 5. How to think about it

### Winning three lanes is the only goal

Points spent beyond what a lane needed are wasted, and points spent on a lane you
lose are entirely wasted. A round won 3–2 counts exactly the same as 5–0. So the
real question every round is: **which three lanes am I trying to take, and how
little can I spend taking them?**

That is also why leaving reserve is a real strategy rather than a mistake. If you
can take three lanes with 70 points, the other 30 buy you nothing this round.

### Every shape has a counter

Because lanes are permuted, none of these apply *positionally* — you cannot
counter lane 1 specifically. What repeats is the **profile**: the shape of the
numbers once sorted. Recognising the profile is the skill.

| Profile you see | What beats it |
|---|---|
| Flat, ~20 everywhere | 25/25/25/25/0 — win four lanes by 5 each |
| Four lanes at ~25, one empty | 26/26/26/0/22 — undercut three by 1, take the empty lane |
| Three lanes at ~33, two empty | 35/34/0/0/31 — beat two by a hair, take an empty one |
| Two fortresses ~45, scraps elsewhere | 0/0/34/33/33 — concede both fortresses, take the other three |
| One lane at ~60 | 0/20/20/30/30 — concede it, win the remaining four |
| Graded 34/26/20/13/7 | 0/27/21/14/8 — outbid the bottom four and keep 30 in reserve |

The last row is worth staring at. Against a graded allocation you can win 4–1
while spending 70 points.

### Reading the history table

The table shows both sides lane by lane, newest round on top, so the columns can
be scanned vertically. Things worth looking for:

- **The profile, not the positions.** Sort each opponent row in your head. Two
  big numbers and three scraps is the same shape whether it lands on lanes 1–2 or
  4–5.
- **The reserve column.** A weak opponent leaves points unspent every round.
  That is 5–15 points you get for free.
- **A grossly oversized lane.** 50-plus in one lane usually means the other four
  are underfunded.
- **Numbers just above yours.** Three lanes sitting one or two points above what
  you *usually* commit, one lane holding a large leftover, and usually exactly one
  lane at 0 — that is the opponent modelling your habits. See §6.
- **Your own row.** The match summary shows your average commitment per lane at
  the end, which is where most players discover a habit they did not know they
  had.

---

## 6. The computer opponent

The opponent is built to be unpredictable but readable: patterns exist, so
spotting them feels earned, but no pattern survives long enough to be farmed.
It never computes a best response — Blotto has none, and a deterministic opponent
would be solved in a handful of rounds.

### The shape pool

It picks from eight shapes, held as *proportions* rather than fixed numbers.

| Shape | Proportions | Character |
|---|---|---|
| Even spread | 20/20/20/20/20 | Safe, loses to thin-and-wide |
| Thin-and-wide | 25/25/25/25/0 | Beats even spreads 4–1 |
| Tripod | 34/33/33/0/0 | Minimum viable win, fragile |
| Two-fortress | 45/45/5/5/0 | Structurally a losing shape |
| Sniper | 60/15/15/5/5 | Owns one lane, concedes the round |
| Feint | 40/40/18/1/1 | Two fortresses plus a cheap third lane |
| Ladder | 34/26/20/13/7 | Graded, hard to read |
| Barbell | 35/10/10/10/35 | Strong edges, soft middle |

Two-fortress usually loses, and it is in the pool deliberately. An opponent that
never plays a losing shape has a smaller effective pool than it appears to, and
reads as a generator producing correct answers rather than as someone making
choices.

### Why the same shape never looks the same twice

Each time a shape is played it is scaled to the budget, **jittered** by up to ±4
points per lane, trimmed if that overspends (largest lanes first), and then
**permuted** onto random physical lanes. Tripod might arrive as 0/31/0/36/33 one
round and 35/0/0/32/31 the next.

This is the intended level of readability: you learn to recognise shapes, not
allocations.

### It adapts

Every shape starts equally likely. After each round the shape just played is
weighted up if it won (×1.3), down if it lost (×0.8), and left alone on a draw.
Two corrections keep it honest: no shape's weight can fall below 15% of its
starting value, so nothing ever drops out of the pool permanently; and the
weights are renormalised so the overall spread does not drift as the match runs
long.

Beat a shape repeatedly and you will see less of it. You will never stop seeing
it entirely.

### The modelling move

One move is not from the pool at all. It tracks your **mean commitment per lane**
across the match, then commits one point above that mean in three lanes chosen at
random and dumps everything left into a fourth. If your habits are too expensive
to undercut that way, it targets the three lanes you starve instead.

It needs at least three rounds of history before it can fire, and it only fires
on a minority of rounds — every round would just make the opponent predictable in
a different way.

This is the move that punishes settling into a routine. If you commit roughly the
same amounts every round, it will find them.

### Difficulty

Difficulty scales **memory depth, not arithmetic**. The opponent never gets a
bigger budget.

| Tier | Shape selection | Adaptation | Modelling move | Wasted points |
|---|---|---|---|---|
| **Casual** | Uniform random | None | Never | Holds 5–15 back, and overstuffs one lane by 20–30 taken from the others |
| **Standard** | Weighted | Last 5 rounds | 1 round in 5 | None |
| **Ruthless** | Weighted | Whole match | 1 round in 3 | None |

Casual's two mistakes are both visible in the history table — the reserve column
and one oversized lane — which makes it the tier to learn to read the table on.
Standard's five-round memory window keeps sliding, so a shape you punished early
is fully rehabilitated later. Ruthless never forgets.

Changing difficulty starts a new match, since carrying learned weights across
would make the new tier behave like the old one for several rounds.

---

## 7. Playing another person

Pick **Online**. One player opens a room and reads out the four-character code;
the other joins with it. Everything else — lanes, reveal, history, first to 5 —
is identical to solo play, except the opponent is named and is also guessing.

**Nobody can peek.** The server holds each allocation until both have arrived.
While you wait you are told only *that* your opponent has committed, never what
to; and if they commit first, your browser has been sent a flag and nothing else.
The round reveals the instant the second allocation lands, on both screens at
once.

Rounds advance and rematches start only when **both** players ask, so nobody is
rushed off a result they are still reading.

If a connection drops, the seat is held and both players are told. Refreshing
rejoins the same seat mid-match, including an allocation already committed that
round. If someone leaves for good, the seat frees and the room waits for another
player. Empty rooms are cleaned up after ten minutes.

---

## 8. Edge cases

| Situation | What happens |
|---|---|
| You commit nothing | Legal. Every lane the opponent contests goes to them; any lane they also left at 0 is a tie |
| Both sides allocate identically | Every lane ties, the round is a draw |
| Ties leave it 2–2 | Draw. Neither side reached 3 |
| Long run of draws | The match simply continues; draws are counted separately |
| A very long match | The history scrolls; nothing is truncated |
| You try to exceed 100 | The control clamps to what is available. Points are never silently taken from another lane |

---

## 9. Two design notes

**The history table is not a nice-to-have.** Against a person, reading patterns
*is* the game. Against a computer, a player who cannot see the history concludes
the opponent is random, decides the game is a coin flip, and stops. The table is
what converts "random opponent" into "opponent with tendencies", so it stays on
screen next to the board rather than behind a menu.

**The opponent is deliberately not smarter than this.** Jitter, permutation and a
shifting weight distribution are already enough to be unbeatable by rote. Any
additional cleverness would make it *more* deterministic, not less — and a
deterministic Blotto opponent is one the player solves once and then beats
forever.
