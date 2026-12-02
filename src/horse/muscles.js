// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Surface muscles that visibly contract in every stride. The bake marks each
// vertex with the group of the anatomy nodes that shape it (bake.js); the
// coat shader swells the marked surface by the group's activation, one value
// per group and side (coat.js uMuscle: left 0-7, right 8-15).

export const MUSCLE_GROUPS = [
  ['longissimus', ['longissimus']],
  ['gluteal', ['gluteal']],
  ['hamstring', ['bicepsFemoris', 'semitendinosus']],
  ['quadriceps', ['quadriceps', 'tensorFascia']],
  ['triceps', ['triceps']],
  ['shoulder', ['shoulder']],
  ['neck', ['brachiocephalicus', 'serratusCervicis']],
  ['pectoral', ['pectoral', 'deepPectoral']],
];
export const NUM_MUSCLES = MUSCLE_GROUPS.length;

// group index of an anatomy node by its name (-1: not a muscle that moves)
export function muscleOf(name) {
  return MUSCLE_GROUPS.findIndex(([, names]) => names.includes(name));
}

// When each group works, in its leg's stride: windows [from, to] in stance
// (s) or swing (w) progress, 0..1 each, wrapping from swing into stance. From
// EMG: the triceps from late swing into mid stance (Tokuriki 1989), the
// shoulder muscles in early to mid stance (Aoki/Tokuriki 1984), the middle
// gluteal and the hamstrings through stance, driving the limb back. Reasoned
// from what each muscle does: the pectorals retract the fore in late stance,
// the brachiocephalicus protracts it from lift-off into early swing, and the
// hamstrings and quadriceps brace the hind from late swing.
const WINDOWS = [
  null, // longissimus: from the back's bend and extension, see below
  [['w', 0.85], ['s', 0.7]], // gluteal
  [['w', 0.7], ['s', 0.8]], // hamstring
  [['w', 0.6], ['s', 0.35]], // quadriceps
  [['w', 0.6], ['s', 0.55]], // triceps
  [['s', 0], ['s', 0.6]], // shoulder
  [['s', 0.85], ['w', 0.5]], // neck
  [['s', 0.3], ['s', 1]], // pectoral
];
const FORE = [false, false, false, false, true, true, true, true];

const mod1 = (x) => ((x % 1) + 1) % 1;
// stride position (0..1, stance first) of a point in stance or swing
const at = ([part, x], D) => (part === 's' ? x * D : D + x * (1 - D));
// sin^2 window over [a, b] of the stride, wrapping round
function win(psi, a, b) {
  const len = mod1(b - a) || 1;
  const x = mod1(psi - a);
  return x < len ? Math.sin((Math.PI * x) / len) ** 2 : 0;
}

// Fills out[16] with each group's target activation (0..1, times the gait's
// muscle gain) from the legs' stride positions and the back's motion.
// legs: LF, RF, LH, RH; back: { bend: + when concave to the right,
// ext: 0..1 extension }.
export function muscleTargets(legs, duty, gain, back, out) {
  for (let side = 0; side < 2; side++) {
    const fore = legs[side], hind = legs[2 + side];
    for (let g = 1; g < NUM_MUSCLES; g++) {
      const leg = FORE[g] ? fore : hind;
      const D = duty[leg.key];
      const [a, b] = WINDOWS[g];
      out[side * 8 + g] = gain * win(leg.psi, at(a, D), at(b, D));
    }
    // the longissimus shortens on the concave side of the bend (Wakeling
    // 2007: unilateral with lateral bending) and on both sides as the back
    // extends
    const concave = side === 1 ? back.bend : -back.bend;
    out[side * 8] = gain * Math.min(1, Math.max(0, concave) + 0.5 * back.ext);
  }
  return out;
}
