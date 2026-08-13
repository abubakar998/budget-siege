/**
 * The history table.
 *
 * Lanes are contested one at a time now, so a round's story is mostly told as
 * it happens. What survives here is the shape across rounds: both sides aligned
 * by lane, so the columns can be scanned vertically for the habits that per-lane
 * play does not surface — which lane a side always overcommits, which it always
 * starves. It is never hidden behind a menu, and it shows the full match.
 */
import { LANE_COUNT, remainingBudget } from '../rules.js';

const outcomeText = (outcome, opponentLabel) =>
  outcome === 'player' ? 'You won' : outcome === 'ai' ? `${opponentLabel} won` : 'Draw';

/** Newest round first, so the round just played is always in view. */
export function renderHistory(container, rounds, { opponentLabel = 'Opponent' } = {}) {
  container.replaceChildren();

  if (rounds.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No rounds played yet.';
    container.append(empty);
    return;
  }

  const table = document.createElement('table');
  table.className = 'history-table';

  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  headRow.append(th('Round'), th('Side'));
  for (let lane = 0; lane < LANE_COUNT; lane++) headRow.append(th(`L${lane + 1}`, 'num'));
  headRow.append(th('Unspent', 'num'), th('Lanes', 'num'), th('Result'));
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const round of [...rounds].reverse()) {
    body.append(...roundRows(round, opponentLabel));
  }
  table.append(body);
  container.append(table);
}

function roundRows(round, opponentLabel) {
  const playerRow = document.createElement('tr');
  playerRow.className = `round-row round-row--player outcome-${round.outcome}`;

  const roundCell = document.createElement('th');
  roundCell.scope = 'rowgroup';
  roundCell.rowSpan = 2;
  roundCell.className = 'round-cell';
  roundCell.textContent = String(round.roundNumber);
  playerRow.append(roundCell, td('You', 'side side--player'));

  for (let lane = 0; lane < LANE_COUNT; lane++) {
    playerRow.append(laneCell(round.playerAlloc[lane], round.laneWinners[lane], 'player'));
  }
  playerRow.append(
    td(String(remainingBudget(round.playerAlloc)), 'num muted'),
    td(String(round.playerLanes), 'num strong'),
  );

  const resultCell = document.createElement('td');
  resultCell.rowSpan = 2;
  resultCell.className = `result result--${round.outcome}`;
  resultCell.textContent = outcomeText(round.outcome, opponentLabel);
  playerRow.append(resultCell);

  const aiRow = document.createElement('tr');
  aiRow.className = `round-row round-row--ai outcome-${round.outcome}`;
  aiRow.append(td(opponentLabel, 'side side--ai'));
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    aiRow.append(laneCell(round.aiAlloc[lane], round.laneWinners[lane], 'ai'));
  }
  aiRow.append(
    td(String(remainingBudget(round.aiAlloc)), 'num muted'),
    td(String(round.aiLanes), 'num strong'),
  );

  return [playerRow, aiRow];
}

function laneCell(value, winner, side) {
  const cell = td(String(value), 'num lane-cell');
  if (winner === 'tie') {
    cell.classList.add('lane-cell--tie');
    cell.title = 'Tied — neither side took this lane';
  } else if (winner === side) {
    cell.classList.add('lane-cell--won');
    cell.title = side === 'player' ? 'You took this lane' : 'Opponent took this lane';
  } else {
    cell.classList.add('lane-cell--lost');
  }
  return cell;
}

function th(text, className = '') {
  const cell = document.createElement('th');
  cell.scope = 'col';
  cell.textContent = text;
  if (className) cell.className = className;
  return cell;
}

function td(text, className = '') {
  const cell = document.createElement('td');
  cell.textContent = text;
  if (className) cell.className = className;
  return cell;
}
