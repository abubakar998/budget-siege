## Purpose

Defines how a round of Budget Siege is played and decided: five lanes contested
one at a time, both sides drawing from a single round budget, and the lane tally
that settles the round and ultimately the match.

## ADDED Requirements

### Requirement: A round is contested as five sequential lane steps

A round SHALL consist of exactly five lane steps, contested in a fixed lane
order. Step N SHALL NOT open until step N-1 has resolved. The round SHALL end
after the fifth step resolves.

#### Scenario: Steps open in order

- **WHEN** a round begins
- **THEN** only lane 1 accepts a commitment, and lanes 2 through 5 are closed

#### Scenario: The next step opens on resolution

- **WHEN** lane 3 resolves
- **THEN** lane 4 opens for commitment and lanes 1 through 3 are closed to
  further commitment

#### Scenario: The round ends after the fifth step

- **WHEN** lane 5 resolves
- **THEN** no further lane accepts a commitment and the round outcome is
  determined

### Requirement: Each side draws from one budget across the whole round

Each side SHALL receive a budget of 100 points at the start of a round. A
commitment SHALL be an integer that is at least 0 and at most that side's
remaining budget, where remaining budget is 100 minus everything that side has
already committed this round. Points not committed by the end of the round SHALL
be discarded rather than carried into the next round.

#### Scenario: Remaining budget falls as lanes are contested

- **WHEN** a side has committed 30 to lane 1 and 25 to lane 2
- **THEN** its remaining budget is 45 and its lane 3 commitment may be any
  integer from 0 to 45

#### Scenario: A commitment above the remaining budget is rejected

- **WHEN** a side with 20 remaining attempts to commit 21 to a lane
- **THEN** the commitment is rejected and the step stays open

#### Scenario: Committing nothing is legal

- **WHEN** a side commits 0 to a lane
- **THEN** the commitment is accepted and the lane resolves normally

#### Scenario: Unspent budget is not carried over

- **WHEN** a round ends with a side having committed 80 of its 100 points
- **THEN** that side begins the next round with 100 points, not 120

### Requirement: A lane is decided by the higher commitment

A lane step SHALL resolve once both sides have committed to it. The side with
the strictly higher commitment SHALL take the lane. Equal commitments SHALL take
the lane for neither side, including 0 against 0.

#### Scenario: Higher commitment takes the lane

- **WHEN** the player commits 30 and the opponent commits 22 to the same lane
- **THEN** the player takes that lane

#### Scenario: Equal commitments take the lane for nobody

- **WHEN** both sides commit 25 to the same lane
- **THEN** neither side takes that lane

#### Scenario: Zero against zero is a tie, not a win

- **WHEN** both sides commit 0 to the same lane
- **THEN** neither side takes that lane

### Requirement: A resolved step reveals both commitments and both remaining budgets

When a lane step resolves, the system SHALL show both sides' commitments to that
lane, which side took it, and each side's remaining budget for the rest of the
round. This information SHALL remain visible for the rest of the round.

#### Scenario: Both numbers are shown on resolution

- **WHEN** lane 2 resolves with the player on 25 and the opponent on 40
- **THEN** both 25 and 40 are shown, along with the opponent taking the lane

#### Scenario: Remaining budgets are shown

- **WHEN** lane 2 resolves and the player has committed 55 in total
- **THEN** the player's remaining budget of 45 is shown alongside the
  opponent's remaining budget

#### Scenario: Earlier steps stay visible

- **WHEN** the player is deciding lane 4
- **THEN** the resolved results of lanes 1 through 3 remain on screen

### Requirement: The current step's commitments stay hidden until both are in

Neither side SHALL be able to observe the other's commitment to the lane
currently being contested before its own commitment for that lane is final. A
side that has committed and is waiting MAY be told that the other side has
committed, but SHALL NOT be told what.

#### Scenario: Waiting reveals nothing about the amount

- **WHEN** the opponent has committed to lane 3 and the player has not
- **THEN** the player is told the opponent has committed, and no amount is
  available to the player by any means

#### Scenario: A commitment cannot be revised

- **WHEN** a side has committed to a lane and that lane has not yet resolved
- **THEN** that commitment cannot be changed or withdrawn

### Requirement: The round outcome is decided by lane count

A side SHALL win the round by taking at least 3 of the 5 lanes. If neither side
takes 3 lanes, the round SHALL be a draw and count toward neither side's score.

#### Scenario: Three lanes wins the round

- **WHEN** a round ends with the player taking 3 lanes and the opponent 2
- **THEN** the player wins the round

#### Scenario: Ties can leave both sides short

- **WHEN** a round ends with the player taking 2 lanes, the opponent 2, and 1
  lane tied
- **THEN** the round is a draw and neither score changes

### Requirement: The match is won by five round wins

A match SHALL be won by the first side to reach 5 round wins. Drawn rounds SHALL
extend the match without changing either score.

#### Scenario: Fifth round win takes the match

- **WHEN** the player wins a round bringing their total to 5
- **THEN** the match is over and the player has won it

#### Scenario: A draw extends the match

- **WHEN** a round is drawn with the score at 4-4
- **THEN** the match continues at 4-4

### Requirement: Round resolution is deterministic given both sides' commitments

Given the same ten commitments, resolution SHALL always produce the same lane
winners, lane counts, and round outcome, with no dependence on randomness,
timing, or which side is asking. Two independent observers computing the round
from the same commitments SHALL NOT be able to disagree.

#### Scenario: Both online clients agree without a referee

- **WHEN** two clients each resolve the same round from the same ten
  commitments
- **THEN** both produce identical lane winners and the same round outcome

### Requirement: A completed round is recorded for later reading

Each completed round SHALL be recorded with both sides' five commitments in lane
order, the winner of each lane, and the round outcome. The record SHALL remain
available for the rest of the match.

#### Scenario: History survives the round

- **WHEN** a round completes
- **THEN** its five lane commitments per side and its outcome are available to
  display alongside every earlier round of the match
