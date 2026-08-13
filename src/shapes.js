/**
 * The opponent's shape pool, expressed as proportions of the budget rather than
 * fixed point totals. Proportions are instantiated per round with jitter and a
 * lane permutation (see ai.js), so the same shape never appears twice
 * identically — the player learns to recognise shapes, not allocations.
 *
 * Two-fortress usually loses. That is deliberate: an opponent that never plays
 * a losing shape has a smaller effective pool than it appears to, and reads as
 * a generator producing correct answers rather than someone making choices.
 */
export const SHAPES = [
  { name: 'Even spread',  proportions: [0.20, 0.20, 0.20, 0.20, 0.20] },
  { name: 'Thin-and-wide', proportions: [0.25, 0.25, 0.25, 0.25, 0.00] },
  { name: 'Tripod',        proportions: [0.34, 0.33, 0.33, 0.00, 0.00] },
  { name: 'Two-fortress',  proportions: [0.45, 0.45, 0.05, 0.05, 0.00] },
  { name: 'Sniper',        proportions: [0.60, 0.15, 0.15, 0.05, 0.05] },
  { name: 'Feint',         proportions: [0.40, 0.40, 0.18, 0.01, 0.01] },
  { name: 'Ladder',        proportions: [0.34, 0.26, 0.20, 0.13, 0.07] },
  { name: 'Barbell',       proportions: [0.35, 0.10, 0.10, 0.10, 0.35] },
];

export const SHAPE_NAMES = SHAPES.map((shape) => shape.name);

/** The modelling move is built from player history, not from the pool above. */
export const MODELLING_SHAPE_NAME = 'Modelling';
