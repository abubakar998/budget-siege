## Purpose

Defines how the computer opponent decides what to commit to each lane, what it
is permitted to know when deciding, and how difficulty changes its play without
ever giving it an advantage the player cannot have.

## ADDED Requirements

### Requirement: The opponent never sees the player's current-lane commitment

When choosing its commitment for lane N, the opponent SHALL have access only to
the player's commitments to lanes 1 through N-1 of the current round and to
completed earlier rounds. The player's commitment to lane N SHALL NOT be
reachable by the opponent's decision, by any code path, at the moment it
chooses. This constraint SHALL be enforced structurally — by what the opponent
is given — rather than by convention.

#### Scenario: Earlier lanes are visible

- **WHEN** the opponent chooses its commitment for lane 4
- **THEN** it may use the player's lane 1, 2, and 3 commitments from this round

#### Scenario: The current lane is not visible

- **WHEN** the player has already committed to lane 4 and the opponent has not
- **THEN** the opponent's choice for lane 4 is made without that value being
  available to it

#### Scenario: The constraint holds regardless of commit order

- **WHEN** the player commits to a lane before the opponent does
- **THEN** the opponent's commitment for that lane is unchanged from what it
  would have been had the player not yet committed

### Requirement: The opponent plays under the same budget as the player

The opponent SHALL receive the same 100-point round budget as the player and
SHALL be bound by the same rule that a commitment cannot exceed its remaining
budget. Difficulty SHALL NOT alter the opponent's budget.

#### Scenario: The opponent cannot overspend

- **WHEN** the opponent has 15 points remaining and reaches the final lane
- **THEN** its commitment to that lane is at most 15

#### Scenario: Difficulty does not change the budget

- **WHEN** the opponent is set to the hardest difficulty
- **THEN** its round budget is still 100

### Requirement: The opponent always produces a legal commitment

For every lane step, the opponent SHALL produce a commitment that is an integer
from 0 to its remaining budget. It SHALL never stall, fail to commit, or produce
a value that the rules would reject.

#### Scenario: Exhausted budget still commits

- **WHEN** the opponent has 0 points remaining and a lane opens
- **THEN** it commits 0 and the lane resolves normally

### Requirement: Difficulty scales what the opponent knows and how sharply it reacts

Difficulty tiers SHALL differ in how much history the opponent draws on and how
strongly it reacts to the player's revealed commitments within the round, and
SHALL NOT differ in the resources available to it. At least three tiers SHALL be
offered, from one that plays loosely and wastes points to one that uses the
whole match as memory.

#### Scenario: The easiest tier plays loosely

- **WHEN** the opponent is on the easiest tier
- **THEN** it makes recognisable mistakes such as leaving points unspent or
  overcommitting a lane far beyond what winning it required

#### Scenario: The hardest tier uses the whole match

- **WHEN** the opponent is on the hardest tier and the match is in its sixth
  round
- **THEN** its decisions may draw on every completed round of the match

#### Scenario: Tiers differ only in decision-making

- **WHEN** any two tiers are compared
- **THEN** they differ in memory and reactivity only, and never in budget or in
  the rules they must obey

### Requirement: The opponent is not deterministic across rounds

The opponent SHALL NOT reduce to a fixed rule that the player can solve and then
beat indefinitely. Given identical visible circumstances on different rounds, it
SHALL be capable of committing different amounts.

#### Scenario: The same position does not force the same commitment

- **WHEN** the opponent faces the same lane, remaining budget, and revealed
  player commitments on two separate rounds
- **THEN** its commitment is not guaranteed to be identical

### Requirement: Opponent behaviour is reproducible under a seeded source of randomness

When supplied with a seeded source of randomness, the opponent's choices SHALL
be reproducible, so that its behaviour can be tested exactly.

#### Scenario: A seed reproduces a run

- **WHEN** two opponents on the same difficulty are given the same seed and the
  same sequence of player commitments
- **THEN** they produce identical commitments at every lane
