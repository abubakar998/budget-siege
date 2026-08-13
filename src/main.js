/**
 * Wiring: match state → board, history, summary — for a solo match against the
 * computer or an online match against another person in a room.
 */
import { Match, networkSource } from './match.js';
import { WINS_FOR_MATCH } from './rules.js';
import { OnlineSession } from './net/session.js';
import { createBoard } from './ui/board.js';
import { renderHistory } from './ui/history.js';
import { playReveal } from './ui/reveal.js';
import { hideSummary, renderSummary, setSummaryStatus } from './ui/summary.js';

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
  netStatus: el('net-status'),
  tally: el('tally'),
  tallyPlayer: el('tally-player'),
  tallyAi: el('tally-ai'),
  tallyAiLabel: document.querySelector('.tally-side--ai .tally-label'),
  scorePlayer: el('score-player'),
  scoreAi: el('score-ai'),
  scoreAiLabel: el('score-ai-label'),
  scoreDraws: el('score-draws'),
  historyScroll: el('history-scroll'),
  historyPanel: el('history-panel'),
  boardPanel: el('board-panel'),
  difficulty: el('difficulty'),
  difficultyBlock: el('difficulty-block'),
  clear: el('clear'),
  lock: el('lock'),
  skip: el('skip'),
  next: el('next'),
  overlay: el('summary-overlay'),
  // Online
  modeSolo: el('mode-solo'),
  modeOnline: el('mode-online'),
  lobby: el('lobby'),
  lobbyError: el('lobby-error'),
  createForm: el('create-form'),
  createName: el('create-name'),
  joinForm: el('join-form'),
  joinName: el('join-name'),
  joinCode: el('join-code'),
  roomCard: el('room-card'),
  roomCode: el('room-code'),
  roomHint: el('room-hint'),
  copyCode: el('copy-code'),
  roomTag: el('room-tag'),
  roomTagCode: el('room-tag-code'),
  leaveRoom: el('leave-room'),
};

const board = createBoard({
  root: ui.lanes,
  reserveValue: ui.reserveValue,
  committedValue: ui.committedValue,
});

/** @type {Match | null} */
let match = null;
/** @type {OnlineSession | null} */
let session = null;
/** @type {ReturnType<typeof playReveal> | null} */
let reveal = null;
let mode = 'solo';
let awaitingRematch = false;

const PHASE_LABEL = {
  allocating: 'Allocate',
  waiting: 'Committed',
  revealing: 'Revealing',
  resolved: 'Resolved',
  matchOver: 'Match over',
};

const opponentLabel = () => match?.opponentName ?? 'Opponent';

/* ------------------------------------------------------------------- views */

function showLobby() {
  ui.lobby.hidden = false;
  ui.boardPanel.hidden = true;
  ui.historyPanel.hidden = true;
  hideSummary(ui.overlay);
}

function showBoard() {
  ui.lobby.hidden = true;
  ui.boardPanel.hidden = false;
  ui.historyPanel.hidden = false;
}

function setOpponentLabel(name) {
  board.setOpponentLabel(name);
  ui.scoreAiLabel.textContent = name;
  ui.tallyAiLabel.textContent = name;
}

function netStatus(text) {
  ui.netStatus.textContent = text ?? '';
  ui.netStatus.hidden = !text;
}

function lobbyError(text) {
  ui.lobbyError.textContent = text ?? '';
  ui.lobbyError.hidden = !text;
}

/* ------------------------------------------------------------- round cycle */

function enterMatch(newMatch) {
  match = newMatch;
  setOpponentLabel(match.opponentName);
  showBoard();
  startRound();
  syncScores();
  renderHistoryPanel();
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
  netStatus(null);
  showActions({ clear: true, lock: true, skip: false, next: false });
}

async function lockIn() {
  if (!match || match.phase !== 'allocating') return;

  const allocation = board.values;
  const round = match.roundNumber;
  const record = match.lockIn(allocation);
  board.lock();

  if (record) {
    beginReveal(record);
    return;
  }

  // Online: committed, but the other side has not. The server holds this
  // allocation until theirs arrives.
  ui.phaseLabel.textContent = PHASE_LABEL.waiting;
  showActions({ clear: false, lock: false, skip: false, next: false });
  netStatus(`Committed. Waiting for ${opponentLabel()}…`);

  try {
    await session.allocate(round, allocation);
  } catch (error) {
    netStatus(`Could not send your allocation: ${error.message}`);
  }
}

