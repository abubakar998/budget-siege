/**
 * Wiring: match state → board, history and summary.
 */
import { Match } from './match.js';
import { WINS_FOR_MATCH } from './rules.js';
import { createBoard } from './ui/board.js';
import { renderHistory } from './ui/history.js';
import { playReveal } from './ui/reveal.js';
import { hideSummary, renderSummary } from './ui/summary.js';

/** Development-only: `?debug=1` logs the shape the opponent played. */
const DEBUG = new URLSearchParams(location.search).has('debug');

const el = (id) => document.getElementById(id);
const ui = {
  lanes: el('lanes'),
  reserveValue: el('reserve-value'),
  committedValue: el('committed-value'),
  roundNumber: el('round-number'),
  phaseLabel: el('phase-label'),
  verdict: el('verdict'),
  tally: el('tally'),
  tallyPlayer: el('tally-player'),
  tallyAi: el('tally-ai'),
  scorePlayer: el('score-player'),
  scoreAi: el('score-ai'),
  scoreDraws: el('score-draws'),
  historyScroll: el('history-scroll'),
  difficulty: el('difficulty'),
  clear: el('clear'),
  lock: el('lock'),
  skip: el('skip'),
  next: el('next'),
  overlay: el('summary-overlay'),
};

const board = createBoard({
  root: ui.lanes,
  reserveValue: ui.reserveValue,
  committedValue: ui.committedValue,
});

/** @type {Match} */
let match;
/** @type {ReturnType<typeof playReveal> | null} */
let reveal = null;

const PHASE_LABEL = {
  allocating: 'Allocate',
  revealing: 'Revealing',
  resolved: 'Resolved',
  matchOver: 'Match over',
};

const VERDICT = {
  player: 'You take the round.',
  ai: 'The opponent takes the round.',
  draw: 'Draw — neither side reached three lanes.',
};

function startMatch() {
  reveal?.cancel();
  reveal = null;
  hideSummary(ui.overlay);
  match = new Match({ difficulty: ui.difficulty.value });
  startRound();
  syncScores();
  renderHistory(ui.historyScroll, match.rounds);
}

function startRound() {
  board.startAllocating();
  ui.roundNumber.textContent = String(match.roundNumber);
  ui.phaseLabel.textContent = PHASE_LABEL.allocating;
  ui.verdict.textContent = '';
  ui.verdict.className = 'verdict';
  ui.tally.hidden = true;
  ui.tallyPlayer.textContent = '0';
  ui.tallyAi.textContent = '0';
  showActions({ clear: true, lock: true, skip: false, next: false });
}

function lockIn() {
  if (match.phase !== 'allocating') return;

  const record = match.lockIn(board.values);
  if (DEBUG) {
    console.debug(
      `[round ${record.roundNumber}] opponent shape: ${record.aiShapeName}`,
      record.aiAlloc,
    );
  }

  board.lock();
  ui.phaseLabel.textContent = PHASE_LABEL.revealing;
  ui.tally.hidden = false;
  showActions({ clear: false, lock: false, skip: true, next: false });
  ui.skip.focus();

  let playerLanes = 0;
  let aiLanes = 0;

  reveal = playReveal({
    onLane: (index) => {
      board.revealLane(index, record);
      const winner = record.laneWinners[index];
      if (winner === 'player') ui.tallyPlayer.textContent = String(++playerLanes);
      if (winner === 'ai') ui.tallyAi.textContent = String(++aiLanes);
    },
    onDone: () => finishRound(record),
  });
}

function finishRound(record) {
  match.completeReveal();
  syncScores();
  renderHistory(ui.historyScroll, match.rounds);

  ui.verdict.textContent = `${VERDICT[record.outcome]} Lanes ${record.playerLanes}–${record.aiLanes}.`;
  ui.verdict.className = `verdict verdict--${record.outcome}`;
  ui.phaseLabel.textContent = PHASE_LABEL[match.phase];

  if (match.phase === 'matchOver') {
    showActions({ clear: false, lock: false, skip: false, next: false });
    renderSummary(ui.overlay, match, { onRematch: startMatch });
    return;
  }

  showActions({ clear: false, lock: false, skip: false, next: true });
  ui.next.focus();
}

function syncScores() {
  ui.scorePlayer.textContent = String(match.playerWins);
  ui.scoreAi.textContent = String(match.aiWins);
  ui.scoreDraws.textContent = String(match.draws);
  ui.scorePlayer.classList.toggle('is-match-point', match.playerWins === WINS_FOR_MATCH - 1);
  ui.scoreAi.classList.toggle('is-match-point', match.aiWins === WINS_FOR_MATCH - 1);
}

function showActions({ clear, lock, skip, next }) {
  ui.clear.hidden = !clear;
  ui.lock.hidden = !lock;
  ui.skip.hidden = !skip;
  ui.next.hidden = !next;
}

ui.clear.addEventListener('click', () => {
  board.clear();
  board.focusFirst();
});
ui.lock.addEventListener('click', lockIn);
ui.skip.addEventListener('click', () => reveal?.skip());
ui.next.addEventListener('click', () => {
  match.nextRound();
  startRound();
  board.focusFirst();
});
ui.difficulty.addEventListener('change', startMatch);

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;

  if (match.phase === 'allocating' && event.key === 'Enter') {
    event.preventDefault();
    lockIn();
    return;
  }

  // Any key skips the reveal, except keys the focused button already handles.
  if (match.phase === 'revealing' && reveal && !reveal.done) {
    if (event.key === 'Tab') return;
    event.preventDefault();
    reveal.skip();
  }
});

// A click anywhere on the board also skips the reveal.
document.querySelector('.board-panel').addEventListener('click', (event) => {
  if (match.phase !== 'revealing' || !reveal || reveal.done) return;
  if (event.target.closest('button')) return;
  reveal.skip();
});

startMatch();
document.body.dataset.booted = 'true';
