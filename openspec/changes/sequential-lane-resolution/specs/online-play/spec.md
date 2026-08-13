## Purpose

Defines two-player rooms over the sequential round: how the server pairs and
releases per-lane commitments so neither player can read the other's numbers
early, and how a match survives refreshes, blips, and departures mid-round.

## ADDED Requirements

### Requirement: The server holds each lane's commitments until both have arrived

For every lane step, the server SHALL accept each side's commitment and withhold
it until both sides have committed to that same step. Only when both are in
SHALL it release the pair to both players. A lane step SHALL be paired
independently of every other step, five times per round.

#### Scenario: The first commitment is held

- **WHEN** one player commits to lane 2 and the other has not
- **THEN** the server retains that commitment and sends nothing about its value
  to the other player

#### Scenario: The pair releases on the second commitment

- **WHEN** the second player commits to lane 2
- **THEN** both players are sent both commitments for lane 2 at that moment

#### Scenario: Steps pair independently

- **WHEN** lane 2 has resolved and lane 3 is open
- **THEN** lane 3 requires its own pair of commitments before anything about it
  is released

### Requirement: A waiting player learns only that the other has committed

While a lane step is unpaired, the server SHALL NOT transmit the committed
value, or anything from which it could be derived, to the player who has not yet
committed. It MAY transmit the fact that a commitment exists.

#### Scenario: Nothing readable is sent ahead of time

- **WHEN** the opponent has committed to the open lane and this player has not
- **THEN** this player's client has received a flag only, and the opponent's
  amount is not present in any message it has been sent

#### Scenario: The waiting player is told someone is waiting

- **WHEN** the opponent commits first
- **THEN** this player is shown that the opponent has committed, without an
  amount

### Requirement: Commitments are validated against the room's current step

The server SHALL reject a commitment that does not name the lane step currently
in play, that exceeds the submitting side's remaining budget for the round, that
is not a non-negative integer, or that duplicates a commitment that side has
already made for that step.

#### Scenario: A stale step is rejected

- **WHEN** a client submits a commitment for lane 2 while lane 4 is in play
- **THEN** the server rejects it and the room's state is unchanged

#### Scenario: Overspending is rejected

- **WHEN** a client submits a commitment larger than its remaining round budget
- **THEN** the server rejects it and the step stays open for that side

#### Scenario: Double commitment is rejected

- **WHEN** a client submits a second commitment for a step it has already
  committed to
- **THEN** the server rejects it and the first commitment stands

### Requirement: The server does not decide lanes, rounds, or matches

The server SHALL act only as a relay that pairs and releases commitments. It
SHALL NOT compute which side took a lane, the round outcome, or the match
result. Each client SHALL derive those from the released commitments.

#### Scenario: Clients agree without being told

- **WHEN** both clients have received the same five pairs of commitments
- **THEN** each independently derives the same lane winners and the same round
  outcome, having been sent no verdict

### Requirement: A reconnecting player resumes at the exact step

Room state sent to a reconnecting player SHALL be sufficient to restore the
match at the lane step in play, including every resolved step of the current
round, that player's own commitment to the open step if it made one, and
whether the opponent has committed to the open step. It SHALL NOT include the
opponent's unreleased commitment.

#### Scenario: Refresh restores the open step

- **WHEN** a player refreshes the browser while lane 3 is open
- **THEN** they return to lane 3 with lanes 1 and 2 shown as already resolved

#### Scenario: An own commitment survives a refresh

- **WHEN** a player has committed to lane 3 and then refreshes
- **THEN** they return still committed to lane 3, and cannot commit again

#### Scenario: Reconnect does not leak the pending commitment

- **WHEN** a player reconnects while the opponent has committed to the open
  step and they have not
- **THEN** the state they receive carries a flag that the opponent has
  committed, and not the amount

#### Scenario: A dropped connection rebuilds the match

- **WHEN** a connection drops and re-establishes mid-round
- **THEN** the match is rebuilt from the room's record of resolved steps and
  rounds, with the same score as before the drop

### Requirement: A seat is held through disconnection and freed on departure

When a player disconnects without leaving, both sides SHALL be told, the seat
SHALL be held, and play SHALL resume if that player returns. When a player
leaves deliberately, the seat SHALL be freed for someone else.

#### Scenario: Disconnection holds the seat

- **WHEN** a player's connection drops mid-round
- **THEN** the other player is told, and the seat is still reserved

#### Scenario: Leaving frees the seat

- **WHEN** a player leaves the room
- **THEN** the other player is told and the room accepts a new player into that
  seat

#### Scenario: An empty room is reclaimed

- **WHEN** a room has had nobody connected to it for the configured idle period
- **THEN** the room is discarded

### Requirement: Advancing past a completed round requires both players

Starting the next round and starting a rematch SHALL each require both players
to ask. Neither SHALL happen on one player's request alone.

#### Scenario: One request is not enough

- **WHEN** one player asks for the next round after a round completes
- **THEN** the round does not advance, and the other player is shown that a
  request is waiting

#### Scenario: Both requests advance the round

- **WHEN** the second player also asks for the next round
- **THEN** a new round begins at lane 1 for both players

#### Scenario: Lane steps do not wait for acknowledgement

- **WHEN** a lane step within a round resolves
- **THEN** the next lane opens without either player having to ask
