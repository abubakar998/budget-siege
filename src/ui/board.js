/**
 * The lane board: allocation controls and reveal display in one component.
 *
 * The lanes are built once and updated in place. Re-rendering would throw away
 * focus and slider drags mid-interaction, and the allocation screen is where
 * the player spends most of their time. The same five elements are reused at
 * reveal so lanes never move between screens.
 */
import { BUDGET, LANE_COUNT, committed, emptyAllocation } from '../rules.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createBoard({ root, reserveValue, committedValue, onChange, onLockIn }) {
  let values = emptyAllocation();
  let locked = false;
  /** @type {ReturnType<typeof buildLane>[]} */
  const lanes = [];

  for (let index = 0; index < LANE_COUNT; index++) {
    const lane = buildLane(index);
    lanes.push(lane);
    root.append(lane.element);
  }

  function reserve() {
    return BUDGET - committed(values);
  }

  /** Clamp at the point of input rather than validating on submit. */
  function setLane(index, requested, { echo = true } = {}) {
    const others = committed(values) - values[index];
    const next = clamp(Math.trunc(requested) || 0, 0, BUDGET - others);
    values[index] = next;
    syncLane(index, { echo });
    syncTotals();
    onChange?.(values.slice());
    return next;
  }

  function syncLane(index, { echo = true } = {}) {
    const lane = lanes[index];
    const value = values[index];
    lane.slider.value = String(value);
    // Only rewrite the number field when it disagrees, so typing "1" on the way
    // to "15" does not fight the caret.
    if (echo && lane.number.value !== String(value)) lane.number.value = String(value);
    lane.you.textContent = String(value);
    lane.element.style.setProperty('--fill', `${value}%`);
    lane.element.classList.toggle('is-empty', value === 0);
  }

  function syncTotals() {
    const spent = committed(values);
    reserveValue.textContent = String(BUDGET - spent);
    committedValue.textContent = String(spent);
    reserveValue.parentElement.classList.toggle('is-spent', spent === BUDGET);
  }

  function buildLane(index) {
    const element = document.createElement('li');
    element.className = 'lane is-empty';
    element.dataset.lane = String(index);
    const label = `Lane ${index + 1}`;

    element.innerHTML = `
      <div class="lane-head">
        <span class="lane-name">${label}</span>
        <span class="lane-badge" aria-hidden="true"></span>
      </div>
      <div class="lane-readout">
        <div class="side side--ai">
          <span class="side-label">Opponent</span>
          <span class="side-value" data-role="ai">–</span>
        </div>
        <div class="side side--player">
          <span class="side-label">You</span>
          <span class="side-value" data-role="you">0</span>
        </div>
      </div>
      <input class="lane-slider" type="range" min="0" max="${BUDGET}" step="1" value="0"
             aria-label="${label} commitment" />
      <div class="lane-fine">
        <button type="button" class="step" data-delta="-1" aria-label="${label} minus one">−</button>
        <input class="lane-number" type="number" min="0" max="${BUDGET}" step="1" value="0"
               inputmode="numeric" aria-label="${label} exact commitment" />
        <button type="button" class="step" data-delta="1" aria-label="${label} plus one">+</button>
      </div>
    `;

    const slider = element.querySelector('.lane-slider');
    const number = element.querySelector('.lane-number');
    const you = element.querySelector('[data-role="you"]');
    const ai = element.querySelector('[data-role="ai"]');
    const badge = element.querySelector('.lane-badge');

    slider.addEventListener('input', () => setLane(index, Number(slider.value)));

    number.addEventListener('input', () => {
      if (number.value === '') {
        // Let the field sit empty while retyping; the model reads it as 0.
        values[index] = 0;
        syncLane(index, { echo: false });
        syncTotals();
        onChange?.(values.slice());
        return;
      }
      const requested = Number(number.value);
      const applied = setLane(index, requested, { echo: false });
      if (applied !== requested) number.value = String(applied);
    });

    number.addEventListener('blur', () => syncLane(index));

    for (const button of element.querySelectorAll('.step')) {
      button.addEventListener('click', () => {
        setLane(index, values[index] + Number(button.dataset.delta));
      });
    }

    return { element, slider, number, you, ai, badge };
  }

  return {
    get values() {
      return values.slice();
    },
    get reserve() {
      return reserve();
    },

    clear() {
      values = emptyAllocation();
      for (let index = 0; index < LANE_COUNT; index++) syncLane(index);
      syncTotals();
      onChange?.(values.slice());
    },

    /** Wipe the previous round's reveal state and hand the controls back. */
    startAllocating() {
      locked = false;
      for (const lane of lanes) {
        lane.element.classList.remove('won', 'lost', 'tied', 'is-revealed');
        lane.ai.textContent = '–';
        lane.badge.textContent = '';
        lane.slider.disabled = false;
        lane.number.disabled = false;
        for (const button of lane.element.querySelectorAll('.step')) button.disabled = false;
      }
      this.clear();
    },

    /** Freeze the controls for the reveal. */
    lock() {
      locked = true;
      for (const lane of lanes) {
        lane.slider.disabled = true;
        lane.number.disabled = true;
        for (const button of lane.element.querySelectorAll('.step')) button.disabled = true;
      }
    },

    get isLocked() {
      return locked;
    },

    /** Show one lane's result. Called left to right by the reveal sequence. */
    revealLane(index, record) {
      const lane = lanes[index];
      const winner = record.laneWinners[index];
      lane.ai.textContent = String(record.aiAlloc[index]);
      lane.element.classList.add('is-revealed');
      lane.element.classList.add(
        winner === 'player' ? 'won' : winner === 'ai' ? 'lost' : 'tied',
      );
      lane.badge.textContent =
        winner === 'player' ? 'Taken' : winner === 'ai' ? 'Lost' : 'Tied';
    },

    /** Online play names the other side. Set as text — names are user input. */
    setOpponentLabel(text) {
      for (const lane of lanes) {
        lane.element.querySelector('.side--ai .side-label').textContent = text;
      }
    },

    focusFirst() {
      lanes[0].slider.focus();
    },
  };
}
