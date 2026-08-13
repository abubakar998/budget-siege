/**
 * Small seedable PRNG.
 *
 * Seeding is optional: pass a seed for a reproducible match (tests, debugging),
 * omit it and the generator falls back to Math.random for normal play.
 */
export function createRng(seed) {
  const next = seed === undefined ? Math.random : mulberry32(seed >>> 0);

  /** Integer in [min, max], inclusive at both ends. */
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));

  const pick = (items) => items[int(0, items.length - 1)];

  /** Fisher-Yates on a copy; the input array is left alone. */
  const shuffle = (items) => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  /** Weighted choice. `weightOf` must return a positive number for every item. */
  const pickWeighted = (items, weightOf) => {
    const totalWeight = items.reduce((sum, item) => sum + weightOf(item), 0);
    let roll = next() * totalWeight;
    for (const item of items) {
      roll -= weightOf(item);
      if (roll <= 0) return item;
    }
    return items[items.length - 1];
  };

  return { next, int, pick, shuffle, pickWeighted };
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