function beginReveal(record) {
  if (DEBUG && record.aiShapeName) {
    console.debug(
      `[round ${record.roundNumber}] opponent shape: ${record.aiShapeName}`,
      record.aiAlloc,
    );
  }

  board.lock();
  ui.phaseLabel.textContent = PHASE_LABEL.revealing;
  ui.tally.hidden = false;
  netStatus(null);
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
  renderHistoryPanel();

  const outcome =
    record.outcome === 'player'
      ? 'You take the round.'
      : record.outcome === 'ai'
        ? `${opponentLabel()} takes the round.`
        : 'Draw — neither side reached three lanes.';
  ui.verdict.textContent = `${outcome} Lanes ${record.playerLanes}–${record.aiLanes}.`;
  ui.verdict.className = `verdict verdict--${record.outcome}`;
  ui.phaseLabel.textContent = PHASE_LABEL[match.phase];

  if (match.phase === 'matchOver') {
    showActions({ clear: false, lock: false, skip: false, next: false });
    awaitingRematch = false;
    renderSummary(ui.overlay, match, { onRematch: handleRematch });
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

function renderHistoryPanel() {
  renderHistory(ui.historyScroll, match.rounds, { opponentLabel: opponentLabel() });
}

function showActions({ clear, lock, skip, next }) {
  ui.clear.hidden = !clear;
  ui.lock.hidden = !lock;
  ui.skip.hidden = !skip;
  ui.next.hidden = !next;
}

function handleRematch(button) {
  if (mode === 'solo') {
    startSolo();
    return;
  }
  awaitingRematch = true;
  button.disabled = true;
  button.textContent = 'Ready';
  setSummaryStatus(ui.overlay, `Waiting for ${opponentLabel()} to accept…`);
  session?.requestRematch().catch((error) => setSummaryStatus(ui.overlay, error.message));
}

/* --------------------------------------------------------------- solo mode */

function startSolo() {
  reveal?.cancel();
  reveal = null;
  hideSummary(ui.overlay);
  enterMatch(new Match({ difficulty: ui.difficulty.value }));
}

/* ------------------------------------------------------------- online mode */

function attachSession(newSession) {
  session = newSession;
  session.remember();
  ui.roomTagCode.textContent = session.code;
  ui.roomTag.hidden = false;
  ui.roomCode.textContent = session.code;
  ui.roomCard.hidden = false;

  session
    .on('hello', onHello)
    .on('opponent', onOpponentChange)
    .on('locked', (detail) => {
      if (match?.phase === 'allocating') netStatus(`${detail.name} has committed. You have not.`);
    })
    .on('reveal', onReveal)
    .on('round', () => {
      if (!match) return;
      if (match.phase === 'resolved') match.nextRound();
      startRound();
      board.focusFirst();
    })
    .on('rematch', () => {
      awaitingRematch = false;
      hideSummary(ui.overlay);
      enterMatch(newOnlineMatch());
    })
    .on('next-requested', (detail) => netStatus(`${detail.name} is ready for the next round.`))
    .on('rematch-requested', (detail) => {
      if (!ui.overlay.hidden) setSummaryStatus(ui.overlay, `${detail.name} wants a rematch.`);
    })
    .on('closed', (detail) => returnToLobby(detail.reason))
    .on('offline', () => netStatus('Connection lost — reconnecting…'))
    .connect();
}

const newOnlineMatch = () =>
  new Match({
    source: networkSource({ code: session.code, opponentName: session.opponentName }),
  });

/**
 * The room's view of the world, sent on every (re)connect. Rebuilding the match
 * from the round log is what lets a refresh or a dropped connection rejoin a
 * game in progress.
 */
function onHello(detail) {
  ui.roomCode.textContent = detail.code;
  ui.roomTagCode.textContent = detail.code;

  if (!detail.opponent) {
    match = null;
    showLobby();
    ui.roomCard.hidden = false;
    ui.roomHint.textContent =
      'Waiting for someone to join. Send them the code — they pick “Online”, then “Join”.';
    return;
  }

  const alreadyCurrent =
    match &&
    match.rounds.length === detail.history.length &&
    !(detail.mine && match.phase === 'allocating');
  if (alreadyCurrent) {
    setOpponentLabel(session.opponentName);
    renderHistoryPanel();
    return;
  }

  reveal?.cancel();
  reveal = null;

  const rebuilt = newOnlineMatch();
  for (const entry of detail.history) {
    rebuilt.lockIn(entry.mine);
    rebuilt.receiveOpponentAllocation(entry.theirs);
    rebuilt.completeReveal();
    if (!rebuilt.isOver) rebuilt.nextRound();
  }

  hideSummary(ui.overlay);
  enterMatch(rebuilt);

  if (rebuilt.isOver) {
    showActions({ clear: false, lock: false, skip: false, next: false });
    renderSummary(ui.overlay, rebuilt, { onRematch: handleRematch });
    return;
  }

  if (detail.mine) {
    // We had already committed this round before the connection dropped.
    match.lockIn(detail.mine);
    board.lock();
    ui.phaseLabel.textContent = PHASE_LABEL.waiting;
    showActions({ clear: false, lock: false, skip: false, next: false });
    netStatus(`Committed. Waiting for ${opponentLabel()}…`);
  } else if (detail.opponentLocked) {
    netStatus(`${session.opponentName} has committed. You have not.`);
  }
}

function onOpponentChange(detail) {
  setOpponentLabel(session.opponentName);
  if (match) renderHistoryPanel();

  if (detail.left) {
    match = null;
    showLobby();
    ui.roomHint.textContent = `${detail.name} left the room. Waiting for another player…`;
    return;
  }
  if (!detail.connected) {
    netStatus(`${detail.name} disconnected — waiting for them to come back…`);
    return;
  }

  netStatus(null);
  if (!match) enterMatch(newOnlineMatch());
}

function onReveal(detail) {
  if (!match) return;
  if (match.phase !== 'waiting') {
    // Out of step with the room; the next hello will resynchronise us.
    console.warn(`Ignoring reveal received during phase "${match.phase}"`);
    return;
  }
  beginReveal(match.receiveOpponentAllocation(detail.theirs));
}

async function goOnline() {
  const restored = OnlineSession.restore();
  if (restored) {
    attachSession(restored);
    return;
  }
  session = null;
  match = null;
  ui.roomCard.hidden = true;
  ui.roomTag.hidden = true;
  showLobby();
  lobbyError(null);
}

function returnToLobby(message) {
  session?.close();
  OnlineSession.forget();
  session = null;
  match = null;
  reveal?.cancel();
  reveal = null;
  ui.roomTag.hidden = true;
  ui.roomCard.hidden = true;
  showLobby();
  lobbyError(message ?? null);
}

/* ----------------------------------------------------------------- wiring */

function setMode(next) {
  if (next === mode) return;
  mode = next;
  reveal?.cancel();
  reveal = null;

  ui.modeSolo.classList.toggle('is-active', next === 'solo');
  ui.modeOnline.classList.toggle('is-active', next === 'online');
  ui.modeSolo.setAttribute('aria-pressed', String(next === 'solo'));
  ui.modeOnline.setAttribute('aria-pressed', String(next === 'online'));
  ui.difficultyBlock.hidden = next !== 'solo';

  if (next === 'solo') {
    session?.leave();
    session = null;
    ui.roomTag.hidden = true;
    startSolo();
  } else {
    hideSummary(ui.overlay);
    goOnline();
  }
}

ui.modeSolo.addEventListener('click', () => setMode('solo'));
ui.modeOnline.addEventListener('click', () => setMode('online'));

ui.clear.addEventListener('click', () => {
  board.clear();
  board.focusFirst();
});
ui.lock.addEventListener('click', lockIn);
ui.skip.addEventListener('click', () => reveal?.skip());

ui.next.addEventListener('click', async () => {
  if (mode === 'solo') {
    match.nextRound();
    startRound();
    board.focusFirst();
    return;
  }
  showActions({ clear: false, lock: false, skip: false, next: false });
  netStatus(`Ready. Waiting for ${opponentLabel()}…`);
  try {
    await session.requestNext(match.roundNumber);
  } catch (error) {
    netStatus(error.message);
  }
});

ui.difficulty.addEventListener('change', startSolo);

ui.createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  lobbyError(null);
  try {
    attachSession(await OnlineSession.create(ui.createName.value));
  } catch (error) {
    lobbyError(error.message);
  }
});

ui.joinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  lobbyError(null);
  try {
    attachSession(await OnlineSession.join(ui.joinCode.value, ui.joinName.value));
  } catch (error) {
    lobbyError(error.message);
  }
});

ui.joinCode.addEventListener('input', () => {
  ui.joinCode.value = ui.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

ui.copyCode.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(session.code);
    ui.copyCode.textContent = 'Copied';
    setTimeout(() => (ui.copyCode.textContent = 'Copy code'), 1500);
  } catch {
    ui.copyCode.textContent = session.code;
  }
});

ui.leaveRoom.addEventListener('click', async () => {
  await session?.leave();
  returnToLobby(null);
});

document.addEventListener('keydown', (event) => {
  if (!match || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.matches('input[type="text"]')) return;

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
ui.boardPanel.addEventListener('click', (event) => {
  if (match?.phase !== 'revealing' || !reveal || reveal.done) return;
  if (event.target.closest('button')) return;
  reveal.skip();
});

window.addEventListener('beforeunload', () => session?.close());

startSolo();
document.body.dataset.booted = 'true';
