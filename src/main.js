/**
 * Wiring: match state → board, history, summary — for a solo match against the
 * computer or an online match against another person in a room.
 *
 * A round is five lanes contested one at a time, so the cycle here is per lane,
 * not per round: open a lane, take a commitment, resolve it, open the next. The
 * round only ends when the fifth one resolves.
 */
import { Match, networkSource } from './match.js';
import { LANE_COUNT, WINS_FOR_MATCH } from './rules.js';
import { OnlineSession } from './net/session.js';
import { createBoard } from './ui/board.js';
import { renderHistory } from './ui/history.js';
import { playReveal } from './ui/reveal.js';
import { hideSummary, renderSummary, setSummaryStatus } from './ui/summary.js';

const el = (id) => document.getElementById(id);
const ui = {
  lanes: el('lanes'),
  remainingValue: el('remaining-value'),
  committedValue: el('committed-value'),
  opponentRemainingValue: el('opponent-remaining-value'),
  opponentBudgetLabel: el('opponent-budget-label'),
  roundNumber: el('round-number'),
  laneNumber: el('lane-number'),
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
  commit: el('commit'),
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
  remainingValue: ui.remainingValue,
  committedValue: ui.committedValue,
  opponentRemainingValue: ui.opponentRemainingValue,
  onCommit: () => commitLane(),
});

/** @type {Match | null} */
let match = null;
/** @type {OnlineSession | null} */
let session = null;
/** @type {ReturnType<typeof playReveal> | null} */
let reveal = null;
let mode = 'solo';

const PHASE_LABEL = {
  committing: 'Commit',
  waitingStep: 'Committed',
  revealingStep: 'Resolving',
  roundResolved: 'Round over',
  matchOver: 'Match over',
  automatic: 'Automatic',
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
  ui.opponentBudgetLabel.textContent = `${name} has`;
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

/**
 * @param {{steps: object[], committed: number|null}} [restore] rebuilt state
 *   from a reconnect: lanes of this round already resolved, and this side's
 *   commitment to the open lane if it made one before the connection dropped.
 */
function enterMatch(newMatch, restore = null) {
  match = newMatch;
  setOpponentLabel(match.opponentName);
  showBoard();
  startRound(restore);
  syncScores();
  renderHistoryPanel();
}

function startRound(restore = null) {
  board.startRound();
  ui.roundNumber.textContent = String(match.roundNumber);
  ui.verdict.textContent = '';
  ui.verdict.className = 'verdict';
  netStatus(null);

  // Repaint anything this round already settled before opening the live lane,
  // so the lane that opens is the one the match is actually on.
  for (const step of restore?.steps ?? []) board.revealLane(step);

  openLane(restore?.committed ?? null);
}

/**
 * Hand the controls to the lane the match says is in play — or, when there is
 * nothing to hand over, play it.
 *
 * @param {number|null} restoredCommitment a commitment already made to this
 *   lane and being restored, which must be replayed rather than re-decided.
 */
function openLane(restoredCommitment = null) {
  board.setBudgets(match.remaining, match.opponentRemaining);
  board.openLane(match.step, match.remaining);
  ui.laneNumber.textContent = String(match.step + 1);
  syncTally();

  if (restoredCommitment !== null) {
    restoreCommitted(restoredCommitment);
    return;
  }
  if (match.step === LANE_COUNT - 1) {
    playLastLane();
    return;
  }

  ui.phaseLabel.textContent = PHASE_LABEL.committing;
  showActions({ clear: true, commit: true, skip: false, next: false });
  ui.commit.textContent = `Commit to lane ${match.step + 1}`;
}

/** Put back a commitment the server is already holding for us. */
function restoreCommitted(amount) {
  board.set(amount);
  match.commitLane(amount);
  board.lockActive();
  ui.phaseLabel.textContent = PHASE_LABEL.waitingStep;
  showActions({ clear: false, commit: false, skip: false, next: false });
  netStatus(`Committed to lane ${match.step + 1}. Waiting for ${opponentLabel()}…`);
}

/**
 * The last lane is not a decision. Unspent points are discarded, so committing
 * everything weakly dominates every alternative — asking for a click here would
 * be asking the player to confirm arithmetic. Play it for them.
 */
function playLastLane() {
  board.fill();
  ui.phaseLabel.textContent = PHASE_LABEL.automatic;
  showActions({ clear: false, commit: false, skip: false, next: false });
  commitLane();
}

async function commitLane() {
  if (!match || match.phase !== 'committing') return;

  const amount = board.value;
  const round = match.roundNumber;
  const step = match.step;

  let resolved;
  try {
    resolved = match.commitLane(amount);
  } catch (error) {
    netStatus(error.message);
    return;
  }
  board.lockActive();

  if (resolved) {
    beginReveal(resolved);
    return;
  }

  // Online: committed, but the other side has not. The server holds this
  // commitment until theirs arrives.
  ui.phaseLabel.textContent = PHASE_LABEL.waitingStep;
  showActions({ clear: false, commit: false, skip: false, next: false });
  netStatus(`Committed to lane ${step + 1}. Waiting for ${opponentLabel()}…`);

  try {
    await session.commit(round, step, amount);
  } catch (error) {
    netStatus(`Could not send your commitment: ${error.message}`);
  }
}

/** Show one lane's result, then open the next lane or finish the round. */
function beginReveal(resolved) {
  ui.phaseLabel.textContent = PHASE_LABEL.revealingStep;
  netStatus(null);
  showActions({ clear: false, commit: false, skip: true, next: false });
  ui.skip.focus();

  // Under reduced motion playReveal finishes synchronously, so onDone can run
  // before the controller exists. Track that rather than assigning into `reveal`
  // from inside the callback.
  let settled = false;

  const controller = playReveal({
    onShow: () => {
      board.revealLane(resolved);
      board.setBudgets(resolved.playerRemaining, resolved.aiRemaining, resolved.player);
      syncTally();
    },
    onDone: () => {
      settled = true;
      const record = match.completeReveal();
      if (record) finishRound(record);
      else openLane();
    },
  });

  reveal = settled ? null : controller;
}

function finishRound(record) {
  syncScores();
  renderHistoryPanel();
  syncTally();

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
    showActions({ clear: false, commit: false, skip: false, next: false });
    renderSummary(ui.overlay, match, { onRematch: handleRematch });
    return;
  }

  showActions({ clear: false, commit: false, skip: false, next: true });
  ui.next.focus();
}

