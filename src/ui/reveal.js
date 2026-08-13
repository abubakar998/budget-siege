/**
 * Reveal timing for one lane.
 *
 * A round is five decisions now, not one, so there is nothing to stagger — the
 * lane the player just committed to shows its result and the next one opens.
 * The pause exists only so the result registers before the controls move on;
 * it is not invented tension, and any key or click cuts it short.
 *
 * Under `prefers-reduced-motion` the pause is skipped entirely. It cannot skip
 * the *steps* — each is a decision the player has to make — so it degrades to
 * no transition per step rather than to a single combined reveal.
 */

export const LANE_DELAY_MS = 900;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {() => void} onShow  paint the lane result — always called immediately
 * @param {() => void} onDone  hand control back; the next lane opens here
 * @returns {{skip: () => void, cancel: () => void, done: boolean}}
 */
export function playReveal({ onShow, onDone, delay = LANE_DELAY_MS, instant = false }) {
  let timer = null;
  let finished = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    onDone();
  };

  // The result is painted at once; only moving on is delayed.
  onShow();

  const controller = {
    get done() {
      return finished;
    },
    /** Stop waiting and open the next lane now. */
    skip: finish,
    cancel() {
      clearTimeout(timer);
      finished = true;
    },
  };

  if (instant || prefersReducedMotion()) finish();
  else timer = setTimeout(finish, delay);

  return controller;
}
