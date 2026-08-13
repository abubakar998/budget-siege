/**
 * Match summary.
 *
 * The average-per-lane readout is the payoff: it shows the player the habit
 * they did not know they had. The full history comes with it.
 */
import { BUDGET, LANE_COUNT } from '../rules.js';
import { renderHistory } from './history.js';

export function renderSummary(overlay, match, { onRematch }) {
  const opponentLabel = match.opponentName;
  const playerWon = match.playerWins > match.aiWins;
  const averages = match.playerAverages();
  const peak = Math.max(...averages, 1);

  overlay.replaceChildren();
  overlay.hidden = false;

  const panel = document.createElement('div');
  panel.className = 'summary';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Match summary');

  const heading = document.createElement('h2');
  heading.className = playerWon ? 'summary-title won' : 'summary-title lost';
  heading.textContent = playerWon ? 'Siege held' : 'Siege broken';

  const score = document.createElement('p');
  score.className = 'summary-score';
  score.innerHTML =
    `<span class="summary-score-you">${match.playerWins}</span>` +
    `<span class="summary-score-sep">–</span>` +
    `<span class="summary-score-ai">${match.aiWins}</span>`;

  const line = document.createElement('p');
  line.className = 'summary-line';
  line.textContent =
    `${match.rounds.length} rounds played` +
    (match.draws ? `, ${match.draws} drawn` : '') +
    ` · ${match.label}`;

  const averagesBlock = document.createElement('div');
  averagesBlock.className = 'averages';
  const averagesTitle = document.createElement('h3');
  averagesTitle.textContent = 'Your average commitment per lane';
  averagesBlock.append(averagesTitle);

  const bars = document.createElement('ol');
  bars.className = 'average-bars';
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const item = document.createElement('li');
    item.className = 'average-bar';
    item.style.setProperty('--height', `${(averages[lane] / peak) * 100}%`);
    item.innerHTML = `
      <span class="average-value">${averages[lane].toFixed(1)}</span>
      <span class="average-track"><span class="average-fill"></span></span>
      <span class="average-label">L${lane + 1}</span>
    `;
    bars.append(item);
  }
  averagesBlock.append(bars);

  const spread = document.createElement('p');
  spread.className = 'summary-note';
  spread.textContent = evenness(averages);
  averagesBlock.append(spread);

  const historyBlock = document.createElement('div');
  historyBlock.className = 'summary-history';
  const historyTitle = document.createElement('h3');
  historyTitle.textContent = 'Full match history';
  const historyScroll = document.createElement('div');
  historyScroll.className = 'history-scroll';
  renderHistory(historyScroll, match.rounds, { opponentLabel });
  historyBlock.append(historyTitle, historyScroll);

  const actions = document.createElement('div');
  actions.className = 'actions actions--summary';
  const rematch = document.createElement('button');
  rematch.type = 'button';
  rematch.className = 'btn btn--primary';
  rematch.textContent = 'Play again';
  rematch.addEventListener('click', () => onRematch(rematch));
  actions.append(rematch);

  panel.append(heading, score, line, averagesBlock, historyBlock, actions);
  overlay.append(panel);
  rematch.focus();
}

/** Online: the other player has to agree to a rematch too. */
export function setSummaryStatus(overlay, text) {
  let status = overlay.querySelector('.summary-status');
  if (!status) {
    status = document.createElement('p');
    status.className = 'summary-status';
    status.setAttribute('role', 'status');
    overlay.querySelector('.actions--summary')?.after(status);
  }
  status.textContent = text;
}

export function hideSummary(overlay) {
  overlay.hidden = true;
  overlay.replaceChildren();
}

/** A one-line reading of the player's own tendency. */
function evenness(averages) {
  const spent = averages.reduce((sum, mean) => sum + mean, 0);
  const heaviest = averages.indexOf(Math.max(...averages));
  const lightest = averages.indexOf(Math.min(...averages));
  const spread = Math.max(...averages) - Math.min(...averages);
  const held = BUDGET - spent;

  const habit =
    spread < 6
      ? 'You spread almost evenly — predictable, and beaten by anything thin and wide.'
      : `You leaned on lane ${heaviest + 1} and starved lane ${lightest + 1}.`;

  return held >= 5 ? `${habit} You also held back ${held.toFixed(1)} points a round.` : habit;
}