function syncTally() {
  const { player, ai } = match.laneScore;
  ui.tallyPlayer.textContent = String(player);
  ui.tallyAi.textContent = String(ai);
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

function showActions({ clear, commit, skip, next }) {
  ui.clear.hidden = !clear;
  ui.commit.hidden = !commit;
  ui.skip.hidden = !skip;
  ui.next.hidden = !next;
}

function handleRematch(button) {
  if (mode === 'solo') {
    startSolo();
    return;
  }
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
      if (match?.phase === 'committing') {
        netStatus(`${detail.name} has committed to lane ${detail.step + 1}. You have not.`);
      }
    })
    .on('step-revealed', onStepRevealed)
    .on('round-complete', () => {
      // The match reaches the same conclusion from the fifth lane on its own.
    })
    .on('round', () => {
      if (!match) return;
      if (match.phase === 'roundResolved') match.nextRound();
      startRound();
      board.focusActive();
    })
    .on('rematch', () => {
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
 * from the round log and this round's resolved lanes is what lets a refresh or
 * a dropped connection rejoin a game in progress — on the same lane it left.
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

  reveal?.cancel();
  reveal = null;

  const rebuilt = newOnlineMatch();

  // Completed rounds, replayed lane by lane.
  for (const entry of detail.history) {
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      rebuilt.commitLane(entry.mine[lane]);
      rebuilt.receiveOpponentCommitment(lane, entry.theirs[lane]);
      rebuilt.completeReveal();
    }
    if (!rebuilt.isOver) rebuilt.nextRound();
  }

  // Lanes of the round in progress that have already resolved.
  for (const step of detail.steps) {
    rebuilt.commitLane(step.mine);
    rebuilt.receiveOpponentCommitment(step.lane, step.theirs);
    rebuilt.completeReveal();
  }

  hideSummary(ui.overlay);
  enterMatch(rebuilt, {
    steps: detail.steps.map((step) => ({
      lane: step.lane,
      player: step.mine,
      ai: step.theirs,
      winner: rebuilt.laneResults[step.lane].winner,
    })),
    committed: detail.mine ?? null,
  });

  if (rebuilt.isOver) {
    showActions({ clear: false, commit: false, skip: false, next: false });
    renderSummary(ui.overlay, rebuilt, { onRematch: handleRematch });
    return;
  }

  if (detail.mine === null || detail.mine === undefined) {
    if (detail.opponentCommitted) {
      netStatus(`${session.opponentName} has committed to this lane. You have not.`);
    }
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

function onStepRevealed(detail) {
  if (!match) return;
  if (match.phase !== 'waitingStep') {
    // Out of step with the room; the next hello will resynchronise us.
    console.warn(`Ignoring a lane result received during phase "${match.phase}"`);
    return;
  }
  beginReveal(match.receiveOpponentCommitment(detail.step, detail.theirs));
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
  board.focusActive();
});
ui.commit.addEventListener('click', commitLane);
ui.skip.addEventListener('click', () => reveal?.skip());

ui.next.addEventListener('click', async () => {
  if (mode === 'solo') {
    match.nextRound();
    startRound();
    board.focusActive();
    return;
  }
  showActions({ clear: false, commit: false, skip: false, next: false });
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

  if (match.phase === 'committing' && event.key === 'Enter') {
    event.preventDefault();
    commitLane();
    return;
  }

  // Any key moves past a resolved lane, except keys the focused button handles.
  if (match.phase === 'revealingStep' && reveal && !reveal.done) {
    if (event.key === 'Tab') return;
    event.preventDefault();
    reveal.skip();
  }
});

// A click anywhere on the board also moves past a resolved lane.
ui.boardPanel.addEventListener('click', (event) => {
  if (match?.phase !== 'revealingStep' || !reveal || reveal.done) return;
  if (event.target.closest('button')) return;
  reveal.skip();
});

window.addEventListener('beforeunload', () => session?.close());

startSolo();
document.body.dataset.booted = 'true';
