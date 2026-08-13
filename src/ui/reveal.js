/**
 * Reveal sequencing: lanes resolve one at a time, left to right, so the player
 * can feel the round being decided at lane 3 or 4.
 *
 * There is no fake "thinking" delay before the reveal — the opponent committed
 * at the start of the round and players see through invented tension.
 */
import { LANE_COUNT } from '../rules.js';

export const LANE_DELAY_MS = 500;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {(index: number) => void} onLane called per lane, in order
 * @param {() => void} onDone called once every lane is out
 * @returns {{skip: () => void, cancel: () => void, done: boolean}}
 */
export function playReveal({ onLane, onDone, delay = LANE_DELAY_MS, instant = false }) {
  let index = 0;
  let timer = null;
  let finished = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    onDone();
  };

  const step = () => {
    onLane(index);
    index += 1;
    if (index >= LANE_COUNT) finish();
    else timer = setTimeout(step, delay);
  };

  const controller = {
    get done() {
      return finished;
    },
    /** Reveal everything remaining at once. */
    skip() {
      clearTimeout(timer);
      while (index < LANE_COUNT) {
        onLane(index);
        index += 1;
      }
      finish();
    },
    cancel() {
      clearTimeout(timer);
      finished = true;
    },
  };

  if (instant || prefersReducedMotion()) controller.skip();
  else step();

  return controller;
}
