/**
 * The lane board: one lane accepts input, the rest are closed.
 *
 * The lanes are built once and updated in place. Re-rendering would throw away
 * focus and slider drags mid-interaction. A lane moves through three states and
 * never moves position: waiting (closed, nothing to show), active (the only one
 * taking input), resolved (both commitments and who took it, shown for the rest
 * of the round).
 *
 * Every control clamps against the *remaining* budget at the point of input, so
 * a lane can never take points the earlier lanes already spent.
 */
import { BUDGET, LANE_COUNT } from '../rules.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createBoard({
  root,
  remainingValue,
  committedValue,
  opponentRemainingValue,
  onChange,
  onCommit,
}) {
  let active = 0;
  let value = 0;
  let remaining = BUDGET;
  let accepting = false;
  /** @type {ReturnType<typeof buildLane>[]} */
  const lanes = [];

  for (let index = 0; index < LANE_COUNT; index++) {
    const lane = buildLane(index);
    lanes.push(lane);
    root.append(lane.element);
  }

  /** Clamp at the point of input rather than validating on submit. */
  function setValue(requested, { echo = true } = {}) {
    const next = clamp(Math.trunc(requested) || 0, 0, remaining);
    value = next;
    syncActive({ echo });
    onChange?.(next);
    return next;
  }

  function syncActive({ echo = true } = {}) {
    const lane = lanes[active];
    if (!lane) return;
    lane.slider.value = String(value);
    // Only rewrite the number field when it disagrees, so typing "1" on the way
    // to "15" does not fight the caret.
    if (echo && lane.number.value !== String(value)) lane.number.value = String(value);
    lane.you.textContent = String(value);
    lane.element.style.setProperty('--fill', `${BUDGET ? (value / BUDGET) * 100 : 0}%`);
    lane.element.classList.toggle('is-empty', value === 0);
    syncTotals();
  }

  /**
   * While a lane is open, `remaining` is what the player had *before* it and
   * `value` is what they are putting on it, so the readout is the difference.
   * Once the lane resolves that is no longer true — see `paintBudget`.
   */
  function syncTotals() {
    paintBudget(remaining - value, value);
  }

  function paintBudget(left, spent) {
    if (remainingValue) remainingValue.textContent = String(left);
    if (committedValue) committedValue.textContent = String(spent);
    remainingValue?.parentElement?.classList.toggle('is-spent', left === 0);
  }

  function enable(lane, on) {
    lane.slider.disabled = !on;
    lane.number.disabled = !on;
    for (const button of lane.element.querySelectorAll('.step')) button.disabled = !on;
  }

  function buildLane(index) {
    const element = document.createElement('li');
    element.className = 'lane is-empty is-waiting';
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
          <span class="side-value" data-role="you">–</span>
        </div>
      </div>
      <input class="lane-slider" type="range" min="0" max="${BUDGET}" step="1" value="0"
             aria-label="${label} commitment" disabled />
      <div class="lane-fine">
        <button type="button" class="step" data-delta="-1" aria-label="${label} minus one" disabled>−</button>
        <input class="lane-number" type="number" min="0" max="${BUDGET}" step="1" value="0"
               inputmode="numeric" aria-label="${label} exact commitment" disabled />
        <button type="button" class="step" data-delta="1" aria-label="${label} plus one" disabled>+</button>
      </div>
    `;

    const slider = element.querySelector('.lane-slider');
    const number = element.querySelector('.lane-number');
    const you = element.querySelector('[data-role="you"]');
    const ai = element.querySelector('[data-role="ai"]');
    const badge = element.querySelector('.lane-badge');

    const guard = (run) => {
      if (!accepting || index !== active) return;
      run();
    };

    slider.addEventListener('input', () => guard(() => setValue(Number(slider.value))));

    number.addEventListener('input', () =>
      guard(() => {
        if (number.value === '') {
          // Let the field sit empty while retyping; the model reads it as 0.
          value = 0;
          syncActive({ echo: false });
          onChange?.(0);
          return;
        }
        const requested = Number(number.value);
        const applied = setValue(requested, { echo: false });
        if (applied !== requested) number.value = String(applied);
      }),
    );

    number.addEventListener('blur', () => guard(() => syncActive()));

    number.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        guard(() => onCommit?.());
      }
    });

    for (const button of element.querySelectorAll('.step')) {
      button.addEventListener('click', () =>
        guard(() => setValue(value + Number(button.dataset.delta))),
      );
    }

    return { element, slider, number, you, ai, badge };
  }

  return {
    /** What the player currently has on the active lane. */
    get value() {
      return value;
    },

    get activeLane() {
      return active;
    },

    get remaining() {
      return remaining;
    },

    /** Wipe every lane back to waiting. Called at the start of a round. */
    startRound() {
      accepting = false;
      value = 0;
      remaining = BUDGET;
      for (const lane of lanes) {
        lane.element.classList.remove(
          'won',
          'lost',
          'tied',
          'is-revealed',
          'is-active',
          'is-committed',
        );
        lane.element.classList.add('is-waiting', 'is-empty');
        lane.ai.textContent = '–';
        lane.you.textContent = '–';
        lane.badge.textContent = '';
        lane.number.value = '0';
        lane.slider.value = '0';
        lane.element.style.removeProperty('--fill');
        enable(lane, false);
      }
    },

    /**
     * Open one lane for input. Everything the player can spend here is bounded
     * by what the earlier lanes left, so the slider's range shrinks with it.
     */
    openLane(index, remainingBudget) {
      active = index;
      remaining = remainingBudget;
      value = 0;
      accepting = true;

      lanes.forEach((lane, i) => {
        lane.element.classList.toggle('is-active', i === index);
        if (i === index) {
          lane.element.classList.remove('is-waiting', 'is-committed');
          lane.element.classList.add('is-empty');
          lane.slider.max = String(remainingBudget);
          lane.number.max = String(remainingBudget);
          lane.slider.value = '0';
          lane.number.value = '0';
          lane.you.textContent = '0';
        }
        enable(lane, i === index);
      });

      syncActive();
    },

    /** Freeze the active lane — committed, waiting on the other side. */
    lockActive() {
      accepting = false;
      const lane = lanes[active];
      if (!lane) return;
      lane.element.classList.add('is-committed');
      enable(lane, false);
    },

    get isLocked() {
      return !accepting;
    },

    /** Show one lane's result, and leave it showing for the rest of the round. */
    revealLane({ lane: index, player, ai, winner }) {
      const lane = lanes[index];
      if (!lane) return;
      lane.you.textContent = String(player);
      lane.ai.textContent = String(ai);
      lane.element.classList.remove('is-active', 'is-waiting', 'is-committed');
      lane.element.classList.add('is-revealed');
      lane.element.classList.add(
        winner === 'player' ? 'won' : winner === 'ai' ? 'lost' : 'tied',
      );
      lane.badge.textContent =
        winner === 'player' ? 'Taken' : winner === 'ai' ? 'Lost' : 'Tied';
      enable(lane, false);
    },

    /** Both sides' budgets, shown once a lane has resolved. */
    /**
     * Both sides' budgets once a lane has settled. These are already net of the
     * lane just played, so they are painted as they are — running them through
     * the open-lane arithmetic would subtract that commitment a second time and
     * drive the readout negative on the last lane.
     *
     * @param {number} spent what the lane that just resolved cost this player
     */
    setBudgets(playerRemaining, opponentRemaining, spent = 0) {
      remaining = playerRemaining;
      value = 0;
      if (opponentRemainingValue) opponentRemainingValue.textContent = String(opponentRemaining);
      paintBudget(playerRemaining, spent);
    },

    clear() {
      setValue(0);
    },

    /** Put an exact amount on the open lane, clamped to what is left. */
    set(amount) {
      return setValue(amount);
    },

    /** Put everything left on the open lane. Returns what that came to. */
    fill() {
      return setValue(remaining);
    },

    /** Online play names the other side. Set as text — names are user input. */
    setOpponentLabel(text) {
      for (const lane of lanes) {
        lane.element.querySelector('.side--ai .side-label').textContent = text;
      }
    },

    focusActive() {
      lanes[active]?.slider.focus();
    },
  };
}
